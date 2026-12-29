/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Shared layout for imported documents (Markdown, LaTeX, OpenDocument text): a stream of
 * paragraphs, equations, pictures and page breaks is flowed onto A4 pages as editable text
 * boxes, equation boxes and images. Headings become page bookmarks for navigation.
 */

import type { LoadedNotebook, NotebookStore } from "../notebook/NotebookStore";
import type { Stroke } from "../types/ink";
import type { ImageElement, PageElement, RichTextParagraph, TextElement } from "../types/elements";
import type { PageBookmark } from "../types/notebook";
import { measureRichTextHeight, paragraphScale, paragraphsToPlainText } from "../canvas/RichText";
import { generateId } from "../utils/id";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { imageMime, jpegOrientation } from "../utils/image";

export type FlowBlock =
  | { kind: "text"; paras: RichTextParagraph[]; fontSize?: number; fontFamily?: string }
  | { kind: "math"; latex: string }
  | { kind: "image"; data: Uint8Array; name: string; width?: number; height?: number }
  | { kind: "pagebreak" }
  | { kind: "rule" };

export interface PageSpec {
  width: number;
  height: number;
  elements: PageElement[];
  strokes?: Stroke[];
  /** Page background colour (#rrggbb), white when absent */
  paperColor?: string;
  bookmark?: PageBookmark;
}

/** Saves a picture as an attachment; null when it was kept there but no browser can draw it. */
export type AttachFn = (data: Uint8Array, name: string) => Promise<string | null>;

/** Whether a browser can draw these bytes, and the name to keep them under (SVG is only typed by its name). */
export function pictureFile(data: Uint8Array, name: string): { name: string; drawable: boolean } {
  const mime = imageMime(data, name);
  if (mime === "image/svg+xml" && !/\.svg$/i.test(name)) return { name: `${name.replace(/\.[^./\\]*$/, "")}.svg`, drawable: true };
  if (mime !== "application/octet-stream") return { name, drawable: true };
  // Unrecognised bytes under a browser format's name get the benefit of the doubt, unless they are
  // a format no browser draws under the wrong name (TIFF, EMF, WMF, HEIC)
  const head = String.fromCharCode(...data.subarray(0, 44));
  const foreign = ["II*\0", "MM\0*", "\xd7\xcd\xc6\x9a", "\x01\0\t\0"].some((magic) => head.startsWith(magic)) || head.slice(40, 44) === " EMF" || head.slice(4, 8) === "ftyp";
  return { name, drawable: !foreign && /\.(png|jpe?g|gif|webp|bmp|avif|ico)$/i.test(name) };
}

export function unshownPicturesNote(count: number): string {
  return `${count} picture(s) in a format that can't be shown here (such as EMF, WMF or TIFF) were not placed on the pages; the original files are in the notebook's attachments folder.`;
}

const A4 = { width: 595, height: 842 };
const MARGIN_X = 56;
const MARGIN_Y = 60;
const DEFAULT_FONT = 12;
const MAX_PARA_CHARS = 1800;

function paraChars(p: RichTextParagraph): number {
  return p.runs.reduce((n, r) => n + r.text.length, 0);
}

/** Text height estimate; in Obsidian the canvas renderer re-measures each box exactly. */
export function estimateParagraphsHeight(paras: RichTextParagraph[], fontSize: number, width: number): number {
  let h = 12;
  for (const p of paras) {
    const size = fontSize * paragraphScale(p.style);
    const usable = Math.max(40, width - 16 - (p.indent ?? 0) * size * 1.4 - (p.list ? size * 1.35 : 0));
    const lines = Math.max(1, Math.ceil((paraChars(p) * size * 0.52) / usable));
    h += lines * size * 1.38 + (p.style && p.style !== "normal" && p.style !== "code" ? size * 0.4 : 0);
  }
  return h;
}

