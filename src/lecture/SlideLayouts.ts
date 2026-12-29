/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Slides + notes layouts, applied once to a freshly imported slide deck:
 * - Annotate: slides stay as they are (write over them).
 * - Side notes: each page is twice as wide; the slide sits on the left, your paper on the right.
 * - Interleaved: a notes page follows every slide.
 */

import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { LoadedNotebook, NotebookStore } from "../notebook/NotebookStore";
import type { PageTemplateConfig, SlideLayout } from "../types/notebook";
import type { ImageElement } from "../types/elements";
import { generateId } from "../utils/id";
import { joinVaultPath } from "../utils/sanitize";

export interface SlideRenderer {
  renderPdfPageToCanvas(pdfBytes: Uint8Array, pageNumber: number, scale?: number, cacheKey?: string): Promise<HTMLCanvasElement | null>;
  clearCache?(): void;
}

export async function applySlideLayout(
  layout: SlideLayout,
  store: NotebookStore,
  fs: FileSystemAdapter,
  loaded: LoadedNotebook,
  paper: PageTemplateConfig,
  pdf: SlideRenderer,
): Promise<void> {
  if (layout === "interleaved") await interleaveNotesPages(store, loaded, paper);
  else if (layout === "side") {
    try {
      await sideBySide(store, fs, loaded, paper, pdf);
    } finally {
      pdf.clearCache?.();
    }
  }
  if (layout !== "annotate") {
    loaded.handle.metadata.defaultTemplate = { ...paper };
    await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
  }
}

/** Slide 1, notes, slide 2, notes… Notes pages match each slide's size. */
async function interleaveNotesPages(store: NotebookStore, loaded: LoadedNotebook, paper: PageTemplateConfig): Promise<void> {
  const slides = [...loaded.pages];
  // From the last slide backwards, so earlier insert positions stay valid
  for (let i = slides.length - 1; i >= 0; i--) {
    const slide = slides[i];
    const at = loaded.pages.indexOf(slide) + 1;
    await store.addPagesBatch(
      loaded.handle,
      loaded.pages,
      [{ template: { ...paper }, sizePreset: "custom", orientation: slide.orientation, customDimensions: { width: slide.width, height: slide.height } }],
      at,
      { syncMarkdown: false },
    );
  }
}

/**
 * Doubles each page's width. PDF slides are drawn into a locked picture on the left (so every
 * exporter shows them), and the page background becomes the chosen notes paper.
 */
async function sideBySide(
  store: NotebookStore,
  fs: FileSystemAdapter,
  loaded: LoadedNotebook,
  paper: PageTemplateConfig,
  pdf: SlideRenderer,
): Promise<void> {
  const dir = loaded.handle.dirPath;
  const pdfBytes = new Map<string, Uint8Array>();
  let n = 0;
  for (const page of loaded.pages) {
    n++;
    const w = page.width;
    const h = page.height;
    const ref = page.pdfBackground;
    if (ref) {
      let bytes = pdfBytes.get(ref.pdfPath);
      if (!bytes) {
        bytes = await fs.readBinary(joinVaultPath(dir, ref.pdfPath));
        pdfBytes.set(ref.pdfPath, bytes);
      }
      // The key reuses one opened document; without it each slide would open (and keep) another
      const canvas = await pdf.renderPdfPageToCanvas(bytes, ref.pdfPageNumber, Math.min(3, 1600 / Math.max(1, w)), ref.pdfPath);
      const png = canvas ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")) : null;
      if (png) {
        const rel = await store.saveAttachment(dir, `slide-${String(n).padStart(3, "0")}.png`, new Uint8Array(await png.arrayBuffer()));
        const img: ImageElement = {
          id: generateId("img"),
          type: "image",
          src: rel,
          alt: `Slide ${n}`,
          x: 0,
          y: 0,
          width: w,
          height: h,
          rotation: 0,
          zIndex: -1000,
          opacity: 1,
          aspectLocked: true,
          locked: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        page.elements.unshift(img);
        delete page.pdfBackground;
        page.template = { ...paper };
      } else {
        continue; // Could not draw this slide: leave the page as it was rather than stretch it
      }
    }
    // Pages from slides that are not PDFs (.odp, pictures) keep their own blank paper
    page.width = w * 2;
    page.sizePreset = "custom";
    page.orientation = "landscape";
    page.updatedAt = Date.now();
    await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
  }
}
