/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D } from "../types/ink";
import { computeBBox, mergeBBoxes } from "../utils/math";

/** The parts of a PDF.js text item used here. */
export interface PdfTextItem {
  str: string;
  dir?: string;
  /** Text matrix in PDF user space: advance direction (a, b), up direction (c, d), origin (e, f) */
  transform: number[];
  /** Advance width in PDF user space */
  width: number;
  hasEOL?: boolean;
  fontName?: string;
}

export interface PdfTextContent {
  /** Text items, possibly mixed with marked-content entries that carry no text */
  items: readonly unknown[];
  styles?: Record<string, { ascent?: number; descent?: number; fontFamily?: string } | undefined>;
}

/** One word (or fragment of one) printed on a PDF page, in page coordinates. */
export interface PdfWord {
  text: string;
  box: BoundingBox;
  /** Whitespace separates this word from the one before it */
  spaceBefore: boolean;
}

/** Inclusive range of word indexes, in reading order. */
export interface PdfWordRange {
  from: number;
  to: number;
}

type MeasureText = (text: string, fontFamily: string) => number;

function isTextItem(item: unknown): item is PdfTextItem {
  if (typeof item !== "object" || item === null) return false;
  const it = item as Partial<PdfTextItem>;
  return typeof it.str === "string" && Array.isArray(it.transform) && it.transform.length >= 6 && typeof it.width === "number";
}

/**
 * Splits PDF.js text into words with page-space boxes, keeping the PDF's own reading order.
 * PDF.js only gives a width per run of text, so positions inside a run come from `measure`,
 * scaled to the run's real width.
 */
export function buildPdfWords(
  content: PdfTextContent,
  viewport: { width: number; height: number; transform: readonly number[] },
  pageWidth: number,
  pageHeight: number,
  measure: MeasureText = (text) => text.length,
): PdfWord[] {
  const [va, vb, vc, vd, ve, vf] = viewport.transform;
  const kx = pageWidth / Math.max(1, viewport.width);
  const ky = pageHeight / Math.max(1, viewport.height);
  const toPage = (x: number, y: number): Point2D => ({
    x: (va * x + vc * y + ve) * kx,
    y: (vb * x + vd * y + vf) * ky,
  });

  const words: PdfWord[] = [];
  let pendingSpace = true;
  for (const item of content.items) {
    if (!isTextItem(item)) continue;
    const [a, b, c, d, e, f] = item.transform;
    const along = Math.hypot(a, b);
    const size = Math.hypot(c, d);
    if (item.str.trim().length === 0 || along < 1e-6 || size < 1e-6) {
      if (item.str.length > 0 || item.hasEOL) pendingSpace = true;
      continue;
    }
    const style = item.fontName ? content.styles?.[item.fontName] : undefined;
    const family = style?.fontFamily || "sans-serif";
    const ascent = style?.ascent && style.ascent > 0.4 && style.ascent < 1.3 ? style.ascent : 0.85;
    const descent = style?.descent && style.descent < 0 && style.descent > -0.6 ? style.descent : -0.22;
    const total = Math.max(1e-6, measure(item.str, family));

    for (const match of item.str.matchAll(/\S+/g)) {
      const start = (measure(item.str.slice(0, match.index), family) / total) * item.width;
      const end = (measure(item.str.slice(0, match.index + match[0].length), family) / total) * item.width;
      const [s0, s1] = item.dir === "rtl" ? [item.width - end, item.width - start] : [start, end];
      const corner = (s: number, up: number) =>
        toPage(e + (a / along) * s + c * up, f + (b / along) * s + d * up);
      const box = computeBBox([corner(s0, ascent), corner(s1, ascent), corner(s0, descent), corner(s1, descent)]);

      const prev = words[words.length - 1];
      let spaceBefore = pendingSpace || match.index > 0;
      if (!spaceBefore && prev) {
        // Neighbouring runs without a space character: a visible gap or a new line still separates words
        const gap = Math.max(box.minX - prev.box.maxX, prev.box.minX - box.maxX);
        spaceBefore = !sameLine(prev.box, box) || gap > (box.maxY - box.minY) * 0.18;
      }
      // PDFs store ligatures (ﬁ, ﬂ…) as single characters; copy them as ordinary letters
      const text = match[0].replace(/[\uFB00-\uFB06]/g, (ch) => ch.normalize("NFKC"));
      words.push({ text, box, spaceBefore });
      pendingSpace = false;
    }
    pendingSpace = Boolean(item.hasEOL) || /\s$/.test(item.str);
  }
  return words;
}

