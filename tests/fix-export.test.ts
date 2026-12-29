import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFArray, PDFString } from "pdf-lib";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PdfExporter } from "../src/pdf/PdfExporter";
import { PdfImporter } from "../src/pdf/PdfImporter";
import { SvgExporter } from "../src/export/SvgExporter";
import { MarkdownExporter } from "../src/export/MarkdownExporter";
import { GestureEngine } from "../src/canvas/GestureEngine";
import { markdownToParagraphs, paragraphsToMarkdown } from "../src/canvas/MarkdownRich";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";

async function setup() {
  const fs = new InMemoryFileSystemAdapter();
  const store = new NotebookStore(fs);
  const loaded = await store.createNotebook({ title: "Fix" });
  return { fs, store, loaded, dir: loaded.handle.dirPath, meta: loaded.handle.metadata };
}

/** A source PDF whose pages link to their neighbours and carry a sticky note. */
async function linkedPdf(count: number, useObjectStreams = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pages = Array.from({ length: count }, () => doc.addPage([300, 400]));
  pages.forEach((page, i) => {
    page.drawText(`Source ${i + 1}`, { x: 20, y: 350 });
    const link = (to: number) =>
      doc.context.register(
        doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 20, 20], Dest: [pages[to].ref, "Fit"] }),
      );
    const note = doc.context.register(
      doc.context.obj({ Type: "Annot", Subtype: "Text", Rect: [40, 40, 60, 60], Contents: PDFString.of("note"), P: page.ref }),
    );
    page.node.set(PDFName.of("Annots"), doc.context.obj([link((i + 1) % count), link((i + count - 1) % count), note]));
  });
  return doc.save({ useObjectStreams });
}

async function exportPdf(s: Awaited<ReturnType<typeof setup>>) {
  return new PdfExporter().exportNotebookToPdf(s.fs, s.dir, s.meta, s.loaded.pages, s.loaded.index);
}

async function withSourcePages(count: number, bytes: Uint8Array) {
  const s = await setup();
  await s.fs.writeBinary(`${s.dir}/source.pdf`, bytes);
  const first = s.loaded.pages[0];
  s.loaded.pages = Array.from({ length: count }, (_, i) => ({
    ...structuredClone(first),
    id: `p${i}`,
    pageNumber: i + 1,
    width: 300,
    height: 400,
    pdfBackground: { pdfPath: "source.pdf", pdfPageNumber: i + 1 },
  }));
  return s;
}

const pageObjects = (bytes: Uint8Array) => PDFDocument.load(bytes).then((doc) =>
  doc.context.enumerateIndirectObjects().filter(([, o]) => (o as { get?: (k: PDFName) => unknown }).get?.(PDFName.of("Type")) === PDFName.of("Page")).length,
);

