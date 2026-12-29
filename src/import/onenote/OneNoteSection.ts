/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * [MS-ONE] semantic layer: turns the object spaces of a OneNote section into pages with
 * positioned text outlines, images, embedded files and ink strokes.
 */

import {
  ByteReader,
  parseOneStore,
  prop,
  propRefs,
  propSpaceRefs,
  type ObjectSpace,
  type OneObject,
  type OneStore,
} from "./OneStore";

// JCIDs ([MS-ONE] 2.1.13)
export const JCID = {
  SectionNode: 0x00060007,
  PageSeriesNode: 0x00060008,
  PageNode: 0x0006000b,
  OutlineNode: 0x0006000c,
  OutlineElementNode: 0x0006000d,
  RichTextNode: 0x0006000e,
  ImageNode: 0x00060011,
  NumberListNode: 0x00060012,
  InkContainer: 0x00060014,
  OutlineGroup: 0x00060019,
  TableNode: 0x00060022,
  TableRowNode: 0x00060023,
  TableCellNode: 0x00060024,
  TitleNode: 0x0006002c,
  PageMetadata: 0x00020030,
  SectionMetadata: 0x00020031,
  EmbeddedFileNode: 0x00060035,
  EmbeddedFileContainer: 0x00080036,
  PageManifestNode: 0x00060037,
  PictureContainer: 0x00080039,
  InkDataNode: 0x0002003b,
  InkStrokeNode: 0x00020047,
  StrokePropertiesNode: 0x00120048,
  ParagraphStyleObject: 0x0012004d,
} as const;

// Property IDs (low 26 bits of [MS-ONE] 2.1.12 PropertyIDs)
export const P = {
  ElementChildNodes: 0x1c20,
  ContentChildNodes: 0x1c1f,
  StructureElementChildNodes: 0x1d5f,
  ChildGraphSpaceElementNodes: 0x1d63,
  ListNodes: 0x1c26,
  PageWidth: 0x1c01,
  PageHeight: 0x1c02,
  CachedTitleString: 0x1cf3,
  CachedTitleStringFromPage: 0x1d3c,
  SectionDisplayName: 0x349b,
  PageLevel: 0x1dff,
  IsDeletedGraphSpaceContent: 0x1de9,
  OffsetFromParentHoriz: 0x1c14,
  OffsetFromParentVert: 0x1c15,
  LayoutMaxWidth: 0x1c1b,
  LayoutMaxHeight: 0x1c1c,
  RichEditTextUnicode: 0x1c22,
  TextExtendedAscii: 0x3498,
  TextRunIndex: 0x1e12,
  TextRunFormatting: 0x1e13,
  ParagraphStyle: 0x342c,
  ParagraphStyleId: 0x345a,
  Bold: 0x1c04,
  Italic: 0x1c05,
  Underline: 0x1c06,
  Strikethrough: 0x1c07,
  Font: 0x1c0a,
  FontSize: 0x1c0b,
  FontColor: 0x1c0c,
  Highlight: 0x1c0d,
  Hidden: 0x1e16,
  WzHyperlinkUrl: 0x1e20,
  NumberListFormat: 0x1c1a,
  PictureContainer: 0x1c3f,
  PictureWidth: 0x34cd,
  PictureHeight: 0x34ce,
  ImageFilename: 0x1dd7,
  IsBackground: 0x1d13,
  EmbeddedFileContainer: 0x1d9b,
  EmbeddedFileName: 0x1d9c,
  InkData: 0x3415,
  InkStrokes: 0x3416,
  InkPath: 0x340b,
  InkStrokeProperties: 0x3409,
  InkDimensions: 0x340a,
  InkWidth: 0x340d,
  InkHeight: 0x340c,
  InkColor: 0x340f,
  InkTransparency: 0x3414,
  InkPenTip: 0x3412,
  InkScalingX: 0x1c46,
  InkScalingY: 0x1c47,
  InkBoundingBox: 0x3418,
} as const;

const INK_X = "598A6A8F-52C0-4BA0-93AF-AF357411A561";
const INK_Y = "B53F9F75-04E0-4498-A7EE-C30DBB5A9011";
const MAX_DEPTH = 24;

