/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Point2D, Stroke } from "../types/ink";
import type { ShapeElement } from "../types/elements";
import { clamp, computeBBox } from "../utils/math";

const TAU = Math.PI * 2;

export function isLineShape(el: ShapeElement): boolean {
  return el.shapeKind === "line" || el.shapeKind === "arrow" || el.shapeKind === "double-arrow";
}

/** Rotates `p` around `c` (radians, clockwise on a y-down page). */
export function rotateAround(p: Point2D, c: Point2D, angle: number): Point2D {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** A shape's vertices in page coordinates, with the element's own rotation applied. */
export function shapeWorldVertices(el: ShapeElement): Point2D[] {
  const c = { x: el.x + el.width * 0.5, y: el.y + el.height * 0.5 };
  return (el.vertices ?? []).map((v) => {
    const p = { x: el.x + v.x, y: el.y + v.y };
    return el.rotation ? rotateAround(p, c, el.rotation) : p;
  });
}

/** The two barb ends of an arrowhead at `to` (same proportions as the canvas renderer). */
export function arrowheadPoints(from: Point2D, to: Point2D, size: number): [Point2D, Point2D] {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  return [
    { x: to.x - size * Math.cos(a - Math.PI / 6), y: to.y - size * Math.sin(a - Math.PI / 6) },
    { x: to.x - size * Math.cos(a + Math.PI / 6), y: to.y - size * Math.sin(a + Math.PI / 6) },
  ];
}

/** Corner radius of a "rounded-rect" shape. */
export function roundedRectRadius(el: ShapeElement): number {
  return Math.max(0, Math.min(14, el.width * 0.2, el.height * 0.2));
}

/** Closed outline of a "rounded-rect" shape, in page coordinates before its own rotation. */
function roundedRectOutline(el: ShapeElement): Point2D[] {
  const r = roundedRectRadius(el);
  const [right, bottom] = [el.x + el.width, el.y + el.height];
  const centres = [
    { x: right - r, y: el.y + r },
    { x: right - r, y: bottom - r },
    { x: el.x + r, y: bottom - r },
    { x: el.x + r, y: el.y + r },
  ];
  const steps = 8;
  const out = centres.flatMap((c, corner) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const a = ((corner - 1 + i / steps) * Math.PI) / 2;
      return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
    }),
  );
  return [...out, out[0]];
}

/**
 * The outline of a shape as ink, for special effect inks (gradient and sparkles): the outline
 * first, then any arrowheads. In page coordinates, before the element's own rotation.
 */
export function shapeInkStrokes(el: ShapeElement): Stroke[] {
  const cx = el.x + el.width * 0.5;
  const cy = el.y + el.height * 0.5;
  const verts = (el.vertices ?? []).map((v) => ({ x: el.x + v.x, y: el.y + v.y }));
  const lines: Point2D[][] = [];
  if (el.shapeKind === "circle" || el.shapeKind === "ellipse") {
    const steps = 96;
    lines.push(
      Array.from({ length: steps + 1 }, (_, i) => ({
        x: cx + Math.cos((i / steps) * TAU) * el.width * 0.5,
        y: cy + Math.sin((i / steps) * TAU) * el.height * 0.5,
      })),
    );
  } else if (el.shapeKind === "rounded-rect") {
    lines.push(roundedRectOutline(el));
  } else if (el.shapeKind === "rectangle") {
    const [r, b] = [el.x + el.width, el.y + el.height];
    lines.push([{ x: el.x, y: el.y }, { x: r, y: el.y }, { x: r, y: b }, { x: el.x, y: b }, { x: el.x, y: el.y }]);
  } else if (isLineShape(el) && verts.length >= 2) {
    const size = Math.max(8, el.strokeWidth * 3.5);
    const head = (from: Point2D, to: Point2D) => {
      const [p, q] = arrowheadPoints(from, to, size);
      lines.push([p, to, q]);
    };
    lines.push([verts[0], verts[1]]);
    if (el.shapeKind !== "line") head(verts[0], verts[1]);
    if (el.shapeKind === "double-arrow") head(verts[1], verts[0]);
  } else if (verts.length >= 3) {
    lines.push([...verts, verts[0]]);
  }
  return lines.map((line, i) => ({
    id: `${el.id}-${i}`,
    points: resample(line, 3).map((p) => ({ ...p, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: 0 })),
    style: {
      brush: "ballpoint",
      width: el.strokeWidth,
      color: el.strokeColor,
      effect: el.effect,
      opacity: el.opacity,
      smoothing: 0,
      pressureSensitivity: 0,
      tiltSensitivity: 0,
    },
    // One gradient spans the whole shape, arrowheads included
    bbox: { minX: el.x, minY: el.y, maxX: el.x + el.width, maxY: el.y + el.height },
    layer: "ink",
    createdAt: el.createdAt,
  }));
}

