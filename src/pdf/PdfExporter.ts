/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { HandwritingIndex, NotebookMetadata, PageData } from "../types/notebook";
import type { Stroke } from "../types/ink";
import { resolvePaperPalette } from "../templates/TemplateRenderer";
import { joinVaultPath, sanitizeLinkUri } from "../utils/sanitize";

export interface PdfExportOptions {
  /** Include background paper templates */
  includeTemplates?: boolean;
  /** Embed invisible searchable text layer from recognized handwriting */
  includeSearchableTextLayer?: boolean;
  /** Export only specific 1-based page numbers */
  pageNumbers?: number[];
}

/**
 * True Multi-Page Vector PDF Exporter using pure-JS `pdf-lib` (works offline on Desktop & Mobile!).
 *
 * - Preserves original imported PDF background pages losslessly (copying PDF pages directly!)
 * - Renders vector paper tints & templates
 * - Renders vector ink strokes, highlighters, shapes, sticky notes, text boxes, and wikilinks
 * - Optionally embeds an invisible searchable text layer from recognized handwriting!
 */
export class PdfExporter {
  async exportNotebookToPdf(
    fs: FileSystemAdapter,
    notebookDir: string,
    meta: NotebookMetadata,
    pages: readonly PageData[],
    index?: HandwritingIndex,
    options?: PdfExportOptions,
  ): Promise<Uint8Array> {
    const outDoc = await PDFDocument.create();
    outDoc.setTitle(meta.title);
    outDoc.setAuthor("LibreNotes for Obsidian");
    outDoc.setCreator("LibreNotes for Obsidian (GPL-3.0-or-later)");
    outDoc.setCreationDate(new Date(meta.createdAt));
    outDoc.setModificationDate(new Date(meta.updatedAt));

    const font = await outDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await outDoc.embedFont(StandardFonts.HelveticaBold);

    // Cache loaded source PDFs for annotated PDF pages
    const sourcePdfCache = new Map<string, PDFDocument>();

    const selectedPages = options?.pageNumbers
      ? pages.filter((p) => options.pageNumbers!.includes(p.pageNumber))
      : pages;

    const exportedPages: { page: PageData; pdfPage: PDFPage }[] = [];

    for (const page of selectedPages) {
      let pdfPage: PDFPage;

      // 1. Copy original PDF page if present, else create blank page with exact dimensions
      if (page.pdfBackground) {
        const fullPdfPath = joinVaultPath(notebookDir, page.pdfBackground.pdfPath);
        let srcDoc = sourcePdfCache.get(fullPdfPath);
        if (!srcDoc && (await fs.exists(fullPdfPath))) {
          try {
            const bytes = await fs.readBinary(fullPdfPath);
            srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
            sourcePdfCache.set(fullPdfPath, srcDoc);
          } catch {
            // Fall back to blank page if source PDF missing/corrupt
          }
        }
        const idx0 = page.pdfBackground.pdfPageNumber - 1;
        if (srcDoc && idx0 >= 0 && idx0 < srcDoc.getPageCount()) {
          const [copied] = await outDoc.copyPages(srcDoc, [idx0]);
          pdfPage = outDoc.addPage(copied);
        } else {
          pdfPage = outDoc.addPage([page.width, page.height]);
        }
      } else {
        pdfPage = outDoc.addPage([page.width, page.height]);
        if (options?.includeTemplates !== false) {
          this.drawTemplateBackground(pdfPage, page);
        }
      }

      if (page.rotation) {
        pdfPage.setRotation(degrees(page.rotation));
      }

      exportedPages.push({ page, pdfPage });

      const h = pdfPage.getHeight();
      const flipY = (y: number) => h - y;

      // 2. Under-ink highlighters first
      for (const stroke of page.strokes) {
        if (stroke.layer === "under-ink") {
          this.drawStrokeVector(pdfPage, stroke, flipY);
        }
      }

      // 3. Page elements (shapes, text, sticky notes, wikilinks, PDF annotations)
      for (const el of page.elements) {
        if (el.type === "shape") {
          const col = hexToPdfRgb(el.strokeColor);
          const hasFill = el.fillColor && el.fillColor !== "transparent";
          const fillCol = hasFill ? hexToPdfRgb(el.fillColor) : undefined;
          if (el.shapeKind === "rectangle" || el.shapeKind === "rounded-rect") {
            pdfPage.drawRectangle({
              x: el.x,
              y: flipY(el.y + el.height),
              width: el.width,
              height: el.height,
              borderColor: col,
              borderWidth: el.strokeWidth,
              color: fillCol,
              opacity: el.opacity,
            });
          } else if (el.shapeKind === "circle" || el.shapeKind === "ellipse") {
            pdfPage.drawEllipse({
              x: el.x + el.width * 0.5,
              y: flipY(el.y + el.height * 0.5),
              xScale: el.width * 0.5,
              yScale: el.height * 0.5,
              borderColor: col,
              borderWidth: el.strokeWidth,
              color: fillCol,
              opacity: el.opacity,
            });
          } else if (el.vertices && el.vertices.length >= 2) {
            for (let i = 1; i < el.vertices.length; i++) {
              const a = el.vertices[i - 1];
              const b = el.vertices[i];
              pdfPage.drawLine({
                start: { x: el.x + a.x, y: flipY(el.y + a.y) },
                end: { x: el.x + b.x, y: flipY(el.y + b.y) },
                thickness: el.strokeWidth,
                color: col,
                opacity: el.opacity,
              });
            }
          }
        } else if (el.type === "text") {
          const col = hexToPdfRgb(el.color);
          const lines = (el.latex ? el.latex : el.content).split("\n");
          const usedFont = el.bold ? boldFont : font;
          for (let i = 0; i < lines.length; i++) {
            const safeLine = toWinAnsiSafe(lines[i]);
            if (!safeLine) continue;
            pdfPage.drawText(safeLine, {
              x: el.x + 4,
              y: flipY(el.y + el.fontSize + i * el.fontSize * 1.35),
              size: el.fontSize,
              font: usedFont,
              color: col,
            });
          }
        } else if (el.type === "sticky-note") {
          pdfPage.drawRectangle({
            x: el.x,
            y: flipY(el.y + el.height),
            width: el.width,
            height: el.height,
            color: hexToPdfRgb(el.color || "#fef08a"),
            opacity: 0.95,
          });
          const lines = el.content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            const safe = toWinAnsiSafe(lines[i]);
            if (!safe) continue;
            pdfPage.drawText(safe, {
              x: el.x + 8,
              y: flipY(el.y + 30 + i * 14),
              size: 10.5,
              font,
              color: rgb(0.12, 0.16, 0.23),
            });
          }
        } else if (el.type === "wikilink") {
          const col = hexToPdfRgb(el.color || "#7c3aed");
          pdfPage.drawRectangle({
            x: el.x,
            y: flipY(el.y + el.height),
            width: el.width,
            height: el.height,
            borderColor: col,
            borderWidth: 1,
            color: col,
            opacity: 0.12,
          });
          pdfPage.drawText(toWinAnsiSafe(`[[${el.alias || el.target}]]`), {
            x: el.x + 8,
            y: flipY(el.y + el.height * 0.65),
            size: 11,
            font: boldFont,
            color: col,
          });
        } else if (el.type === "pdf-annotation") {
          const col = hexToPdfRgb(el.color);
          for (const r of el.rects) {
            if (el.annotationKind === "highlight") {
              pdfPage.drawRectangle({
                x: r.minX,
                y: flipY(r.maxY),
                width: r.maxX - r.minX,
                height: r.maxY - r.minY,
                color: col,
                opacity: el.opacity,
              });
            } else {
              const yLine = el.annotationKind === "underline" ? r.maxY : (r.minY + r.maxY) * 0.5;
              pdfPage.drawLine({
                start: { x: r.minX, y: flipY(yLine) },
                end: { x: r.maxX, y: flipY(yLine) },
                thickness: 1.5,
                color: col,
                opacity: el.opacity,
              });
            }
          }
        }
      }

      // 4. Ink strokes on top
      for (const stroke of page.strokes) {
        if (stroke.layer !== "under-ink") {
          this.drawStrokeVector(pdfPage, stroke, flipY);
        }
      }

      // 5. Optional invisible searchable OCR text layer (so exported PDFs are Ctrl+F searchable!)
      if (options?.includeSearchableTextLayer !== false && index?.pages[page.id]) {
        for (const region of index.pages[page.id]) {
          const safe = toWinAnsiSafe(region.latex ? `${region.text} ${region.latex}` : region.text);
          if (!safe) continue;
          const size = Math.max(8, Math.min(28, (region.bbox.maxY - region.bbox.minY) * 0.7));
          pdfPage.drawText(safe, {
            x: region.bbox.minX,
            y: flipY(region.bbox.maxY),
            size,
            font,
            color: rgb(0, 0, 0),
            opacity: 0.001, // invisible but selectable/searchable in PDF viewers
          });
        }
      }
    }