describe("PDF export of an imported PDF", () => {
  it("copies each source page once however they link to each other, and keeps their comments", async () => {
    const s = await withSourcePages(20, await linkedPdf(20));
    s.loaded.pages[0].pdfLinks = [
      { id: "l", bbox: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, action: { kind: "goto", pdfPageNumber: 2 }, sourceSubtype: "Link" },
    ];
    s.loaded.pages.push({ ...structuredClone(s.loaded.pages[0]), id: "again" });
    const out = await exportPdf(s);
    expect(await pageObjects(out)).toBe(21);
    const doc = await PDFDocument.load(out);
    for (const page of [doc.getPage(0), doc.getPage(20)]) {
      const annots = page.node.lookup(PDFName.of("Annots"), PDFArray);
      const kinds = annots.asArray().map((a) => String((doc.context.lookup(a) as any).get(PDFName.of("Subtype"))));
      expect(kinds).toEqual(["/Text", "/Link"]);
    }
  });

  it("does not put blank copies of an encrypted PDF into the export", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ln-enc-"));
    writeFileSync(path.join(dir, "a.pdf"), await linkedPdf(1, false));
    writeFileSync(path.join(dir, "c.pdf"), await linkedPdf(1));
    try {
      const encrypt = (from: string, to: string) =>
        execFileSync("qpdf", ["--encrypt", "", "owner", "256", "--", path.join(dir, from), path.join(dir, to)]);
      encrypt("a.pdf", "b.pdf");
      encrypt("c.pdf", "d.pdf");
    } catch {
      return; // no qpdf on this machine
    }
    const s = await withSourcePages(1, new Uint8Array(readFileSync(path.join(dir, "b.pdf"))));
    const out = await PDFDocument.load(await exportPdf(s));
    expect(out.getPageCount()).toBe(1);
    // Without a canvas the page cannot be drawn: a fresh page, not the undecryptable streams
    expect((out.getPage(0).node.lookup(PDFName.of("Annots")) as PDFArray | undefined)?.size() ?? 0).toBe(0);
    const info = await new PdfImporter().inspectPdf(new Uint8Array(readFileSync(path.join(dir, "b.pdf"))), "File name");
    expect(info.title).toBe("File name");
    // Compressed objects in an encrypted file: without PDF.js the import says what is wrong
    await expect(new PdfImporter().inspectPdf(new Uint8Array(readFileSync(path.join(dir, "d.pdf"))))).rejects.toThrow(/protected/);
  });

  it("remembers which file an outline entry belongs to", async () => {
    const doc = await PDFDocument.create();
    const target = doc.addPage([300, 400]);
    const root = doc.context.nextRef();
    const item = doc.context.register(doc.context.obj({ Title: PDFString.of("Chapter"), Parent: root, Dest: [target.ref, "Fit"] }));
    doc.context.assign(root, doc.context.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
    doc.catalog.set(PDFName.of("Outlines"), root);
    const bytes = await doc.save();
    const s = await setup();
    const importer = new PdfImporter();
    const first = await importer.importPdfAsNewNotebook(s.store, bytes, "a.pdf");
    await importer.appendPdfToNotebook(s.store, first.handle, first.pages, bytes, "b.pdf");
    const paths = first.handle.metadata.pdfOutline!.map((n) => n.pdfPath);
    expect(paths).toHaveLength(2);
    expect(paths[0]).toBe(first.pages.find((p) => p.pdfBackground)!.pdfBackground!.pdfPath);
    expect(paths[1]).not.toBe(paths[0]);
    // …also after saving and opening the notebook again
    await s.store.saveMetadata(first.handle.dirPath, first.handle.metadata);
    const again = await s.store.loadNotebook(first.handle.dirPath);
    expect(again.handle.metadata.pdfOutline!.map((n) => n.pdfPath)).toEqual(paths);
  });
});

describe("export of things a canvas would ignore or turn", () => {
  it("leaves NaN out of the files", async () => {
    const s = await setup();
    s.loaded.pages[0].strokes.push({
      id: "s",
      points: [{ x: 10, y: 10 }, { x: NaN, y: 20 }, { x: 30, y: 30 }].map((p) => ({ ...p, pressure: 0.5, tiltX: 0, tiltY: 0, time: 0 })),
      style: { brush: "ballpoint", color: "#000000", width: 2, opacity: 1, pressureSensitivity: 0.5, smoothing: 0 },
      bbox: { minX: 10, minY: 10, maxX: 30, maxY: 30 },
      createdAt: 0,
    } as never);
    const out = await exportPdf(s);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    const { inflateSync } = await import("node:zlib");
    const content = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => (o as { contents?: Uint8Array }).contents)
      .filter(Boolean)
      .map((c) => {
        try {
          return inflateSync(c!).toString("latin1");
        } catch {
          return "";
        }
      })
      .join("\n");
    expect(content).not.toContain("NaN");
  });

  it("spreads special ink in the SVG as on screen, sparkles included", async () => {
    const s = await setup();
    const page = s.loaded.pages[0];
    const points = Array.from({ length: 40 }, (_, i) => ({ x: 100 + i * 5, y: 200, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: i * 8 }));
    const style = { brush: "fountain", color: "#123456", width: 5, opacity: 1, pressureSensitivity: 0.6, tiltSensitivity: 0, smoothing: 0.5, taperStart: 0, taperEnd: 0, effect: "nova" };
    const stroke = { id: "s1", points, style, layer: "ink", bbox: { minX: 95, minY: 195, maxX: 300, maxY: 205 }, createdAt: 0, updatedAt: 0 };
    page.strokes = [stroke as never];
    const svg = new SvgExporter().exportPageToSvg(page);
    // The gradient runs over at least 40 units, so a flat line does not get all its colors across its thickness
    expect(svg).toContain('<linearGradient id="ln-eff-nova-s1" gradientUnits="userSpaceOnUse" x1="95" y1="195" x2="300" y2="235">');
    expect(svg.split("url(#ln-eff-nova-s1)").length).toBe(2);
    const ink = svg.slice(svg.indexOf('id="layer-ink"'));
    expect(ink.match(/<path /g)!.length).toBeGreaterThan(3);
    // The pencil draws in the plain color on the page
    page.strokes = [{ ...stroke, style: { ...style, brush: "pencil" } } as never];
    const plain = new SvgExporter().exportPageToSvg(page);
    expect(plain).toContain('fill="#123456"');
    expect(plain).not.toContain("linearGradient");
  });

  it("turns the SVG like the page", async () => {
    const s = await setup();
    const page = s.loaded.pages[0];
    page.width = 300;
    page.height = 400;
    page.rotation = 90;
    const svg = new SvgExporter().exportPageToSvg(page);
    expect(svg).toContain('viewBox="0 0 400 300" width="400" height="300"');
    expect(svg).toContain('<g transform="translate(400 0) rotate(90)">');
  });

  it("writes valid XML when text holds control characters", async () => {
    const s = await setup();
    s.loaded.pages[0].title = "a\u000bb\u0001c";
    expect(new SvgExporter().exportPageToSvg(s.loaded.pages[0])).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  });
});