export interface OneTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** #rrggbb */
  color?: string;
  highlight?: string;
  /** Points */
  fontSize?: number;
  url?: string;
}

export interface OneParagraph {
  runs: OneTextRun[];
  level: number;
  list?: "bullet" | "number";
  /** Paragraph style id ("h1", "h2", "PageTitle", "p", …) */
  style?: string;
}

export type OneOutlineBlock =
  | { kind: "text"; paragraphs: OneParagraph[] }
  | { kind: "image"; image: OneImage }
  | { kind: "file"; file: OneEmbeddedFile }
  | { kind: "ink"; ink: OneInk };

/**
 * A OneNote text container. Its blocks flow top-to-bottom from (x, y).
 * All coordinates are in OneNote's native half-inch units, relative to the page.
 */
export interface OneOutline {
  x: number;
  y: number;
  width: number | null;
  blocks: OneOutlineBlock[];
}
export interface OneImage {
  x: number;
  y: number;
  width: number | null;
  height: number | null;
  data: Uint8Array;
  filename?: string;
  isBackground: boolean;
}
export interface OneEmbeddedFile {
  x: number;
  y: number;
  name: string;
  data: Uint8Array;
}
export interface OneInkStroke {
  /** Points in OneNote ink space (scaled); see `inkUnitsPerHalfInch`. */
  points: { x: number; y: number }[];
  /** #rrggbb */
  color: string;
  width: number;
  /** 0 = opaque … 255 = invisible */
  transparency: number;
  highlighter: boolean;
}
export interface OneInk {
  x: number;
  y: number;
  strokes: OneInkStroke[];
}

export interface OnePage {
  title: string;
  level: number;
  width: number | null;
  height: number | null;
  outlines: OneOutline[];
  images: OneImage[];
  files: OneEmbeddedFile[];
  ink: OneInk[];
  /** Title outline (rendered separately at the top) */
  titleOutline: OneOutline | null;
}

export interface OneSection {
  name: string | null;
  pages: OnePage[];
  warnings: string[];
}

// ─── Property readers ─────────────────────────────────────────────────────────

function f32(obj: OneObject, id: number): number | null {
  const v = prop(obj, id);
  if (!v || v.t !== "u32") return null;
  const buf = new DataView(new ArrayBuffer(4));
  buf.setUint32(0, v.v, true);
  const f = buf.getFloat32(0, true);
  return Number.isFinite(f) ? f : null;
}
function u32(obj: OneObject, id: number): number | null {
  const v = prop(obj, id);
  return v && (v.t === "u32" || v.t === "u16" || v.t === "u8") ? v.v : null;
}
function bool(obj: OneObject, id: number): boolean {
  const v = prop(obj, id);
  return v?.t === "bool" ? v.v : false;
}
function bytesOf(obj: OneObject, id: number): Uint8Array | null {
  const v = prop(obj, id);
  return v?.t === "bytes" ? v.v : null;
}
function utf16(obj: OneObject, id: number): string | null {
  const b = bytesOf(obj, id);
  if (!b) return null;
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) {
    const c = b[i] | (b[i + 1] << 8);
    if (c === 0 && i + 2 >= b.length) break;
    s += String.fromCharCode(c);
  }
  return trimTrailingNul(s);
}
function trimTrailingNul(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 0) end--;
  return s.slice(0, end);
}

/**
 * OneNote text: vertical tab (U+000B) is a soft line break; other C0 control characters and
 * the object replacement character (U+FFFC, an embedded-object anchor) are not visible text.
 */
function cleanRunText(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x0b) out += "\n";
    else if (c === 0x09 || c === 0x0a || c === 0x0d || (c >= 0x20 && c !== 0xfffc)) out += ch;
  }
  return out;
}

