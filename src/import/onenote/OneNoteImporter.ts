/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { LoadedNotebook, NotebookStore } from "../../notebook/NotebookStore";
import type { Stroke, StrokePoint } from "../../types/ink";
import type {
  ImageElement,
  PageElement,
  RichParagraphStyle,
  RichTextParagraph,
  TextElement,
  WikilinkElement,
} from "../../types/elements";
import type { PageBookmark, PageOrientation } from "../../types/notebook";
import { measureRichTextHeight, paragraphScale, paragraphsToPlainText } from "../../canvas/RichText";
import { computeBBox, simplifyStrokePoints } from "../../utils/math";
import { generateId } from "../../utils/id";
import { joinVaultPath } from "../../utils/sanitize";
import { imageMime } from "../../utils/image";
import { imageSize, pictureFile, unshownPicturesNote } from "../DocumentFlow";
import {
  INK_UNITS_PER_HALF_INCH,
  readOneNoteSection,
  type OneEmbeddedFile,
  type OneImage,
  type OneInk,
  type OneOutline,
  type OnePage,
  type OneParagraph,
} from "./OneNoteSection";

/** OneNote layout unit (half inch) → LibreNotes page points. */
const PT = 36;
/** OneNote ink unit (HIMETRIC, 0.01 mm) → points. */
const INK_PT = PT / INK_UNITS_PER_HALF_INCH;
/** Largest deviation (points, 0.05 mm) allowed when simplifying imported ink. */
const INK_SIMPLIFY_PT = 0.15;
const DEFAULT_FONT_PT = 11;
const MAX_PAGE_PT = 30000;

export interface OneNoteImportResult {
  notebook: LoadedNotebook;
  pages: number;
  strokes: number;
  paragraphs: number;
  images: number;
  files: number;
  notes: string[];
}

function imageExtension(data: Uint8Array): string {
  if (data[0] === 0x89 && data[1] === 0x50) return "png";
  if (data[0] === 0xff && data[1] === 0xd8) return "jpg";
  if (data[0] === 0x47 && data[1] === 0x49) return "gif";
  if (data[0] === 0x42 && data[1] === 0x4d) return "bmp";
  const mime = imageMime(data);
  return mime === "image/svg+xml" ? "svg" : mime === "image/webp" ? "webp" : "bin";
}

function mapStyle(style: string | undefined): RichParagraphStyle | undefined {
  switch ((style ?? "").toLowerCase()) {
    case "pagetitle":
      return "title";
    case "h1":
      return "h1";
    case "h2":
      return "h2";
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return "h3";
    case "code":
      return "code";
    case "quote":
    case "cite":
      return "quote";
    default:
      return undefined;
  }
}

/** Converts OneNote paragraphs to LibreNotes rich paragraphs (vertical tabs become new paragraphs). */
function toRichParagraphs(paragraphs: OneParagraph[]): { paras: RichTextParagraph[]; fontSize: number } {
  const sizeVotes = new Map<number, number>();
  const paras: RichTextParagraph[] = [];
  for (const p of paragraphs) {
    let current: RichTextParagraph = { runs: [] };
    const start = (first: boolean): RichTextParagraph => {
      const para: RichTextParagraph = { runs: [] };
      const style = mapStyle(p.style);
      if (style) para.style = style;
      if (first && p.list) para.list = p.list;
      if (p.level > 0) para.indent = Math.min(6, p.level);
      return para;
    };
    current = start(true);
    for (const run of p.runs) {
      if (run.fontSize) sizeVotes.set(run.fontSize, (sizeVotes.get(run.fontSize) ?? 0) + run.text.length);
      const pieces = run.text.split("\n");
      pieces.forEach((piece, i) => {
        if (i > 0) {
          paras.push(current);
          current = start(false);
        }
        if (!piece) return;
        current.runs.push({
          text: piece,
          ...(run.bold ? { bold: true } : {}),
          ...(run.italic ? { italic: true } : {}),
          ...(run.underline || run.url ? { underline: true } : {}),
          ...(run.strike ? { strike: true } : {}),
          ...(run.color ? { color: run.color } : run.url ? { color: "#2563eb" } : {}),
          ...(run.highlight ? { highlight: run.highlight } : {}),
        });
      });
    }
    paras.push(current);
  }
  let fontSize = DEFAULT_FONT_PT;
  let best = -1;
  for (const [size, votes] of sizeVotes) {
    if (votes > best) {
      best = votes;
      fontSize = size;
    }
  }
  return { paras, fontSize: Math.max(6, Math.min(72, fontSize)) };
}