describe("Markdown export", () => {
  it("shows pictures in the page renders and keeps their embeds whole", async () => {
    const s = await setup();
    await s.fs.writeBinary(`${s.dir}/a.png`, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]));
    s.loaded.pages[0].elements.push({ id: "i", type: "image", x: 0, y: 0, width: 10, height: 10, rotation: 0, zIndex: 0, src: "a.png", opacity: 1 } as never);
    s.meta.title = "Lab #3 [draft]";
    const res = await new MarkdownExporter().exportNotebook(s.fs, "out", s.meta, s.loaded.pages, s.loaded.index, {
      includeSvgPages: true,
      notebookDir: s.dir,
    });
    const embed = /!\[\[([^\]]*)\]\]/.exec(res.markdownContent)![1];
    expect(embed).not.toMatch(/[#^[\]]/);
    expect(await s.fs.readText(`out/${embed}`)).toContain("data:image/png;base64,");
  });
});

describe("typed Markdown", () => {
  const roundTrip = (md: string) => paragraphsToMarkdown(markdownToParagraphs(md));

  it("keeps [[wikilinks]] as links", () => {
    expect(roundTrip("see [[Orbital Mechanics|orbits]] *now*")).toContain("see [[Orbital Mechanics|orbits]]");
  });

  it("does not take an inline triple-backtick span for a code block", () => {
    const text = markdownToParagraphs("```ls -la``` lists files\nsecond line")
      .map((b) => b.runs.map((r) => r.text).join(""))
      .join("\n");
    expect(text).toContain("ls -la lists files");
    expect(text).toContain("second line");
  });
});

describe("two fingers", () => {
  function engine() {
    let undone = 0;
    const gestures = new GestureEngine(
      { panBy: () => {}, zoomByFactor: () => {} } as never,
      { shouldRejectTouchForGestures: () => false } as never,
      { onTwoFingerUndo: () => undone++, onThreeFingerRedo: () => {}, onToggleZenMode: () => {}, onViewportChanged: () => {} } as never,
    );
    const touch = (pointerId: number, x: number) => ({ pointerId, clientX: x, clientY: 0, pointerType: "touch" }) as never;
    return { gestures, touch, undone: () => undone };
  }

  it("does not undo after a pinch made with one finger held still", () => {
    const { gestures, touch, undone } = engine();
    gestures.onTouchDown(touch(1, 0));
    gestures.onTouchDown(touch(2, 100));
    gestures.onTouchMove(touch(2, 180), false);
    gestures.onTouchUp(touch(2, 180));
    gestures.onTouchUp(touch(1, 0));
    expect(undone()).toBe(0);
  });

  it("does not take a cancelled touch for a tap, and still undoes on a real one", () => {
    const { gestures, touch, undone } = engine();
    gestures.onTouchDown(touch(1, 0));
    gestures.onTouchDown(touch(2, 100));
    gestures.onTouchCancel(touch(2, 100));
    gestures.onTouchUp(touch(1, 0));
    expect(undone()).toBe(0);
    gestures.onTouchDown(touch(1, 0));
    gestures.onTouchDown(touch(2, 100));
    gestures.onTouchUp(touch(2, 100));
    gestures.onTouchUp(touch(1, 0));
    expect(undone()).toBe(1);
  });
});