function ascii(obj: OneObject, id: number): string | null {
  const b = bytesOf(obj, id);
  if (!b) return null;
  let s = "";
  for (const c of b) s += String.fromCharCode(c);
  return trimTrailingNul(s);
}
/** COLORREF 0x00BBGGRR → #rrggbb (0xFFFFFFFF = automatic) */
function colorRef(v: number | null): string | undefined {
  if (v === null || v === 0xffffffff || v >>> 24 !== 0) return undefined;
  const r = v & 0xff;
  const g = (v >> 8) & 0xff;
  const b = (v >> 16) & 0xff;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** [MS-ONE] multi-byte encoded signed integer array (ink paths). */
export function decodeInkPath(input: Uint8Array): number[] {
  const out: number[] = [];
  let pos = 0;
  const readUint = (): number => {
    let value = 0;
    let shift = 0;
    for (let count = 0; count < 10; count++) {
      if (pos >= input.length) throw new Error("Truncated ink path.");
      const byte = input[pos++];
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if (!(byte & 0x80)) return value;
    }
    throw new Error("Ink path integer too long.");
  };
  if (input.length === 0) return out;
  const length = Math.floor(readUint() / 2);
  if (length > input.length) throw new Error("Invalid ink path length.");
  for (let i = 0; i < length; i++) {
    const v = readUint();
    const mag = Math.floor(v / 2);
    out.push(v % 2 === 1 ? -mag : mag);
  }
  return out;
}

// ─── Section walker ───────────────────────────────────────────────────────────

/** Content belongs to one parent; a malformed file may repeat a node (or nest it in itself) */
const MAX_NODE_VISITS = 4;
const CONTENT_PROPS = new Set<number>([P.ElementChildNodes, P.ContentChildNodes, P.InkStrokes]);

export class Walker {
  warnings: string[] = [];
  private readonly visits = new Map<OneObject, number>();
  constructor(private readonly space: ObjectSpace) {}

  obj(id: string): OneObject | undefined {
    return this.space.objects.get(id);
  }
  children(o: OneObject, id: number): OneObject[] {
    return propRefs(o, id)
      .map((ref) => this.obj(ref))
      .filter((x): x is OneObject => {
        if (x === undefined) return false;
        if (!CONTENT_PROPS.has(id)) return true;
        const n = (this.visits.get(x) ?? 0) + 1;
        this.visits.set(x, n);
        return n <= MAX_NODE_VISITS;
      });
  }

  outline(o: OneObject): OneOutline {
    const blocks: OneOutlineBlock[] = [];
    const pushParagraph = (p: OneParagraph) => {
      const last = blocks[blocks.length - 1];
      if (last?.kind === "text") last.paragraphs.push(p);
      else blocks.push({ kind: "text", paragraphs: [p] });
    };
    const walkElements = (nodes: OneObject[], level: number, depth: number) => {
      if (depth > MAX_DEPTH) return;
      for (const node of nodes) {
        if (node.jcid === JCID.OutlineGroup) {
          walkElements(this.children(node, P.ElementChildNodes), level, depth + 1);
          continue;
        }
        if (node.jcid !== JCID.OutlineElementNode) continue;
        const listNode = this.children(node, P.ListNodes).find((n) => n.jcid === JCID.NumberListNode);
        let list: OneParagraph["list"];
        if (listNode) {
          const fmt = utf16(listNode, P.NumberListFormat) ?? "";
          // Numbered formats contain a number placeholder (0xFFF0–0xFFFF); bullets are a glyph
          list = /[\uFFF0-\uFFFF]/.test(fmt) || /\d/.test(fmt) ? "number" : "bullet";
        }
        for (const content of this.children(node, P.ContentChildNodes)) {
          switch (content.jcid) {
            case JCID.RichTextNode:
              pushParagraph({ ...this.richText(content), level, list });
              list = undefined; // only the first paragraph of an element carries the marker
              break;
            case JCID.TableNode:
              for (const row of this.tableRows(content)) pushParagraph({ runs: [{ text: row }], level });
              // Rows are text lines, so what else the cells hold follows the table
              this.tableMedia(content, blocks, 0);
              break;
            case JCID.ImageNode: {
              const image = this.image(content);
              if (image) blocks.push({ kind: "image", image });
              break;
            }
            case JCID.EmbeddedFileNode: {
              const file = this.embeddedFile(content);
              if (file) blocks.push({ kind: "file", file });
              break;
            }
            case JCID.InkContainer:
              blocks.push({ kind: "ink", ink: this.ink(content) });
              break;
          }
        }
        walkElements(this.children(node, P.ElementChildNodes), level + 1, depth + 1);
      }
    };
    walkElements(this.children(o, P.ElementChildNodes), 0, 0);
    return {
      x: f32(o, P.OffsetFromParentHoriz) ?? 0,
      y: f32(o, P.OffsetFromParentVert) ?? 0,
      width: f32(o, P.LayoutMaxWidth),
      blocks,
    };
  }

  /** Tables are flattened to one tab-separated text line per row. */
  tableRows(table: OneObject): string[] {
    const rows: string[] = [];
    for (const row of this.children(table, P.ElementChildNodes)) {
      if (row.jcid !== JCID.TableRowNode) continue;
      const cells = this.children(row, P.ElementChildNodes)
        .filter((c) => c.jcid === JCID.TableCellNode)
        .map((cell) => this.plainText(cell, 0).replace(/\s+/g, " ").trim());
      rows.push(cells.join("\t"));
    }
    return rows;
  }

  /** Pictures, files and ink anywhere inside a table. */
  tableMedia(o: OneObject, out: OneOutlineBlock[], depth: number): void {
    if (depth > MAX_DEPTH) return;
    for (const id of [P.ElementChildNodes, P.ContentChildNodes]) {
      for (const c of this.children(o, id)) {
        if (c.jcid === JCID.ImageNode) {
          const image = this.image(c);
          if (image) out.push({ kind: "image", image });
        } else if (c.jcid === JCID.EmbeddedFileNode) {
          const file = this.embeddedFile(c);
          if (file) out.push({ kind: "file", file });
        } else if (c.jcid === JCID.InkContainer) out.push({ kind: "ink", ink: this.ink(c) });
        else this.tableMedia(c, out, depth + 1);
      }
    }
  }

  plainText(o: OneObject, depth: number): string {
    if (depth > MAX_DEPTH) return "";
    if (o.jcid === JCID.RichTextNode) return this.richText(o).runs.map((r) => r.text).join("");
    const parts: string[] = [];
    for (const id of [P.ElementChildNodes, P.ContentChildNodes]) {
      for (const c of this.children(o, id)) parts.push(this.plainText(c, depth + 1));
    }
    return parts.join(" ");
  }

  richText(o: OneObject): { runs: OneTextRun[]; style?: string } {
    const text = utf16(o, P.RichEditTextUnicode) ?? ascii(o, P.TextExtendedAscii) ?? "";
    const styleObj = this.children(o, P.ParagraphStyle)[0];
    const base = styleObj ? this.runStyle(styleObj) : {};
    const style = styleObj ? utf16(styleObj, P.ParagraphStyleId) ?? undefined : undefined;
    const formats = this.children(o, P.TextRunFormatting);
    const indexBytes = bytesOf(o, P.TextRunIndex);
    const indices: number[] = [];
    if (indexBytes) {
      const r = new ByteReader(indexBytes);
      while (r.remaining >= 4) indices.push(r.u32());
    }
    const clean = cleanRunText;
    if (formats.length === 0) return { runs: text ? [{ ...base, text: clean(text) }] : [], style };
    const bounds = [0, ...indices];
    if (bounds.length === formats.length) bounds.push(text.length);
    const runs: OneTextRun[] = [];
    formats.forEach((fmt, i) => {
      const start = Math.min(bounds[i] ?? text.length, text.length);
      const end = Math.min(bounds[i + 1] ?? text.length, text.length);
      if (bool(fmt, P.Hidden) || end <= start) return;
      runs.push({ ...base, ...this.runStyle(fmt), text: clean(text.slice(start, end)) });
    });
    return { runs: runs.filter((r) => r.text), style };
  }

  runStyle(o: OneObject): Omit<OneTextRun, "text"> {
    const s: Omit<OneTextRun, "text"> = {};
    if (bool(o, P.Bold)) s.bold = true;
    if (bool(o, P.Italic)) s.italic = true;
    if (bool(o, P.Underline)) s.underline = true;
    if (bool(o, P.Strikethrough)) s.strike = true;
    const color = colorRef(u32(o, P.FontColor));
    if (color && color !== "#000000") s.color = color;
    const hl = colorRef(u32(o, P.Highlight));
    if (hl) s.highlight = hl;
    const size = u32(o, P.FontSize);
    if (size) s.fontSize = size / 2; // half-points
    const url = utf16(o, P.WzHyperlinkUrl);
    if (url) s.url = url;
    return s;
  }

  image(o: OneObject): OneImage | null {
    const container = this.children(o, P.PictureContainer)[0];
    if (!container?.fileData) return null;
    return {
      x: f32(o, P.OffsetFromParentHoriz) ?? 0,
      y: f32(o, P.OffsetFromParentVert) ?? 0,
      width: f32(o, P.PictureWidth) ?? f32(o, P.LayoutMaxWidth),
      height: f32(o, P.PictureHeight) ?? f32(o, P.LayoutMaxHeight),
      data: container.fileData,
      filename: utf16(o, P.ImageFilename) ?? undefined,
      isBackground: bool(o, P.IsBackground),
    };
  }

  embeddedFile(o: OneObject): OneEmbeddedFile | null {
    const container = this.children(o, P.EmbeddedFileContainer)[0];
    if (!container?.fileData) return null;
    return {
      x: f32(o, P.OffsetFromParentHoriz) ?? 0,
      y: f32(o, P.OffsetFromParentVert) ?? 0,
      name: utf16(o, P.EmbeddedFileName) ?? "attachment",
      data: container.fileData,
    };
  }

  ink(o: OneObject, depth = 0): OneInk {
    const result: OneInk = { x: f32(o, P.OffsetFromParentHoriz) ?? 0, y: f32(o, P.OffsetFromParentVert) ?? 0, strokes: [] };
    if (depth > MAX_DEPTH) return result;
    const sx = f32(o, P.InkScalingX) ?? 1;
    const sy = f32(o, P.InkScalingY) ?? 1;
    const data = this.children(o, P.InkData)[0];
    if (data) {
      for (const stroke of this.children(data, P.InkStrokes)) {
        const s = this.inkStroke(stroke, sx, sy);
        if (s) result.strokes.push(s);
      }
    } else {
      // Ink group: nested containers, each with its own offset
      for (const child of this.children(o, P.ContentChildNodes)) {
        if (child.jcid !== JCID.InkContainer) continue;
        const sub = this.ink(child, depth + 1);
        for (const s of sub.strokes) {
          result.strokes.push({ ...s, points: s.points.map((p) => ({ x: p.x + sub.x * INK_UNITS_PER_HALF_INCH, y: p.y + sub.y * INK_UNITS_PER_HALF_INCH })) });
        }
      }
    }
    return result;
  }

  inkStroke(o: OneObject, sx: number, sy: number): OneInkStroke | null {
    const pathBytes = bytesOf(o, P.InkPath);
    const propsObj = this.children(o, P.InkStrokeProperties)[0];
    if (!pathBytes || !propsObj) return null;
    let values: number[];
    try {
      values = decodeInkPath(pathBytes);
    } catch {
      this.warnings.push("Skipped an ink stroke with a malformed path.");
      return null;
    }
    const dims = bytesOf(propsObj, P.InkDimensions);
    const dimIds: string[] = [];
    if (dims) {
      const r = new ByteReader(dims);
      while (r.remaining >= 32) {
        dimIds.push(r.guid());
        r.skip(16);
      }
    }
    const ix = dimIds.indexOf(INK_X);
    const iy = dimIds.indexOf(INK_Y);
    if (ix < 0 || iy < 0 || dimIds.length === 0) return null;
    const per = Math.floor(values.length / dimIds.length);
    const points: { x: number; y: number }[] = [];
    // The first sample is absolute; every later sample is a delta from the previous one
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < per; i++) {
      ax += values[ix * per + i];
      ay += values[iy * per + i];
      points.push({ x: ax * sx, y: ay * sy });
    }
    if (points.length < 2) return null;
    const transparency = u32(propsObj, P.InkTransparency) ?? 0;
    const penTip = u32(propsObj, P.InkPenTip) ?? 0;
    return {
      points,
      color: colorRef(u32(propsObj, P.InkColor)) ?? "#000000",
      width: f32(propsObj, P.InkWidth) ?? f32(propsObj, P.InkHeight) ?? 0,
      transparency,
      highlighter: penTip === 1 || transparency > 0,
    };
  }
}

