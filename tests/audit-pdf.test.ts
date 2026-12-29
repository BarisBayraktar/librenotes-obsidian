/*
 * LibreNotes for Obsidian — PDF/SVG export fidelity, turned and cropped PDF pages, calculator signs
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { decodePDFRawStream, degrees, PDFArray, PDFDocument, PDFName, PDFRawStream, rgb } from "pdf-lib";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore, type LoadedNotebook } from "../src/notebook/NotebookStore";
import { PdfExporter } from "../src/pdf/PdfExporter";
import { PdfImporter } from "../src/pdf/PdfImporter";
import { buildPdfWords, pdfRangeRects, pdfRangeText } from "../src/pdf/PdfTextLayer";
import { SvgExporter } from "../src/export/SvgExporter";
import { TileRenderer } from "../src/canvas/TileRenderer";
import { Viewport } from "../src/canvas/Viewport";
import type { PageRenderer, RenderOverlayState } from "../src/canvas/PageRenderer";
import { shapeInkStrokes } from "../src/tools/ShapeGeometry";
import { evaluateExpression } from "../src/tools/ScientificCalculator";
import type { ImageElement, PageElement, ShapeElement, StickerElement, TextElement } from "../src/types/elements";

const base = { rotation: 0, zIndex: 0, createdAt: 1, updatedAt: 1 };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function textBox(content: string, over: Partial<TextElement> = {}): TextElement {
  return {
    ...base, id: "t", type: "text", content, fontFamily: "sans-serif", fontSize: 16, color: "#112233",
    backgroundColor: "transparent", align: "left", x: 50, y: 100, width: 200, height: 40, ...over,
  };
}

function shape(over: Partial<ShapeElement> = {}): ShapeElement {
  return {
    ...base, id: "s", type: "shape", shapeKind: "rounded-rect", strokeColor: "#000000", strokeWidth: 2,
    fillColor: "transparent", opacity: 1, x: 50, y: 60, width: 100, height: 80, ...over,
  };
}

async function notebook(): Promise<{ fs: InMemoryFileSystemAdapter; nb: LoadedNotebook }> {
  const fs = new InMemoryFileSystemAdapter();
  const nb = await new NotebookStore(fs, "N").createNotebook({ title: "T", template: { kind: "blank", paperTint: "white" } });
  return { fs, nb };
}

async function exportPdf(fs: InMemoryFileSystemAdapter, nb: LoadedNotebook): Promise<PDFDocument> {
  return PDFDocument.load(await new PdfExporter().exportNotebookToPdf(fs, nb.handle.dirPath, nb.handle.metadata, nb.pages, nb.index));
}

/** The drawing commands of a page. */
function commands(doc: PDFDocument, index = 0): string {
  const contents = doc.getPage(index).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  return streams
    .filter((s): s is PDFRawStream => s instanceof PDFRawStream)
    .map((s) => new TextDecoder("latin1").decode(decodePDFRawStream(s).decode()))
    .join("\n");
}

const hex = (text: string) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();

async function exportWith(...elements: PageElement[]): Promise<{ doc: PDFDocument; ops: string }> {
  const { fs, nb } = await notebook();
  nb.pages[0].elements.push(...elements);
  const doc = await exportPdf(fs, nb);
  return { doc, ops: commands(doc) };
}

/** Just enough of a browser: pictures load, and every canvas comes out as a 1×1 PNG. */
function stubCanvas(): string[] {
  const written: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => {
      if (k in t) return t[k];
      if (k === "measureText") return (s: string) => ({ width: s.length * 8 });
      if (k === "fillText") return (s: string) => written.push(s);
      return () => {};
    },
  });
  vi.stubGlobal("document", {});
  vi.stubGlobal("createEl", () => ({ width: 0, height: 0, getContext: () => ctx, toDataURL: () => `data:image/png;base64,${PNG}` }));
  vi.stubGlobal("Image", class {
    naturalWidth = 20;
    naturalHeight = 10;
    onload = () => {};
    set src(_: string) {
      queueMicrotask(() => this.onload());
    }
  });
  return written;
}