/** Text height estimate (the canvas re-measures at render time; this only drives layout). */
function estimateTextHeight(paras: RichTextParagraph[], fontSize: number, width: number): number {
  let h = 12;
  for (const p of paras) {
    const size = fontSize * paragraphScale(p.style);
    const chars = p.runs.reduce((n, r) => n + r.text.length, 0);
    const usable = Math.max(40, width - 16 - (p.indent ?? 0) * size * 1.4 - (p.list ? size * 1.35 : 0));
    const lines = Math.max(1, Math.ceil((chars * size * 0.5) / usable));
    h += lines * size * 1.38;
  }
  return h;
}

class PageBuilder {
  elements: PageElement[] = [];
  strokes: Stroke[] = [];
  right = 0;
  bottom = 0;
  paragraphs = 0;
  images = 0;
  files = 0;
  private z = 0;
  constructor(private readonly attach: (kind: "image" | "file", data: Uint8Array, name: string) => Promise<string | null>) {}

  private extend(x: number, y: number, w: number, h: number): void {
    this.right = Math.max(this.right, x + w);
    this.bottom = Math.max(this.bottom, y + h);
  }

  text(x: number, y: number, width: number, paragraphs: OneParagraph[], forceStyle?: RichParagraphStyle): number {
    const { paras, fontSize } = toRichParagraphs(paragraphs);
    // Keep blank lines between paragraphs (they are OneNote spacing); trim them at the edges
    let start = 0;
    let end = paras.length;
    while (start < end && paras[start].runs.length === 0) start++;
    while (end > start && paras[end - 1].runs.length === 0) end--;
    const visible = paras.slice(start, end);
    if (visible.length === 0) return 0;
    if (forceStyle) for (const p of visible) p.style = forceStyle;
    const height = estimateTextHeight(visible, fontSize, width);
    const now = Date.now();
    const el: TextElement = {
      id: generateId("txt"),
      type: "text",
      content: paragraphsToPlainText(visible),
      paragraphs: visible,
      fontFamily: "sans-serif",
      fontSize,
      color: "#111827",
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: false,
      x,
      y,
      width,
      height,
      rotation: 0,
      zIndex: this.z++,
      createdAt: now,
      updatedAt: now,
    };
    // In Obsidian, measure with the canvas renderer's own layout so the flow matches what is drawn
    el.height = Math.max(16, Math.ceil(measureRichTextHeight(el)));
    this.elements.push(el);
    this.paragraphs += visible.filter((p) => p.runs.length > 0).length;
    this.extend(x, y, width, el.height);
    return el.height;
  }

  async image(img: OneImage, x: number, y: number): Promise<number> {
    const src = await this.attach("image", img.data, img.filename ?? "image");
    if (src === null) return 0;
    // A missing side follows the picture's own shape
    const size = imageSize(img.data);
    const ratio = size ? size.height / size.width : 2 / 3;
    const w = Math.max(8, (img.width ?? (img.height !== null ? img.height / ratio : 6)) * PT);
    const h = Math.max(8, img.height !== null ? img.height * PT : w * ratio);
    const now = Date.now();
    const el: ImageElement = {
      id: generateId("img"),
      type: "image",
      src,
      alt: img.filename ?? "OneNote image",
      opacity: 1,
      aspectLocked: true,
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      zIndex: img.isBackground ? -1 : this.z++,
      createdAt: now,
      updatedAt: now,
    };
    this.elements.push(el);
    this.images++;
    this.extend(x, y, w, h);
    return h;
  }

