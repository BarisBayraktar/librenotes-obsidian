/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, StrokePoint, Transform2D } from "../types/ink";

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distSq(a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function computeBBox(points: readonly Point2D[], padding = 0): BoundingBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  };
}

export function bboxIntersects(a: BoundingBox, b: BoundingBox): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

export function bboxContainsPoint(box: BoundingBox, p: Point2D): boolean {
  return p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
}

export function mergeBBoxes(boxes: readonly BoundingBox[]): BoundingBox {
  if (boxes.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Shortest distance from point P to line segment AB.
 */
export function pointToSegmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq, 0, 1);
  const projX = a.x + t * vx;
  const projY = a.y + t * vy;
  return Math.hypot(p.x - projX, p.y - projY);
}

/**
 * Ray-casting point-in-polygon test (used for freeform lasso selection).
 */
export function pointInPolygon(p: Point2D, polygon: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Pressure error that counts as much as the whole position tolerance when simplifying. */
const PRESSURE_TOLERANCE = 0.05;

/**
 * Ramer-Douglas-Peucker polyline simplification preserving StrokePoint metadata. A point stays when
 * dropping it would move the line by more than `epsilon`, or change its pressure along the line.
 */
export function simplifyStrokePoints(
  points: readonly StrokePoint[],
  epsilon: number,
): StrokePoint[] {
  if (points.length <= 2 || epsilon <= 0) return points.slice();

  let maxError = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  const vx = last.x - first.x;
  const vy = last.y - first.y;
  const lenSq = vx * vx + vy * vy;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const t = lenSq < 1e-9 ? 0 : clamp(((p.x - first.x) * vx + (p.y - first.y) * vy) / lenSq, 0, 1);
    // In units of the tolerance, so that position and pressure compare
    const error = Math.max(
      pointToSegmentDistance(p, first, last) / epsilon,
      Math.abs(p.pressure - lerp(first.pressure, last.pressure, t)) / PRESSURE_TOLERANCE,
    );
    if (error > maxError) {
      maxError = error;
      index = i;
    }
  }

  if (maxError > 1) {
    const left = simplifyStrokePoints(points.slice(0, index + 1), epsilon);
    const right = simplifyStrokePoints(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/**
 * Adds interpolated points so that neighbours are at most `maxGap` apart. Strokes are stored with few
 * points but drawn with curves and tapers that expect the dense ones of a live stroke. The original
 * points stay, as the same objects; without long segments the input itself is returned.
 */
export function densifyStrokePoints(points: StrokePoint[], maxGap: number): StrokePoint[] {
  if (!points.some((p, i) => i > 0 && dist(points[i - 1], p) > maxGap)) return points;
  const out: StrokePoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    // Capped so that a broken file with far-off coordinates cannot exhaust memory
    const steps = Math.min(4096, Math.ceil(dist(a, b) / maxGap));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      out.push({
        ...a,
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        pressure: lerp(a.pressure, b.pressure, t),
        tiltX: lerp(a.tiltX, b.tiltX, t),
        tiltY: lerp(a.tiltY, b.tiltY, t),
        timestamp: lerp(a.timestamp, b.timestamp, t),
      });
    }
    out.push(b);
  }
  return out;
}

/**
 * Applies a 2D affine transform around a pivot point (scale -> rotate -> translate).
 */
export function applyTransformToPoint(p: Point2D, t: Transform2D): Point2D {
  const sx = (p.x - t.pivotX) * t.scaleX;
  const sy = (p.y - t.pivotY) * t.scaleY;
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  return {
    x: sx * cos - sy * sin + t.pivotX + t.dx,
    y: sx * sin + sy * cos + t.pivotY + t.dy,
  };
}

/**
 * Computes total polyline arc length.
 */
export function polylineLength(points: readonly Point2D[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += dist(points[i - 1], points[i]);
  }
  return len;
}

/**
 * Resamples a polyline to exactly N evenly-spaced points (core primitive for $P recognition & shape fitting).
 */
export function resamplePolyline(points: readonly Point2D[], count: number): Point2D[] {
  if (points.length === 0 || count <= 0) return [];
  if (points.length === 1) return Array.from({ length: count }, () => ({ ...points[0] }));

  const totalLen = polylineLength(points);
  if (totalLen < 1e-6) {
    return Array.from({ length: count }, () => ({ ...points[0] }));
  }

  const interval = totalLen / (count - 1);
  const resampled: Point2D[] = [{ x: points[0].x, y: points[0].y }];
  let accumulated = 0;
  let prev: Point2D = { x: points[0].x, y: points[0].y };

  for (let i = 1; i < points.length; i++) {
    const curr = points[i];
    let d = dist(prev, curr);
    while (accumulated + d >= interval && resampled.length < count) {
      const ratio = (interval - accumulated) / Math.max(d, 1e-9);
      const nx = prev.x + ratio * (curr.x - prev.x);
      const ny = prev.y + ratio * (curr.y - prev.y);
      const np = { x: nx, y: ny };
      resampled.push(np);
      prev = np;
      d = dist(prev, curr);
      accumulated = 0;
    }
    accumulated += d;
    prev = curr;
  }

  while (resampled.length < count) {
    const last = points[points.length - 1];
    resampled.push({ x: last.x, y: last.y });
  }
  return resampled;
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) for procedural pencil graphite texture.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