afterEach(() => vi.unstubAllGlobals());

describe("turned and cropped PDF pages", () => {
  async function roundTrip(rotation: number, crop: boolean) {
    const src = await PDFDocument.create();
    const p = src.addPage([400, 600]);
    if (crop) p.setCropBox(50, 100, 300, 400);
    p.setRotation(degrees(rotation));
    p.drawRectangle({ x: 100, y: 200, width: 40, height: 20, color: rgb(0, 0, 0) });
    const link = src.context.obj({
      Type: "Annot", Subtype: "Link", Rect: [100, 200, 140, 220], A: { S: "URI", URI: "(x)" },
    });
    link.set(PDFName.of("A"), src.context.obj({ S: PDFName.of("Named"), N: PDFName.of("NextPage") }));
    p.node.set(PDFName.of("Annots"), src.context.obj([src.context.register(link)]));
    const fs = new InMemoryFileSystemAdapter();
    const nb = await new PdfImporter().importPdfAsNewNotebook(new NotebookStore(fs, "N"), await src.save(), "a.pdf");
    return { fs, nb };
  }

  for (const crop of [false, true]) {
    for (const rotation of [0, 90, 180, 270]) {
      it(`keeps shape and places marks at /Rotate ${rotation}${crop ? " with a crop box" : ""}`, async () => {
        const { fs, nb } = await roundTrip(rotation, crop);
        const [w, h] = crop ? [300, 400] : [400, 600];
        const page = nb.pages[0];
        expect([page.width, page.height]).toEqual(rotation % 180 ? [h, w] : [w, h]);
        const { bbox } = page.pdfLinks![0];
        page.elements.push({
          ...base, id: "m", type: "pdf-annotation", annotationKind: "highlight", color: "#ff0000", opacity: 1,
          x: bbox.minX, y: bbox.minY, width: 1, height: 1, rects: [{ ...bbox }],
        });
        const doc = await exportPdf(fs, nb);
        // The link marks the printed rectangle, so it has to come back exactly there
        const annots = doc.getPage(0).node.Annots()!;
        const rect = doc.context.lookup(annots.get(0));
        expect(String((rect as unknown as { get: (n: PDFName) => unknown }).get(PDFName.of("Rect")))).toBe("[ 100 200 140 220 ]");
        // …and so does the highlight, once its page matrix is applied
        const ops = commands(doc);
        const cms = [...ops.matchAll(/^([-\d. ]+) cm$/gm)].map((m) => m[1].split(" ").map(Number));
        const view = cms.find((m) => rotation !== 0 ? m[0] !== 1 : m[4] === (crop ? 50 : 0) && m[5] === (crop ? 100 : 0))!;
        const at = (x: number, y: number) => [view[0] * x + view[2] * y + view[4], view[1] * x + view[3] * y + view[5]];
        const a = at(bbox.minX, page.height - bbox.minY);
        const b = at(bbox.maxX, page.height - bbox.maxY);
        expect([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]).toEqual([100, 200, 140, 220]);
      });
    }
  }

  it("adds the notebook's own page rotation to the PDF's", async () => {
    const { fs, nb } = await roundTrip(90, false);
    nb.pages[0].rotation = 90;
    expect((await exportPdf(fs, nb)).getPage(0).getRotation().angle).toBe(180);
  });

  it("puts marks in the right place on turned pages imported by older versions", async () => {
    const { fs, nb } = await roundTrip(90, false);
    Object.assign(nb.pages[0], { width: 400, height: 600 }); // squashed: shown 600×400 inside 400×600
    const ops = commands(await exportPdf(fs, nb));
    expect(ops).toMatch(/^0 1\.5 -0\.666\d* 0 400 0 cm$/m);
  });
});

