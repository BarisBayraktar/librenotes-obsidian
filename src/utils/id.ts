/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

let monotonicCounter = 0;

/**
 * Generates a collision-resistant, URL/filename-safe unique ID without external deps.
 */
export function generateId(prefix = "ln"): string {
  monotonicCounter = (monotonicCounter + 1) & 0xffff;
  const now = Date.now().toString(36);
  const seq = monotonicCounter.toString(36).padStart(3, "0");

  let rand: string;
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } else {
    rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }
  return `${prefix}_${now}_${seq}_${rand}`;
}

/** File name for a page added later: "003-k3f9x1.ink". Two devices adding a page each must not pick the same name. */
export function newPageFilename(pageNumber: number): string {
  return formatPageFilename(pageNumber).replace(/\.ink$/, `-${generateId().slice(-6)}.ink`);
}

/**
 * Formats a 1-based page number into a sortable filename like "001.ink".
 */
export function formatPageFilename(pageNumber: number): string {
  const n = Math.max(1, Math.floor(pageNumber));
  return `${String(n).padStart(3, "0")}.ink`;
}
