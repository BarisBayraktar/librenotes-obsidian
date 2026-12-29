/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  BlendMode,
  concatTransformationMatrix,
  LineCapStyle,
  popGraphicsState,
  pushGraphicsState,
  rotateRadians,
  setCharacterSqueeze,
  translate,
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
import type { BoundingBox, Stroke } from "../types/ink";
import type { ImageElement, PageElement, StickyNoteElement, TextElement, WikilinkElement } from "../types/elements";
import { BrushEngine, getInkEffectDef } from "../ink/BrushEngine";
import { StrokeEngine } from "../ink/StrokeEngine";
import { resolvePaperPalette } from "../templates/TemplateRenderer";
import { isPlannerKind, linePaper, plannerPaper } from "../templates/PlannerLayout";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { generateCoverSvg, getCoverCatalogItem } from "../ui/CoverArt";
import { computeChecksum } from "../utils/checksum";
import { mulberry32 } from "../utils/math";
import { arrowheadPoints, rotateAround, roundedRectRadius, shapeInkStrokes, shapeWorldVertices } from "../tools/ShapeGeometry";
import { drawPageHeader, PAGE_HEADER } from "../canvas/PageHeader";
import { PageRenderer } from "../canvas/PageRenderer";
import { measureRichTextHeight, paragraphsToPlainText } from "../canvas/RichText";
import { pdfViewBox } from "./PdfImporter";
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
  private readonly renderer = new PageRenderer(new BrushEngine(new StrokeEngine()));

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
    const fonts = new PdfFonts(outDoc);
    const images = new Map<string, PDFImage | null>();

    // Cache loaded source PDFs for annotated PDF pages
    const sourcePdfCache = new Map<string, PDFDocument>();

    const selectedPages = options?.pageNumbers
      ? pages.filter((p) => options.pageNumbers!.includes(p.pageNumber))
      : pages;

    const exportedPages: ExportedPage[] = [];

    for (const page of selectedPages) {
      let pdfPage: PDFPage;
      let view: Matrix | null = null;
      let linkView: ExportedPage["linkView"] = null;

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
          const box = pdfViewBox(pdfPage);
          const [w, h] = box.rotation % 180 === 90 ? [box.height, box.width] : [box.width, box.height];
          view = pageToPdf(pdfPage, page.width, page.height);
          linkView = { matrix: pageToPdf(pdfPage, w, h), height: h }; // links are stored in the size the PDF is shown at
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
        pdfPage.setRotation(degrees((pdfViewBox(pdfPage).rotation + page.rotation) % 360));
      }

      exportedPages.push({ page, pdfPage, linkView });

      const h = page.height;
      const flipY = (y: number) => h - y;
      // From here on everything is placed in page units, as on the canvas
      if (view) pdfPage.pushOperators(pushGraphicsState(), concatTransformationMatrix(...view));

      // 1b. OneNote-style page title
      if (typeof page.title === "string" && page.title.trim()) {
        const box = { minX: PAGE_HEADER.x - 4, minY: PAGE_HEADER.top - 4, maxX: page.width, maxY: PAGE_HEADER.bottom + 4 };
        await this.drawLikeCanvas(outDoc, pdfPage, h, fonts, page.title, box, (ctx) => drawPageHeader(ctx, page));
      }

      // 2. Under-ink highlighters first
      for (const stroke of page.strokes) {
        if (stroke.layer === "under-ink") {
          this.drawStrokeVector(pdfPage, stroke, flipY);
        }
      }

      // 3. Page elements (shapes, text, sticky notes, wikilinks, PDF annotations)
      for (const el of page.elements) {
        // Shapes turn themselves; everything else turns around its centre, as on the canvas
        const turned = el.type !== "shape" && Boolean(el.rotation);
        if (turned) {
          const cx = el.x + el.width * 0.5;
          const cy = flipY(el.y + el.height * 0.5);
          pdfPage.pushOperators(
            pushGraphicsState(),
            translate(cx, cy),
            rotateRadians(-el.rotation),
            translate(-cx, -cy),
          );
        }
        if (el.type === "shape") {
          const col = hexToPdfRgb(el.strokeColor);
          const hasFill = el.fillColor && el.fillColor !== "transparent";
          const fillCol = hasFill ? hexToPdfRgb(el.fillColor) : undefined;
          // Special effect inks draw their outline below, as a gradient; only the fill is left for here
          const effectInk = getInkEffectDef(el.effect) ? shapeInkStrokes(el) : [];
          const border =
            effectInk.length > 0 ? { borderWidth: 0 } : { borderColor: col, borderWidth: el.strokeWidth };
          if (effectInk.length > 0 && !hasFill) {
            // Nothing to fill
          } else if (el.shapeKind === "rounded-rect") {
            const corner = rotateAround(
              { x: el.x, y: el.y },
              { x: el.x + el.width * 0.5, y: el.y + el.height * 0.5 },
              el.rotation || 0,
            );
            pdfPage.drawSvgPath(roundRectPath(0, 0, el.width, el.height, roundedRectRadius(el)), {
              x: corner.x,
              y: flipY(corner.y),
              rotate: degrees((-(el.rotation || 0) * 180) / Math.PI),
              ...border,
              color: fillCol,
              opacity: el.opacity,
              borderOpacity: el.opacity,
            });
          } else if (el.shapeKind === "rectangle") {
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
              ...border,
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
              ...border,
              color: fillCol,
              opacity: el.opacity,
            });
          } else if (effectInk.length === 0 && el.vertices && el.vertices.length >= 2) {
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
          if (effectInk.length > 0) {
            // The gradient turns with the shape, as on the page
            const cx = el.x + el.width * 0.5;
            const cy = flipY(el.y + el.height * 0.5);
            pdfPage.pushOperators(
              pushGraphicsState(),
              translate(cx, cy),
              rotateRadians(-(el.rotation || 0)),
              translate(-cx, -cy),
            );
            for (const ink of effectInk) this.drawStrokeVector(pdfPage, ink, flipY);
            pdfPage.pushOperators(popGraphicsState());
          }
        } else if (el.type === "text" || el.type === "sticky-note" || el.type === "wikilink") {
          await this.drawTextElement(outDoc, pdfPage, h, fonts, el);
        } else if (el.type === "tape" && !el.revealed) {
          const col = hexToPdfRgb(el.color || "#8b5cf6");
          pdfPage.drawRectangle({
            x: el.x,
            y: flipY(el.y + el.height),
            width: el.width,
            height: el.height,
            color: col,
            opacity: 0.9,
          });
        } else if (el.type === "image" || el.type === "sticker") {
          const embedded =
            el.type === "image"
              ? await this.embedImageFile(outDoc, fs, notebookDir, el, images)
              : el.svgData
                ? await this.embedPicture(outDoc, svgUrl(el.svgData), el, true)
                : null;
          if (embedded) {
            pdfPage.drawImage(embedded, {
              x: el.x,
              y: flipY(el.y + el.height),
              width: el.width,
              height: el.height,
              opacity: el.type === "image" ? el.opacity ?? 1 : 1,
            });
          }
        } else if (el.type === "pdf-annotation") {
          const col = hexToPdfRgb(el.color);
          for (const r of Array.isArray(el.rects) ? el.rects : []) {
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
        if (turned) pdfPage.pushOperators(popGraphicsState());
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
      if (view) pdfPage.pushOperators(popGraphicsState());
    }

    // 6. Re-emit interactive PDF /Link annotations (tabs, GoTo, Named, URI) mapped to the exact exported page refs!
    this.emitPreservedPdfLinks(outDoc, exportedPages);

    return outDoc.save();
  }

  private emitPreservedPdfLinks(
    outDoc: PDFDocument,
    exportedPages: readonly ExportedPage[],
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

    for (const { page, pdfPage, linkView } of exportedPages) {
      if (!page.pdfLinks || page.pdfLinks.length === 0) continue;
      const toPdf = linkView?.matrix ?? ([1, 0, 0, 1, 0, 0] as const);
      const h = linkView?.height ?? page.height;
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

        const p = applyMatrix(toPdf, link.bbox.minX, Math.max(0, h - link.bbox.maxY));
        const q = applyMatrix(toPdf, link.bbox.maxX, Math.min(h, h - link.bbox.minY));
        const rect = [Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)];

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
      const rasterDataUrl = await this.rasterizePicture(
        svgUrl(generateCoverSvg(cover)),
        () => [Math.min(1400, Math.max(600, w * 2)), Math.min(1980, Math.max(800, h * 2))],
        "image/jpeg",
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

  /** Draws a picture onto a canvas and returns it as a data URL; null when there is no canvas (tests). */
  private async rasterizePicture(
    src: string,
    size: (img: HTMLImageElement) => [number, number],
    mime: "image/jpeg" | "image/png",
  ): Promise<string | null> {
    if (typeof document === "undefined" || typeof Image === "undefined") return null;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const [w, h] = size(img);
        resolve(canvasDataUrl(w, h, mime, (ctx) => ctx.drawImage(img, 0, 0, w, h)));
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  /** Embeds a picture pdf-lib cannot read itself (SVG, WebP, GIF…) as a PNG. */
  private async embedPicture(
    outDoc: PDFDocument,
    src: string,
    box: { width: number; height: number },
    vector: boolean,
  ): Promise<PDFImage | null> {
    const url = await this.rasterizePicture(
      src,
      (img) => {
        const [w, h] = vector ? [box.width * 4, box.height * 4] : [img.naturalWidth, img.naturalHeight];
        const k = Math.min(1, 2400 / Math.max(1, w, h));
        return [w * k, h * k];
      },
      "image/png",
    );
    return url ? this.embedDataUrlImage(outDoc, url) : null;
  }

  private async embedImageFile(
    outDoc: PDFDocument,
    fs: FileSystemAdapter,
    notebookDir: string,
    el: ImageElement,
    cache: Map<string, PDFImage | null>,
  ): Promise<PDFImage | null> {
    if (!el.src) return null;
    const cached = cache.get(el.src);
    if (cached !== undefined) return cached;
    const isSvg = /\.svg$/i.test(el.src);
    let image: PDFImage | null = null;
    try {
      const full = joinVaultPath(notebookDir, el.src);
      if (await fs.exists(full)) {
        const bytes = await fs.readBinary(full);
        // By content, not by name: pictures are often saved under the wrong extension
        try {
          if (bytes[0] === 0x89 && bytes[1] === 0x50) image = await outDoc.embedPng(bytes);
          else if (bytes[0] === 0xff && bytes[1] === 0xd8) image = await outDoc.embedJpg(bytes);
        } catch {
          // A variant pdf-lib cannot read: let the browser decode it below
        }
        if (!image && typeof document !== "undefined") {
          const url = URL.createObjectURL(new Blob([bytes.slice()], isSvg ? { type: "image/svg+xml" } : {}));
          try {
            image = await this.embedPicture(outDoc, url, el, isSvg);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      }
    } catch {
      // Unreadable picture: leave it out
    }
    if (!isSvg) cache.set(el.src, image); // an SVG is drawn for the size it is shown at
    return image;
  }

  private async drawTextElement(
    outDoc: PDFDocument,
    pdfPage: PDFPage,
    pageHeight: number,
    fonts: PdfFonts,
    el: TextElement | StickyNoteElement | WikilinkElement,
  ): Promise<void> {
    const text =
      el.type === "text"
        ? el.latex
          ? formatLatexForCanvas(el.latex)
          : el.paragraphs?.length
            ? paragraphsToPlainText(el.paragraphs).replace(/^\s*[•☑☐] /gm, "") // list marks are drawn, not typed
            : el.content
        : el.type === "sticky-note"
          ? `${el.title ?? ""}${el.content}`
          : `${el.alias || el.target}`;
    const upright: PageElement = { ...el, rotation: 0 };
    const height = el.type === "text" && !el.latex ? Math.max(el.height, measureRichTextHeight(el)) : el.height;
    const pad = 12; // room for a sticky note's shadow
    const box = { minX: el.x - pad, minY: el.y - pad, maxX: el.x + el.width + pad, maxY: el.y + height + pad };
    await this.drawLikeCanvas(outDoc, pdfPage, pageHeight, fonts, text, box, (ctx) =>
      this.renderer.renderElement(ctx, upright),
    );
  }

  /**
   * Runs canvas drawing code on a PDF page. Text the built-in PDF fonts can write stays real,
   * selectable text; anything else (ş, ğ, Greek, math…) is drawn as a sharp picture instead.
   */
  private async drawLikeCanvas(
    outDoc: PDFDocument,
    pdfPage: PDFPage,
    pageHeight: number,
    fonts: PdfFonts,
    text: string,
    box: BoundingBox,
    draw: (ctx: CanvasRenderingContext2D) => void,
  ): Promise<void> {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    if (!isPdfText(text) && w > 0 && h > 0) {
      const k = Math.min(4, Math.sqrt(12e6 / (w * h)));
      const url = canvasDataUrl(w * k, h * k, "image/png", (ctx) => {
        ctx.scale(k, k);
        ctx.translate(-box.minX, -box.minY);
        draw(ctx);
      });
      const image = url ? await this.embedDataUrlImage(outDoc, url) : null;
      if (image) {
        pdfPage.drawImage(image, { x: box.minX, y: pageHeight - box.maxY, width: w, height: h });
        return;
      }
    }
    const paint = new PdfPaint(pdfPage, pageHeight, fonts);
    draw(paint as unknown as CanvasRenderingContext2D);
    paint.flush();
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
      const t = ((x - minX) * spanX + (y - minY) * spanY) / (spanX * spanX + spanY * spanY); // like a canvas gradient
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

interface ExportedPage {
  page: PageData;
  pdfPage: PDFPage;
  /** Where the original PDF's own links go; null on pages without a PDF underneath */
  linkView: { matrix: Matrix; height: number } | null;
}

type Matrix = readonly [number, number, number, number, number, number];

/**
 * Maps a page of the given size (y up) onto the visible part of an existing PDF page, which may be
 * cropped or turned. This is how the canvas shows it, so ink lands on the same words.
 */
function pageToPdf(pdfPage: PDFPage, width: number, height: number): Matrix {
  const box = pdfViewBox(pdfPage);
  const sideways = box.rotation % 180 === 90;
  const sx = (sideways ? box.height : box.width) / width;
  const sy = (sideways ? box.width : box.height) / height;
  const [right, top] = [box.x + box.width, box.y + box.height];
  if (box.rotation === 90) return [0, sx, -sy, 0, right, box.y];
  if (box.rotation === 180) return [-sx, 0, 0, -sy, right, top];
  if (box.rotation === 270) return [0, -sx, sy, 0, box.x, top];
  return [sx, 0, 0, sy, box.x, box.y];
}

function applyMatrix([a, b, c, d, e, f]: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

function svgUrl(markup: string): string {
  return markup.startsWith("data:") ? markup : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

function canvasDataUrl(
  width: number,
  height: number,
  mime: "image/jpeg" | "image/png",
  draw: (ctx: CanvasRenderingContext2D) => void,
): string | null {
  if (typeof document === "undefined") return null;
  try {
    const canvas = createEl("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    draw(ctx);
    const url = canvas.toDataURL(mime, 0.92);
    return url.startsWith("data:image/") ? url : null;
  } catch {
    return null;
  }
}

function roundRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const a = `a ${r} ${r} 0 0 1`;
  return (
    `M ${x + r} ${y} h ${w - 2 * r} ${a} ${r} ${r} v ${h - 2 * r} ${a} ${-r} ${r} ` +
    `h ${2 * r - w} ${a} ${-r} ${-r} v ${2 * r - h} ${a} ${r} ${-r} Z`
  );
}

/** The built-in PDF fonts, added to the document when first used. */
class PdfFonts {
  private readonly loaded = new Map<StandardFonts, PDFFont>();

  constructor(private readonly doc: PDFDocument) {}

  /** The closest built-in font to a canvas font such as "italic 700 14px Georgia, serif". */
  resolve(canvasFont: string): { font: PDFFont; size: number } {
    const [, before = "", px = "10", family = ""] = /^(.*?)([\d.]+)px\s*(.*)$/.exec(canvasFont) ?? [];
    const bold = /[6-9]00|bold/.test(before);
    const italic = before.includes("italic");
    const names = /mono|courier|consolas|menlo/i.test(family)
      ? [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique]
      : /georgia|times|serif/i.test(family.replace(/sans-serif/gi, ""))
        ? [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic]
        : [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique];
    const name = names[(bold ? 1 : 0) + (italic ? 2 : 0)];
    let font = this.loaded.get(name);
    if (!font) {
      font = this.doc.embedStandardFont(name);
      this.loaded.set(name, font);
    }
    return { font, size: Number(px) };
  }
}

interface PaintState {
  font: string;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  textAlign: string;
  textBaseline: string;
}

/**
 * The small part of the canvas API that text boxes, sticky notes, links and page titles are drawn
 * with, writing to a PDF page. Shadows are ignored.
 */
class PdfPaint implements PaintState {
  font = "10px sans-serif";
  fillStyle = "#000000";
  strokeStyle = "#000000";
  lineWidth = 1;
  globalAlpha = 1;
  textAlign = "left";
  textBaseline = "alphabetic";
  private readonly stack: PaintState[] = [];
  private readonly ruler: CanvasRenderingContext2D | null;
  private path = "";
  /** Words of one line that follow each other are written as one piece of text */
  private pending: { text: string; x: number; y: number; width: number; state: PaintState } | null = null;

  constructor(
    private readonly page: PDFPage,
    private readonly pageHeight: number,
    private readonly fonts: PdfFonts,
  ) {
    // Measuring with the screen's own fonts gives the same line breaks as on the canvas
    this.ruler = typeof document === "undefined" ? null : createEl("canvas").getContext("2d");
  }

  private get state(): PaintState {
    const { font, fillStyle, strokeStyle, lineWidth, globalAlpha, textAlign, textBaseline } = this;
    return { font, fillStyle, strokeStyle, lineWidth, globalAlpha, textAlign, textBaseline };
  }

  save(): void {
    this.stack.push(this.state);
  }

  restore(): void {
    Object.assign(this, this.stack.pop());
  }

  beginPath(): void {
    this.path = "";
  }

  moveTo(x: number, y: number): void {
    this.path += `M ${x} ${y} `;
  }

  lineTo(x: number, y: number): void {
    this.path += `L ${x} ${y} `;
  }

  roundRect(x: number, y: number, w: number, h: number, r: number): void {
    this.path += roundRectPath(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  }

  fill(): void {
    this.flush();
    const { color, alpha } = cssToPdf(this.fillStyle);
    this.page.drawSvgPath(this.path, { x: 0, y: this.pageHeight, color, opacity: alpha * this.globalAlpha });
  }

  stroke(): void {
    this.flush();
    const { color, alpha } = cssToPdf(this.strokeStyle);
    this.page.drawSvgPath(this.path, {
      x: 0,
      y: this.pageHeight,
      borderColor: color,
      borderWidth: this.lineWidth,
      borderOpacity: alpha * this.globalAlpha,
    });
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.flush();
    const { color, alpha } = cssToPdf(this.fillStyle);
    this.page.drawRectangle({ x, y: this.pageHeight - y - height, width, height, color, opacity: alpha * this.globalAlpha });
  }

  measureText(text: string): { width: number } {
    if (this.ruler) {
      this.ruler.font = this.font;
      return { width: this.ruler.measureText(text).width };
    }
    const { font, size } = this.fonts.resolve(this.font);
    return { width: font.widthOfTextAtSize(toWinAnsiSafe(text), size) };
  }

  fillText(text: string, x: number, y: number, maxWidth = Infinity): void {
    const width = Math.min(maxWidth, this.measureText(text).width);
    const left = this.textAlign === "center" ? x - width / 2 : this.textAlign === "right" ? x - width : x;
    const { size } = this.fonts.resolve(this.font);
    const baseline = this.textBaseline === "top" ? y + size * 0.85 : this.textBaseline === "middle" ? y + size * 0.35 : y;
    const prev = this.pending;
    if (
      prev &&
      prev.y === baseline &&
      Math.abs(prev.x + prev.width - left) < 0.01 &&
      prev.state.font === this.font &&
      prev.state.fillStyle === this.fillStyle &&
      prev.state.globalAlpha === this.globalAlpha
    ) {
      prev.text += text;
      prev.width += width;
      return;
    }
    this.flush();
    this.pending = { text, x: left, y: baseline, width, state: this.state };
  }

  /** Writes the text collected so far; call once more when done. */
  flush(): void {
    const run = this.pending;
    this.pending = null;
    const text = run ? toWinAnsiSafe(run.text) : "";
    if (!run || !text.trim()) return;
    const { font, size } = this.fonts.resolve(run.state.font);
    const { color, alpha } = cssToPdf(run.state.fillStyle);
    // The PDF font is a little wider or narrower than the screen's: stretch it to the same width
    const natural = font.widthOfTextAtSize(text, size);
    const squeeze = natural > 0 && run.width > 0 ? (run.width / natural) * 100 : 100;
    this.page.pushOperators(pushGraphicsState(), setCharacterSqueeze(squeeze));
    this.page.drawText(text, { x: run.x, y: this.pageHeight - run.y, size, font, color, opacity: alpha * run.state.globalAlpha });
    this.page.pushOperators(popGraphicsState());
  }
}

function cssToPdf(css: string): { color: ReturnType<typeof rgb>; alpha: number } {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(css);
  if (!m) return { color: hexToPdfRgb(css), alpha: 1 };
  const channel = (v: string) => Math.min(1, Number(v) / 255);
  return { color: rgb(channel(m[1]), channel(m[2]), channel(m[3])), alpha: m[4] === undefined ? 1 : Math.min(1, Number(m[4])) };
}

/** Characters outside Latin-1 that the built-in PDF fonts (WinAnsi encoding) can still write. */
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const NOT_WIN_ANSI = new RegExp(`[^\\x20-\\x7e\\xa0-\\xff${WIN_ANSI_EXTRA}]`, "gu");

function tidyText(text: string): string {
  return text.normalize("NFC").replace(/[\t\n\r]/g, " ").replace(/[\u200b\u2060\ufeff]/g, "").replace(/[◦▪]/g, "•");
}

/** Whether the built-in PDF fonts can write all of this text. */
function isPdfText(text: string): boolean {
  return tidyText(text).search(NOT_WIN_ANSI) < 0;
}

/** Replaces what the built-in PDF fonts cannot write. */
function toWinAnsiSafe(text: string): string {
  return tidyText(text).replace(NOT_WIN_ANSI, "?");
}