  async file(file: OneEmbeddedFile, x: number, y: number, notebookDir: string): Promise<number> {
    const rel = (await this.attach("file", file.data, file.name))!;
    const now = Date.now();
    const label = `📎 ${file.name}`;
    const el: WikilinkElement = {
      id: generateId("lnk"),
      type: "wikilink",
      target: joinVaultPath(notebookDir, rel),
      alias: label,
      color: "#2563eb",
      x,
      y,
      width: Math.min(420, Math.max(140, label.length * 7 + 32)),
      height: 28,
      rotation: 0,
      zIndex: this.z++,
      createdAt: now,
      updatedAt: now,
    };
    this.elements.push(el);
    this.files++;
    this.extend(x, y, el.width, el.height);
    return el.height;
  }

  ink(ink: OneInk, originX: number, originY: number, relative: boolean): void {
    let minX = 0;
    let minY = 0;
    if (relative) {
      minX = Infinity;
      minY = Infinity;
      for (const s of ink.strokes) for (const p of s.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
      }
      if (!Number.isFinite(minX)) return;
    }
    const now = Date.now();
    for (const s of ink.strokes) {
      // OneNote samples the pen very densely (~200 points per stroke, millions per page). Drop
      // points that move the line by less than INK_SIMPLIFY_PT, far below what screen or print
      // can show; this keeps page files small enough to save, load and draw.
      const points: StrokePoint[] = simplifyStrokePoints(
        s.points.map((p, i) => ({
          x: Math.round((originX + (p.x - minX) * INK_PT) * 100) / 100,
          y: Math.round((originY + (p.y - minY) * INK_PT) * 100) / 100,
          pressure: 0.5,
          tiltX: 0,
          tiltY: 0,
          timestamp: now + i,
        })),
        INK_SIMPLIFY_PT,
      );
      const width = Math.max(0.5, Math.min(60, s.width * INK_PT));
      const opacity = s.highlighter ? 0.45 : Math.max(0.1, 1 - s.transparency / 255);
      const bbox = computeBBox(points, width * 1.5);
      this.strokes.push({
        id: generateId("str"),
        points,
        style: {
          brush: s.highlighter ? "highlighter-chisel" : "ballpoint",
          width,
          color: s.color,
          opacity,
          smoothing: 0,
          pressureSensitivity: 0,
          tiltSensitivity: 0,
        },
        bbox,
        createdAt: now,
        layer: s.highlighter ? "under-ink" : "ink",
      });
      this.extend(bbox.minX, bbox.minY, bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    }
  }

  async outline(o: OneOutline, notebookDir: string, forceStyle?: RichParagraphStyle): Promise<void> {
    const x = Math.max(0, o.x * PT);
    let y = Math.max(0, o.y * PT);
    const width = Math.max(120, (o.width ?? 12) * PT);
    for (const block of o.blocks) {
      if (block.kind === "text") y += this.text(x, y, width, block.paragraphs, forceStyle) + 4;
      else if (block.kind === "image") y += (await this.image(block.image, x, y)) + 6;
      else if (block.kind === "file") y += (await this.file(block.file, x, y, notebookDir)) + 6;
      else if (block.kind === "ink") {
        this.ink(block.ink, x, y, true);
        y = Math.max(y, this.bottom) + 6;
      }
    }
  }
}

/** Each warning once, with how often it came up, so a repeated one cannot push the others out. */
function summarize(warnings: string[]): string[] {
  const counts = new Map<string, number>();
  for (const w of warnings) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts].map(([w, n]) => (n > 1 ? `${w} (×${n})` : w));
}

