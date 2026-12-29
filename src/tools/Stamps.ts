/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Stamps: reusable marks placed with one tap. Built-in stamps are vector line art drawn as real,
 * editable ink in the current pen colour. Personal stamps ("My stamps") are either ink (saved from
 * a lasso selection or drawn on a blank canvas, keeping their own colours) or a picture from a file.
 */

import type { BrushType, InkEffect, Stroke, StrokePoint, StrokeStyle } from "../types/ink";

type StrokeLayer = Stroke["layer"];
import { computeBBox } from "../utils/math";
import { generateId } from "../utils/id";

/** One stroke of a stamp; points are relative to the stamp's top-left corner. */
export interface StampStroke {
  points: [number, number][];
  width: number;
  color: string;
  opacity: number;
  brush: BrushType;
  layer: StrokeLayer;
  /** The rest is missing in stamps saved by older versions, which drew an even line. */
  effect?: InkEffect;
  pressureSensitivity?: number;
  tiltSensitivity?: number;
  nibAngle?: number;
  taperEnds?: boolean;
  /** One value per point */
  pressures?: number[];
  tilts?: [number, number][];
}

export interface MyStamp {
  id: string;
  name: string;
  kind: "ink" | "image";
  width: number;
  height: number;
  strokes?: StampStroke[];
  /** data:image/... URL for picture stamps */
  imageDataUrl?: string;
  createdAt: number;
}

export interface BuiltinStamp {
  id: string;
  name: string;
  /** Polylines in a 100 × 100 box */
  paths: [number, number][][];
}

function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = 32): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / steps;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] as [number, number];
  });
}

function starPath(): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const r = i % 2 === 0 ? 46 : 19;
    const t = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([50 + r * Math.cos(t), 53 + r * Math.sin(t)]);
  }
  return pts;
}

function heartPath(): [number, number][] {
  return Array.from({ length: 49 }, (_, i) => {
    const t = (i / 48) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    return [50 + x * 2.7, 47 + y * 2.7] as [number, number];
  });
}

export const BUILTIN_STAMPS: BuiltinStamp[] = [
  { id: "check", name: "Checkmark", paths: [[[10, 52], [38, 82], [92, 14]]] },
  { id: "cross", name: "Cross", paths: [[[16, 16], [84, 84]], [[84, 16], [16, 84]]] },
  { id: "star", name: "Star", paths: [starPath()] },
  { id: "arrow", name: "Arrow", paths: [[[6, 50], [94, 50]], [[70, 28], [94, 50], [70, 72]]] },
  { id: "circle", name: "Circle", paths: [arc(50, 50, 44, 44, 0, Math.PI * 2, 48)] },
  { id: "heart", name: "Heart", paths: [heartPath()] },
  { id: "exclaim", name: "Important", paths: [[[50, 8], [50, 66]], [[50, 86], [50, 90]]] },
  {
    id: "question",
    name: "Question",
    paths: [[...arc(50, 30, 24, 22, Math.PI, Math.PI * 2.35, 24), [50, 60], [50, 68]], [[50, 86], [50, 90]]],
  },
  { id: "box", name: "Box", paths: [[[10, 10], [90, 10], [90, 90], [10, 90], [10, 10]]] },
  { id: "checkbox", name: "Done box", paths: [[[8, 8], [92, 8], [92, 92], [8, 92], [8, 8]], [[24, 52], [42, 72], [78, 26]]] },
  { id: "underline", name: "Wavy line", paths: [Array.from({ length: 41 }, (_, i) => [i * 2.5, 50 + 9 * Math.sin((i / 40) * Math.PI * 6)] as [number, number])] },
  { id: "bracket", name: "Brace", paths: [[[70, 6], [52, 10], [50, 40], [34, 50], [50, 60], [52, 90], [70, 94]]] },
];

/** Default on-page size (points) of a built-in stamp's 100-unit box. */
export const BUILTIN_STAMP_SIZE = 56;

