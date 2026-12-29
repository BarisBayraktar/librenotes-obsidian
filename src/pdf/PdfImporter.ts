/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { loadPdfJs } from "obsidian";
import { PDFDocument, type PDFPage } from "pdf-lib";
import type { LoadedNotebook, NotebookHandle, NotebookStore } from "../notebook/NotebookStore";
import type { PageData, PageOrientation, PdfLinkRegion, PdfOutlineNode } from "../types/notebook";
import { sanitizeFilename } from "../utils/sanitize";
import { buildPdfWords, type PdfTextContent, type PdfWord } from "./PdfTextLayer";
import { extractPdfMacrosFromDocument, type ExtractedPdfMacros } from "./PdfMacroParser";

function orientationOf(width: number, height: number): PageOrientation {
  return width > height ? "landscape" : "portrait";
}

/** The visible part of a PDF page in PDF units, and how far viewers turn it clockwise. */
export interface PdfViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

/** Same rule as PDF.js: the crop box, limited to the media box. */
export function pdfViewBox(page: PDFPage): PdfViewBox {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y;
  const turns = ((Math.round((page.getRotation().angle || 0) / 90) % 4) + 4) % 4;
  const rotation = (turns * 90) as PdfViewBox["rotation"];
  return width > 0 && height > 0 ? { x, y, width, height, rotation } : { ...media, rotation };
}

export interface PdfPageInfo {
  pageNumber: number;
  /** Size of the whole sheet, before the page's own rotation */
  width: number;
  height: number;
  rotation: number;
  /** Size as shown on screen: cropped, and turned by the page's own rotation */
  viewWidth: number;
  viewHeight: number;
  links: PdfLinkRegion[];
}

export interface PdfInspectionResult {
  title: string;
  pageCount: number;
  pages: PdfPageInfo[];
  outline: PdfOutlineNode[];
  macroStats: ExtractedPdfMacros["stats"];
}

interface PdfJsPageProxy {
  getViewport: (opts: { scale: number }) => { width: number; height: number; transform: number[] };
  getTextContent: () => Promise<PdfTextContent>;
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void> };
}

interface PdfJsDocProxy {
  getPage: (n: number) => Promise<PdfJsPageProxy>;
  destroy?: () => Promise<void> | void;
}

interface PdfJsLibGlobal {
  getDocument: (src: { data: Uint8Array }) => { promise: Promise<PdfJsDocProxy> };
}

/**
 * 100% offline PDF inspector, macro/link/outline extractor, batched importer,
 * and cached Obsidian built-in PDF.js renderer bridge.
 *
 * Never loads external CDN workers — uses pure-JS `pdf-lib` for structure/metadata/links/outlines
 * and Obsidian's bundled local `pdfjsLib` when rendering PDF pages onto canvas.
 */
export class PdfImporter {
  private readonly pdfJsDocCache = new Map<string, PdfJsDocProxy>();
  private readonly maxCachedDocs = 4;

  async inspectPdf(pdfBytes: Uint8Array, fallbackTitle = "Imported PDF"): Promise<PdfInspectionResult> {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const rawPages = doc.getPages();
    const macros = extractPdfMacrosFromDocument(doc);

    const pages: PdfPageInfo[] = rawPages.map((p, idx) => {
      const { width, height } = p.getSize();
      const rot = p.getRotation().angle || 0;
      const pageNumber = idx + 1;
      const view = pdfViewBox(p);
      const sideways = view.rotation % 180 === 90;
      return {
        pageNumber,
        width: Math.max(100, width),
        height: Math.max(100, height),
        rotation: ((rot % 360) + 360) % 360,
        viewWidth: Math.max(100, sideways ? view.height : view.width),
        viewHeight: Math.max(100, sideways ? view.width : view.height),
        links: macros.linksByPage.get(pageNumber) ?? [],
      };
    });

    return {
      title: doc.getTitle()?.trim() || fallbackTitle,
      pageCount: pages.length,
      pages,
      outline: macros.outline,
      macroStats: macros.stats,
    };
  }

