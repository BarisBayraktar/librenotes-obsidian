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

/** Page rotation in degrees → clockwise quarter turns, 0 to 3. */
export function quarterTurns(rotation: number | undefined): number {
  const turns = Math.round((Number.isFinite(rotation) ? rotation! : 0) / 90) % 4;
  return (turns + 4) % 4;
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

  // The page on screen. "World" is the page as it is stored; a turned page is only shown turned.
  private pageWidth = 0;
  private pageHeight = 0;
  /** Quarter turns clockwise (0–3) */
  private turns = 0;

  setPage(page: { width: number; height: number; rotation?: number }): void {
    this.pageWidth = page.width;
    this.pageHeight = page.height;
    this.turns = quarterTurns(page.rotation);
  }

  /** How far the page is turned, in degrees clockwise. */
  get rotation(): number {
    return this.turns * 90;
  }

  /** Page size as it is seen: width and height trade places on a page lying on its side. */
  get shownSize(): { width: number; height: number } {
    return this.turns % 2 === 1
      ? { width: this.pageHeight, height: this.pageWidth }
      : { width: this.pageWidth, height: this.pageHeight };
  }

  /** Stored page point → point on the page as it is seen, before zoom and pan. */
  worldToShown(x: number, y: number): Point2D {
    switch (this.turns) {
      case 1:
        return { x: this.pageHeight - y, y: x };
      case 2:
        return { x: this.pageWidth - x, y: this.pageHeight - y };
      case 3:
        return { x: y, y: this.pageWidth - x };
      default:
        return { x, y };
    }
  }

  private shownToWorld(u: number, v: number): Point2D {
    switch (this.turns) {
      case 1:
        return { x: v, y: this.pageHeight - u };
      case 2:
        return { x: this.pageWidth - u, y: this.pageHeight - v };
      case 3:
        return { x: this.pageWidth - v, y: u };
      default:
        return { x: u, y: v };
    }
  }

  screenToWorld(screenX: number, screenY: number): Point2D {
    return this.shownToWorld((screenX - this.offsetX) / this.zoom, (screenY - this.offsetY) / this.zoom);
  }

  worldToScreen(worldX: number, worldY: number): Point2D {
    const p = this.worldToShown(worldX, worldY);
    return { x: p.x * this.zoom + this.offsetX, y: p.y * this.zoom + this.offsetY };
  }

  /** A movement on screen (CSS pixels) as a movement on the stored page. */
  screenVectorToWorld(dx: number, dy: number): Point2D {
    const a = this.shownToWorld(0, 0);
    const b = this.shownToWorld(dx / this.zoom, dy / this.zoom);
    return { x: b.x - a.x, y: b.y - a.y };
  }

  /** Arguments for `ctx.setTransform`: draws stored page coordinates where they are seen. */
  canvasTransform(dpr: number): [number, number, number, number, number, number] {
    const o = this.worldToScreen(0, 0);
    const x = this.worldToShown(1, 0);
    const y = this.worldToShown(0, 1);
    const z = this.worldToShown(0, 0);
    const k = this.zoom * dpr;
    return [(x.x - z.x) * k, (x.y - z.y) * k, (y.x - z.x) * k, (y.y - z.y) * k, o.x * dpr, o.y * dpr];
  }

  /**
   * Returns the world-space bounding box currently visible in the canvas viewport.
   */
  getVisibleWorldBounds(canvasWidth: number, canvasHeight: number, padding = 32): BoundingBox {
    const tl = this.screenToWorld(-padding, -padding);
    const br = this.screenToWorld(canvasWidth + padding, canvasHeight + padding);
    return {
      minX: Math.min(tl.x, br.x),
      minY: Math.min(tl.y, br.y),
      maxX: Math.max(tl.x, br.x),
      maxY: Math.max(tl.y, br.y),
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
    const scale = clamped / this.zoom;
    this.zoom = clamped;
    this.offsetX = focalScreenX - (focalScreenX - this.offsetX) * scale;
    this.offsetY = focalScreenY - (focalScreenY - this.offsetY) * scale;
  }

  zoomByFactor(factor: number, focalScreenX: number, focalScreenY: number): void {
    this.zoomAt(this.zoom * factor, focalScreenX, focalScreenY);
  }

  /**
   * Fits a page cleanly to the available viewport width with margins. Sizes are as seen (`shownSize`).
   */
  fitToWidth(pageWidth: number, viewportWidth: number, marginPx = 28): void {
    const availW = Math.max(100, viewportWidth - marginPx * 2);
    this.zoom = clamp(availW / pageWidth, this.minZoom, this.maxZoom);
    this.offsetX = (viewportWidth - pageWidth * this.zoom) * 0.5;
    this.offsetY = marginPx;
  }

  /**
   * Fits an entire page (size as seen) inside the viewport centered horizontally and vertically.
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
    const a = this.worldToShown(box.minX, box.minY);
    const b = this.worldToShown(box.maxX, box.maxY);
    const minX = Math.min(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const w = Math.max(1, Math.abs(b.x - a.x));
    const h = Math.max(1, Math.abs(b.y - a.y));
    const availW = Math.max(100, viewportWidth - marginPx * 2);
    const availH = Math.max(100, viewportHeight - marginPx * 2);
    this.zoom = clamp(Math.min(availW / w, availH / h), this.minZoom, 2);
    this.offsetX = viewportWidth * 0.5 - (minX + w * 0.5) * this.zoom;
    this.offsetY = viewportHeight * 0.5 - (minY + h * 0.5) * this.zoom;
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
