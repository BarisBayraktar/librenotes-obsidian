/*
 * LibreNotes for Obsidian — PDF Export/Import, SVG, Archive Import, Covers & 12k Stroke Perf Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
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
    expect(svg).toContain('id="ln-eff-galaxy"');
    expect(svg).toContain("url(#ln-eff-galaxy)");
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

  it("renders all Astro, Composition, Band, Horizon, and Custom covers & stickers as valid SVG", () => {
    expect(COVER_CATALOG.filter((c) => c.category === "Astro & Cosmos").length).toBeGreaterThanOrEqual(8);
    for (const item of COVER_CATALOG) {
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
