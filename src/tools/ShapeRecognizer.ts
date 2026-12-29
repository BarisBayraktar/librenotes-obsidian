/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, Stroke } from "../types/ink";
import type { ShapeElement, ShapeKind } from "../types/elements";
import { generateId } from "../utils/id";
import { regularPolygon } from "./ShapeGeometry";
import {
  computeBBox,
  dist,
  pointToSegmentDistance,
  polylineLength,
  resamplePolyline,
} from "../utils/math";

/** Inner radius of a classic five-pointed star, whose edges line up across the tips. */
const STAR_INNER_RATIO = 0.382;

export interface RecognizedShapeResult {
  kind: ShapeKind;
  confidence: number;
  element: ShapeElement;
}

/**
 * Offline geometric shape recognizer powering both the Shape tool and
 * Noteshelf/Notability-style "draw & hold to snap" auto-shape conversion.
 *
 * Recognizes: straight lines, arrows, circles, ellipses, rectangles/squares,
 * triangles, regular pentagons / hexagons / octagons, five-pointed stars (outlined or drawn
 * in one crossing stroke), and other closed polygons — plus optional grid & angle snapping.
 */
export class ShapeRecognizer {
  /**
   * Attempts to recognize a freehand vector stroke as a clean geometric shape.
   * Returns null if the stroke does not match a geometric primitive with sufficient confidence.
   */
  recognize(
    stroke: Stroke,
    options?: { snapGridPt?: number; fillColor?: string },
  ): RecognizedShapeResult | null {
    const pts = stroke.points;
    if (pts.length < 4) return null;

    const totalLen = polylineLength(pts);
    if (totalLen < 16) return null;

    const bbox = computeBBox(pts);
    const width = Math.max(1, bbox.maxX - bbox.minX);
    const height = Math.max(1, bbox.maxY - bbox.minY);
    const diag = Math.hypot(width, height);
    const start = pts[0];
    const end = pts[pts.length - 1];
    const endToEnd = dist(start, end);

    const base = {
      id: generateId("shp"),
      strokeColor: stroke.style.color,
      ...(stroke.style.effect && stroke.style.effect !== "solid" ? { effect: stroke.style.effect } : {}),
      strokeWidth: stroke.style.width,
      fillColor: options?.fillColor ?? "transparent",
      opacity: stroke.style.opacity,
      rotation: 0,
      zIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // 1. Straight line / Arrow test (open stroke with low perpendicular deviation)
    const maxLineDev = this.maxDeviationFromLine(pts, start, end);
    const lineLinearity = endToEnd / Math.max(totalLen, 1e-6);
    if (lineLinearity > 0.92 && maxLineDev < Math.max(8, diag * 0.08)) {
      const snappedStart = this.snapPoint(start, options?.snapGridPt);
      const snappedEnd = this.snapLineEndpoint(snappedStart, this.snapPoint(end, options?.snapGridPt));
      const minX = Math.min(snappedStart.x, snappedEnd.x);
      const minY = Math.min(snappedStart.y, snappedEnd.y);
      return {
        kind: "line",
        confidence: Math.min(0.99, lineLinearity),
        element: {
          ...base,
          type: "shape",
          shapeKind: "line",
          x: minX,
          y: minY,
          width: Math.max(1, Math.abs(snappedEnd.x - snappedStart.x)),
          height: Math.max(1, Math.abs(snappedEnd.y - snappedStart.y)),
          vertices: [
            { x: snappedStart.x - minX, y: snappedStart.y - minY },
            { x: snappedEnd.x - minX, y: snappedEnd.y - minY },
          ],
        },
      };
    }

    // 2. Single-stroke arrow detection (long shaft followed by sharp hook near end)
    const arrowCandidate = this.detectSingleStrokeArrow(pts, diag);
    if (arrowCandidate) {
      const s0 = this.snapPoint(arrowCandidate.start, options?.snapGridPt);
      const s1 = this.snapLineEndpoint(s0, this.snapPoint(arrowCandidate.end, options?.snapGridPt));
      const minX = Math.min(s0.x, s1.x);
      const minY = Math.min(s0.y, s1.y);
      return {
        kind: "arrow",
        confidence: arrowCandidate.confidence,
        element: {
          ...base,
          type: "shape",
          shapeKind: "arrow",
          x: minX,
          y: minY,
          width: Math.max(1, Math.abs(s1.x - s0.x)),
          height: Math.max(1, Math.abs(s1.y - s0.y)),
          vertices: [
            { x: s0.x - minX, y: s0.y - minY },
            { x: s1.x - minX, y: s1.y - minY },
          ],
        },
      };
    }

    // 3. Closed shapes (circle, ellipse, triangle, rectangle)
    const isClosed = endToEnd < Math.max(24, diag * 0.28);
    if (!isClosed) return null;

    const sampled = resamplePolyline(pts, 48);

    // Regular polygons & stars first: a neat hexagon or octagon also passes the ellipse test
    const regular = this.detectCrossingStar(sampled, diag) ?? this.fitRegularPolygon(pts, bbox);
    if (regular) {
      const box = computeBBox(regular.vertices);
      return {
        kind: "polygon",
        confidence: regular.confidence,
        element: {
          ...base,
          type: "shape",
          shapeKind: "polygon",
          x: box.minX,
          y: box.minY,
          width: Math.max(1, box.maxX - box.minX),
          height: Math.max(1, box.maxY - box.minY),
          vertices: regular.vertices.map((v) => ({ x: v.x - box.minX, y: v.y - box.minY })),
        },
      };
    }

    // 3a. Ellipse / Circle fit
    const ellipseScore = this.scoreEllipseFit(sampled, bbox);
    // 3b. Corner detection for polygons (triangle vs rectangle)
    const corners = this.detectCorners(sampled, diag);

    // Check rectangle vs ellipse vs triangle
    const rectScore = this.scoreRectangleFit(sampled, bbox);
    const triScore = corners.length === 3 ? this.scorePolygonFit(sampled, corners) : 0;

    if (ellipseScore >= 0.8 && ellipseScore >= rectScore + 0.04 && ellipseScore >= triScore) {
      const aspect = width / height;
      const isCircle = aspect > 0.82 && aspect < 1.22;
      const size = isCircle ? (width + height) * 0.5 : 0;
      const cx = (bbox.minX + bbox.maxX) * 0.5;
      const cy = (bbox.minY + bbox.maxY) * 0.5;
      const finalW = isCircle ? size : width;
      const finalH = isCircle ? size : height;
      return {
        kind: isCircle ? "circle" : "ellipse",
        confidence: ellipseScore,
        element: {
          ...base,
          type: "shape",
          shapeKind: isCircle ? "circle" : "ellipse",
          x: cx - finalW * 0.5,
          y: cy - finalH * 0.5,
          width: finalW,
          height: finalH,
        },
      };
    }

    if (corners.length === 3 && triScore >= 0.78 && triScore > rectScore) {
      const triBox = computeBBox(corners);
      return {
        kind: "triangle",
        confidence: triScore,
        element: {
          ...base,
          type: "shape",
          shapeKind: "triangle",
          x: triBox.minX,
          y: triBox.minY,
          width: Math.max(1, triBox.maxX - triBox.minX),
          height: Math.max(1, triBox.maxY - triBox.minY),
          vertices: corners.map((c) => ({ x: c.x - triBox.minX, y: c.y - triBox.minY })),
        },
      };
    }

    if (rectScore >= 0.78) {
      const x = options?.snapGridPt ? Math.round(bbox.minX / options.snapGridPt) * options.snapGridPt : bbox.minX;
      const y = options?.snapGridPt ? Math.round(bbox.minY / options.snapGridPt) * options.snapGridPt : bbox.minY;
      return {
        kind: "rectangle",
        confidence: rectScore,
        element: {
          ...base,
          type: "shape",
          shapeKind: "rectangle",
          x,
          y,
          width,
          height,
        },
      };
    }

    if (corners.length >= 3 && corners.length <= 6) {
      const polyScore = this.scorePolygonFit(sampled, corners);
      if (polyScore >= 0.76) {
        const polyBox = computeBBox(corners);
        return {
          kind: corners.length === 3 ? "triangle" : "polygon",
          confidence: polyScore,
          element: {
            ...base,
            type: "shape",
            shapeKind: corners.length === 3 ? "triangle" : "polygon",
            x: polyBox.minX,
            y: polyBox.minY,
            width: Math.max(1, polyBox.maxX - polyBox.minX),
            height: Math.max(1, polyBox.maxY - polyBox.minY),
            vertices: corners.map((c) => ({ x: c.x - polyBox.minX, y: c.y - polyBox.minY })),
          },
        };
      }
    }

    return null;
  }

  /** A star drawn the usual way: five straight lines crossing each other, turning twice around. */
  private detectCrossingStar(
    pts: readonly Point2D[],
    diag: number,
  ): { vertices: Point2D[]; confidence: number } | null {
    let turning = 0;
    const step = 2;
    for (let i = step; i + step < pts.length; i++) {
      const a = Math.atan2(pts[i].y - pts[i - step].y, pts[i].x - pts[i - step].x);
      const b = Math.atan2(pts[i + step].y - pts[i].y, pts[i + step].x - pts[i].x);
      turning += Math.atan2(Math.sin(b - a), Math.cos(b - a)) / step;
    }
    // Five 144° tips make 720°; the tip where the pen starts and stops is not counted here
    if (Math.abs(turning) < Math.PI * 2.6 || Math.abs(turning) > Math.PI * 4.6) return null;

    const tips = this.detectCorners(pts, diag);
    if (tips.length !== 5) return null;
    const c = {
      x: tips.reduce((sum, p) => sum + p.x, 0) / 5,
      y: tips.reduce((sum, p) => sum + p.y, 0) / 5,
    };
    const radius = tips.reduce((sum, p) => sum + dist(p, c), 0) / 5;
    if (radius < 8) return null;
    const angles = tips.map((p) => Math.atan2(p.y - c.y, p.x - c.x));
    const fifth = (Math.PI * 2) / 5;
    const phase = Math.atan2(
      angles.reduce((sum, a) => sum + Math.sin(a * 5), 0),
      angles.reduce((sum, a) => sum + Math.cos(a * 5), 0),
    ) / 5;
    const slots = new Set<number>();
    let err = 0;
    for (let i = 0; i < 5; i++) {
      const slot = Math.round((angles[i] - phase) / fifth);
      slots.add(((slot % 5) + 5) % 5);
      err += Math.abs(angles[i] - phase - slot * fifth) + Math.abs(dist(tips[i], c) / radius - 1);
    }
    err /= 5;
    if (slots.size !== 5 || err > 0.4) return null;
    return {
      vertices: regularPolygon(c, radius, 5, this.uprightPhase(phase, 5), STAR_INNER_RATIO),
      confidence: Math.max(0.84, 0.97 - err * 0.3),
    };
  }

  /**
   * Compares the outline's distance from its centre, by angle, with ideal pentagons, hexagons,
   * octagons and stars. Triangles, squares and ellipses compete too, so they are left alone.
   */
  private fitRegularPolygon(
    pts: readonly Point2D[],
    bbox: BoundingBox,
  ): { vertices: Point2D[]; confidence: number } | null {
    const outline = resamplePolyline([...pts, pts[0]], 97).slice(0, 96);
    const center = this.areaCentroid(outline);
    if (!center) return null;
    const polar = outline.map((p) => ({ r: dist(p, center), a: Math.atan2(p.y - center.y, p.x - center.x) }));

    const candidates: { sides: number; inner?: number; accept: boolean }[] = [
      { sides: 3, accept: false },
      { sides: 4, accept: false },
      { sides: 5, accept: true },
      { sides: 6, accept: true },
      { sides: 8, accept: true },
      ...[0.38, 0.46, 0.54].map((inner) => ({ sides: 5, inner, accept: true })),
    ];
    let best: { sides: number; inner?: number; accept: boolean; err: number; phase: number; radius: number } | null = null;
    for (const cand of candidates) {
      const sector = (Math.PI * 2) / cand.sides;
      for (let k = 0; k < 30; k++) {
        const phase = (k / 30) * sector;
        const ideal = polar.map((q) => this.regularRadius(q.a - phase, cand.sides, cand.inner));
        const radius = polar.reduce((sum, q, i) => sum + q.r / ideal[i], 0) / polar.length;
        const err = polar.reduce((sum, q, i) => sum + Math.abs(q.r / radius - ideal[i]), 0) / polar.length;
        if (!best || err < best.err) best = { ...cand, err, phase, radius };
      }
    }
    if (!best || !best.accept || best.radius < 8) return null;

    const cx = (bbox.minX + bbox.maxX) * 0.5;
    const cy = (bbox.minY + bbox.maxY) * 0.5;
    const rx = Math.max(1, (bbox.maxX - bbox.minX) * 0.5);
    const ry = Math.max(1, (bbox.maxY - bbox.minY) * 0.5);
    const meanR = polar.reduce((sum, q) => sum + q.r, 0) / polar.length;
    const ellipseErr = Math.min(
      polar.reduce((sum, q) => sum + Math.abs(q.r / meanR - 1), 0) / polar.length,
      outline.reduce((sum, p) => sum + Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1), 0) / outline.length,
    );
    const limit = best.inner === undefined ? 0.045 : 0.075;
    if (best.err > limit || best.err > ellipseErr * 0.68) return null;
    return {
      vertices: regularPolygon(
        center,
        best.radius,
        best.sides,
        this.uprightPhase(best.phase, best.sides),
        best.inner === undefined ? undefined : STAR_INNER_RATIO,
      ),
      confidence: Math.max(0.84, 1 - best.err * 2.4),
    };
  }

