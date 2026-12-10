/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Converts Noteshelf 3 per-page annotation databases (SQLite, table `annotation`) into
 * LibreNotes strokes and elements. Coordinates are in Noteshelf page units (the page rect
 * from Document.plist, e.g. 1200 × 1552.94 for US Letter); `scale` maps them to PDF points.
 */

import type { Stroke, StrokePoint } from "../types/ink";
import type { ImageElement, PageElement, TextElement } from "../types/elements";
import { computeBBox } from "../utils/math";
import { generateId } from "../utils/id";
import { readSqliteTable, type SqlRow } from "./SqliteReader";

export interface NoteshelfPageConversion {
  strokes: Stroke[];
  elements: PageElement[];
  /** Stickers that could not be converted */
  stickers: number;
  stickersPlaced: number;
  skipped: number;
}

const AnnotationType = {
  Stroke: 0,
  Text: 1,
  Image: 2,
  Shape: 5,
  Sticker: 7,
} as const;

/** Noteshelf stroke widths are a pen-size setting; the drawn line is ~1.5× wider. */
const PEN_WIDTH_FACTOR = 1.5;

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
function str(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v instanceof Uint8Array) return new TextDecoder("utf-8").decode(v);
  return null;
}
function color(v: unknown): string {
  const c = Math.trunc(num(v)) & 0xffffff;
  return `#${c.toString(16).padStart(6, "0")}`;
}

/** Affine matrix "[a,b,c,d,tx,ty]" (Android/iOS order); identity when absent or invalid. */
function matrix(v: unknown): [number, number, number, number, number, number] {
  const s = str(v);
  if (s) {
    try {
      const m = JSON.parse(s) as unknown;
      if (Array.isArray(m) && m.length === 6 && m.every((x) => typeof x === "number" && Number.isFinite(x))) {
        return m as [number, number, number, number, number, number];
      }
    } catch {
      // fall through to identity
    }
  }
  return [1, 0, 0, 1, 0, 0];
}

function makeStroke(pts: { x: number; y: number }[], width: number, hex: string, opacity: number): Stroke | null {
  if (pts.length < 2) return null;
  const now = Date.now();
  const points: StrokePoint[] = pts.map((p, i) => ({ x: p.x, y: p.y, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: now + i }));
  const w = Math.max(0.4, Math.min(80, width));
  const highlighter = opacity < 0.95;
  return {
    id: generateId("str"),
    points,
    style: {
      brush: highlighter ? "highlighter-round" : "ballpoint",
      width: w,
      color: hex,
      opacity: Math.max(0.05, Math.min(1, opacity)),
      smoothing: 0,
      pressureSensitivity: 0,
      tiltSensitivity: 0,
    },
    bbox: computeBBox(points, w * 1.5),
    createdAt: now,
    layer: highlighter ? "under-ink" : "ink",
  };
}

function strokeFromSegments(row: SqlRow, scale: number): Stroke | null {
  const blob = row.stroke_segments_v3;
  const count = Math.trunc(num(row.segmentCount));
  if (!(blob instanceof Uint8Array) || count <= 0) return null;
  const per = blob.length / count;
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const pts: { x: number; y: number }[] = [];
  let width = num(row.strokeWidth, 2) * PEN_WIDTH_FACTOR * scale;
  let opacity = 1;
  if (per === 28) {
    // Segment-based: start x, start y, end x, end y, thickness, opacity, (reserved)
    let thickSum = 0;
    let opSum = 0;
    for (let k = 0; k < count; k++) {
      const o = k * 28;
      if (k === 0) pts.push({ x: dv.getFloat32(o, true), y: dv.getFloat32(o + 4, true) });
      pts.push({ x: dv.getFloat32(o + 8, true), y: dv.getFloat32(o + 12, true) });
      thickSum += dv.getFloat32(o + 16, true);
      opSum += dv.getFloat32(o + 20, true);
    }
    const avgThickness = thickSum / count;
    if (avgThickness > 0) width = avgThickness * scale;
    const avgOpacity = opSum / count;
    if (avgOpacity > 0 && avgOpacity <= 1) opacity = avgOpacity;
  } else if (per === 16) {
    // Point-based: x, y, (two reserved floats)
    for (let k = 0; k < count; k++) pts.push({ x: dv.getFloat32(k * 16, true), y: dv.getFloat32(k * 16 + 4, true) });
  } else {
    return null;
  }
  const finite = pts.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ x: p.x * scale, y: p.y * scale }));
  return makeStroke(finite, width, color(row.strokeColor), opacity);
}

interface ShapeData {
  controlPoints?: unknown;
  shapeType?: unknown;
  properties?: { strokeThickness?: unknown };
  strokeOpacity?: unknown;
}

function parseShape(raw: string): ShapeData | null {
  try {
    const outer = JSON.parse(raw) as { shapeData?: unknown } & ShapeData;
    if (typeof outer.shapeData === "string") return JSON.parse(atob(outer.shapeData)) as ShapeData;
    return outer;
  } catch {
    return null;
  }
}

