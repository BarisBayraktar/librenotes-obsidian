/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { EraserMode, Point2D, Stroke, StrokePoint } from "../types/ink";
import { generateId } from "../utils/id";
import { bboxIntersects, computeBBox, pointToSegmentDistance } from "../utils/math";

export interface EraseResult {
  /** IDs of original strokes removed or split */
  removedStrokeIds: string[];
  /** Newly created surviving sub-strokes (for precision segment eraser) */
  addedStrokes: Stroke[];
}

/**
 * Vector Eraser Engine supporting:
 * 1. **Stroke Eraser**: removes any stroke intersected by the eraser capsule.
 * 2. **Precision / Pixel Vector Eraser**: splits intersected strokes cleanly around
 *    the erased region into crisp surviving vector sub-strokes (zero ugly raster masks!).
 * 3. **Highlighter-Only Eraser**: removes/splits only highlighter strokes, leaving ink untouched.
 */
export class EraserEngine {
  /**
   * Computes which strokes are removed or split along an eraser movement segment (from -> to).
   */
  eraseAlongSegment(
    strokes: readonly Stroke[],
    from: Point2D,
    to: Point2D,
    radius: number,
    mode: EraserMode,
  ): EraseResult {
    const eraserBox = {
      minX: Math.min(from.x, to.x) - radius,
      minY: Math.min(from.y, to.y) - radius,
      maxX: Math.max(from.x, to.x) + radius,
      maxY: Math.max(from.y, to.y) + radius,
    };

    const removedStrokeIds: string[] = [];
    const addedStrokes: Stroke[] = [];

    for (const stroke of strokes) {
      if (mode === "highlighter-only" && !stroke.style.brush.startsWith("highlighter")) {
        continue;
      }
      if (!bboxIntersects(stroke.bbox, eraserBox)) continue;

      const hitRadius = radius + stroke.style.width * 0.45;
      if (!this.strokeIntersectsSegment(stroke, from, to, hitRadius)) continue;

      removedStrokeIds.push(stroke.id);

      if (mode === "precision") {
        const surviving = this.splitStrokeOutsideEraser(stroke, from, to, hitRadius);
        addedStrokes.push(...surviving);
      }
    }

    return { removedStrokeIds, addedStrokes };
  }

  /**
   * Checks whether any segment of a stroke passes within `threshold` of the eraser segment.
   */
  strokeIntersectsSegment(
    stroke: Stroke,
    e0: Point2D,
    e1: Point2D,
    threshold: number,
  ): boolean {
    const pts = stroke.points;
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      return pointToSegmentDistance(pts[0], e0, e1) <= threshold;
    }
    for (let i = 0; i < pts.length; i++) {
      if (pointToSegmentDistance(pts[i], e0, e1) <= threshold) return true;
      if (i > 0) {
        // Also check eraser endpoints against stroke segment for fast thin strokes
        if (pointToSegmentDistance(e0, pts[i - 1], pts[i]) <= threshold) return true;
        if (pointToSegmentDistance(e1, pts[i - 1], pts[i]) <= threshold) return true;
        // A fast swipe can cross a long segment far from all four ends
        if (segmentsCross(e0, e1, pts[i - 1], pts[i])) return true;
      }
    }
    return false;
  }

  /**
   * Splits a stroke into contiguous runs of points that lie outside the eraser sweep capsule.
   */
  private splitStrokeOutsideEraser(
    stroke: Stroke,
    e0: Point2D,
    e1: Point2D,
    threshold: number,
  ): Stroke[] {
    const pts = stroke.points;
    if (pts.length <= 1) return [];

    // Densify long segments so precision erasing through a straight line slices cleanly
    const dense: StrokePoint[] = [pts[0]];
    const stepMax = Math.max(2, threshold * 0.5);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen > stepMax) {
        const divs = Math.ceil(segLen / stepMax);
        for (let k = 1; k < divs; k++) {
          const t = k / divs;
          dense.push({
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            pressure: a.pressure + (b.pressure - a.pressure) * t,
            tiltX: a.tiltX + (b.tiltX - a.tiltX) * t,
            tiltY: a.tiltY + (b.tiltY - a.tiltY) * t,
            timestamp: Math.round(a.timestamp + (b.timestamp - a.timestamp) * t),
            audioTimeMs:
              a.audioTimeMs !== undefined && b.audioTimeMs !== undefined
                ? Math.round(a.audioTimeMs + (b.audioTimeMs - a.audioTimeMs) * t)
                : a.audioTimeMs,
          });
        }
      }
      dense.push(b);
    }

    const fragments: StrokePoint[][] = [];
    let current: StrokePoint[] = [];

    for (const p of dense) {
      const hit = pointToSegmentDistance(p, e0, e1) <= threshold;
      if (hit) {
        if (current.length >= 2) {
          fragments.push(current);
        }
        current = [];
      } else {
        current.push(p);
      }
    }
    if (current.length >= 2) {
      fragments.push(current);
    }

    return fragments.map((frag) => ({
      ...stroke,
      id: generateId("str"),
      points: frag,
      style: { ...stroke.style },
      bbox: computeBBox(frag, stroke.style.width * 1.5),
      audioStartMs: frag[0].audioTimeMs ?? stroke.audioStartMs,
      audioEndMs: frag[frag.length - 1].audioTimeMs ?? stroke.audioEndMs,
    }));
  }
}

/** Whether segments AB and CD cross each other (touching ends are found by distance instead). */
function segmentsCross(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const side = (p: Point2D, q: Point2D, r: Point2D) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