/** Splits very long paragraphs at word boundaries so a single paragraph never outgrows a page. */
function splitLongParagraph(p: RichTextParagraph): RichTextParagraph[] {
  if (paraChars(p) <= MAX_PARA_CHARS) return [p];
  const out: RichTextParagraph[] = [];
  let cur: RichTextParagraph = { ...p, runs: [] };
  let count = 0;
  for (const run of p.runs) {
    let text = run.text;
    while (text.length > 0) {
      const room = MAX_PARA_CHARS - count;
      if (text.length <= room) {
        cur.runs.push({ ...run, text });
        count += text.length;
        break;
      }
      let cut = text.lastIndexOf(" ", room);
      if (cut < room * 0.5) cut = room;
      cur.runs.push({ ...run, text: text.slice(0, cut) });
      out.push(cur);
      cur = { ...p, runs: [], list: undefined };
      count = 0;
      text = text.slice(cut).replace(/^ /, "");
    }
  }
  if (cur.runs.length) out.push(cur);
  return out;
}

function textElement(paras: RichTextParagraph[], x: number, y: number, width: number, fontSize: number, fontFamily: string, z: number): TextElement {
  const now = Date.now();
  const el: TextElement = {
    id: generateId("txt"),
    type: "text",
    content: paragraphsToPlainText(paras),
    paragraphs: paras,
    fontFamily,
    fontSize,
    color: "#111827",
    backgroundColor: "transparent",
    align: "left",
    isMarkdown: false,
    x,
    y,
    width,
    height: estimateParagraphsHeight(paras, fontSize, width),
    rotation: 0,
    zIndex: z,
    createdAt: now,
    updatedAt: now,
  };
  el.height = Math.max(16, Math.ceil(measureRichTextHeight(el)));
  return el;
}

export function mathElement(rawLatex: string, x: number, y: number, width: number, z: number, fontSize = 16): TextElement {
  const now = Date.now();
  // Source line breaks are not math line breaks; only \\ is
  const latex = rawLatex.replace(/\s*\n\s*/g, " ").trim();
  const lines = Math.max(1, formatLatexForCanvas(latex).split("\n").length);
  return {
    id: generateId("txt"),
    type: "text",
    content: `$$${latex}$$`,
    latex,
    fontFamily: "Georgia, serif",
    fontSize,
    color: "#111827",
    backgroundColor: "transparent",
    align: "left",
    isMarkdown: true,
    x,
    y,
    width,
    height: Math.ceil(lines * fontSize * 1.38 + 14),
    rotation: 0,
    zIndex: z,
    createdAt: now,
    updatedAt: now,
  };
}