function strokeFromShape(row: SqlRow, scale: number): Stroke | null {
  const raw = str(row.shape_data);
  const shape = raw ? parseShape(raw) : null;
  if (!shape || !Array.isArray(shape.controlPoints)) return null;
  const cps = shape.controlPoints
    .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number")
    .map(([x, y]) => ({ x, y }));
  if (cps.length < 2) return null;
  const type = num(shape.shapeType, -1);
  let pts = cps;
  if (type === 6) {
    // Ellipse inscribed in the box spanned by two corner points
    const [a, b] = cps;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const rx = Math.abs(b.x - a.x) / 2;
    const ry = Math.abs(b.y - a.y) / 2;
    pts = Array.from({ length: 49 }, (_, i) => {
      const t = (i / 48) * Math.PI * 2;
      return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
    });
  } else if (type === 3 || type === 4) {
    const first = cps[0];
    const last = cps[cps.length - 1];
    if (first.x !== last.x || first.y !== last.y) pts = [...cps, first];
  }
  const [a, b, c, d, tx, ty] = matrix(row.txMatrix);
  const mapped = pts.map((p) => ({ x: (a * p.x + c * p.y + tx) * scale, y: (b * p.x + d * p.y + ty) * scale }));
  const thickness = num(shape.properties?.strokeThickness, num(row.strokeWidth, 2) * PEN_WIDTH_FACTOR);
  return makeStroke(mapped, thickness * scale, color(row.strokeColor), num(shape.strokeOpacity, 1));
}

function textFromRow(row: SqlRow, scale: number): TextElement | null {
  const text = str(row.nonAttrText)?.trim();
  if (!text) return null;
  const html = str(row.textHTMLForm) ?? "";
  const size = parseFloat(/font-size:\s*([\d.]+)pt/i.exec(html)?.[1] ?? "16");
  const hex = /color:\s*(#[0-9a-f]{6})/i.exec(html)?.[1] ?? "#000000";
  const now = Date.now();
  const paragraphs = text.split("\n").map((line) => ({ runs: line ? [{ text: line }] : [] }));
  return {
    id: generateId("txt"),
    type: "text",
    content: text,
    paragraphs,
    fontFamily: "sans-serif",
    fontSize: Math.max(6, Math.min(96, (Number.isFinite(size) ? size : 16) * scale)),
    color: hex,
    backgroundColor: "transparent",
    align: "left",
    isMarkdown: false,
    x: num(row.boundingRect_x) * scale,
    y: num(row.boundingRect_y) * scale,
    width: Math.max(40, num(row.boundingRect_w) * scale),
    height: Math.max(16, num(row.boundingRect_h) * scale),
    rotation: 0,
    zIndex: 0,
    createdAt: now,
    updatedAt: now,
  };
}

function imageElement(row: SqlRow, scale: number, src: string, alt: string, z: number): ImageElement {
  const now = Date.now();
  return {
    id: generateId("img"),
    type: "image",
    src,
    alt,
    opacity: 1,
    aspectLocked: true,
    x: num(row.boundingRect_x) * scale,
    y: num(row.boundingRect_y) * scale,
    width: Math.max(4, num(row.boundingRect_w) * scale),
    height: Math.max(4, num(row.boundingRect_h) * scale),
    rotation: 0,
    zIndex: z,
    createdAt: now,
    updatedAt: now,
  };
}

export async function convertNoteshelfAnnotations(
  dbBytes: Uint8Array,
  scale: number,
  findResource: (id: string) => { name: string; data: Uint8Array } | undefined,
  saveImage: (name: string, data: Uint8Array) => Promise<string>,
  /** Rasterizes a vector (PDF) sticker to PNG at the given pixel width; null when unavailable. */
  rasterizePdf: (data: Uint8Array, widthPx: number) => Promise<Uint8Array | null> = async () => null,
): Promise<NoteshelfPageConversion> {
  const result: NoteshelfPageConversion = { strokes: [], elements: [], stickers: 0, stickersPlaced: 0, skipped: 0 };
  const rows = readSqliteTable(dbBytes, "annotation");
  // Stable z-order: creation time
  rows.sort((a, b) => num(a.createdTime) - num(b.createdTime));
  let z = 0;
  for (const row of rows) {
    const type = Math.trunc(num(row.annotationType, -1));
    if (type === AnnotationType.Stroke) {
      const s = strokeFromSegments(row, scale);
      if (s) result.strokes.push(s);
      else result.skipped++;
    } else if (type === AnnotationType.Shape) {
      const s = strokeFromShape(row, scale);
      if (s) result.strokes.push(s);
      else result.skipped++;
    } else if (type === AnnotationType.Text) {
      const t = textFromRow(row, scale);
      if (t) result.elements.push({ ...t, zIndex: z++ });
    } else if (type === AnnotationType.Image) {
      const id = str(row.id);
      const res = id ? findResource(id) : undefined;
      if (!res || !/\.(png|jpe?g|gif|webp)$/i.test(res.name)) {
        result.skipped++;
        continue;
      }
      result.elements.push(imageElement(row, scale, await saveImage(res.name, res.data), res.name, z++));
    } else if (type === AnnotationType.Sticker) {
      // Stickers are vector PDFs in Resources/, named after the sticker ("sticky 2.pdf") or its id
      const name = str(row.emojiName);
      const id = str(row.id);
      const res = (name ? findResource(name) : undefined) ?? (id ? findResource(id) : undefined);
      let placed = false;
      if (res) {
        if (/\.(png|jpe?g|gif|webp)$/i.test(res.name)) {
          result.elements.push(imageElement(row, scale, await saveImage(res.name, res.data), res.name, z++));
          placed = true;
        } else if (/\.pdf$/i.test(res.name)) {
          const widthPx = Math.min(2048, Math.max(64, Math.round(num(row.boundingRect_w) * scale * 2)));
          const png = await rasterizePdf(res.data, widthPx);
          if (png) {
            const pngName = res.name.replace(/\.pdf$/i, ".png");
            result.elements.push(imageElement(row, scale, await saveImage(pngName, png), name ?? pngName, z++));
            placed = true;
          }
        }
      }
      if (placed) result.stickersPlaced++;
      else result.stickers++;
    } else {
      result.skipped++;
    }
  }
  return result;
}
