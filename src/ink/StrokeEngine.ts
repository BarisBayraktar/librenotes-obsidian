/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type {
  Point2D,
  PointerInputKind,
  Stroke,
  StrokePoint,
  StrokeStyle,
} from "../types/ink";
import { PressureCurve } from "./PressureCurve";
import { generateId } from "../utils/id";
import { clamp, computeBBox, densifyStrokePoints, dist, lerp, simplifyStrokePoints } from "../utils/math";

/** Longest segment (pt) a stroke is drawn with; short enough that curve smoothing cannot cut corners. */
export const DRAW_MAX_GAP_PT = 3;

export interface StrokeOutline {
  /** Closed polygon vertices suitable for Canvas2D fill(), SVG <path>, and PDF vector export */
  polygon: Point2D[];
  /** Per-point computed radii */
  radii: number[];
}

export interface AudioBinding {
  audioId: string;
  getCurrentTimeMs: () => number;
}

/**
 * Manages live vector stroke capture, input stabilization, straight-highlighter snapping,
 * synchronized audio timestamping, and variable-width polygon outline generation.
 */
export class StrokeEngine {
  private activeStroke: Stroke | null = null;
  private rawLastPoint: StrokePoint | null = null;
  private filteredX = 0;
  private filteredY = 0;

  constructor(private readonly pressureCurve = new PressureCurve(1.0)) {}

  getPressureCurve(): PressureCurve {
    return this.pressureCurve;
  }

  getActiveStroke(): Stroke | null {
    return this.activeStroke;
  }

  beginStroke(
    x: number,
    y: number,
    rawPressure: number,
    tiltX: number,
    tiltY: number,
    style: StrokeStyle,
    inputKind: PointerInputKind,
    options?: { twist?: number; timestamp?: number; audio?: AudioBinding | null },
  ): Stroke {
    const timestamp = options?.timestamp ?? Date.now();
    const pressure = this.pressureCurve.normalize(rawPressure, inputKind, 0);
    const audioTimeMs = options?.audio ? options.audio.getCurrentTimeMs() : undefined;

    const pt: StrokePoint = {
      x,
      y,
      pressure,
      tiltX,
      tiltY,
      twist: options?.twist,
      timestamp,
      audioTimeMs,
    };

    this.filteredX = x;
    this.filteredY = y;
    this.rawLastPoint = pt;

    const isHighlighter = style.brush.startsWith("highlighter");
    this.activeStroke = {
      id: generateId("str"),
      points: [pt],
      style: { ...style },
      bbox: computeBBox([pt], style.width),
      createdAt: timestamp,
      audioId: options?.audio?.audioId,
      audioStartMs: audioTimeMs,
      audioEndMs: audioTimeMs,
      layer: isHighlighter ? "under-ink" : "ink",
      inputKind,
    };
    return this.activeStroke;
  }

  appendPoint(
    x: number,
    y: number,
    rawPressure: number,
    tiltX: number,
    tiltY: number,
    options?: { twist?: number; timestamp?: number; audio?: AudioBinding | null },
  ): Stroke | null {
    const stroke = this.activeStroke;
    if (!stroke || !this.rawLastPoint) return null;

    const timestamp = options?.timestamp ?? Date.now();
    const dt = Math.max(1, timestamp - this.rawLastPoint.timestamp);
    const rawDist = Math.hypot(x - this.rawLastPoint.x, y - this.rawLastPoint.y);

    // Filter micro-jitter (< 0.45 pt) unless it's a sharp pressure change
    if (rawDist < 0.45 && Math.abs(rawPressure - this.rawLastPoint.pressure) < 0.08) {
      return stroke;
    }

    const velocity = rawDist / dt;
    const pressure = this.pressureCurve.normalize(
      rawPressure,
      stroke.inputKind ?? "mouse",
      velocity,
    );

    // Exponential moving-average stabilization based on style.smoothing
    const smooth = clamp(stroke.style.smoothing, 0, 0.85);
    const alpha = 1 - smooth * 0.72;
    this.filteredX = lerp(this.filteredX, x, alpha);
    this.filteredY = lerp(this.filteredY, y, alpha);

    const audioTimeMs = options?.audio ? options.audio.getCurrentTimeMs() : undefined;

    const pt: StrokePoint = {
      x: this.filteredX,
      y: this.filteredY,
      pressure,
      tiltX,
      tiltY,
      twist: options?.twist,
      timestamp,
      audioTimeMs,
    };

    // Straight-line highlighter keeps start point and smoothly projects end point
    if (stroke.style.brush === "highlighter-straight") {
      const start = stroke.points[0];
      const dx = pt.x - start.x;
      const dy = pt.y - start.y;
      // Snap gently to horizontal or vertical if within 8 degrees
      const angle = Math.atan2(dy, dx);
      const deg = (angle * 180) / Math.PI;
      let sx = pt.x;
      let sy = pt.y;
      if (Math.abs(deg) < 8 || Math.abs(Math.abs(deg) - 180) < 8) {
        sy = start.y;
      } else if (Math.abs(Math.abs(deg) - 90) < 8) {
        sx = start.x;
      }
      const snapped: StrokePoint = { ...pt, x: sx, y: sy };
      if (stroke.points.length === 1) {
        stroke.points.push(snapped);
      } else {
        stroke.points[1] = snapped;
      }
    } else {
      stroke.points.push(pt);
    }

    this.rawLastPoint = pt;
    if (audioTimeMs !== undefined) {
      stroke.audioEndMs = audioTimeMs;
    }

    // Incrementally expand bounding box
    const pad = stroke.style.width * 1.5;
    if (pt.x - pad < stroke.bbox.minX) stroke.bbox.minX = pt.x - pad;
    if (pt.y - pad < stroke.bbox.minY) stroke.bbox.minY = pt.y - pad;
    if (pt.x + pad > stroke.bbox.maxX) stroke.bbox.maxX = pt.x + pad;
    if (pt.y + pad > stroke.bbox.maxY) stroke.bbox.maxY = pt.y + pad;

    return stroke;
  }

