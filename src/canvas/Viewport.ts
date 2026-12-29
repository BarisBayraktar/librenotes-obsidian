/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D } from "../types/ink";
import { clamp } from "../utils/math";

export interface ViewportState {
  /** Pan offset in screen CSS pixels */
  offsetX: number;
  offsetY: number;
  /** Zoom scale (1.0 = 100%) */
  zoom: number;
  minZoom: number;
  maxZoom: number;
}

/**
 * 2D Camera / Viewport controller for paginated, vertical-scroll, and infinite canvases.
 */
export class Viewport {
  public offsetX = 0;
  public offsetY = 0;
  public zoom = 1.0;
  public readonly minZoom = 0.2;
  public readonly maxZoom = 6.0;

  screenToWorld(screenX: number, screenY: number): Point2D {
    return {
      x: (screenX - this.offsetX) / this.zoom,
      y: (screenY - this.offsetY) / this.zoom,
    };
  }

  worldToScreen(worldX: number, worldY: number): Point2D {
    return {
      x: worldX * this.zoom + this.offsetX,
      y: worldY * this.zoom + this.offsetY,
    };
  }

  /**
   * Returns the world-space bounding box currently visible in the canvas viewport.
   */
  getVisibleWorldBounds(canvasWidth: number, canvasHeight: number, padding = 32): BoundingBox {
    const tl = this.screenToWorld(-padding, -padding);
    const br = this.screenToWorld(canvasWidth + padding, canvasHeight + padding);
    return {
      minX: tl.x,
      minY: tl.y,
      maxX: br.x,
      maxY: br.y,
    };
  }

  panBy(dxScreen: number, dyScreen: number): void {
    this.offsetX += dxScreen;
    this.offsetY += dyScreen;
  }

  /**
   * Zooms smoothly around a focal point (e.g. cursor position or pinch midpoint).
   */
  zoomAt(newZoom: number, focalScreenX: number, focalScreenY: number): void {
    const clamped = clamp(newZoom, this.minZoom, this.maxZoom);
    const worldBefore = this.screenToWorld(focalScreenX, focalScreenY);
    this.zoom = clamped;
    this.offsetX = focalScreenX - worldBefore.x * this.zoom;
    this.offsetY = focalScreenY - worldBefore.y * this.zoom;
  }

  zoomByFactor(factor: number, focalScreenX: number, focalScreenY: number): void {
    this.zoomAt(this.zoom * factor, focalScreenX, focalScreenY);
  }

  /**
   * Fits a page cleanly to the available viewport width with margins.
   */
  fitToWidth(pageWidth: number, viewportWidth: number, marginPx = 28): void {
    const availW = Math.max(100, viewportWidth - marginPx * 2);
    this.zoom = clamp(availW / pageWidth, this.minZoom, this.maxZoom);
    this.offsetX = (viewportWidth - pageWidth * this.zoom) * 0.5;
    this.offsetY = marginPx;
  }

  /**
   * Fits an entire page inside the viewport centered horizontally and vertically.
   */
  fitToPage(
    pageWidth: number,
    pageHeight: number,
    viewportWidth: number,
    viewportHeight: number,
    marginPx = 28,
  ): void {
    const availW = Math.max(100, viewportWidth - marginPx * 2);
    const availH = Math.max(100, viewportHeight - marginPx * 2);
    this.zoom = clamp(Math.min(availW / pageWidth, availH / pageHeight), this.minZoom, this.maxZoom);
    this.offsetX = (viewportWidth - pageWidth * this.zoom) * 0.5;
    this.offsetY = Math.max(marginPx, (viewportHeight - pageHeight * this.zoom) * 0.5);
  }

  /** Centres a world-space box in the viewport, zooming so all of it is visible (at most 200%). */
  fitToBounds(box: BoundingBox, viewportWidth: number, viewportHeight: number, marginPx = 36): void {
    const w = Math.max(1, box.maxX - box.minX);
    const h = Math.max(1, box.maxY - box.minY);
    const availW = Math.max(100, viewportWidth - marginPx * 2);
    const availH = Math.max(100, viewportHeight - marginPx * 2);
    this.zoom = clamp(Math.min(availW / w, availH / h), this.minZoom, 2);
    this.offsetX = viewportWidth * 0.5 - (box.minX + w * 0.5) * this.zoom;
    this.offsetY = viewportHeight * 0.5 - (box.minY + h * 0.5) * this.zoom;
  }

  snapshot(): ViewportState {
    return {
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      zoom: this.zoom,
      minZoom: this.minZoom,
      maxZoom: this.maxZoom,
    };
  }
}