/** Image size in pixels as it is shown, from the file's header (null when unknown). */
export function imageSize(data: Uint8Array): { width: number; height: number } | null {
  const size = headerSize(data);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

function headerSize(data: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  if (data.length > 24 && data[0] === 0x89 && data[1] === 0x50) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (data.length > 10 && data[0] === 0x47 && data[1] === 0x49) return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  if (data.length >= 26 && data[0] === 0x42 && data[1] === 0x4d) {
    if (dv.getUint32(14, true) === 12) return { width: dv.getUint16(18, true), height: dv.getUint16(20, true) };
    // A negative height only says the rows are stored top-down
    return { width: dv.getInt32(18, true), height: Math.abs(dv.getInt32(22, true)) };
  }
  if (data.length >= 30 && tag(0) === "RIFF" && tag(8) === "WEBP") {
    const u24 = (at: number) => data[at] | (data[at + 1] << 8) | (data[at + 2] << 16);
    if (tag(12) === "VP8X") return { width: u24(24) + 1, height: u24(27) + 1 };
    if (tag(12) === "VP8L") {
      const bits = dv.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
  }
  if (data[0] === 0xff && data[1] === 0xd8) {
    let i = 2;
    while (i + 9 < data.length) {
      if (data[i] !== 0xff) return null;
      const marker = data[i + 1];
      const len = (data[i + 2] << 8) | data[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (data[i + 5] << 8) | data[i + 6];
        const width = (data[i + 7] << 8) | data[i + 8];
        // Orientations 5 to 8 are quarter turns: browsers show the picture with its sides swapped
        return jpegOrientation(data) >= 5 ? { width: height, height: width } : { width, height };
      }
      i += 2 + len;
    }
    return null;
  }
  return svgSize(data);
}

/** An SVG's width and height in CSS pixels, else its viewBox. */
function svgSize(data: Uint8Array): { width: number; height: number } | null {
  const text = new TextDecoder("utf-8").decode(data.subarray(0, 65536));
  const at = text.indexOf("<svg");
  if (at < 0) return null;
  const end = text.indexOf(">", at);
  const tag = text.slice(at, end < 0 ? text.length : end);
  const units: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
  const length = (name: string): number => {
    const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px|pt|pc|in|cm|mm)?\\s*["']`).exec(tag);
    return m ? parseFloat(m[1]) * units[m[2] ?? ""] : NaN;
  };
  const width = length("width");
  const height = length("height");
  if (width > 0 && height > 0) return { width, height };
  const box = /\sviewBox\s*=\s*["']([^"']*)["']/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
  return box?.length === 4 && box[2] > 0 && box[3] > 0 ? { width: box[2], height: box[3] } : null;
}

/** Flows blocks onto A4 pages. */
export async function layoutFlow(blocks: FlowBlock[], attach: AttachFn): Promise<PageSpec[]> {
  const left = MARGIN_X;
  const width = A4.width - MARGIN_X * 2;
  const top = MARGIN_Y;
  const bottom = A4.height - MARGIN_Y;
  const pages: PageSpec[] = [];
  let page: PageSpec = { width: A4.width, height: A4.height, elements: [] };
  let y = top;
  let z = 0;
  const newPage = () => {
    pages.push(page);
    page = { width: A4.width, height: A4.height, elements: [] };
    y = top;
  };
  const mark = (p: RichTextParagraph) => {
    if (p.style !== "title" && p.style !== "h1") return;
    const title = paraChars(p) > 0 ? p.runs.map((r) => r.text).join("").trim() : "";
    if (!title) return;
    // A bare chapter number ("1", "IV.") reads better joined with the heading after it
    if (page.bookmark && /^(chapter\s+)?[\dIVXLC]+\.?$/i.test(page.bookmark.title)) {
      page.bookmark.title = `${page.bookmark.title} · ${title}`.slice(0, 80);
      return;
    }
    if (!page.bookmark) page.bookmark = { id: generateId("bm"), title: title.slice(0, 80), color: "#7c3aed", createdAt: Date.now() };
  };

  for (const block of blocks) {
    if (block.kind === "pagebreak") {
      if (page.elements.length > 0) newPage();
      continue;
    }
    if (block.kind === "rule") {
      y += 14;
      continue;
    }
    if (block.kind === "math") {
      const el = mathElement(block.latex, left, y, width, z++);
      if (y + el.height > bottom && page.elements.length > 0) {
        newPage();
        el.y = y;
      }
      page.elements.push(el);
      y += el.height + 8;
      continue;
    }
    if (block.kind === "image") {
      const src = await attach(block.data, block.name);
      if (src === null) continue;
      const px = imageSize(block.data);
      let w = block.width ?? (px ? px.width * 0.75 : width);
      let h = block.height ?? (px ? px.height * 0.75 : width * 0.6);
      const k = Math.min(1, width / w, ((bottom - top) * 0.9) / h);
      w *= k;
      h *= k;
      if (y + h > bottom && page.elements.length > 0) newPage();
      const now = Date.now();
      const el: ImageElement = {
        id: generateId("img"),
        type: "image",
        src,
        alt: block.name,
        opacity: 1,
        aspectLocked: true,
        x: left,
        y,
        width: w,
        height: h,
        rotation: 0,
        zIndex: z++,
        createdAt: now,
        updatedAt: now,
      };
      page.elements.push(el);
      y += h + 10;
      continue;
    }

    // Text: group paragraphs into one box per page run
    const fontSize = block.fontSize ?? DEFAULT_FONT;
    const fontFamily = block.fontFamily ?? "sans-serif";
    const paras = block.paras.flatMap(splitLongParagraph);
    let group: RichTextParagraph[] = [];
    let groupH = 12;
    const flush = () => {
      while (group.length > 0 && paraChars(group[group.length - 1]) === 0) group.pop();
      if (group.length === 0) return;
      const el = textElement(group, left, y, width, fontSize, fontFamily, z++);
      page.elements.push(el);
      y += el.height + 6;
      group = [];
      groupH = 12;
    };
    for (const p of paras) {
      if (group.length === 0 && paraChars(p) === 0) continue;
      const h = estimateParagraphsHeight([p], fontSize, width) - 12;
      if (y + groupH + h > bottom && (group.length > 0 || page.elements.length > 0)) {
        flush();
        newPage();
        if (paraChars(p) === 0) continue;
      }
      group.push(p);
      groupH += h;
      mark(p);
    }
    flush();
  }
  if (page.elements.length > 0 || pages.length === 0) pages.push(page);
  return pages;
}

export interface DocumentNotebookOptions {
  title: string;
  folder: string;
  tags: string[];
  description?: string;
}

/** Creates a notebook and writes the given pages into it (images saved as attachments). */
export async function createDocumentNotebook(
  store: NotebookStore,
  opts: DocumentNotebookOptions,
  build: (attach: AttachFn) => Promise<PageSpec[]>,
  /** Collects the names of pictures that were saved but cannot be shown */
  unshown: string[] = [],
): Promise<LoadedNotebook> {
  const loaded = await store.createNotebook({
    title: opts.title,
    folder: opts.folder,
    description: opts.description,
    pageSize: "custom",
    template: { kind: "blank", paperTint: "white" },
    tags: opts.tags,
    initialPageCount: 1,
  });
  const used = new Set<string>();
  const saved = new Map<Uint8Array, string | null>();
  const attach: AttachFn = async (data, original) => {
    const hit = saved.get(data);
    if (hit !== undefined) return hit;
    const { name, drawable } = pictureFile(data, original);
    const m = /^(.*?)(\.[A-Za-z0-9]{1,6})?$/.exec(name.split(/[\\/]/).pop() ?? "image");
    const stem = (m?.[1] ?? "image").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "image";
    const ext = m?.[2] ?? ".png";
    let candidate = `${stem}${ext}`;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} ${n}${ext}`;
    used.add(candidate.toLowerCase());
    const rel = await store.saveAttachment(loaded.handle.dirPath, candidate, data);
    if (!drawable) unshown.push(candidate);
    saved.set(data, drawable ? rel : null);
    return drawable ? rel : null;
  };
  const specs = await build(attach);
  if (specs.length === 0) specs.push({ width: A4.width, height: A4.height, elements: [] });
  const toSpec = (s: PageSpec) => ({
    sizePreset: "custom" as const,
    orientation: s.width > s.height ? ("landscape" as const) : ("portrait" as const),
    customDimensions: { width: s.width, height: s.height },
    template: s.paperColor
      ? { kind: "blank" as const, paperTint: "custom" as const, customPaperColor: s.paperColor }
      : { kind: "blank" as const, paperTint: "white" as const },
    elements: s.elements,
    strokes: s.strokes ?? [],
    bookmark: s.bookmark,
  });
  const [first, ...rest] = specs.map(toSpec);
  const p1 = loaded.pages[0];
  p1.width = first.customDimensions.width;
  p1.height = first.customDimensions.height;
  p1.orientation = first.orientation;
  p1.sizePreset = "custom";
  p1.template = first.template;
  p1.elements = first.elements;
  p1.strokes = first.strokes;
  if (first.bookmark) p1.bookmark = first.bookmark;
  await store.savePage(loaded.handle, p1, loaded.pages, loaded.index, { syncMarkdown: false });
  await store.addPagesBatch(loaded.handle, loaded.pages, rest, undefined, { syncMarkdown: false });
  await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
  return loaded;
}