function sameLine(a: BoundingBox, b: BoundingBox): boolean {
  const overlap = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return overlap > Math.min(a.maxY - a.minY, b.maxY - b.minY) * 0.5;
}

/** Index of the word at `p`, or the nearest one within `maxDistance`; -1 when there is none. */
export function pdfWordAt(words: readonly PdfWord[], p: Point2D, maxDistance: number): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < words.length; i++) {
    const { box } = words[i];
    const dx = Math.max(box.minX - p.x, 0, p.x - box.maxX);
    const dy = Math.max(box.minY - p.y, 0, p.y - box.maxY);
    if (Math.hypot(dx, dy) > maxDistance) continue;
    // Being on the right line matters more than being horizontally close
    const d = Math.hypot(dx, dy * 3);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** Whole words between two points in reading order, or null when the drag did not touch text. */
export function selectPdfWords(words: readonly PdfWord[], from: Point2D, to: Point2D): PdfWordRange | null {
  const near = 24;
  const a = pdfWordAt(words, from, near);
  const b = pdfWordAt(words, to, near);
  if (a < 0 && b < 0) return null;
  // A drag may begin or end in a margin, but it has to touch text on at least one side
  const first = a >= 0 ? a : pdfWordAt(words, from, Infinity);
  const last = b >= 0 ? b : pdfWordAt(words, to, Infinity);
  return joinPieces(words, { from: Math.min(first, last), to: Math.max(first, last) });
}

/** Widens a range so it never cuts through a word the PDF stored in several pieces. */
export function joinPieces(words: readonly PdfWord[], range: PdfWordRange): PdfWordRange {
  let { from, to } = range;
  while (from > 0 && !words[from].spaceBefore) from--;
  while (to + 1 < words.length && !words[to + 1].spaceBefore) to++;
  return { from, to };
}

function linesOf(words: readonly PdfWord[], range: PdfWordRange): PdfWord[][] {
  const lines: PdfWord[][] = [];
  for (const word of words.slice(range.from, range.to + 1)) {
    const line = lines[lines.length - 1];
    const prev = line?.[line.length - 1];
    const height = word.box.maxY - word.box.minY;
    // Side by side but far apart is the next column (or table cell), not the same line
    // (in either direction, since right-to-left text continues to the left)
    const gap = prev ? Math.max(word.box.minX - prev.box.maxX, prev.box.minX - word.box.maxX) : Infinity;
    if (prev && sameLine(prev.box, word.box) && gap < height * 3) line.push(word);
    else lines.push([word]);
  }
  return lines;
}

/** One box per selected line, for drawing the selection and for highlights. */
export function pdfRangeRects(words: readonly PdfWord[], range: PdfWordRange): BoundingBox[] {
  return linesOf(words, range).map((line) => mergeBBoxes(line.map((w) => w.box)));
}

/**
 * Selected text, ready to paste into a note: wrapped lines are joined again (with words
 * hyphenated at a line end put back together); paragraphs and list items keep their breaks.
 */
export function pdfRangeText(words: readonly PdfWord[], range: PdfWordRange): string {
  let out = "";
  let prevBox: BoundingBox | null = null;
  for (const line of linesOf(words, range)) {
    const text = line.map((w, i) => (i > 0 && w.spaceBefore ? " " : "") + w.text).join("");
    const box = mergeBBoxes(line.map((w) => w.box));
    if (!prevBox) {
      out = text;
    } else {
      const height = Math.min(prevBox.maxY - prevBox.minY, box.maxY - box.minY);
      const isListItem = /^([•‣◦▪–*-]|\(?\d{1,3}[.)])(\s|$)/.test(text);
      if (box.minY - prevBox.maxY > height * 0.8) out += `\n\n${text}`;
      else if (isListItem) out += `\n${text}`;
      else if (/\p{Ll}[-\u00AD\u2010]$/u.test(out) && /^\p{Ll}/u.test(text)) out = out.slice(0, -1) + text;
      else out += line[0].spaceBefore ? ` ${text}` : text;
    }
    prevBox = box;
  }
  return out;
}