/** OneNote ink coordinates: HIMETRIC (0.01 mm) → 1270 units per half inch. */
export const INK_UNITS_PER_HALF_INCH = 1270;

function parsePage(space: ObjectSpace, warnings: string[]): OnePage | null {
  const w = new Walker(space);
  const metadata = space.metadataRoot ? w.obj(space.metadataRoot) : undefined;
  if (metadata && bool(metadata, P.IsDeletedGraphSpaceContent)) return null;
  const manifest = space.contentRoot ? w.obj(space.contentRoot) : undefined;
  const page = manifest ? w.children(manifest, P.ContentChildNodes).find((o) => o.jcid === JCID.PageNode) : undefined;
  if (!page) {
    warnings.push("A page without content was skipped.");
    return null;
  }
  const result: OnePage = {
    title:
      (metadata && utf16(metadata, P.CachedTitleString)) || utf16(page, P.CachedTitleStringFromPage) || "Untitled page",
    level: metadata ? u32(metadata, P.PageLevel) ?? 0 : 0,
    width: f32(page, P.PageWidth),
    height: f32(page, P.PageHeight),
    outlines: [],
    images: [],
    files: [],
    ink: [],
    titleOutline: null,
  };
  const titleNode = w.children(page, P.StructureElementChildNodes).find((o) => o.jcid === JCID.TitleNode);
  if (titleNode) {
    const outlineObj = w.children(titleNode, P.ElementChildNodes).find((o) => o.jcid === JCID.OutlineNode);
    if (outlineObj) {
      const t = w.outline(outlineObj);
      t.x += f32(titleNode, P.OffsetFromParentHoriz) ?? 0;
      t.y += f32(titleNode, P.OffsetFromParentVert) ?? 0;
      result.titleOutline = t;
    }
  }
  for (const content of w.children(page, P.ElementChildNodes)) {
    switch (content.jcid) {
      case JCID.OutlineNode:
        result.outlines.push(w.outline(content));
        break;
      case JCID.ImageNode: {
        const img = w.image(content);
        if (img) result.images.push(img);
        break;
      }
      case JCID.EmbeddedFileNode: {
        const f = w.embeddedFile(content);
        if (f) result.files.push(f);
        break;
      }
      case JCID.InkContainer:
        result.ink.push(w.ink(content));
        break;
    }
  }
  warnings.push(...w.warnings);
  return result;
}