  /** Distance from the centre to the edge of a unit polygon (or star) at `angle` from a tip. */
  private regularRadius(angle: number, sides: number, inner?: number): number {
    const sector = (Math.PI * 2) / sides;
    const half = sector * 0.5;
    const t = ((angle % sector) + sector) % sector;
    if (inner === undefined) return Math.cos(half) / Math.cos(t - half);
    const fromTip = Math.min(t, sector - t);
    return (inner * Math.sin(half)) / (Math.sin(fromTip) + inner * Math.sin(half - fromTip));
  }

  /** Straightens a nearly upright (or nearly flat) polygon. */
  private uprightPhase(phase: number, sides: number): number {
    const half = Math.PI / sides;
    const nearest = Math.round((phase + Math.PI / 2) / half) * half - Math.PI / 2;
    return Math.abs(phase - nearest) < 0.12 ? nearest : phase;
  }

  private areaCentroid(pts: readonly Point2D[]): Point2D | null {
    let area = 0;
    let x = 0;
    let y = 0;
    const o = pts[0];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const cross = (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y);
      area += cross;
      x += (p.x + q.x - 2 * o.x) * cross;
      y += (p.y + q.y - 2 * o.y) * cross;
    }
    if (Math.abs(area) < 1) return null;
    return { x: o.x + x / (3 * area), y: o.y + y / (3 * area) };
  }

  private maxDeviationFromLine(pts: readonly Point2D[], a: Point2D, b: Point2D): number {
    let maxD = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = pointToSegmentDistance(pts[i], a, b);
      if (d > maxD) maxD = d;
    }
    return maxD;
  }

  private scoreEllipseFit(pts: readonly Point2D[], bbox: BoundingBox): number {
    const cx = (bbox.minX + bbox.maxX) * 0.5;
    const cy = (bbox.minY + bbox.maxY) * 0.5;
    const rx = Math.max(1, (bbox.maxX - bbox.minX) * 0.5);
    const ry = Math.max(1, (bbox.maxY - bbox.minY) * 0.5);

    let errSum = 0;
    for (const p of pts) {
      const normR = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      errSum += Math.abs(normR - 1);
    }
    const meanErr = errSum / pts.length;
    return Math.max(0, 1 - meanErr * 2.4);
  }

  private scoreRectangleFit(pts: readonly Point2D[], bbox: BoundingBox): number {
    const diag = Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    if (diag < 1) return 0;

    let distSum = 0;
    for (const p of pts) {
      const dLeft = Math.abs(p.x - bbox.minX);
      const dRight = Math.abs(p.x - bbox.maxX);
      const dTop = Math.abs(p.y - bbox.minY);
      const dBottom = Math.abs(p.y - bbox.maxY);
      distSum += Math.min(dLeft, dRight, dTop, dBottom);
    }
    const meanNormErr = distSum / pts.length / diag;
    // Also verify all 4 sides are reasonably visited
    const tol = Math.max(10, diag * 0.12);
    let hasL = false, hasR = false, hasT = false, hasB = false;
    for (const p of pts) {
      if (Math.abs(p.x - bbox.minX) < tol) hasL = true;
      if (Math.abs(p.x - bbox.maxX) < tol) hasR = true;
      if (Math.abs(p.y - bbox.minY) < tol) hasT = true;
      if (Math.abs(p.y - bbox.maxY) < tol) hasB = true;
    }
    const coverage = [hasL, hasR, hasT, hasB].filter(Boolean).length / 4;
    return Math.max(0, (1 - meanNormErr * 6.5) * coverage);
  }

  private scorePolygonFit(pts: readonly Point2D[], vertices: readonly Point2D[]): number {
    if (vertices.length < 3) return 0;
    const bbox = computeBBox(vertices);
    const diag = Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    if (diag < 1) return 0;

    let sum = 0;
    for (const p of pts) {
      let best = Infinity;
      for (let i = 0; i < vertices.length; i++) {
        const a = vertices[i];
        const b = vertices[(i + 1) % vertices.length];
        const d = pointToSegmentDistance(p, a, b);
        if (d < best) best = d;
      }
      sum += best;
    }
    const meanNorm = sum / pts.length / diag;
    return Math.max(0, 1 - meanNorm * 6.0);
  }

  private detectCorners(pts: readonly Point2D[], diag: number): Point2D[] {
    const n = pts.length;
    if (n < 12) return [];
    const window = 3;
    const candidates: { idx: number; sharpness: number; pt: Point2D }[] = [];

    for (let i = 0; i < n; i++) {
      const prev = pts[(i - window + n) % n];
      const curr = pts[i];
      const next = pts[(i + window) % n];
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-4 || l2 < 1e-4) continue;
      const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
      // Turning angle > ~48 degrees => cos < 0.66
      if (cos < 0.62) {
        candidates.push({ idx: i, sharpness: 1 - cos, pt: curr });
      }
    }

    // Non-maximum suppression: keep sharpest corners separated by at least 18% of diagonal
    const minSep = Math.max(14, diag * 0.18);
    candidates.sort((a, b) => b.sharpness - a.sharpness);
    const selected: { idx: number; pt: Point2D }[] = [];
    for (const c of candidates) {
      if (selected.every((s) => dist(s.pt, c.pt) > minSep)) {
        selected.push({ idx: c.idx, pt: c.pt });
      }
    }
    selected.sort((a, b) => a.idx - b.idx);
    return selected.map((s) => s.pt);
  }

  private detectSingleStrokeArrow(
    pts: readonly Point2D[],
    diag: number,
  ): { start: Point2D; end: Point2D; confidence: number } | null {
    if (pts.length < 8) return null;
    // Find the point farthest from start — if it is in the final 65..92% of the stroke
    // and the shaft up to it is straight while the final tail bends sharply back, it's an arrow!
    const start = pts[0];
    let apexIdx = 0;
    let maxD = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = dist(start, pts[i]);
      if (d > maxD) {
        maxD = d;
        apexIdx = i;
      }
    }
    if (apexIdx < pts.length * 0.55 || apexIdx >= pts.length - 2) return null;
    const shaft = pts.slice(0, apexIdx + 1);
    const tail = pts.slice(apexIdx);
    const shaftLen = polylineLength(shaft);
    const tailLen = polylineLength(tail);
    if (tailLen < 6 || tailLen > shaftLen * 0.45) return null;

    const shaftLin = dist(start, pts[apexIdx]) / Math.max(shaftLen, 1e-6);
    const maxDev = this.maxDeviationFromLine(shaft, start, pts[apexIdx]);
    if (shaftLin > 0.9 && maxDev < Math.max(8, diag * 0.09)) {
      return { start, end: pts[apexIdx], confidence: Math.min(0.95, shaftLin) };
    }
    return null;
  }

  private snapPoint(p: Point2D, gridPt?: number): Point2D {
    if (!gridPt || gridPt <= 0) return { ...p };
    return {
      x: Math.round(p.x / gridPt) * gridPt,
      y: Math.round(p.y / gridPt) * gridPt,
    };
  }

  private snapLineEndpoint(start: Point2D, end: Point2D): Point2D {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return end;
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Snap to nearest 15-degree axis if within 4 degrees
    const nearest15 = Math.round(angleDeg / 15) * 15;
    if (Math.abs(angleDeg - nearest15) < 4) {
      const rad = (nearest15 * Math.PI) / 180;
      return {
        x: start.x + Math.cos(rad) * len,
        y: start.y + Math.sin(rad) * len,
      };
    }
    return end;
  }
}