/** Adds points so that no two neighbours are more than `gap` apart; the corners stay exact. */
function resample(line: readonly Point2D[], gap: number): Point2D[] {
  const out: Point2D[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / gap));
    for (let s = 1; s <= steps; s++) out.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps });
  }
  return out;
}

/** Outline of a regular polygon, or of a star when `innerRatio` is given. `phase` points at a tip. */
export function regularPolygon(
  center: Point2D,
  radius: number,
  sides: number,
  phase: number,
  innerRatio?: number,
): Point2D[] {
  const count = innerRatio === undefined ? sides : sides * 2;
  return Array.from({ length: count }, (_, i) => {
    const r = innerRatio !== undefined && i % 2 === 1 ? radius * innerRatio : radius;
    const a = phase + (i / count) * TAU;
    return { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
  });
}

/**
 * Hold-to-snap follow-through: the shape has just snapped and the pen is still down.
 * Lines and arrows keep their start and follow the pen with their end; every other shape
 * scales and turns around its centre. Always computed from `base`, so there is no drift.
 */
export function adjustSnappedShape(base: ShapeElement, grab: Point2D, now: Point2D): ShapeElement {
  const next = JSON.parse(JSON.stringify(base)) as ShapeElement;

  if (isLineShape(base) && base.vertices && base.vertices.length >= 2) {
    const start = { x: base.x + base.vertices[0].x, y: base.y + base.vertices[0].y };
    const end = {
      x: base.x + base.vertices[1].x + now.x - grab.x,
      y: base.y + base.vertices[1].y + now.y - grab.y,
    };
    const box = computeBBox([start, end]);
    next.x = box.minX;
    next.y = box.minY;
    next.width = Math.max(1, box.maxX - box.minX);
    next.height = Math.max(1, box.maxY - box.minY);
    next.vertices = [start, end].map((p) => ({ x: p.x - box.minX, y: p.y - box.minY }));
    return next;
  }

  const cx = base.x + base.width * 0.5;
  const cy = base.y + base.height * 0.5;
  const r0 = Math.hypot(grab.x - cx, grab.y - cy);
  if (r0 < 1) return next;
  const minScale = Math.min(1, 12 / Math.max(base.width, base.height));
  const scale = clamp(Math.hypot(now.x - cx, now.y - cy) / r0, minScale, 50);
  next.width = base.width * scale;
  next.height = base.height * scale;
  next.x = cx - next.width * 0.5;
  next.y = cy - next.height * 0.5;
  next.vertices = base.vertices?.map((v) => ({ x: v.x * scale, y: v.y * scale }));

  if (base.shapeKind !== "circle") {
    let turn = Math.atan2(now.y - cy, now.x - cx) - Math.atan2(grab.y - cy, grab.x - cx);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Small wobbles while resizing should not tilt the shape; settle on 15° steps when close
    const step = Math.PI / 12;
    const nearest = Math.round(turn / step) * step;
    if (Math.abs(turn - nearest) < (nearest === 0 ? 0.09 : 0.05)) turn = nearest;
    next.rotation = (base.rotation || 0) + turn;
  }
  return next;
}
