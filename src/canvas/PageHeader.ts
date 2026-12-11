/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * OneNote-style page title at the top of the page (title only: no rule, no date).
 */

import type { PageData } from "../types/notebook";

/** Page-space geometry shared by the canvas header and the title field used to type it. */
export const PAGE_HEADER = {
  x: 40,
  /** Top of the title text box */
  top: 22,
  titleSize: 26,
  /** Bottom of the header area */
  bottom: 64,
} as const;

function isDarkPaper(page: PageData): boolean {
  return page.template.paperTint === "dark" || page.template.paperTint === "blueprint";
}

export function drawPageHeader(ctx: CanvasRenderingContext2D, page: PageData): void {
  const title = typeof page.title === "string" ? page.title.trim() : "";
  if (!title) return;
  const { x, top, titleSize } = PAGE_HEADER;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 ${titleSize}px sans-serif`;
  ctx.fillStyle = isDarkPaper(page) ? "#f1f5f9" : "#111827";
  ctx.fillText(title, x, top + titleSize * 1.05, Math.max(40, page.width - x * 2));
  ctx.restore();
}