  /**
   * Imports a PDF into a brand-new LibreNotes notebook, preserving:
   * - Every page's exact dimensions and rotation
   * - All interactive PDF navigation links, tabs, buttons & macros (`/Link`, `/Widget`, `/GoTo`, `/Named`, `/URI`, `/GoToR`)
   * - Hierarchical PDF Table of Contents / Bookmarks (`/Outlines`)
   *
   * Uses batched persistence so even 800-page coursepacks/planners import rapidly.
   */
  async importPdfAsNewNotebook(
    store: NotebookStore,
    pdfBytes: Uint8Array,
    filename: string,
    folder = "",
  ): Promise<LoadedNotebook> {
    const cleanBase = sanitizeFilename(filename.replace(/\.pdf$/i, ""), "PDF Notebook");
    const info = await this.inspectPdf(pdfBytes, cleanBase);
    if (info.pageCount === 0) {
      throw new Error("PDF contains no pages.");
    }

    const first = info.pages[0];
    const orientation = orientationOf(first.viewWidth, first.viewHeight);

    const loaded = await store.createNotebook({
      title: cleanBase,
      folder,
      orientation,
      pageSize: "custom",
      template: { kind: "pdf", paperTint: "white" },
      tags: ["pdf"],
      initialPageCount: 1,
    });

    const relPdfPath = await store.saveAttachment(
      loaded.handle.dirPath,
      `${cleanBase}.pdf`,
      pdfBytes,
    );

    if (info.outline.length > 0) {
      loaded.handle.metadata.pdfOutline = info.outline;
    }

    // Generate crisp first-page cover thumbnail so the PDF shows its own cover on the Library shelf
    const coverThumb = await this.renderPdfCoverThumbnail(pdfBytes, 440);
    if (coverThumb) {
      loaded.handle.metadata.cover = {
        ...loaded.handle.metadata.cover,
        style: "custom",
        customImageDataUrl: coverThumb,
      };
    }

    // Configure page 1 (including extracted PDF navigation links/macros)
    const p1 = loaded.pages[0];
    p1.width = first.viewWidth;
    p1.height = first.viewHeight;
    p1.orientation = orientation;
    p1.sizePreset = "custom";
    p1.template = { kind: "pdf", paperTint: "white" };
    p1.pdfBackground = {
      pdfPath: relPdfPath,
      pdfPageNumber: 1,
      rotation: first.rotation,
    };
    if (first.links.length > 0) {
      p1.pdfLinks = first.links;
    }
    await store.savePage(loaded.handle, p1, loaded.pages, loaded.index, { syncMarkdown: false });

    // Batched append for all remaining PDF pages (single metadata write at the end!)
    if (info.pages.length > 1) {
      const specs = info.pages.slice(1).map((pi) => ({
        sizePreset: "custom" as const,
        orientation: orientationOf(pi.viewWidth, pi.viewHeight),
        customDimensions: { width: pi.viewWidth, height: pi.viewHeight },
        template: { kind: "pdf" as const, paperTint: "white" as const },
        pdfBackground: {
          pdfPath: relPdfPath,
          pdfPageNumber: pi.pageNumber,
          rotation: pi.rotation,
        },
        pdfLinks: pi.links.length > 0 ? pi.links : undefined,
      }));
      await store.addPagesBatch(loaded.handle, loaded.pages, specs, undefined, {
        syncMarkdown: false,
      });
    } else if (info.outline.length > 0 || Boolean(coverThumb)) {
      await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
    }

    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    return loaded;
  }