/** Imports a OneNote section (`.one`, OneNote for the web / OneDrive packaging) as a new notebook. */
export async function importOneNoteSection(
  store: NotebookStore,
  baseName: string,
  bytes: Uint8Array,
  folder: string,
): Promise<OneNoteImportResult> {
  let section: ReturnType<typeof readOneNoteSection>;
  try {
    section = readOneNoteSection(bytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(/OneNote/i.test(msg) ? msg : `Could not read this OneNote section: ${msg}`, { cause: err });
  }
  if (section.pages.length === 0) throw new Error("This OneNote section has no pages.");

  const loaded = await store.createNotebook({
    title: section.name || baseName,
    folder,
    pageSize: "custom",
    template: { kind: "blank", paperTint: "white" },
    tags: ["onenote", "imported"],
    initialPageCount: 1,
  });

  const usedNames = new Set<string>();
  const savedByData = new Map<Uint8Array, string | null>();
  let unshown = 0;
  const attach = async (kind: "image" | "file", data: Uint8Array, name: string): Promise<string | null> => {
    const cached = savedByData.get(data);
    if (cached !== undefined) return cached;
    const drawable = kind === "file" || pictureFile(data, name).drawable;
    const own = name.match(/\.([A-Za-z0-9]{1,8})$/)?.[1];
    // A picture that can't be shown keeps its own extension, so another program can open it
    const sniffed = kind === "image" && drawable ? imageExtension(data) : "bin";
    const ext = sniffed === "bin" ? (own ?? "bin") : sniffed;
    const stem = name.replace(/\.[A-Za-z0-9]{1,8}$/, "").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || kind;
    let candidate = `${stem}.${ext}`;
    for (let n = 2; usedNames.has(candidate.toLowerCase()); n++) candidate = `${stem} ${n}.${ext}`;
    usedNames.add(candidate.toLowerCase());
    const rel = await store.saveAttachment(loaded.handle.dirPath, candidate, data);
    const result = drawable ? rel : null;
    if (!drawable) unshown++;
    savedByData.set(data, result);
    return result;
  };

  let strokes = 0;
  let paragraphs = 0;
  let images = 0;
  let files = 0;
  const built: { page: OnePage; b: PageBuilder }[] = [];
  for (const page of section.pages) {
    const b = new PageBuilder(attach);
    if (page.titleOutline) {
      const t = page.titleOutline;
      await b.outline({ ...t, x: Math.max(t.x, 1), y: Math.max(t.y, 0.5), width: Math.max(t.width ?? 0, 14) }, loaded.handle.dirPath, "title");
    } else {
      b.text(36, 18, 504, [{ runs: [{ text: page.title }], level: 0 }], "title");
    }
    for (const o of page.outlines) await b.outline(o, loaded.handle.dirPath);
    for (const img of page.images) await b.image(img, Math.max(0, img.x * PT), Math.max(0, img.y * PT));
    for (const f of page.files) await b.file(f, Math.max(0, f.x * PT), Math.max(0, f.y * PT), loaded.handle.dirPath);
    for (const ink of page.ink) b.ink(ink, ink.x * PT, ink.y * PT, false);
    strokes += b.strokes.length;
    paragraphs += b.paragraphs;
    images += b.images;
    files += b.files;
    built.push({ page, b });
  }

  const now = Date.now();
  const specs = built.map(({ page, b }) => {
    const width = Math.min(MAX_PAGE_PT, Math.max((page.width ?? 17) * PT, b.right + 36, 612));
    const height = Math.min(MAX_PAGE_PT, Math.max((page.height ?? 22) * PT, b.bottom + 72, 792));
    const bookmark: PageBookmark | undefined =
      page.level <= 1 ? { id: generateId("bm"), title: page.title.trim() || "Section", color: "#7c3aed", createdAt: now } : undefined;
    const orientation: PageOrientation = width > height ? "landscape" : "portrait";
    return {
      sizePreset: "custom" as const,
      orientation,
      customDimensions: { width, height },
      template: { kind: "blank" as const, paperTint: "white" as const },
      elements: b.elements,
      strokes: b.strokes,
      bookmark,
    };
  });

  const [first, ...rest] = specs;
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

  const notes = [
    `Imported ${loaded.pages.length} OneNote page(s): ${strokes} ink stroke(s) as editable ink, ${paragraphs} paragraph(s) as editable text, ${images} image(s) and ${files} embedded file(s).`,
    "Text layout is approximated; tables are imported as tab-separated text lines.",
    ...(unshown > 0 ? [unshownPicturesNote(unshown)] : []),
    ...summarize(section.warnings),
  ];
  return { notebook: loaded, pages: loaded.pages.length, strokes, paragraphs, images, files, notes };
}
