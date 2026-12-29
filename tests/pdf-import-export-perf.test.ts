/*
 * LibreNotes for Obsidian — PDF Export/Import, SVG, Archive Import, Covers & 12k Stroke Perf Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { gzipSync, zipSync, strToU8 } from "fflate";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { PdfExporter } from "../src/pdf/PdfExporter";
import { PdfImporter } from "../src/pdf/PdfImporter";
import { SvgExporter } from "../src/export/SvgExporter";
import { MarkdownExporter } from "../src/export/MarkdownExporter";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { SpatialIndex } from "../src/canvas/SpatialIndex";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { COVER_CATALOG, generateCoverSvg } from "../src/ui/CoverArt";
import { BUILTIN_STICKERS } from "../src/tools/StickerLibrary";
import { DEFAULT_PEN_PRESETS } from "../src/types/settings";
import type { Stroke } from "../src/types/ink";

describe("PDF Export & Import, SVG Export, Markdown Export & Multi-Format Archive Import", () => {
  it("exports a real multi-page vector PDF with searchable OCR layer and imports it back cleanly", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({
      title: "Quantum Mechanics",
      initialPageCount: 2,
    });

    const engine = new StrokeEngine();
    const galaxyStyle = DEFAULT_PEN_PRESETS.find((p) => p.style.effect === "galaxy")!.style;
    engine.beginStroke(40, 60, 0.7, 0, 0, galaxyStyle, "pen", { timestamp: 1 });
    engine.appendPoint(180, 120, 0.8, 0, 0, { timestamp: 20 });
    loaded.pages[0].strokes.push(engine.endStroke(0)!);
    loaded.pages[0].elements.push({
      id: "lnk_1",
      type: "wikilink",
      target: "Wavefunction <script>alert(1)</script>",
      color: "#7c3aed",
      x: 50,
      y: 200,
      width: 180,
      height: 30,
      rotation: 0,
      zIndex: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    await store.savePage(loaded.handle, loaded.pages[0], loaded.pages, loaded.index);

    // 1. Vector PDF Export
    const exporter = new PdfExporter();
    const pdfBytes = await exporter.exportNotebookToPdf(
      fs,
      loaded.handle.dirPath,
      loaded.handle.metadata,
      loaded.pages,
      loaded.index,
      { includeTemplates: true, includeSearchableTextLayer: true },
    );
    expect(pdfBytes.byteLength).toBeGreaterThan(800);

    // Validate generated binary PDF with pdf-lib
    const parsedPdf = await PDFDocument.load(pdfBytes);
    expect(parsedPdf.getPageCount()).toBe(2);

    // 2. Import that PDF back into a brand-new LibreNotes notebook
    const importer = new PdfImporter();
    const imported = await importer.importPdfAsNewNotebook(store, pdfBytes, "Quantum.pdf");
    expect(imported.pages).toHaveLength(2);
    expect(imported.pages[0].pdfBackground?.pdfPageNumber).toBe(1);
    expect(imported.pages[1].pdfBackground?.pdfPageNumber).toBe(2);

    // 3. SVG Export: verifies galaxy linearGradient AND safe XML escaping of <script>
    const svg = new SvgExporter().exportPageToSvg(loaded.pages[0]);
    const gradient = /<linearGradient id="(ln-eff-galaxy-[\w-]+)"/.exec(svg)?.[1];
    expect(gradient).toBeTruthy();
    expect(svg).toContain(`url(#${gradient})`);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");

    // 4. Markdown + SVG Export
    const mdRes = await new MarkdownExporter().exportNotebook(
      fs,
      "Notebooks/Exports",
      loaded.handle.metadata,
      loaded.pages,
      loaded.index,
      { includeSvgPages: true },
    );
    expect(mdRes.svgPaths).toHaveLength(2);
    expect(await fs.exists(mdRes.markdownPath)).toBe(true);

    // 5. Lossless .librenote ZIP round-trip
    const archiver = new ArchiveImporter();
    const archiveBytes = await archiver.exportLibreNoteArchive(fs, loaded.handle.dirPath);
    const report = await archiver.importFile(store, fs, "Quantum.librenote", archiveBytes);
    expect(report.detectedFormat).toBe("librenote-archive");
    expect(report.importedPages).toBe(2);
    expect(report.notebook.pages[0].strokes).toHaveLength(1);
    expect(report.notebook.pages[0].strokes[0].style.effect).toBe("galaxy");

    // 6. Simulated Notability (.note) ZIP archive with embedded PDF + lecture audio
    const notabilityZip = zipSync({
      "lecture.pdf": pdfBytes,
      "audio/recording-1.m4a": strToU8("FAKE_AUDIO_BYTES"),
    });
    const noteReport = await archiver.importFile(store, fs, "Lecture.note", notabilityZip);
    expect(noteReport.detectedFormat).toBe("notability-archive");
    expect(noteReport.importedPages).toBe(2);
    expect(noteReport.importedAudioCount).toBe(1);

    // 7. Rejects malformed/corrupt ZIP cleanly
    await expect(
      archiver.importFile(store, fs, "corrupt.noteshelf", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 1, 2])),
    ).rejects.toThrow(/Invalid or corrupted ZIP/i);
  });

  it("imports Xournal++ .xopp vector strokes as editable LibreNotes ink", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const xopp = `<?xml version="1.0"?><xournal creator="Xournal++" fileversion="4"><title>Imported</title><page width="595.28" height="841.89"><layer><stroke tool="pen" color="#334455" width="2.5">10 20 30 40 50 60</stroke></layer></page><page width="595.28" height="841.89"><layer><stroke tool="pen" color="#aa0000" width="1.5">5 6 7 8</stroke></layer></page></xournal>`;
    const report = await new ArchiveImporter().importFile(store, fs, "Lecture.xopp", gzipSync(strToU8(xopp)));
    expect(report.detectedFormat).toBe("xournalpp");
    expect(report.preservation).toBe("editable-ink");
    expect(report.importedPages).toBe(2);
    expect(report.importedEditableStrokeCount).toBe(2);
    expect(report.notebook.pages[0].strokes[0].style.color).toBe("#334455");
  });

  it("maps Xournal++ colors, page sizes, backgrounds and highlighters faithfully", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const xopp = `<?xml version="1.0"?><xournal creator="Xournal++" fileversion="4">
      <page width="612.00" height="792.00"><background type="solid" color="#ffffffff" style="graph"/><layer>
        <stroke tool="pen" color="#3333ccff" width="1.41 1.2 1.3">10 10 20 20 30 30</stroke>
        <stroke tool="highlighter" color="#ffff00ff" width="8.5">40 40 90 40</stroke>
        <stroke tool="pen" color="red" width="2">5 5 6 6</stroke>
        <stroke tool="pen" color="#00000080" width="2">1 1 2 2</stroke>
        <text font="Sans" size="12" x="10" y="10" color="#000000ff">Hello</text>
      </layer></page>
      <page width="842" height="595"><background type="solid" color="#fff8e1ff" style="lined"/><layer/></page>
    </xournal>`;
    const report = await new ArchiveImporter().importFile(store, fs, "Letter.xopp", gzipSync(strToU8(xopp)));
    const [p1, p2] = report.notebook.pages;
    expect(report.importedPages).toBe(2);
    expect([p1.width, p1.height]).toEqual([612, 792]);
    expect(p1.template.kind).toBe("grid-5mm");
    expect([p2.width, p2.height, p2.orientation]).toEqual([842, 595, "landscape"]);
    expect(p2.template.kind).toBe("ruled-college");
    expect(p2.template.customPaperColor).toBe("#fff8e1");
    const [pen, hl, named, translucent] = p1.strokes;
    expect(pen.style.color).toBe("#3333cc");
    expect(pen.style.width).toBeCloseTo(1.41);
    expect(hl.style.brush).toBe("highlighter-round");
    expect(hl.layer).toBe("under-ink");
    expect(hl.style.opacity).toBeLessThanOrEqual(0.5);
    expect(named.style.color).toBe("#ff0000");
    expect(translucent.style.opacity).toBeCloseTo(128 / 255, 2);
    // Text is not converted, so the import is honestly reported as partial
    expect(report.preservation).toBe("partial");
    expect(report.notes.join(" ")).toMatch(/1 text\/LaTeX object/);
    // Colors survive a save + reload through the notebook format
    const reloaded = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(reloaded.pages[0].strokes[0].style.color).toBe("#3333cc");
  });

  it("rejects .xopp gzip bombs before inflating them", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const gz = gzipSync(strToU8(`<xournal><page width="10" height="10"></page></xournal>`));
    // Forge the gzip footer to declare a 4 GB payload
    new DataView(gz.buffer, gz.byteOffset, gz.byteLength).setUint32(gz.length - 4, 0xffffffff, true);
    await expect(
      new ArchiveImporter().importFile(store, fs, "Bomb.xopp", gz),
    ).rejects.toThrow(/too large to import safely/i);
  });

  it("refuses opaque binary packages instead of importing them as Markdown", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const binary = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0x00, 0x10]);
    const importer = new ArchiveImporter();
    await expect(importer.importFile(store, fs, "Section.one", binary)).rejects.toThrow(/Not a OneNote section/);
    await expect(importer.importFile(store, fs, "Memo.sdocx", binary)).rejects.toThrow(/Samsung Notes/);
    await expect(importer.importFile(store, fs, "mystery.bin", binary)).rejects.toThrow(/not a format LibreNotes can import/);
    const ok = await importer.importFile(store, fs, "Notes.md", strToU8("# Hello"));
    expect(ok.detectedFormat).toBe("markdown");
  });

  it("keeps nested .librenote pages with the same basename instead of overwriting one", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const src = await store.createNotebook({ title: "Dup Source", initialPageCount: 2 });
    const archiver = new ArchiveImporter();
    const pageJson = (p: (typeof src.pages)[number]) => strToU8(JSON.stringify(p));
    const zip = zipSync({
      "notebook.json": strToU8(JSON.stringify(src.handle.metadata)),
      "pages/a/page.ink": pageJson(src.pages[0]),
      "pages/b/page.ink": pageJson(src.pages[1]),
    });
    const report = await archiver.importFile(store, fs, "Dup.librenote", zip);
    expect(report.importedPages).toBe(2);
    const fileNames = Object.values(report.notebook.handle.metadata.pageFiles);
    expect(new Set(fileNames).size).toBe(2);
    for (const name of fileNames) {
      expect(await fs.exists(`${report.notebook.handle.dirPath}/pages/${name}`)).toBe(true);
    }
  });

  it("rejects archives whose declared uncompressed size exceeds the safety limit (zip bomb guard)", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    // Stored (level 0) entry: fflate's own 1032:1 deflate-ratio check doesn't apply, so only our cap guards it.
    const zip = zipSync({ "lecture.pdf": strToU8("tiny") }, { level: 0 });
    // Patch the central-directory "uncompressed size" field to claim ~2 GB.
    for (let i = 0; i < zip.length - 4; i++) {
      if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x01 && zip[i + 3] === 0x02) {
        new DataView(zip.buffer, zip.byteOffset).setUint32(i + 24, 0x7fffffff, true);
        break;
      }
    }
    await expect(new ArchiveImporter().importFile(store, fs, "Bomb.noteshelf", zip)).rejects.toThrow(
      /too large to import safely/i,
    );
  });

  it("renders all Astro, Programming, Math, Physics, Chemistry, Biology, and Custom covers & stickers as valid SVG", () => {
    const astroCovers = COVER_CATALOG.filter((c) => c.category === "Astro & Cosmos");
    expect(astroCovers.length).toBeGreaterThanOrEqual(15);
    expect(astroCovers.some((c) => c.style === "astro-milkyway-core")).toBe(true);
    expect(astroCovers.some((c) => c.style === "astro-hubble-udf")).toBe(true);
    expect(astroCovers.some((c) => c.style === "astro-mystic-nebula")).toBe(true);
    expect(astroCovers.some((c) => c.style === "astro-chalkboard")).toBe(true);
    expect(astroCovers.some((c) => c.style === "astro-agn")).toBe(true);
    expect(COVER_CATALOG.filter((c) => c.category === "Programming").length).toBeGreaterThanOrEqual(7);
    expect(COVER_CATALOG.filter((c) => c.category === "Math").length).toBeGreaterThanOrEqual(5);
    expect(COVER_CATALOG.filter((c) => c.category === "Physics").length).toBeGreaterThanOrEqual(7);
    expect(COVER_CATALOG.filter((c) => c.category === "Chemistry").length).toBeGreaterThanOrEqual(5);
    expect(COVER_CATALOG.filter((c) => c.category === "Biology").length).toBeGreaterThanOrEqual(5);
    const seenUids = new Set<string>();
    for (const item of COVER_CATALOG) {
      const uid = `cv_${item.style.replace(/[^a-z0-9]/gi, "")}`;
      expect(seenUids.has(uid)).toBe(false);
      seenUids.add(uid);
      const svg = generateCoverSvg({ style: item.style, accentColor: item.accent }, "Test");
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
    }
    expect(BUILTIN_STICKERS.some((s) => s.category === "Torn Papers")).toBe(true);
    expect(BUILTIN_STICKERS.some((s) => s.id === "stem-blackhole")).toBe(true);
  });
});

describe("Performance Benchmark — 12,000 Vector Strokes Spatial Culling", () => {
  it("indexes 12,000 strokes and culls viewport queries rapidly", () => {
    const index = new SpatialIndex<Stroke>(128);
    const strokes: Stroke[] = [];
    for (let i = 0; i < 12000; i++) {
      const x = (i % 120) * 40;
      const y = Math.floor(i / 120) * 40;
      strokes.push({
        id: `s_${i}`,
        points: [
          { x, y, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: i },
          { x: x + 20, y: y + 10, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: i + 1 },
        ],
        style: DEFAULT_PEN_PRESETS[0].style,
        bbox: { minX: x, minY: y, maxX: x + 20, maxY: y + 10 },
        createdAt: i,
        layer: "ink",
      });
    }

    const t0 = performance.now();
    index.rebuild(strokes);
    const tBuild = performance.now() - t0;

    const q0 = performance.now();
    const visible = index.query({ minX: 400, minY: 400, maxX: 900, maxY: 900 });
    const tQuery = performance.now() - q0;

    expect(index.size).toBe(12000);
    expect(visible.length).toBeGreaterThan(100);
    expect(visible.length).toBeLessThan(350);
    expect(tBuild).toBeLessThan(1500);
    expect(tQuery).toBeLessThan(25);
  });
});