export function readOneNoteSection(bytes: Uint8Array): OneSection {
  const store: OneStore = parseOneStore(bytes);
  const warnings: string[] = [];
  if (store.fragmentCount > 0) {
    warnings.push(`${store.fragmentCount} part(s) of the file are stored in fragments, which can't be read yet; some content may be missing.`);
  }
  const root = store.dataRoot;
  const section = root.contentRoot ? root.objects.get(root.contentRoot) : undefined;
  if (!section || section.jcid !== JCID.SectionNode) throw new Error("This OneNote file does not contain a section.");
  const meta = root.metadataRoot ? root.objects.get(root.metadataRoot) : undefined;
  const pages: OnePage[] = [];
  for (const seriesId of propRefs(section, P.ElementChildNodes)) {
    const series = root.objects.get(seriesId);
    if (!series || series.jcid !== JCID.PageSeriesNode) continue;
    for (const cell of propSpaceRefs(series, P.ChildGraphSpaceElementNodes)) {
      const space = store.spaces.get(cell);
      if (!space) {
        warnings.push("A page referenced by the section was missing from the file.");
        continue;
      }
      const page = parsePage(space, warnings);
      if (page) pages.push(page);
    }
  }
  return { name: meta ? utf16(meta, P.SectionDisplayName) : null, pages, warnings };
}