  /**
   * Finalizes the active stroke, optionally applying gentle lossless-visual RDP simplification
   * to keep `.ink` files compact and crisp.
   */
  endStroke(simplifyEpsilon = 0.25): Stroke | null {
    const stroke = this.activeStroke;
    this.activeStroke = null;
    this.rawLastPoint = null;
    if (!stroke) return null;

    if (stroke.points.length > 4 && stroke.style.brush !== "highlighter-straight") {
      stroke.points = simplifyStrokePoints(stroke.points, simplifyEpsilon);
    }
    stroke.bbox = computeBBox(stroke.points, stroke.style.width * 1.6);
    return stroke;
  }

  cancelStroke(): void {
    this.activeStroke = null;
    this.rawLastPoint = null;
  }

  /**
   * Generates a smooth variable-width closed polygon ribbon for any vector stroke.
   * Used by BrushEngine (Canvas2D), SvgExporter, and PdfExporter for 100% consistent vector ink!
   */
  buildStrokeOutline(stroke: Stroke): StrokeOutline {
    const pts = densifyStrokePoints(stroke.points, DRAW_MAX_GAP_PT);
    const n = pts.length;
    if (n === 0) return { polygon: [], radii: [] };

    if (n === 1) {
      const r = this.pressureCurve.computePointRadius(pts[0], null, stroke.style, 0.5, 1);
      const circle: Point2D[] = [];
      const steps = 12;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        circle.push({ x: pts[0].x + Math.cos(a) * r, y: pts[0].y + Math.sin(a) * r });
      }
      return { polygon: circle, radii: [r] };
    }

    const radii: number[] = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      radii[i] = this.pressureCurve.computePointRadius(
        pts[i],
        i > 0 ? pts[i - 1] : pts[1],
        stroke.style,
        i / (n - 1),
        n,
      );
    }

    const leftSide: Point2D[] = [];
    const rightSide: Point2D[] = [];

    for (let i = 0; i < n; i++) {
      const curr = pts[i];
      const prev = i > 0 ? pts[i - 1] : curr;
      const next = i < n - 1 ? pts[i + 1] : curr;

      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const len = Math.hypot(tx, ty);
      if (len < 1e-6) {
        tx = 1;
        ty = 0;
      } else {
        tx /= len;
        ty /= len;
      }
      const nx = -ty;
      const ny = tx;
      const r = radii[i];

      leftSide.push({ x: curr.x + nx * r, y: curr.y + ny * r });
      rightSide.push({ x: curr.x - nx * r, y: curr.y - ny * r });
    }

    // Round end cap at stroke end
    const endCap: Point2D[] = [];
    const last = pts[n - 1];
    const prevLast = pts[n - 2];
    const endAngle = Math.atan2(last.y - prevLast.y, last.x - prevLast.x);
    const endR = radii[n - 1];
    if (dist(prevLast, last) > 0.01) {
      const capSteps = 5;
      for (let s = 1; s < capSteps; s++) {
        const a = endAngle + Math.PI * 0.5 - (s / capSteps) * Math.PI;
        endCap.push({ x: last.x + Math.cos(a) * endR, y: last.y + Math.sin(a) * endR });
      }
    }

    // Round start cap at stroke start
    const startCap: Point2D[] = [];
    const first = pts[0];
    const nextFirst = pts[1];
    const startAngle = Math.atan2(first.y - nextFirst.y, first.x - nextFirst.x);
    const startR = radii[0];
    if (dist(first, nextFirst) > 0.01) {
      const capSteps = 5;
      for (let s = 1; s < capSteps; s++) {
        const a = startAngle + Math.PI * 0.5 - (s / capSteps) * Math.PI;
        startCap.push({ x: first.x + Math.cos(a) * startR, y: first.y + Math.sin(a) * startR });
      }
    }

    const polygon = [...leftSide, ...endCap, ...rightSide.reverse(), ...startCap];
    if (pts === stroke.points) return { polygon, radii };
    const stored = new Set(stroke.points);
    return { polygon, radii: radii.filter((_, i) => stored.has(pts[i])) };
  }
}
