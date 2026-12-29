/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D } from "../types/ink";
import type { PageData } from "../types/notebook";
import type { PageRenderer, RenderOverlayState } from "../canvas/PageRenderer";
import { Viewport } from "../canvas/Viewport";
import { resolvePaperPalette } from "../templates/TemplateRenderer";

/** Longest side of a snip, so a huge area of an infinite board stays within canvas limits. */
const MAX_SNIP_PX = 4096;
const MIN_SNIP_PT = 8;

/** The part of `box` that can be snipped: inside the page, or anywhere on an infinite canvas. */
export function snipRegion(page: PageData, box: BoundingBox, padding = 0): BoundingBox | null {
  const infinite = page.sizePreset === "infinite";
  const lo = infinite ? -Infinity : 0;
  const region = {
    minX: Math.max(lo, box.minX - padding),
    minY: Math.max(lo, box.minY - padding),
    maxX: Math.min(infinite ? Infinity : page.width, box.maxX + padding),
    maxY: Math.min(infinite ? Infinity : page.height, box.maxY + padding),
  };
  if (region.maxX - region.minX < MIN_SNIP_PT || region.maxY - region.minY < MIN_SNIP_PT) return null;
  return region;
}

export function snipScale(region: BoundingBox, wanted = 3): number {
  const longest = Math.max(region.maxX - region.minX, region.maxY - region.minY);
  return Math.min(wanted, MAX_SNIP_PX / longest);
}

export function snipFileName(date: Date, unique: string): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const time = `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
  return `snip-${day}-${time}-${unique}.png`;
}

export function boxFromCorners(a: Point2D, b: Point2D): BoundingBox {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/** Renders one region of a page (paper, PDF, pictures and ink) to PNG bytes, turned as the page is shown. */
export async function renderSnip(
  renderer: PageRenderer,
  page: PageData,
  region: BoundingBox,
  assets: Pick<RenderOverlayState, "pdfBackgroundImage" | "coverBackgroundImage" | "imageCache" | "hiddenStrokeIds">,
): Promise<Uint8Array | null> {
  const scale = snipScale(region);
  const canvas = createEl("canvas");
  const view = new Viewport();
  view.setPage(page);
  const a = view.worldToShown(region.minX, region.minY);
  const b = view.worldToShown(region.maxX, region.maxY);
  canvas.width = Math.max(1, Math.round(Math.abs(b.x - a.x) * scale));
  canvas.height = Math.max(1, Math.round(Math.abs(b.y - a.y) * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = resolvePaperPalette(page.template).background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -Math.min(a.x, b.x) * scale, -Math.min(a.y, b.y) * scale);
  ctx.transform(...view.canvasTransform(1));
  renderer.renderPage(ctx, page, region, assets);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