    // 6. Re-emit interactive PDF /Link annotations (tabs, GoTo, Named, URI) mapped to the exact exported page refs!
    this.emitPreservedPdfLinks(outDoc, exportedPages);

    return outDoc.save();
  }

  private emitPreservedPdfLinks(
    outDoc: PDFDocument,
    exportedPages: readonly { page: PageData; pdfPage: PDFPage }[],
  ): void {
    const byPdfKey = new Map<string, PDFRef>();
    const byPdfPageNum = new Map<number, PDFRef>();

    for (const entry of exportedPages) {
      if (entry.page.pdfBackground) {
        const key = `${entry.page.pdfBackground.pdfPath}#${entry.page.pdfBackground.pdfPageNumber}`;
        byPdfKey.set(key, entry.pdfPage.ref);
        if (!byPdfPageNum.has(entry.page.pdfBackground.pdfPageNumber)) {
          byPdfPageNum.set(entry.page.pdfBackground.pdfPageNumber, entry.pdfPage.ref);
        }
      }
    }

    for (const { page, pdfPage } of exportedPages) {
      if (!page.pdfLinks || page.pdfLinks.length === 0) continue;
      const h = pdfPage.getHeight();
      const annotRefs: PDFRef[] = [];

      for (const link of page.pdfLinks) {
        let actionObj: PDFDict | null = null;
        if (link.action.kind === "goto") {
          const pdfKey = page.pdfBackground
            ? `${page.pdfBackground.pdfPath}#${link.action.pdfPageNumber}`
            : "";
          const targetRef =
            (pdfKey ? byPdfKey.get(pdfKey) : undefined) ??
            byPdfPageNum.get(link.action.pdfPageNumber) ??
            exportedPages[link.action.pdfPageNumber - 1]?.pdfPage.ref;
          if (targetRef) {
            const destArr = outDoc.context.obj([targetRef, PDFName.of("Fit")]);
            actionObj = outDoc.context.obj({ S: PDFName.of("GoTo"), D: destArr });
          }
        } else if (link.action.kind === "named") {
          actionObj = outDoc.context.obj({ S: PDFName.of("Named"), N: PDFName.of(link.action.action) });
        } else if (link.action.kind === "uri") {
          const safe = sanitizeLinkUri(link.action.uri);
          if (safe) {
            actionObj = outDoc.context.obj({ S: PDFName.of("URI"), URI: PDFString.of(safe) });
          }
        }

        if (!actionObj) continue;

        const rect = [
          link.bbox.minX,
          Math.max(0, h - link.bbox.maxY),
          link.bbox.maxX,
          Math.min(h, h - link.bbox.minY),
        ];

        const annot = outDoc.context.obj({
          Type: PDFName.of("Annot"),
          Subtype: PDFName.of("Link"),
          Rect: rect,
          Border: [0, 0, 0],
          A: actionObj,
        });
        annotRefs.push(outDoc.context.register(annot));
      }

      if (annotRefs.length > 0) {
        const annotsArr = outDoc.context.obj(annotRefs) as PDFArray;
        pdfPage.node.set(PDFName.of("Annots"), annotsArr);
      }
    }
  }

  private drawTemplateBackground(pdfPage: PDFPage, page: PageData): void {
    const palette = resolvePaperPalette(page.template);
    const w = pdfPage.getWidth();
    const h = pdfPage.getHeight();
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: w,
      height: h,
      color: hexToPdfRgb(palette.background),
    });

    const lineCol = hexToPdfRgb(palette.line);
    const kind = page.template.kind;
    if (kind === "ruled-narrow" || kind === "ruled-college" || kind === "ruled-wide") {
      const step = page.template.lineSpacingPt ?? (kind === "ruled-narrow" ? 18 : kind === "ruled-wide" ? 32 : 24);
      for (let y = 72; y < h - 24; y += step) {
        pdfPage.drawLine({
          start: { x: 0, y: h - y },
          end: { x: w, y: h - y },
          thickness: 0.6,
          color: lineCol,
        });
      }
    } else if (kind === "grid-5mm" || kind === "grid-10mm" || kind === "grid-engineering") {
      const step = kind === "grid-10mm" ? 28.35 : 14.17;
      for (let x = step; x < w; x += step) {
        pdfPage.drawLine({ start: { x, y: 0 }, end: { x, y: h }, thickness: 0.5, color: lineCol });
      }
      for (let y = step; y < h; y += step) {
        pdfPage.drawLine({ start: { x: 0, y }, end: { x: w, y }, thickness: 0.5, color: lineCol });
      }
    }
  }

  private drawStrokeVector(
    pdfPage: PDFPage,
    stroke: Stroke,
    flipY: (y: number) => number,
  ): void {
    const pts = stroke.points;
    if (pts.length === 0) return;
    const col = hexToPdfRgb(stroke.style.color);

    if (pts.length === 1) {
      pdfPage.drawCircle({
        x: pts[0].x,
        y: flipY(pts[0].y),
        size: Math.max(0.5, stroke.style.width * 0.5),
        color: col,
        opacity: stroke.style.opacity,
      });
      return;
    }

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const avgP = (a.pressure + b.pressure) * 0.5;
      const sens = stroke.style.pressureSensitivity;
      const width = Math.max(
        0.35,
        stroke.style.width * (1 - sens + sens * (0.45 + avgP * 0.9)),
      );
      pdfPage.drawLine({
        start: { x: a.x, y: flipY(a.y) },
        end: { x: b.x, y: flipY(b.y) },
        thickness: width,
        color: col,
        opacity: stroke.style.opacity,
      });
    }
  }
}

function hexToPdfRgb(hex: string) {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return rgb(r, g, b);
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return rgb(r, g, b);
    }
  }
  return rgb(0.1, 0.11, 0.14);
}

/**
 * Standard PDF Type-1 Helvetica uses WinAnsi encoding; replace non-WinAnsi characters safely.
 */
function toWinAnsiSafe(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}
