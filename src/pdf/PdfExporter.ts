/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  BlendMode,
  LineCapStyle,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { HandwritingIndex, NotebookCover, NotebookMetadata, PageData } from "../types/notebook";
import type { Stroke } from "../types/ink";
import { getInkEffectDef } from "../ink/BrushEngine";
import { resolvePaperPalette } from "../templates/TemplateRenderer";
import { isPlannerKind, linePaper, plannerPaper } from "../templates/PlannerLayout";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { generateCoverSvg, getCoverCatalogItem } from "../ui/CoverArt";
import { computeChecksum } from "../utils/checksum";
import { mulberry32 } from "../utils/math";
import { arrowheadPoints, rotateAround, shapeWorldVertices } from "../tools/ShapeGeometry";
import { PAGE_HEADER } from "../canvas/PageHeader";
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
        if (page.template.kind === "cover") {
          await this.drawCoverBackground(outDoc, pdfPage, fs, notebookDir, meta.cover);
        } else if (options?.includeTemplates !== false) {
          this.drawTemplateBackground(pdfPage, page, font);
        }
      }

      if (page.rotation) {
        pdfPage.setRotation(degrees(page.rotation));
      }

      exportedPages.push({ page, pdfPage });

      const h = pdfPage.getHeight();
      const flipY = (y: number) => h - y;

      // 1b. OneNote-style page title
      if (typeof page.title === "string") {
        const dark = page.template.paperTint === "dark" || page.template.paperTint === "blueprint";
        const title = toWinAnsiSafe(page.title.trim());
        const titleBase = PAGE_HEADER.top + PAGE_HEADER.titleSize * 1.05;
        if (title) {
          pdfPage.drawText(title, {
            x: PAGE_HEADER.x,
            y: flipY(titleBase),
            size: PAGE_HEADER.titleSize,
            font: boldFont,
            color: hexToPdfRgb(dark ? "#f1f5f9" : "#111827"),
          });
        }
      }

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
            const corner = rotateAround(
              { x: el.x, y: el.y + el.height },
              { x: el.x + el.width * 0.5, y: el.y + el.height * 0.5 },
              el.rotation || 0,
            );
            pdfPage.drawRectangle({
              x: corner.x,
              y: flipY(corner.y),
              width: el.width,
              height: el.height,
              rotate: degrees((-(el.rotation || 0) * 180) / Math.PI),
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
              rotate: degrees((-(el.rotation || 0) * 180) / Math.PI),
              borderColor: col,
              borderWidth: el.strokeWidth,
              color: fillCol,
              opacity: el.opacity,
            });
          } else if (el.vertices && el.vertices.length >= 2) {
            const verts = shapeWorldVertices(el);
            const segments = verts.slice(1).map((b, i) => [verts[i], b]);
            if (el.shapeKind === "triangle" || el.shapeKind === "polygon") {
              segments.push([verts[verts.length - 1], verts[0]]);
            }
            const headSize = Math.max(8, el.strokeWidth * 3.5);
            if (el.shapeKind === "arrow" || el.shapeKind === "double-arrow") {
              for (const p of arrowheadPoints(verts[0], verts[1], headSize)) segments.push([verts[1], p]);
            }
            if (el.shapeKind === "double-arrow") {
              for (const p of arrowheadPoints(verts[1], verts[0], headSize)) segments.push([verts[0], p]);
            }
            for (const [a, b] of segments) {
              pdfPage.drawLine({
                start: { x: a.x, y: flipY(a.y) },
                end: { x: b.x, y: flipY(b.y) },
                lineCap: LineCapStyle.Round,
                thickness: el.strokeWidth,
                color: col,
                opacity: el.opacity,
              });
            }
          }
        } else if (el.type === "text") {
          const col = hexToPdfRgb(el.color);
          const display = el.latex ? formatLatexForCanvas(el.latex) : el.content;
          const lines = display.split("\n");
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
        } else if (el.type === "tape" && !el.revealed) {
          const col = hexToPdfRgb(el.color || "#8b5cf6");
          pdfPage.drawRectangle({
            x: el.x,
            y: flipY(el.y + el.height),
            width: el.width,
            height: el.height,
            color: col,
            opacity: 0.9,
            rotate: el.rotation ? degrees((-el.rotation * 180) / Math.PI) : undefined,
          });
        } else if (el.type === "image" && el.src) {
          try {
            const fullImg = joinVaultPath(notebookDir, el.src);
            if (await fs.exists(fullImg)) {
              const imgBytes = await fs.readBinary(fullImg);
              const lower = el.src.toLowerCase();
              let embedded: PDFImage | null = null;
              if (lower.endsWith(".png")) embedded = await outDoc.embedPng(imgBytes);
              else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
                embedded = await outDoc.embedJpg(imgBytes);
              }
              if (embedded) {
                pdfPage.drawImage(embedded, {
                  x: el.x,
                  y: flipY(el.y + el.height),
                  width: el.width,
                  height: el.height,
                  opacity: el.opacity ?? 1,
                });
              }
            }
          } catch {
            // Skip unsupported image encoding gracefully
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
                blendMode: BlendMode.Multiply,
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
        } else if (link.action.kind === "page") {
          const targetPageId = link.action.pageId;
          const target = exportedPages.find((ep) => ep.page.id === targetPageId);
          if (target) {
            const destArr = outDoc.context.obj([target.pdfPage.ref, PDFName.of("Fit")]);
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
        const annotsArr = outDoc.context.obj(annotRefs);
        pdfPage.node.set(PDFName.of("Annots"), annotsArr);
      }
    }
  }

  private async drawCoverBackground(
    outDoc: PDFDocument,
    pdfPage: PDFPage,
    fs: FileSystemAdapter,
    notebookDir: string,
    cover: NotebookCover,
  ): Promise<void> {
    const w = pdfPage.getWidth();
    const h = pdfPage.getHeight();

    // 1. Try custom uploaded cover image bytes from data URL or attachment path
    let embedded: PDFImage | null = null;
    if (cover.style === "custom" && cover.customImageDataUrl) {
      embedded = await this.embedDataUrlImage(outDoc, cover.customImageDataUrl);
    }
    if (!embedded && cover.style === "custom" && cover.customImagePath) {
      try {
        const full = joinVaultPath(notebookDir, cover.customImagePath);
        if (await fs.exists(full)) {
          const bytes = await fs.readBinary(full);
          const lower = cover.customImagePath.toLowerCase();
          if (lower.endsWith(".png")) embedded = await outDoc.embedPng(bytes);
          else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
            embedded = await outDoc.embedJpg(bytes);
          }
        }
      } catch {
        // Fallback below
      }
    }

    // 2. Rasterize procedural SVG cover (Astro, Composition, Grid, Band, etc.) at crisp 2x resolution in browser/Electron/Android
    if (!embedded) {
      const rasterDataUrl = await this.rasterizeSvgToJpegDataUrl(
        generateCoverSvg(cover),
        Math.min(1400, Math.max(600, Math.round(w * 2))),
        Math.min(1980, Math.max(800, Math.round(h * 2))),
      );
      if (rasterDataUrl) {
        embedded = await this.embedDataUrlImage(outDoc, rasterDataUrl);
      }
    }

    if (embedded) {
      pdfPage.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
      return;
    }

    // 3. Headless vector fallback (used in Node/Vitest without DOM canvas)
    const item = getCoverCatalogItem(cover.style);
    const bgHex = cover.customColor ?? item.bg;
    const spineHex = cover.customSpineColor ?? item.spine;
    pdfPage.drawRectangle({ x: 0, y: 0, width: w, height: h, color: hexToPdfRgb(bgHex) });
    pdfPage.drawRectangle({ x: 0, y: 0, width: Math.max(24, w * 0.08), height: h, color: hexToPdfRgb(spineHex) });
  }

  private async embedDataUrlImage(outDoc: PDFDocument, dataUrl: string): Promise<PDFImage | null> {
    const match = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(dataUrl);
    if (!match) return null;
    try {
      const mime = match[1].toLowerCase();
      const bytes = decodeBase64ToBytes(match[2]);
      return mime === "png" ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
    } catch {
      return null;
    }
  }

  private async rasterizeSvgToJpegDataUrl(
    svgMarkup: string,
    widthPx: number,
    heightPx: number,
  ): Promise<string | null> {
    if (typeof document === "undefined" || typeof Image === "undefined") return null;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = createEl("canvas");
          canvas.width = widthPx;
          canvas.height = heightPx;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, widthPx, heightPx);
          const url = canvas.toDataURL("image/jpeg", 0.92);
          resolve(url.startsWith("data:image/") ? url : null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    });
  }

  private drawTemplateBackground(pdfPage: PDFPage, page: PageData, font: PDFFont): void {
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
    const accentCol = hexToPdfRgb(palette.accentLine);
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
      const marginX = page.template.marginLeftPt ?? 64;
      if (marginX > 0) {
        pdfPage.drawLine({
          start: { x: marginX, y: 0 },
          end: { x: marginX, y: h },
          thickness: 0.8,
          color: accentCol,
          opacity: 0.65,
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
    } else if (kind === "checkered") {
      const step = page.template.lineSpacingPt ?? 24;
      for (let x = step; x < w; x += step) {
        pdfPage.drawLine({ start: { x, y: 0 }, end: { x, y: h }, thickness: 0.55, color: lineCol, opacity: 0.85 });
      }
      for (let y = step; y < h; y += step) {
        pdfPage.drawLine({ start: { x: 0, y }, end: { x: w, y }, thickness: 0.55, color: lineCol, opacity: 0.85 });
      }
    } else if (kind === "dot-grid") {
      const step = 18;
      for (let x = step; x < w; x += step) {
        for (let y = step; y < h; y += step) {
          pdfPage.drawCircle({ x, y: h - y, size: 0.7, color: lineCol });
        }
      }
    } else if (kind === "millimetre" || kind === "hexagonal" || kind === "calligraphy") {
      for (const ln of linePaper(kind, w, h)) {
        pdfPage.drawLine({
          start: { x: ln.x1, y: h - ln.y1 },
          end: { x: ln.x2, y: h - ln.y2 },
          thickness: ln.width,
          color: lineCol,
          opacity: ln.alpha,
        });
      }
    } else if (isPlannerKind(kind)) {
      const paper = plannerPaper(kind, w, h);
      const textCol = hexToPdfRgb(palette.subtleText);
      for (const b of paper.boxes) {
        pdfPage.drawRectangle({ x: b.x, y: h - b.y - b.h, width: b.w, height: b.h, borderColor: lineCol, borderWidth: 0.9 });
      }
      for (const seg of paper.segments) {
        pdfPage.drawLine({
          start: { x: seg.x1, y: h - seg.y1 },
          end: { x: seg.x2, y: h - seg.y2 },
          thickness: seg.weight === "frame" ? 0.9 : 0.5,
          color: lineCol,
          opacity: seg.weight === "frame" ? 1 : 0.75,
        });
      }
      for (const label of paper.labels) {
        pdfPage.drawText(label.text, { x: label.x, y: h - label.y, size: label.size, font, color: textCol });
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

    const effect = getInkEffectDef(stroke.style.effect);
    const baseCol = hexToPdfRgb(stroke.style.color);
    const minX = stroke.bbox.minX;
    const minY = stroke.bbox.minY;
    const spanX = Math.max(40, stroke.bbox.maxX - minX);
    const spanY = Math.max(40, stroke.bbox.maxY - minY);

    const resolveColorAt = (x: number, y: number) => {
      if (!effect) return baseCol;
      const t = Math.max(0, Math.min(1, ((x - minX) / spanX + (y - minY) / spanY) * 0.5));
      return sampleGradientPdfRgb(effect.stops, t);
    };

    if (pts.length === 1) {
      pdfPage.drawCircle({
        x: pts[0].x,
        y: flipY(pts[0].y),
        size: Math.max(0.5, stroke.style.width * 0.5),
        color: resolveColorAt(pts[0].x, pts[0].y),
        opacity: stroke.style.opacity,
      });
      return;
    }

    const isHighlighter = stroke.style.brush.startsWith("highlighter");
    const cap = isHighlighter ? LineCapStyle.Butt : LineCapStyle.Round;

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const avgP = (a.pressure + b.pressure) * 0.5;
      const sens = stroke.style.pressureSensitivity;
      const width = Math.max(
        0.35,
        stroke.style.width * (1 - sens + sens * (0.45 + avgP * 0.9)),
      );

      // Subdivide long segments for smooth gradient transitions on special effect inks (Galaxy, Rainbow, Maroon-Black, etc.)
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const subSteps = effect && segLen > 12 ? Math.min(24, Math.ceil(segLen / 12)) : 1;

      for (let s = 0; s < subSteps; s++) {
        const f0 = s / subSteps;
        const f1 = (s + 1) / subSteps;
        const sx = a.x + (b.x - a.x) * f0;
        const sy = a.y + (b.y - a.y) * f0;
        const ex = a.x + (b.x - a.x) * f1;
        const ey = a.y + (b.y - a.y) * f1;
        const col = resolveColorAt((sx + ex) * 0.5, (sy + ey) * 0.5);

        pdfPage.drawLine({
          start: { x: sx, y: flipY(sy) },
          end: { x: ex, y: flipY(ey) },
          thickness: width,
          color: col,
          opacity: stroke.style.opacity,
          lineCap: cap,
        });
      }
    }

    // Emit crisp deterministic starfield sparkles for Galaxy, Maroon-Black, and Metallic inks
    if (effect && effect.sparkleColor) {
      const seedHex = computeChecksum(`${stroke.id}:sparkle`).slice(-8);
      const rand = mulberry32(parseInt(seedHex, 16) || 4242);
      const isGalaxy = effect.id === "galaxy";
      const isMaroonBlack = effect.id === "maroon-black";
      const step = Math.max(1, Math.floor(pts.length / (isGalaxy ? 60 : 40)));
      const defaultSparkleRgb = hexToPdfRgb(effect.sparkleColor);

      for (let i = 0; i < pts.length; i += step) {
        const pt = pts[i];
        const threshold = isGalaxy ? 0.65 : isMaroonBlack ? 0.42 : 0.44;
        if (rand() > threshold) continue;
        const spread = stroke.style.width * 0.42;
        const sx = pt.x + (rand() - 0.5) * spread * 2;
        const sy = pt.y + (rand() - 0.5) * spread * 2;
        const r = isGalaxy ? 0.35 + rand() * 0.8 : 0.35 + rand() * 0.6;
        const starCol = isGalaxy
          ? rand() > 0.72
            ? hexToPdfRgb("#bae6fd")
            : rand() > 0.85
              ? hexToPdfRgb("#f5d0fe")
              : rgb(1, 1, 1)
          : defaultSparkleRgb;

        pdfPage.drawCircle({
          x: sx,
          y: flipY(sy),
          size: r,
          color: starCol,
          opacity: stroke.style.opacity * (0.55 + rand() * 0.45),
        });

        if (isGalaxy && rand() > 0.8 && stroke.style.width >= 2.2) {
          const arm = Math.min(stroke.style.width * 0.5, 2.0 + rand() * 1.2);
          pdfPage.drawLine({
            start: { x: sx - arm, y: flipY(sy) },
            end: { x: sx + arm, y: flipY(sy) },
            thickness: 0.45,
            color: rgb(1, 1, 1),
            opacity: stroke.style.opacity * 0.85,
          });
          pdfPage.drawLine({
            start: { x: sx, y: flipY(sy - arm) },
            end: { x: sx, y: flipY(sy + arm) },
            thickness: 0.45,
            color: rgb(1, 1, 1),
            opacity: stroke.style.opacity * 0.85,
          });
        }
      }
    }
  }
}

function parseHexTuple(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [0.1, 0.11, 0.14];
}

function hexToPdfRgb(hex: string) {
  const [r, g, b] = parseHexTuple(hex);
  return rgb(r, g, b);
}

function sampleGradientPdfRgb(stops: readonly string[], t: number) {
  if (stops.length === 0) return rgb(0.1, 0.11, 0.14);
  if (stops.length === 1) return hexToPdfRgb(stops[0]);
  const scaled = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const [r0, g0, b0] = parseHexTuple(stops[idx]);
  const [r1, g1, b1] = parseHexTuple(stops[idx + 1]);
  return rgb(r0 + (r1 - r0) * frac, g0 + (g1 - g0) * frac, b0 + (b1 - b0) * frac);
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(b64, "base64"));
}

/**
 * Standard PDF Type-1 Helvetica uses WinAnsi encoding; replace non-WinAnsi characters safely.
 */
function toWinAnsiSafe(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}
