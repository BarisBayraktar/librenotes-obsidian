/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  fill,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setDashPattern,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke as strokePath,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFEmbeddedPage,
  PDFHexString,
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
import { Notice } from "obsidian";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { HandwritingIndex, NotebookCover, NotebookMetadata, PageData } from "../types/notebook";
import type { BoundingBox, Stroke } from "../types/ink";
import type { ImageElement, PageElement } from "../types/elements";
import { BrushEngine, getInkEffectDef } from "../ink/BrushEngine";
import { StrokeEngine } from "../ink/StrokeEngine";
import { renderPageTemplate } from "../templates/TemplateRenderer";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { generateCoverSvg, getCoverCatalogItem } from "../ui/CoverArt";
import { shapeInkStrokes } from "../tools/ShapeGeometry";
import { drawPageHeader, PAGE_HEADER } from "../canvas/PageHeader";
import { PageRenderer } from "../canvas/PageRenderer";
import { measureRichTextHeight, paragraphsToPlainText } from "../canvas/RichText";
import { PdfImporter, pdfViewBox } from "./PdfImporter";
import { joinVaultPath, sanitizeLinkUri } from "../utils/sanitize";
import { imageMime, jpegOrientation } from "../utils/image";
import { alphaOf, VectorCanvas, type PathStep, type TextRun, type VectorGradient } from "../export/VectorCanvas";
import { withSafeNumbers } from "../export/SafeElement";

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
  private readonly brush = new BrushEngine(new StrokeEngine());
  private readonly renderer = new PageRenderer(this.brush);
  private readonly pdf = new PdfImporter();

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
    const resources = new PdfResources(outDoc);
    const images = new Map<string, PDFImage | null>();
    const templates = new Map<string, PDFEmbeddedPage>();
    const templateUses = new Map<string, number>();

    const selectedPages = options?.pageNumbers
      ? pages.filter((p) => options.pageNumbers!.includes(p.pageNumber))
      : pages;
    for (const page of selectedPages) templateUses.set(templateKey(page), (templateUses.get(templateKey(page)) ?? 0) + 1);

    const copies = await this.copySourcePages(outDoc, fs, notebookDir, selectedPages);
    const undrawn: number[] = [];

    const exportedPages: ExportedPage[] = [];

    for (const page of selectedPages) {
      let pdfPage: PDFPage;
      let view: Matrix | null = null;
      let linkView: ExportedPage["linkView"] = null;

      // 1. The original PDF page if there is one, else a blank page with exact dimensions
      const copied = copies.get(page);
      if (copied) {
        pdfPage = outDoc.addPage(copied);
        const box = pdfViewBox(pdfPage);
        const [w, h] = box.rotation % 180 === 90 ? [box.height, box.width] : [box.width, box.height];
        view = pageToPdf(pdfPage, page.width, page.height);
        linkView = { matrix: pageToPdf(pdfPage, w, h), height: h }; // links are stored in the size the PDF is shown at
      } else {
        pdfPage = outDoc.addPage([page.width, page.height]);
        if (page.pdfBackground) {
          if (!(await this.drawPdfAsPicture(outDoc, pdfPage, fs, notebookDir, page))) undrawn.push(page.pageNumber);
        } else if (page.template.kind === "cover") {
          await this.drawCoverBackground(outDoc, pdfPage, fs, notebookDir, meta.cover);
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
      const paint = new PdfPaint(pdfPage, h, resources);
      const ctx = paint as unknown as CanvasRenderingContext2D;

      if (!page.pdfBackground && page.template.kind !== "cover" && options?.includeTemplates !== false) {
        if ((templateUses.get(templateKey(page)) ?? 0) > 1) {
          pdfPage.drawPage(await this.templateOf(outDoc, templates, page));
        } else {
          renderPageTemplate(ctx, page.width, page.height, page.template);
        }
      }

      // 1b. OneNote-style page title
      if (typeof page.title === "string" && page.title.trim()) {
        const box = { minX: PAGE_HEADER.x - 4, minY: PAGE_HEADER.top - 4, maxX: page.width, maxY: PAGE_HEADER.bottom + 4 };
        await this.drawLikeCanvas(outDoc, paint, page.title, box, (c) => drawPageHeader(c, page));
      }

      // 2. Under the ink: marks on PDF text, then highlighters
      const elements = page.elements.map(withSafeNumbers).sort((a, b) => a.zIndex - b.zIndex);
      const isTextMark = (el: PageElement) => el.type === "pdf-annotation" && el.annotationKind === "highlight";
      for (const el of elements) if (isTextMark(el)) this.renderer.renderElement(ctx, el);
      for (const stroke of page.strokes) {
        if (stroke.layer === "under-ink") this.drawStroke(paint, stroke);
      }

      // 3. Page elements in their stacking order
      for (const el of elements) {
        if (!isTextMark(el)) await this.drawElement(outDoc, paint, fs, notebookDir, el, images);
      }

      // 4. Ink strokes on top
      for (const stroke of page.strokes) {
        if (stroke.layer !== "under-ink") this.drawStroke(paint, stroke);
      }
      paint.finish();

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

    this.pdf.clearCache();
    if (undrawn.length > 0) {
      new Notice(
        `The PDF underneath could not be drawn on page ${undrawn.join(", ")}: only your own notes are on ${undrawn.length === 1 ? "it" : "them"} in the export.`,
        10000,
      );
    }
    return outDoc.save();
  }

  /**
   * A paper pattern that several pages share, written once: a dot grid is thousands of circles.
   */
  private async templateOf(
    outDoc: PDFDocument,
    cache: Map<string, PDFEmbeddedPage>,
    page: PageData,
  ): Promise<PDFEmbeddedPage> {
    const key = templateKey(page);
    let template = cache.get(key);
    if (!template) {
      const scratch = await PDFDocument.create();
      const sheet = scratch.addPage([page.width, page.height]);
      const paint = new PdfPaint(sheet, page.height, new PdfResources(scratch));
      renderPageTemplate(paint as unknown as CanvasRenderingContext2D, page.width, page.height, page.template);
      paint.finish();
      await scratch.flush();
      [template] = await outDoc.embedPdf(scratch);
      cache.set(key, template);
    }
    return template;
  }

  /**
   * Copies the PDF pages under the notebook's pages, all pages of one file in one go so that they
   * share its fonts and pictures. Encrypted and unreadable files are not copied (see `drawPdfAsPicture`).
   */
  private async copySourcePages(
    outDoc: PDFDocument,
    fs: FileSystemAdapter,
    notebookDir: string,
    pages: readonly PageData[],
  ): Promise<Map<PageData, PDFPage>> {
    const byFile = new Map<string, PageData[]>();
    for (const page of pages) {
      if (!page.pdfBackground) continue;
      const path = joinVaultPath(notebookDir, page.pdfBackground.pdfPath);
      const list = byFile.get(path);
      if (list) list.push(page);
      else byFile.set(path, [page]);
    }

    const copies = new Map<PageData, PDFPage>();
    for (const [path, users] of byFile) {
      try {
        const src = await PDFDocument.load(await fs.readBinary(path), { ignoreEncryption: true });
        // pdf-lib cannot decrypt: copied pages of an encrypted file come out blank or garbled
        if (src.isEncrypted) continue;
        const count = src.getPageCount();
        const usable = users.filter((p) => p.pdfBackground!.pdfPageNumber >= 1 && p.pdfBackground!.pdfPageNumber <= count);
        const indices = usable.map((p) => p.pdfBackground!.pdfPageNumber - 1);
        for (const i of new Set(indices)) {
          const own = usable.find((p) => p.pdfBackground!.pdfPageNumber === i + 1)!;
          detachFromOtherPages(src.getPage(i), !own.pdfLinks?.length);
        }
        const copied = await outDoc.copyPages(src, indices);
        usable.forEach((page, i) => copies.set(page, copied[i]));
      } catch {
        // Missing or damaged: drawn as a picture if PDF.js can still read it
      }
    }
    return copies;
  }

  /** Draws the PDF page underneath as a picture, the way the screen shows it. */
  private async drawPdfAsPicture(
    outDoc: PDFDocument,
    pdfPage: PDFPage,
    fs: FileSystemAdapter,
    notebookDir: string,
    page: PageData,
  ): Promise<boolean> {
    try {
      const path = joinVaultPath(notebookDir, page.pdfBackground!.pdfPath);
      const bytes = await fs.readBinary(path);
      const url = await this.pdf.renderPdfPageToDataUrl(bytes, page.pdfBackground!.pdfPageNumber, path);
      const image = url ? await this.embedDataUrlImage(outDoc, url) : null;
      if (!image) return false;
      pdfPage.drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
      return true;
    } catch {
      return false;
    }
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
        // Beside the page's own comments and marks; a new array, as duplicated pages share the old one
        const own = pdfPage.node.lookup(PDFName.of("Annots"));
        const kept = own instanceof PDFArray ? own.asArray() : [];
        pdfPage.node.set(PDFName.of("Annots"), outDoc.context.obj([...kept, ...annotRefs]));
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
    const size = { width: w, height: h };
    if (cover.style === "custom" && cover.customImageDataUrl) {
      const match = /^data:image\/[\w+.-]+;base64,(.+)$/i.exec(cover.customImageDataUrl);
      try {
        if (match) embedded = await this.embedBytes(outDoc, decodeBase64ToBytes(match[1]), size);
      } catch {
        // Fallback below
      }
    }
    if (!embedded && cover.style === "custom" && cover.customImagePath) {
      try {
        const full = joinVaultPath(notebookDir, cover.customImagePath);
        if (await fs.exists(full)) embedded = await this.embedBytes(outDoc, await fs.readBinary(full), size);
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

  /** Embeds a picture file of any kind the browser shows; null when it cannot be read. */
  private async embedBytes(
    outDoc: PDFDocument,
    bytes: Uint8Array,
    box: { width: number; height: number },
  ): Promise<PDFImage | null> {
    const mime = imageMime(bytes);
    // By content, not by name: pictures are often saved under the wrong extension
    try {
      if (mime === "image/png") return await outDoc.embedPng(bytes);
      // PDF viewers ignore the "turn this photo" note cameras leave in a JPEG; the browser below does not
      if (mime === "image/jpeg" && (typeof document === "undefined" || jpegOrientation(bytes) === 1)) {
        return await outDoc.embedJpg(bytes);
      }
    } catch {
      // A variant pdf-lib cannot read: let the browser decode it below
    }
    if (typeof document === "undefined") return null;
    const isSvg = mime === "image/svg+xml";
    const url = URL.createObjectURL(new Blob([bytes.slice()], isSvg ? { type: mime } : {}));
    try {
      return await this.embedPicture(outDoc, url, box, isSvg);
    } finally {
      URL.revokeObjectURL(url);
    }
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
      if (await fs.exists(full)) image = await this.embedBytes(outDoc, await fs.readBinary(full), el);
    } catch {
      // Unreadable picture: leave it out
    }
    if (!isSvg) cache.set(el.src, image); // an SVG is drawn for the size it is shown at
    return image;
  }

  /** Draws one element with the canvas renderer, turned around its centre like there. */
  private async drawElement(
    outDoc: PDFDocument,
    paint: PdfPaint,
    fs: FileSystemAdapter,
    notebookDir: string,
    el: PageElement,
    images: Map<string, PDFImage | null>,
  ): Promise<void> {
    const ctx = paint as unknown as CanvasRenderingContext2D;
    const upright: PageElement = { ...el, rotation: 0 };
    paint.save();
    if (el.rotation) {
      const [cx, cy] = [el.x + el.width * 0.5, el.y + el.height * 0.5];
      paint.translate(cx, cy);
      paint.rotate(el.rotation);
      paint.translate(-cx, -cy);
    }
    if (upright.type === "shape") {
      // Special effect inks draw their outline as a gradient; only the fill is left for the renderer
      const effectInk = getInkEffectDef(upright.effect) ? shapeInkStrokes(upright) : [];
      const plain = { ...upright, label: undefined };
      this.renderer.renderElement(ctx, effectInk.length > 0 ? { ...plain, effect: undefined, strokeWidth: 0 } : plain);
      for (const ink of effectInk) this.drawEffectStroke(paint, ink);
      if (upright.label && !["line", "arrow", "double-arrow", "axes"].includes(upright.shapeKind)) {
        const [cx, cy, half] = [el.x + el.width * 0.5, el.y + el.height * 0.5, upright.label.length * 7 + 8];
        const box = { minX: cx - half, minY: cy - 10, maxX: cx + half, maxY: cy + 10 };
        await this.drawLikeCanvas(outDoc, paint, upright.label, box, (c) => this.renderer.renderShapeLabel(c, upright));
      }
    } else if (upright.type === "image" || upright.type === "sticker") {
      const image =
        upright.type === "image"
          ? await this.embedImageFile(outDoc, fs, notebookDir, upright, images)
          : upright.svgData
            ? await this.embedPicture(outDoc, svgUrl(upright.svgData), upright, true)
            : null;
      const key = upright.type === "image" ? upright.src : `sticker:${upright.id}`;
      if (image) {
        this.renderer.renderElement(ctx, upright, new Map([[key, { complete: true, naturalWidth: 1, image } as unknown as HTMLImageElement]]));
      }
    } else if (upright.type === "connector" || upright.type === "pdf-annotation") {
      this.renderer.renderElement(ctx, upright);
    } else {
      const text =
        upright.type === "text"
          ? upright.latex
            ? formatLatexForCanvas(upright.latex)
            : upright.paragraphs?.length
              ? paragraphsToPlainText(upright.paragraphs).replace(/^\s*[•☑☐] /gm, "") // list marks are drawn, not typed
              : upright.content
          : upright.type === "sticky-note"
            ? `${upright.title ?? ""}${upright.content}`
            : upright.type === "tape"
              ? upright.label ?? ""
              : `${upright.alias || upright.target}`;
      const height =
        upright.type === "text" && !upright.latex ? Math.max(el.height, measureRichTextHeight(upright)) : el.height;
      const pad = 12; // room for a sticky note's shadow
      const box = { minX: el.x - pad, minY: el.y - pad, maxX: el.x + el.width + pad, maxY: el.y + height + pad };
      await this.drawLikeCanvas(outDoc, paint, text, box, (c) => this.renderer.renderElement(c, upright));
    }
    paint.restore();
  }

  /**
   * Runs canvas drawing code on a PDF page. Text the built-in PDF fonts can write stays real,
   * selectable text; anything else (ş, ğ, Greek, math…) is drawn as a sharp picture instead.
   */
  private async drawLikeCanvas(
    outDoc: PDFDocument,
    paint: PdfPaint,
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
        paint.drawImage({ image }, box.minX, box.minY, w, h);
        return;
      }
    }
    draw(paint as unknown as CanvasRenderingContext2D);
    paint.flush();
  }

  /** Draws ink the way the canvas does, except pencil grain (far too many dots) and gradients. */
  private drawStroke(paint: PdfPaint, stroke: Stroke): void {
    const { brush } = stroke.style;
    if (brush === "pencil") {
      // Lighter, as the grain on screen leaves paper showing through
      this.drawEffectStroke(paint, { ...stroke, style: { ...stroke.style, effect: undefined, opacity: stroke.style.opacity * 0.65 } });
    } else if (!brush.startsWith("highlighter") && getInkEffectDef(stroke.style.effect)) {
      this.drawEffectStroke(paint, stroke);
    } else {
      this.brush.renderStroke(paint as unknown as CanvasRenderingContext2D, stroke);
    }
  }

  /** Draws ink as many short lines, each in the colour the gradient has there. */
  private drawEffectStroke(paint: PdfPaint, stroke: Stroke): void {
    const pts = stroke.points;
    if (pts.length === 0) return;

    const effect = getInkEffectDef(stroke.style.effect);
    const minX = stroke.bbox.minX;
    const minY = stroke.bbox.minY;
    const spanX = Math.max(40, stroke.bbox.maxX - minX);
    const spanY = Math.max(40, stroke.bbox.maxY - minY);

    const resolveColorAt = (x: number, y: number) => {
      if (!effect) return stroke.style.color;
      const t = ((x - minX) * spanX + (y - minY) * spanY) / (spanX * spanX + spanY * spanY); // like a canvas gradient
      return sampleGradient(effect.stops, t);
    };

    paint.save();
    paint.globalAlpha = stroke.style.opacity;
    paint.lineCap = "round";

    if (pts.length === 1) {
      paint.fillStyle = resolveColorAt(pts[0].x, pts[0].y);
      paint.beginPath();
      paint.arc(pts[0].x, pts[0].y, Math.max(0.5, stroke.style.width * 0.5), 0, Math.PI * 2);
      paint.fill();
      paint.restore();
      return;
    }

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const avgP = (a.pressure + b.pressure) * 0.5;
      const sens = stroke.style.pressureSensitivity;
      paint.lineWidth = Math.max(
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
        paint.strokeStyle = resolveColorAt((sx + ex) * 0.5, (sy + ey) * 0.5);
        paint.beginPath();
        paint.moveTo(sx, sy);
        paint.lineTo(ex, ey);
        paint.stroke();
      }
    }

    // The same sparkles as on screen
    this.brush.renderEffectSparkles(paint as unknown as CanvasRenderingContext2D, stroke, stroke.style.opacity);
    paint.restore();
  }
}

