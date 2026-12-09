/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BrushType, PointerInputKind, StrokePoint, StrokeStyle } from "../types/ink";
import { clamp } from "../utils/math";

/**
 * Evaluates normalized pressure with a configurable gamma curve and optional
 * velocity-based simulation for mice / non-pressure touch screens.
 */
export class PressureCurve {
  constructor(private gamma = 1.0) {}

  setGamma(gamma: number): void {
    this.gamma = clamp(gamma, 0.25, 3.0);
  }

  getGamma(): number {
    return this.gamma;
  }

  /**
   * Maps raw pointer pressure [0..1] through the configured gamma curve.
   * For mouse/touch without hardware pressure (constant 0.5 or 0), optionally simulates
   * natural pressure from stroke velocity (faster = slightly thinner, slower = richer).
   */
  normalize(
    rawPressure: number,
    inputKind: PointerInputKind,
    velocityPxPerMs = 0,
  ): number {
    if (inputKind === "pen") {
      // Hardware stylus (S Pen, Wacom, Apple Pencil, USI, MPP)
      const p = rawPressure > 0 ? clamp(rawPressure, 0.01, 1) : 0.5;
      return clamp(Math.pow(p, this.gamma), 0.02, 1);
    }

    // Mouse / finger: simulate subtle calligraphic pressure from speed
    const simulated = clamp(0.72 - velocityPxPerMs * 0.18, 0.28, 0.85);
    return clamp(Math.pow(simulated, this.gamma), 0.15, 0.95);
  }

  /**
   * Computes the effective half-width radius at a single stroke point given brush physics,
   * pressure, stylus tilt (Wacom / S Pen), nib angle, and end tapering.
   */
  computePointRadius(
    point: StrokePoint,
    prevPoint: StrokePoint | null,
    style: StrokeStyle,
    progressAlongStroke: number, // [0..1]
    totalPoints: number,
  ): number {
    const baseRadius = style.width * 0.5;
    const pSens = clamp(style.pressureSensitivity, 0, 1);
    const tSens = clamp(style.tiltSensitivity, 0, 1);

    // Dynamic range per brush type
    const range = brushDynamicRange(style.brush);
    const pressureFactor =
      1 - pSens + pSens * (range.minScale + point.pressure * (range.maxScale - range.minScale));

    // Tilt factor:
    // - Pencil: tilting Wacom/S Pen widens graphite shading dramatically
    // - Fountain / Chisel Highlighter: nib angle relative to stroke direction modulates width
    let tiltFactor = 1.0;
    const tiltMag = Math.hypot(point.tiltX, point.tiltY) / 90; // [0..~1.4]

    if (style.brush === "pencil") {
      tiltFactor = 1 + clamp(tiltMag, 0, 1) * 1.8 * tSens;
    } else if (
      (style.brush === "fountain" || style.brush === "highlighter-chisel") &&
      prevPoint
    ) {
      const strokeAngle = Math.atan2(point.y - prevPoint.y, point.x - prevPoint.x);
      // Combine stylus twist or tilt azimuth with configured nibAngle
      const nibDeg =
        point.twist && point.twist > 0
          ? point.twist
          : style.nibAngle ?? (style.brush === "fountain" ? 42 : 30);
      const nibRad = (nibDeg * Math.PI) / 180;
      const angleDelta = Math.abs(Math.sin(strokeAngle - nibRad));
      // Broad when moving perpendicular to nib edge, thin when parallel
      const anisotropy = style.brush === "fountain" ? 0.58 : 0.45;
      tiltFactor = 1 - anisotropy * tSens + anisotropy * tSens * (0.35 + 0.95 * angleDelta);
    }

    // Subtle taper at start/end of strokes if enabled
    let taperFactor = 1.0;
    if (style.taperEnds && totalPoints > 3) {
      const edgeZone = 0.08;
      if (progressAlongStroke < edgeZone) {
        taperFactor = 0.35 + 0.65 * (progressAlongStroke / edgeZone);
      } else if (progressAlongStroke > 1 - edgeZone) {
        taperFactor = 0.35 + 0.65 * ((1 - progressAlongStroke) / edgeZone);
      }
    }

    return Math.max(0.2, baseRadius * pressureFactor * tiltFactor * taperFactor);
  }
}

function brushDynamicRange(brush: BrushType): { minScale: number; maxScale: number } {
  switch (brush) {
    case "fountain":
      return { minScale: 0.42, maxScale: 1.42 };
    case "ballpoint":
      return { minScale: 0.82, maxScale: 1.12 };
    case "felt":
      return { minScale: 0.78, maxScale: 1.18 };
    case "brush":
      return { minScale: 0.22, maxScale: 1.85 };
    case "pencil":
      return { minScale: 0.65, maxScale: 1.35 };
    case "highlighter-chisel":
    case "highlighter-round":
    case "highlighter-straight":
      return { minScale: 0.9, maxScale: 1.08 };
  }
}