  /**
   * Appends all pages (and extracted interactive links/outlines) of a PDF into an existing notebook.
   */
  async appendPdfToNotebook(
    store: NotebookStore,
    handle: NotebookHandle,
    pages: PageData[],
    pdfBytes: Uint8Array,
    filename: string,
    insertIndex?: number,
  ): Promise<PageData[]> {
    const info = await this.inspectPdf(pdfBytes, filename);
    const relPdfPath = await store.saveAttachment(handle.dirPath, filename, pdfBytes);

    if (info.outline.length > 0) {
      handle.metadata.pdfOutline = [...(handle.metadata.pdfOutline ?? []), ...info.outline];
    }

    const specs = info.pages.map((pi) => ({
      sizePreset: "custom" as const,
      orientation: orientationOf(pi.viewWidth, pi.viewHeight),
      customDimensions: { width: pi.viewWidth, height: pi.viewHeight },
      template: { kind: "pdf" as const, paperTint: "white" as const },
      pdfBackground: {
        pdfPath: relPdfPath,
        pdfPageNumber: pi.pageNumber,
        rotation: pi.rotation,
      },
      pdfLinks: pi.links.length > 0 ? pi.links : undefined,
    }));

    return store.addPagesBatch(handle, pages, specs, insertIndex);
  }

  private async resolvePdfJs(): Promise<PdfJsLibGlobal | null> {
    if (typeof window === "undefined" || typeof document === "undefined") return null;
    const existing = (window as unknown as { pdfjsLib?: PdfJsLibGlobal }).pdfjsLib;
    if (existing && typeof existing.getDocument === "function") {
      return existing;
    }
    try {
      const loaded = (await loadPdfJs()) as PdfJsLibGlobal | null | undefined;
      if (loaded && typeof loaded.getDocument === "function") {
        return loaded;
      }
      const afterLoad = (window as unknown as { pdfjsLib?: PdfJsLibGlobal }).pdfjsLib;
      if (afterLoad && typeof afterLoad.getDocument === "function") {
        return afterLoad;
      }
    } catch {
      // PDF.js unavailable in headless/test environment
    }
    return null;
  }

  /**
   * The words printed on a PDF page, positioned on a notebook page of the given size.
   * Empty when the page has no text (a scan); null when the PDF could not be read.
   */
  async readPageWords(
    pdfBytes: Uint8Array,
    pageNumber: number,
    pageWidth: number,
    pageHeight: number,
    cacheKey: string,
  ): Promise<PdfWord[] | null> {
    const pdfjs = await this.resolvePdfJs();
    if (!pdfjs) return null;
    try {
      let pdfDoc = this.pdfJsDocCache.get(cacheKey);
      if (!pdfDoc) {
        pdfDoc = await pdfjs.getDocument({ data: pdfBytes.slice() }).promise;
        this.rememberPdfDoc(cacheKey, pdfDoc);
      }
      const page = await pdfDoc.getPage(pageNumber);
      const content = await page.getTextContent();
      const ctx = createEl("canvas").getContext("2d");
      const measure = ctx
        ? (text: string, family: string) => {
            ctx.font = `100px ${family}`;
            return ctx.measureText(text).width;
          }
        : undefined;
      return buildPdfWords(content, page.getViewport({ scale: 1 }), pageWidth, pageHeight, measure);
    } catch {
      return null;
    }
  }