function templateKey(page: PageData): string {
  return JSON.stringify([page.width, page.height, page.template]);
}

function parseHexTuple(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3 || clean.length === 4) {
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

function sampleGradient(stops: readonly string[], t: number): string {
  if (stops.length < 2) return stops[0] ?? "#1a1c24";
  const scaled = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const [from, to] = [parseHexTuple(stops[idx]), parseHexTuple(stops[idx + 1])];
  return `rgb(${from.map((c, i) => Math.round((c + (to[i] - c) * frac) * 255)).join(",")})`;
}

/**
 * Cuts everything on a source page that leads to other pages, before it is copied: copying follows
 * such references and would bring whole chains of pages along, once per exported page. Links are
 * written anew afterwards; `keepWebLinks` leaves safe web links on pages that have none to write.
 */
function detachFromOtherPages(page: PDFPage, keepWebLinks: boolean): void {
  const node = page.node;
  node.delete(PDFName.of("B")); // article threads
  node.delete(PDFName.of("AA"));
  const annots = node.lookup(PDFName.of("Annots"));
  if (!(annots instanceof PDFArray)) return;

  const kept = annots.asArray().filter((entry) => {
    const annot = node.context.lookup(entry);
    if (!(annot instanceof PDFDict)) return false;
    const subtype = annot.get(PDFName.of("Subtype"));
    if (subtype === PDFName.of("Link")) return keepWebLinks && isSafeWebLink(annot);
    // Comments, marks and form fields stay; their actions and back references go
    for (const key of ["P", "Dest", "A", "AA", "PA"]) annot.delete(PDFName.of(key));
    if (subtype === PDFName.of("Widget")) annot.delete(PDFName.of("Parent"));
    return true;
  });
  node.set(PDFName.of("Annots"), node.context.obj(kept));
}

function isSafeWebLink(annot: PDFDict): boolean {
  const action = annot.lookup(PDFName.of("A"));
  if (!(action instanceof PDFDict) || action.get(PDFName.of("S")) !== PDFName.of("URI") || action.has(PDFName.of("Next"))) {
    return false;
  }
  const uri = action.lookup(PDFName.of("URI"));
  return (uri instanceof PDFString || uri instanceof PDFHexString) && sanitizeLinkUri(uri.decodeText()) !== null;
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

/** The built-in PDF fonts and transparency settings, added to the document when first used. */
class PdfResources {
  private readonly loaded = new Map<StandardFonts, PDFFont>();
  private readonly alphas = new Map<string, PDFRef>();
  private readonly names = new WeakMap<PDFPage, Map<string, PDFName>>();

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

  /** Name, on this page, of the graphics state with the given opacity and blending. */
  transparency(page: PDFPage, alpha: number, multiply: boolean): PDFName {
    const key = `${round(alpha)}${multiply ? "m" : ""}`;
    const names = this.names.get(page) ?? new Map<string, PDFName>();
    this.names.set(page, names);
    let name = names.get(key);
    if (!name) {
      let ref = this.alphas.get(key);
      if (!ref) {
        const [ca, BM] = [round(alpha), PDFName.of(multiply ? "Multiply" : "Normal")];
        ref = this.doc.context.register(this.doc.context.obj({ Type: "ExtGState", ca, CA: ca, BM }));
        this.alphas.set(key, ref);
      }
      name = page.node.newExtGState("LN", ref);
      names.set(key, name);
    }
    return name;
  }
}

/** What the PDF page is currently set to, so that settings are only written when they change. */
interface LiveState {
  alpha?: string;
  fill?: string;
  stroke?: string;
  line?: string;
}

/** Writes canvas drawing to a PDF page. Its y axis points up, so everything is mirrored on the way. */
class PdfPaint extends VectorCanvas {
  private live: LiveState = {};
  private readonly saved: LiveState[] = [];

  constructor(
    private readonly page: PDFPage,
    private readonly pageHeight: number,
    private readonly resources: PdfResources,
  ) {
    super();
    page.pushOperators(pushGraphicsState());
  }

  /** Writes what is left and gives the page its own settings back. */
  finish(): void {
    this.flush();
    this.page.pushOperators(popGraphicsState());
  }

  protected writeSave(): void {
    this.saved.push({ ...this.live });
    this.page.pushOperators(pushGraphicsState());
  }

  protected writeRestore(): void {
    this.live = this.saved.pop() ?? {};
    this.page.pushOperators(popGraphicsState());
  }

  protected writeTransform(kind: "translate" | "rotate", a: number, b: number): void {
    const h = this.pageHeight;
    if (kind === "translate") {
      this.page.pushOperators(concatTransformationMatrix(1, 0, 0, 1, a, -b));
      return;
    }
    // A turn around the canvas origin, which is the top left corner of the page
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    this.page.pushOperators(concatTransformationMatrix(cos, -sin, sin, cos, -sin * h, h - cos * h));
  }

  private setAlpha(alpha: number): void {
    const multiply = this.globalCompositeOperation === "multiply";
    alpha = alphaOf(alpha);
    const key = `${round(alpha)} ${multiply}`;
    if (this.live.alpha === key) return;
    this.live.alpha = key;
    this.page.pushOperators(setGraphicsState(this.resources.transparency(this.page, alpha, multiply)));
  }

  private pathOperators(steps: readonly PathStep[]) {
    const y = (v: number) => round(this.pageHeight - v);
    return steps.map((s) =>
      s.op === "M"
        ? moveTo(round(s.x), y(s.y))
        : s.op === "L"
          ? lineTo(round(s.x), y(s.y))
          : s.op === "C"
            ? appendBezierCurve(round(s.x1), y(s.y1), round(s.x2), y(s.y2), round(s.x), y(s.y))
            : closePath(),
    );
  }

  protected writePath(steps: readonly PathStep[], kind: "fill" | "stroke"): void {
    const css = flatColor(kind === "fill" ? this.fillStyle : this.strokeStyle);
    const { rgb: channels, alpha } = cssToPdf(css);
    this.setAlpha(alpha * this.globalAlpha);
    if (this.live[kind] !== css) {
      this.live[kind] = css;
      this.page.pushOperators((kind === "fill" ? setFillingRgbColor : setStrokingRgbColor)(...channels));
    }
    if (kind === "stroke") {
      const line = `${round(this.lineWidth)} ${this.lineCap} ${this.lineJoin} ${this.dash.join(",")}`;
      if (this.live.line !== line) {
        this.live.line = line;
        this.page.pushOperators(
          setLineWidth(round(this.lineWidth)),
          setLineCap(this.lineCap === "round" ? LineCapStyle.Round : this.lineCap === "square" ? LineCapStyle.Projecting : LineCapStyle.Butt),
          setLineJoin(this.lineJoin === "round" ? LineJoinStyle.Round : this.lineJoin === "bevel" ? LineJoinStyle.Bevel : LineJoinStyle.Miter),
          setDashPattern([...this.dash], 0),
        );
      }
    }
    this.page.pushOperators(...this.pathOperators(steps), kind === "fill" ? fill() : strokePath());
  }

  protected writeClip(steps: readonly PathStep[]): void {
    this.page.pushOperators(...this.pathOperators(steps), clip(), endPath());
  }

  protected writeImage(image: unknown, x: number, y: number, width: number, height: number): void {
    this.setAlpha(this.globalAlpha);
    this.page.drawImage((image as { image: PDFImage }).image, { x, y: this.pageHeight - y - height, width, height });
  }

  protected estimateWidth(text: string): number {
    const { font, size } = this.resources.resolve(this.font);
    return font.widthOfTextAtSize(toWinAnsiSafe(text), size);
  }

  protected writeText(run: TextRun): void {
    const text = toWinAnsiSafe(run.text);
    if (!text.trim()) return;
    const { font, size } = this.resources.resolve(run.state.font);
    const { rgb: channels, alpha } = cssToPdf(flatColor(run.state.fillStyle));
    const current = this.globalCompositeOperation;
    this.globalCompositeOperation = run.state.globalCompositeOperation;
    this.setAlpha(alpha * run.state.globalAlpha);
    this.globalCompositeOperation = current;
    // The PDF font is a little wider or narrower than the screen's: stretch it to the same width
    const natural = font.widthOfTextAtSize(text, size);
    const squeeze = natural > 0 && run.width > 0 ? (run.width / natural) * 100 : 100;
    this.page.pushOperators(pushGraphicsState(), setCharacterSqueeze(squeeze));
    this.page.drawText(text, { x: run.x, y: this.pageHeight - run.y, size, font, color: rgb(...channels) });
    this.page.pushOperators(popGraphicsState());
  }
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Gradients are drawn separately; here one only ever stands in for its first colour. */
function flatColor(style: string | VectorGradient): string {
  return typeof style === "string" ? style : style.stops[0]?.color ?? "#000000";
}

function cssToPdf(css: string): { rgb: [number, number, number]; alpha: number } {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(css);
  if (!m) return { rgb: parseHexTuple(css).map(round) as [number, number, number], alpha: hexAlpha(css) };
  const channel = (v: string) => round(Math.min(1, Number(v) / 255));
  return { rgb: [channel(m[1]), channel(m[2]), channel(m[3])], alpha: m[4] === undefined ? 1 : Math.min(1, Number(m[4])) };
}

/** Opacity of a colour written as #rgba or #rrggbbaa. */
function hexAlpha(hex: string): number {
  if (hex === "transparent") return 0;
  const digits = /^#(?:[\da-f]{3}([\da-f])|[\da-f]{6}([\da-f]{2}))$/i.exec(hex);
  if (!digits) return 1;
  return digits[1] ? parseInt(digits[1], 16) / 15 : parseInt(digits[2], 16) / 255;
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
