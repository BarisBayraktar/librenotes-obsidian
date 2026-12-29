/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PageData } from "../types/notebook";
import type { PageRenderer, RenderOverlayState } from "./PageRenderer";
import type { Viewport } from "./Viewport";

/**
 * Offscreen static-layer cache so active pen strokes render at 60–120fps without
 * re-rasterizing thousands of committed strokes on every pointermove event.
 */
export class TileRenderer {
  private offscreen: HTMLCanvasElement | null = null;
  private cachedPageId: string | null = null;
  private cachedZoom = -1;
  private cachedOffsetX = -1;
  private cachedOffsetY = -1;
  private cachedWidth = -1;
  private cachedHeight = -1;
  private cachedHidden: ReadonlySet<string> | null = null;
  private cachedHiddenCount = 0;
  private cachedSkipId: string | null = null;
  private dirty = true;

  constructor(private readonly pageRenderer: PageRenderer) {}

  markDirty(): void {
    this.dirty = true;
    this.pageRenderer.invalidateIndex();
  }

  /**
   * Renders static page content into an offscreen cache when dirty/moved, then blits it
   * and paints only the live active stroke & interactive overlays on top.
   */
  renderFrame(
    targetCtx: CanvasRenderingContext2D,
    canvasWidthCss: number,
    canvasHeightCss: number,
    dpr: number,
    page: PageData,
    viewport: Viewport,
    overlay: RenderOverlayState,
  ): void {
    const pixelW = Math.max(1, Math.round(canvasWidthCss * dpr));
    const pixelH = Math.max(1, Math.round(canvasHeightCss * dpr));

    const hidden = overlay.hiddenStrokeIds ?? null;
    const skipId = overlay.skipElementId ?? null;
    const needsStaticRedraw =
      this.dirty ||
      !this.offscreen ||
      this.cachedPageId !== page.id ||
      this.cachedWidth !== pixelW ||
      this.cachedHeight !== pixelH ||
      Math.abs(this.cachedZoom - viewport.zoom) > 1e-4 ||
      Math.abs(this.cachedOffsetX - viewport.offsetX) > 0.25 ||
      Math.abs(this.cachedOffsetY - viewport.offsetY) > 0.25 ||
      // The set of hidden strokes shrinks in place while a derivation is revealed
      this.cachedHidden !== hidden ||
      this.cachedHiddenCount !== (hidden?.size ?? 0) ||
      this.cachedSkipId !== skipId ||
      Boolean(overlay.audioPlayback?.isPlaying);

    if (typeof document !== "undefined" && needsStaticRedraw) {
      if (!this.offscreen) {
        this.offscreen = createEl("canvas");
      }
      if (this.offscreen.width !== pixelW || this.offscreen.height !== pixelH) {
        this.offscreen.width = pixelW;
        this.offscreen.height = pixelH;
      }
      const octx = this.offscreen.getContext("2d");
      if (octx) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, pixelW, pixelH);
        octx.setTransform(
          viewport.zoom * dpr,
          0,
          0,
          viewport.zoom * dpr,
          viewport.offsetX * dpr,
          viewport.offsetY * dpr,
        );
        const visibleBounds = viewport.getVisibleWorldBounds(canvasWidthCss, canvasHeightCss);
        this.pageRenderer.renderPage(octx, page, visibleBounds, {
          pdfBackgroundImage: overlay.pdfBackgroundImage,
          coverBackgroundImage: overlay.coverBackgroundImage,
          imageCache: overlay.imageCache,
          audioPlayback: overlay.audioPlayback,
          searchHighlights: overlay.searchHighlights,
          showPdfLinkOverlays: overlay.showPdfLinkOverlays,
          hoveredPdfLinkId: overlay.hoveredPdfLinkId,
          hiddenStrokeIds: hidden,
          skipElementId: skipId,
        });
      }
      this.cachedPageId = page.id;
      this.cachedZoom = viewport.zoom;
      this.cachedOffsetX = viewport.offsetX;
      this.cachedOffsetY = viewport.offsetY;
      this.cachedWidth = pixelW;
      this.cachedHeight = pixelH;
      this.cachedHidden = hidden;
      this.cachedHiddenCount = hidden?.size ?? 0;
      this.cachedSkipId = skipId;
      this.dirty = false;
    }

    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.clearRect(0, 0, pixelW, pixelH);

    if (this.offscreen) {
      targetCtx.drawImage(this.offscreen, 0, 0);
    }

    // Paint dynamic overlays (active stroke, selection box, lasso, ruler, hover ring)
    targetCtx.setTransform(
      viewport.zoom * dpr,
      0,
      0,
      viewport.zoom * dpr,
      viewport.offsetX * dpr,
      viewport.offsetY * dpr,
    );

    if (
      overlay.activeStroke ||
      overlay.draftTape ||
      overlay.selection?.bbox ||
      (overlay.textSelection && overlay.textSelection.length > 0) ||
      (overlay.lassoPath && overlay.lassoPath.length >= 2) ||
      overlay.ruler?.getState().visible ||
      overlay.stylusHover?.active
    ) {
      // Draw only the interactive overlays directly over the cached static layer
      const visibleBounds = viewport.getVisibleWorldBounds(canvasWidthCss, canvasHeightCss);
      if (!this.offscreen) {
        this.pageRenderer.renderPage(targetCtx, page, visibleBounds, overlay);
      } else {
        // Render only lightweight overlay elements
        this.renderDynamicOverlayOnly(targetCtx, overlay);
      }
    }
  }

  private renderDynamicOverlayOnly(
    ctx: CanvasRenderingContext2D,
    overlay: RenderOverlayState,
  ): void {
    // Reuse PageRenderer's brush / overlay rendering via a minimal empty-page pass if needed
    const emptyPage: PageData = {
      formatVersion: 1,
      id: "__overlay__",
      pageNumber: 1,
      width: 100000,
      height: 100000,
      orientation: "portrait",
      sizePreset: "infinite",
      template: { kind: "blank", paperTint: "custom", customPaperColor: "transparent" },
      rotation: 0,
      strokes: [],
      elements: [],
      createdAt: 0,
      updatedAt: 0,
    };
    this.pageRenderer.renderPage(
      ctx,
      emptyPage,
      { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 },
      {
        activeStroke: overlay.activeStroke,
        draftTape: overlay.draftTape,
        lassoPath: overlay.lassoPath,
        textSelection: overlay.textSelection,
        selection: overlay.selection,
        ruler: overlay.ruler,
        stylusHover: overlay.stylusHover,
        hoverWorldPos: overlay.hoverWorldPos,
        activeToolBrushRadius: overlay.activeToolBrushRadius,
      },
    );
  }
}