  /**
   * Renders a PDF page onto an offscreen canvas using Obsidian's bundled offline PDF.js
   * (`loadPdfJs` / `window.pdfjsLib`), caching the parsed PDF document handle by `cacheKey`
   * so tab/link jumping across large 700+ page PDFs stays instantaneous.
   */
  async renderPdfPageToCanvas(
    pdfBytes: Uint8Array,
    pageNumber: number,
    scale = 2.0,
    cacheKey?: string,
  ): Promise<HTMLCanvasElement | null> {
    const pdfjs = await this.resolvePdfJs();
    if (!pdfjs) return null;

    try {
      let pdfDoc = cacheKey ? this.pdfJsDocCache.get(cacheKey) : undefined;
      if (!pdfDoc) {
        const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
        pdfDoc = await loadingTask.promise;
        if (cacheKey) {
          this.rememberPdfDoc(cacheKey, pdfDoc);
        }
      }

      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = createEl("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      await page.render({ canvasContext: ctx, viewport }).promise;
      return canvas;
    } catch {
      if (cacheKey) this.pdfJsDocCache.delete(cacheKey);
      return null;
    }
  }

  /**
   * Renders page 1 of a PDF as a compact JPEG data URL suitable for a Library bookshelf cover.
   */
  /**
   * Renders the first page of a PDF to a transparent PNG (e.g. vector stickers), or null when
   * PDF rendering is unavailable (outside Obsidian).
   */
  async renderPdfToPng(pdfBytes: Uint8Array, targetWidth: number): Promise<Uint8Array | null> {
    const pdfjs = await this.resolvePdfJs();
    if (!pdfjs) return null;
    try {
      const pdfDoc = await pdfjs.getDocument({ data: pdfBytes.slice() }).promise;
      try {
        const page = await pdfDoc.getPage(1);
        const baseVp = page.getViewport({ scale: 1.0 });
        const scale = Math.min(8, Math.max(0.25, targetWidth / Math.max(1, baseVp.width)));
        const viewport = page.getViewport({ scale });
        const canvas = createEl("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      } finally {
        try {
          await pdfDoc.destroy?.();
        } catch {
          // ignore cleanup
        }
      }
    } catch {
      return null;
    }
  }

  async renderPdfCoverThumbnail(
    pdfBytes: Uint8Array,
    targetWidth = 440,
    cacheKey?: string,
  ): Promise<string | null> {
    const pdfjs = await this.resolvePdfJs();
    if (!pdfjs) return null;

    try {
      let pdfDoc = cacheKey ? this.pdfJsDocCache.get(cacheKey) : undefined;
      let ownedDoc = false;
      if (!pdfDoc) {
        const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
        pdfDoc = await loadingTask.promise;
        if (cacheKey) {
          this.rememberPdfDoc(cacheKey, pdfDoc);
        } else {
          ownedDoc = true;
        }
      }

      const page = await pdfDoc.getPage(1);
      const baseVp = page.getViewport({ scale: 1.0 });
      const scale = Math.min(1.5, Math.max(0.3, targetWidth / Math.max(1, baseVp.width)));
      const viewport = page.getViewport({ scale });
      const canvas = createEl("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      if (ownedDoc) {
        try {
          await pdfDoc.destroy?.();
        } catch {
          // ignore cleanup
        }
      }
      return dataUrl && dataUrl.startsWith("data:image/") ? dataUrl : null;
    } catch {
      if (cacheKey) this.pdfJsDocCache.delete(cacheKey);
      return null;
    }
  }

  /**
   * Downscales an already-rendered PDF page canvas into a compact JPEG cover thumbnail.
   */
  canvasToCoverThumbnail(source: HTMLCanvasElement, targetWidth = 440): string | null {
    if (typeof document === "undefined" || source.width <= 0 || source.height <= 0) return null;
    const scale = Math.min(1, targetWidth / source.width);
    const out = createEl("canvas");
    out.width = Math.max(1, Math.round(source.width * scale));
    out.height = Math.max(1, Math.round(source.height * scale));
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(source, 0, 0, out.width, out.height);
    const dataUrl = out.toDataURL("image/jpeg", 0.85);
    return dataUrl && dataUrl.startsWith("data:image/") ? dataUrl : null;
  }

  /**
   * Releases cached PDF.js document proxies (called when closing CanvasView).
   */
  clearCache(): void {
    for (const doc of this.pdfJsDocCache.values()) {
      try {
        void doc.destroy?.();
      } catch {
        // ignore cleanup error
      }
    }
    this.pdfJsDocCache.clear();
  }

  private rememberPdfDoc(key: string, doc: PdfJsDocProxy): void {
    if (this.pdfJsDocCache.size >= this.maxCachedDocs) {
      const oldestKey = this.pdfJsDocCache.keys().next().value;
      if (oldestKey) {
        const oldest = this.pdfJsDocCache.get(oldestKey);
        this.pdfJsDocCache.delete(oldestKey);
        try {
          void oldest?.destroy?.();
        } catch {
          // ignore
        }
      }
    }
    this.pdfJsDocCache.set(key, doc);
  }
}