describe("text in exported PDFs", () => {
  it("wraps like the canvas and keeps formatting", async () => {
    const { ops, doc } = await exportWith(textBox("one two three four five six seven eight nine ten"));
    const lines = [...ops.matchAll(/<([0-9A-F]+)> Tj/g)].map((m) => m[1]);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].startsWith(hex("one two"))).toBe(true);
    expect(doc.getPageCount()).toBe(1);
    const bold = await exportWith(textBox("", { paragraphs: [{ runs: [{ text: "plain " }, { text: "strong", bold: true }], list: "bullet", indent: 1 }] }));
    expect(bold.ops).toContain(hex("strong"));
    expect(bold.ops).not.toContain(`<${hex("?")}>`);
    expect(bold.ops).toMatch(/\/Helvetica-Bold\S* 16 Tf/);
  });

  it("keeps every character the built-in fonts can write", async () => {
    const latin = Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xa0 + i)).join("");
    const { ops } = await exportWith(textBox(`“Quoted” – it’s 5 € … ${latin}`, { width: 5000 }));
    const bytes = [...ops.matchAll(/<([0-9A-F]+)> Tj/g)].flatMap((m) => m[1].match(/../g) ?? []);
    expect(bytes).toHaveLength(22 + 96);
    expect(bytes).not.toContain("3F"); // no question marks
  });

  it("draws other scripts as a picture, and still exports without a canvas", async () => {
    expect((await exportWith(textBox("ışık"))).ops).toContain(hex("?"));
    const written = stubCanvas();
    const { ops } = await exportWith(
      textBox("Işık ağacı"),
      { ...base, id: "n", type: "sticky-note", content: "şeker", color: "#fef08a", collapsed: false, x: 1, y: 1, width: 90, height: 90 },
      { ...base, id: "w", type: "wikilink", target: "Güneş", color: "#7c3aed", x: 1, y: 200, width: 90, height: 30 },
    );
    expect(ops.match(/ Do$/gm)).toHaveLength(3);
    expect(ops).not.toContain(" Tj");
    expect(written).toEqual(expect.arrayContaining(["Işık", "ağacı", "şeker", "[[Güneş]]"]));
  });

  it("leaves Latin text as real text when a canvas is there", async () => {
    stubCanvas();
    const { ops } = await exportWith(textBox("Plain text"));
    expect(ops).toContain(hex("Plain text"));
    expect(ops).not.toMatch(/ Do$/m);
  });
});

describe("pictures in exported PDFs", () => {
  it("includes stickers and SVG, WebP and mislabelled pictures", async () => {
    stubCanvas();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const { fs, nb } = await notebook();
    const png = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0));
    const files: Record<string, Uint8Array> = {
      "a.svg": new TextEncoder().encode("<svg/>"), "b.webp": new Uint8Array([82, 73, 70, 70]), "c.jpg": png,
    };
    const box = { ...base, x: 0, y: 0, width: 50, height: 50 };
    for (const [name, data] of Object.entries(files)) {
      await fs.writeBinary(`${nb.handle.dirPath}/attachments/${name}`, data);
      nb.pages[0].elements.push({ ...box, id: name, type: "image", src: `attachments/${name}`, opacity: 1 } as ImageElement);
    }
    nb.pages[0].elements.push({ ...box, id: "st", type: "sticker", stickerId: "x", svgData: "<svg/>" } as StickerElement);
    expect(commands(await exportPdf(fs, nb)).match(/ Do$/gm)).toHaveLength(4);
  });

  it("skips them quietly without a canvas", async () => {
    const sticker: StickerElement = { ...base, id: "st", type: "sticker", stickerId: "x", svgData: "<svg/>", x: 0, y: 0, width: 5, height: 5 };
    expect((await exportWith(sticker)).ops).not.toMatch(/ Do$/m);
  });
});

describe("rounded rectangles", () => {
  it("have round corners as effect ink and in PDF", async () => {
    const [ink] = shapeInkStrokes(shape({ effect: "galaxy" }));
    expect(ink.points.some((p) => Math.hypot(p.x - 50, p.y - 60) < 5)).toBe(false);
    expect(Math.min(...ink.points.map((p) => p.x))).toBeCloseTo(50, 5);
    expect(Math.max(...ink.points.map((p) => p.y))).toBeCloseTo(140, 5);
    expect((await exportWith(shape())).ops).toMatch(/ c$/m);
  });
});

