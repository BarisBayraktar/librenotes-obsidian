/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PDFDocument } from "pdf-lib";
import type { LoadedNotebook, NotebookHandle, NotebookStore } from "../notebook/NotebookStore";
import type { PageData, PdfLinkRegion, PdfOutlineNode } from "../types/notebook";
import { sanitizeFilename } from "../utils/sanitize";
import { extractPdfMacrosFromDocument, type ExtractedPdfMacros } from "./PdfMacroParser";

export interface PdfPageInfo {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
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
  getViewport: (opts: { scale: number }) => { width: number; height: number };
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
      return {
        pageNumber,
        width: Math.max(100, width),
        height: Math.max(100, height),
        rotation: ((rot % 360) + 360) % 360,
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
    const orientation = first.width > first.height ? "landscape" : "portrait";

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

    // Configure page 1 (including extracted PDF navigation links/macros)
    const p1 = loaded.pages[0];
    p1.width = first.width;
    p1.height = first.height;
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
        orientation: (pi.width > pi.height ? "landscape" : "portrait") as "landscape" | "portrait",
        customDimensions: { width: pi.width, height: pi.height },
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
    } else if (info.outline.length > 0) {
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
      orientation: (pi.width > pi.height ? "landscape" : "portrait") as "landscape" | "portrait",
      customDimensions: { width: pi.width, height: pi.height },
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

  /**
   * Renders a PDF page onto an offscreen canvas using Obsidian's bundled offline PDF.js
   * (`window.pdfjsLib`), caching the parsed PDF document handle by `cacheKey` so tab/link
   * jumping across large 700+ page PDFs stays instantaneous.
   */
  async renderPdfPageToCanvas(
    pdfBytes: Uint8Array,
    pageNumber: number,
    scale = 2.0,
    cacheKey?: string,
  ): Promise<HTMLCanvasElement | null> {
    if (typeof window === "undefined" || typeof document === "undefined") return null;
    const pdfjs = (window as unknown as { pdfjsLib?: PdfJsLibGlobal }).pdfjsLib;
    if (!pdfjs || typeof pdfjs.getDocument !== "function") {
      return null;
    }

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
      const canvas = document.createElement("canvas");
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