/** Stamps come from a synced settings file, so anything that is not a number is replaced. */
function finite(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function toStrokePoints(pts: [number, number][], now: number, s?: StampStroke): StrokePoint[] {
  return pts.map(([x, y], i) => ({
    x,
    y,
    pressure: finite(s?.pressures?.[i], 0.5),
    tiltX: finite(s?.tilts?.[i]?.[0], 0),
    tiltY: finite(s?.tilts?.[i]?.[1], 0),
    timestamp: now + i,
  }));
}

function makeStroke(points: StrokePoint[], s: Omit<StampStroke, "points">, now: number): Stroke {
  const extra: Partial<StrokeStyle> = {};
  if (typeof s.effect === "string") extra.effect = s.effect;
  if (typeof s.nibAngle === "number") extra.nibAngle = finite(s.nibAngle, 0);
  if (s.taperEnds === true) extra.taperEnds = true;
  return {
    id: generateId("str"),
    points,
    style: {
      brush: s.brush,
      width: s.width,
      color: s.color,
      opacity: s.opacity,
      smoothing: 0,
      pressureSensitivity: finite(s.pressureSensitivity, 0),
      tiltSensitivity: finite(s.tiltSensitivity, 0),
      ...extra,
    },
    bbox: computeBBox(points, s.width * 1.5),
    createdAt: now,
    layer: s.layer,
  };
}

/** Built-in stamp as strokes centred on (cx, cy), in the given pen colour and width. */
export function builtinStampStrokes(def: BuiltinStamp, cx: number, cy: number, color: string, width: number, size = BUILTIN_STAMP_SIZE): Stroke[] {
  const k = size / 100;
  const now = Date.now();
  return def.paths.map((path) =>
    makeStroke(
      toStrokePoints(path.map(([x, y]) => [cx + (x - 50) * k, cy + (y - 50) * k]), now),
      { width, color, opacity: 1, brush: "ballpoint", layer: "ink" },
      now,
    ),
  );
}

/** Personal ink stamp as strokes centred on (cx, cy), shrunk to fit `maxWidth` when needed. */
export function myStampStrokes(stamp: MyStamp, cx: number, cy: number, maxWidth = Infinity): Stroke[] {
  const k = stamp.width > maxWidth ? maxWidth / stamp.width : 1;
  const ox = cx - (stamp.width * k) / 2;
  const oy = cy - (stamp.height * k) / 2;
  const now = Date.now();
  return (stamp.strokes ?? []).map((s) =>
    makeStroke(
      toStrokePoints(s.points.map(([x, y]) => [ox + x * k, oy + y * k]), now, s),
      { ...s, width: Math.max(0.3, s.width * k) },
      now,
    ),
  );
}

/** Saves strokes as a personal stamp, moved to the origin and rounded to 0.01 pt. */
export function stampFromStrokes(strokes: readonly Stroke[], name: string): MyStamp | null {
  const usable = strokes.filter((s) => s.points.length > 0);
  if (usable.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of usable) {
    for (const p of s.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const pad = Math.max(...usable.map((s) => s.style.width)) / 2;
  const r = (v: number) => Math.round(v * 100) / 100;
  return {
    id: generateId("stamp"),
    name: name.trim().slice(0, 60) || "Stamp",
    kind: "ink",
    width: r(maxX - minX + pad * 2),
    height: r(maxY - minY + pad * 2),
    strokes: usable.map((s) => ({
      points: s.points.map((p) => [r(p.x - minX + pad), r(p.y - minY + pad)] as [number, number]),
      width: s.style.width,
      color: s.style.color,
      opacity: s.style.opacity,
      brush: s.style.brush,
      layer: s.layer ?? "ink",
      effect: s.style.effect,
      pressureSensitivity: s.style.pressureSensitivity,
      tiltSensitivity: s.style.tiltSensitivity,
      nibAngle: s.style.nibAngle,
      taperEnds: s.style.taperEnds,
      pressures: s.points.map((p) => r(p.pressure)),
      tilts: s.points.some((p) => p.tiltX || p.tiltY) ? s.points.map((p) => [r(p.tiltX), r(p.tiltY)] as [number, number]) : undefined,
    })),
    createdAt: Date.now(),
  };
}

function escapeAttr(v: string): string {
  return v.replace(/[^#0-9a-zA-Z.-]/g, "");
}

/** SVG markup for a stamp thumbnail. */
export function stampThumbnailSvg(stamp: BuiltinStamp | MyStamp, color = "#1f2937"): string {
  if ("paths" in stamp) {
    const lines = stamp.paths
      .map((p) => `<polyline points="${p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}"/>`)
      .join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 116 116"><g fill="none" stroke="${escapeAttr(color)}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${lines}</g></svg>`;
  }
  const lines = (stamp.strokes ?? [])
    .map(
      (s) =>
        `<polyline fill="none" stroke="${escapeAttr(s.color)}" stroke-opacity="${s.opacity}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" points="${s.points.map(([x, y]) => `${x},${y}`).join(" ")}"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${stamp.width} ${stamp.height}">${lines}</svg>`;
}

/** Validates stamps read back from settings (drops anything malformed). */
export function sanitizeMyStamps(raw: unknown): MyStamp[] {
  if (!Array.isArray(raw)) return [];
  const out: MyStamp[] = [];
  for (const v of raw.slice(0, 200)) {
    if (!v || typeof v !== "object") continue;
    const s = v as Partial<MyStamp>;
    if (typeof s.id !== "string" || typeof s.name !== "string") continue;
    if (!(typeof s.width === "number" && s.width > 0 && typeof s.height === "number" && s.height > 0)) continue;
    if (s.kind === "image" && typeof s.imageDataUrl === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(s.imageDataUrl)) {
      out.push({ id: s.id, name: s.name, kind: "image", width: s.width, height: s.height, imageDataUrl: s.imageDataUrl, createdAt: Number(s.createdAt) || 0 });
    } else if (s.kind === "ink" && Array.isArray(s.strokes)) {
      const strokes = s.strokes.filter(
        (st) => st && Array.isArray(st.points) && st.points.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) && typeof st.color === "string",
      );
      if (strokes.length > 0) out.push({ id: s.id, name: s.name, kind: "ink", width: s.width, height: s.height, strokes, createdAt: Number(s.createdAt) || 0 });
    }
  }
  return out;
}