describe("right-to-left PDF text", () => {
  it("stays one line", () => {
    const run = (str: string, x: number) => ({ str, dir: "rtl", transform: [10, 0, 0, 10, x, 600], width: str.length * 6 });
    const items = [run("שלום", 300), { str: " ", dir: "rtl", transform: [10, 0, 0, 10, 294, 600], width: 6 }, run("עולם טוב", 246)];
    const words = buildPdfWords({ items }, { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }, 600, 800);
    const range = { from: 0, to: words.length - 1 };
    expect(pdfRangeRects(words, range)).toHaveLength(1);
    expect(pdfRangeText(words, range)).toBe("שלום עולם טוב");
  });
});

describe("SVG export of damaged or hostile page files", () => {
  it("only writes numbers where numbers belong", async () => {
    const evil = '1"/><script>alert(1)</script>';
    const { nb } = await notebook();
    nb.pages[0].elements.push(
      { ...base, id: "a", type: "pdf-annotation", annotationKind: "highlight", color: "#ff0000", opacity: evil, rects: [{ minX: evil, minY: 1, maxX: 9, maxY: 9 }, null], x: 0, y: 0, width: 1, height: 1 } as unknown as PageElement,
      { ...base, id: "b", type: "pdf-annotation", annotationKind: "highlight", color: "#ff0000", opacity: 1, x: 0, y: 0, width: 1, height: 1 } as unknown as PageElement,
      shape({ id: 'x") y', effect: "galaxy", strokeWidth: evil as unknown as number }),
      shape({ id: 'x") y', effect: "galaxy" }),
    );
    const svg = new SvgExporter().exportPageToSvg(nb.pages[0]);
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("NaN");
    expect([...svg.matchAll(/id="(ln-shape-[^"]*)"/g)].map((m) => m[1])).toEqual(["ln-shape-n1", "ln-shape-n2"]);
    expect(svg).toContain('stroke="url(#ln-shape-n2)"');
  });
});

describe("cached page layer", () => {
  it("hides unrevealed strokes and the element being edited, and redraws when they change", () => {
    stubCanvas();
    const seen: RenderOverlayState[] = [];
    const tiles = new TileRenderer({ renderPage: (_c: unknown, _p: unknown, _b: unknown, o: RenderOverlayState) => seen.push(o), invalidateIndex() {} } as unknown as PageRenderer);
    const target = (globalThis as unknown as { createEl: () => HTMLCanvasElement }).createEl().getContext("2d")!;
    const viewport = new Viewport();
    const page = { id: "p" } as never;
    const draw = (o: RenderOverlayState) => tiles.renderFrame(target, 100, 100, 1, page, viewport, o);
    const hidden = new Set(["a", "b"]);
    draw({ hiddenStrokeIds: hidden });
    draw({ hiddenStrokeIds: hidden });
    expect(seen).toHaveLength(1);
    expect(seen[0].hiddenStrokeIds).toBe(hidden);
    hidden.delete("a");
    draw({ hiddenStrokeIds: hidden });
    draw({ skipElementId: "t" });
    draw({});
    expect(seen.map((o) => o.skipElementId)).toEqual([null, null, "t", null]);
  });
});

describe("calculator signs", () => {
  it("applies powers before a leading minus", () => {
    const calc = (e: string) => evaluateExpression(e, { angleUnit: "DEG", ans: -3, x: -2 });
    expect(calc("-2^2")).toBe(-4);
    expect(calc("(-2)^2")).toBe(4);
    expect(calc("2^-1")).toBe(0.5);
    expect(calc("2^3^2")).toBe(512);
    expect(calc("3*-2^2")).toBe(-12);
    expect(calc("ans^2+x^2")).toBe(13);
    expect(calc("sin 30^2")).toBeCloseTo(0.25, 10);
  });
});
