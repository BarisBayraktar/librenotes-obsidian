/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { InkEffect, Stroke } from "../types/ink";
import { DRAW_MAX_GAP_PT, StrokeEngine } from "./StrokeEngine";
import { computeChecksum } from "../utils/checksum";
import { clamp, densifyStrokePoints, dist, mulberry32 } from "../utils/math";

export interface InkEffectDef {
  id: Exclude<InkEffect, "solid">;
  label: string;
  stops: string[];
  sparkleColor?: string;
  cssGradient: string;
}

/**
 * OneNote-inspired special effect inks: Rainbow, Galaxy, Nova, Lava, Ocean,
 * and Metallic Gold / Silver / Bronze.
 */
export const INK_EFFECTS: InkEffectDef[] = [
  {
    id: "rainbow",
    label: "Rainbow",
    stops: ["#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#6366f1", "#ec4899"],
    sparkleColor: "#ffffff",
    cssGradient: "linear-gradient(135deg, #ef4444, #f97316, #facc15, #22c55e, #38bdf8, #a855f7)",
  },
  {
    id: "galaxy",
    label: "Galaxy (OneNote)",
    stops: ["#0f0c29", "#4c1d95", "#a21caf", "#ec4899", "#3b82f6", "#06b6d4", "#6d28d9", "#1e1b4b"],
    sparkleColor: "#ffffff",
    cssGradient:
      "linear-gradient(135deg, #0f0c29 0%, #5b21b6 28%, #d946ef 52%, #2563eb 76%, #06b6d4 100%)",
  },
  {
    id: "maroon-black",
    label: "Maroon Black (Astro)",
    stops: ["#090305", "#3b0712", "#7f1d1d", "#9f1239", "#4c0519", "#120408", "#881337"],
    sparkleColor: "#fda4af",
    cssGradient:
      "linear-gradient(135deg, #090305 0%, #4c0519 36%, #9f1239 68%, #120408 100%)",
  },
  {
    // Black, navy blue, maroon and gold around a cosmic latte core. The pale core sits between golds,
    // so a line stays readable on white paper.
    id: "nova",
    label: "Nova",
    stops: ["#000000", "#000080", "#800000", "#d4a017", "#fff8e7", "#d4a017", "#800000", "#000080", "#000000"],
    sparkleColor: "#fff8e7",
    cssGradient: "linear-gradient(135deg, #000000, #000080, #800000, #d4a017, #fff8e7, #d4a017, #800000, #000080, #000000)",
  },
  {
    id: "lava",
    label: "Lava",
    stops: ["#450a0a", "#991b1b", "#dc2626", "#f97316", "#991b1b", "#2a0505"],
    sparkleColor: "#fde047",
    cssGradient: "linear-gradient(135deg, #450a0a, #b91c1c, #ea580c, #7f1d1d)",
  },
  {
    id: "ocean",
    label: "Ocean",
    stops: ["#042f2e", "#0f766e", "#06b6d4", "#67e8f9", "#0e7490", "#083344"],
    sparkleColor: "#cffafe",
    cssGradient: "linear-gradient(135deg, #042f2e, #0d9488, #22d3ee, #083344)",
  },
  {
    id: "gold",
    label: "Metallic Gold",
    stops: ["#854d0e", "#ca8a04", "#fde047", "#eab308", "#a16207", "#fef08a"],
    sparkleColor: "#fffbeb",
    cssGradient: "linear-gradient(135deg, #a16207, #fde047, #ca8a04, #fef08a)",
  },
  {
    id: "silver",
    label: "Metallic Silver",
    stops: ["#64748b", "#cbd5e1", "#f8fafc", "#94a3b8", "#e2e8f0", "#475569"],
    sparkleColor: "#ffffff",
    cssGradient: "linear-gradient(135deg, #64748b, #e2e8f0, #94a3b8, #f8fafc)",
  },
  {
    id: "bronze",
    label: "Metallic Bronze",
    stops: ["#7c2d12", "#c2410c", "#fdba74", "#b45309", "#9a3412", "#fed7aa"],
    sparkleColor: "#ffedd5",
    cssGradient: "linear-gradient(135deg, #7c2d12, #d97706, #fdba74, #9a3412)",
  },
];

export function getInkEffectDef(effect?: InkEffect): InkEffectDef | undefined {
  if (!effect || effect === "solid") return undefined;
  return INK_EFFECTS.find((e) => e.id === effect);
}

export interface StrokeRenderOptions {
  /** Override opacity multiplier (e.g. dimmed future strokes during audio playback) */
  opacityMultiplier?: number;
  /** Highlight halo (e.g. active audio-synced stroke or search match) */
  highlightColor?: string;
}

/**
 * Distinct Canvas2D brush renderer supporting:
 * - Fountain pen (variable-width calligraphy nib + ink flow)
 * - Ballpoint pen (crisp precision line with subtle pressure modulation)
 * - Felt / Marker pen (bold uniform rounded stroke)
 * - Brush pen (wide dynamic expressive polygon ribbon)
 * - Pencil (deterministic textured graphite grain + tilt shading for Wacom/S Pen)
 * - Highlighters (chisel, round, straight-snap — rendered in under-ink layer with multiply blend)
 */
export class BrushEngine {
  constructor(private readonly strokeEngine: StrokeEngine) {}

  renderStroke(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    options?: StrokeRenderOptions,
  ): void {
    if (stroke.points.length === 0) return;

    const opacityMult = options?.opacityMultiplier ?? 1;
    const effectiveAlpha = clamp(stroke.style.opacity * opacityMult, 0.03, 1);

    ctx.save();

    // Every brush draws the stored points as densely as a live stroke. A straight highlighter only
    // uses its two ends.
    if (stroke.style.brush !== "highlighter-straight") {
      const points = densifyStrokePoints(stroke.points, DRAW_MAX_GAP_PT);
      if (points !== stroke.points) stroke = { ...stroke, points };
    }

    if (options?.highlightColor) {
      this.renderHalo(ctx, stroke, options.highlightColor);
    }

    switch (stroke.style.brush) {
      case "pencil":
        this.renderPencil(ctx, stroke, effectiveAlpha);
        break;
      case "highlighter-chisel":
      case "highlighter-round":
      case "highlighter-straight":
        this.renderHighlighter(ctx, stroke, effectiveAlpha);
        break;
      case "ballpoint":
      case "felt":
        this.renderSmoothLineBrush(ctx, stroke, effectiveAlpha);
        break;
      case "fountain":
      case "brush":
      default:
        this.renderPolygonBrush(ctx, stroke, effectiveAlpha);
        break;
    }

    ctx.restore();
  }

  /** Plain ink color, or the gradient of a special effect ink across the bounding box. */
  resolvePaintStyle(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
  ): string | CanvasGradient {
    const effect = getInkEffectDef(stroke.style.effect);
    if (!effect) return stroke.style.color;
    const x0 = stroke.bbox.minX;
    const y0 = stroke.bbox.minY;
    const x1 = Math.max(x0 + 40, stroke.bbox.maxX);
    const y1 = Math.max(y0 + 40, stroke.bbox.maxY);
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    const count = effect.stops.length;
    for (let i = 0; i < count; i++) {
      grad.addColorStop(i / Math.max(1, count - 1), effect.stops[i]);
    }
    return grad;
  }

  renderEffectSparkles(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    alpha: number,
  ): void {
    const effect = getInkEffectDef(stroke.style.effect);
    if (!effect || !effect.sparkleColor) return;
    const pts = stroke.points;
    if (pts.length === 0) return;

    const seedHex = computeChecksum(`${stroke.id}:sparkle`).slice(-8);
    const rand = mulberry32(parseInt(seedHex, 16) || 4242);
    const isGalaxy = effect.id === "galaxy";
    const isMaroonBlack = effect.id === "maroon-black";
    const isMetallic = effect.id === "gold" || effect.id === "silver" || effect.id === "bronze";

    ctx.save();
    const step = Math.max(1, Math.floor(pts.length / (isGalaxy ? 70 : 48)));
    for (let i = 0; i < pts.length; i += step) {
      const pt = pts[i];
      const threshold = isGalaxy ? 0.68 : isMaroonBlack ? 0.42 : isMetallic ? 0.48 : 0.4;
      if (rand() > threshold) continue;
      const spread = stroke.style.width * 0.44;
      const sx = pt.x + (rand() - 0.5) * spread * 2;
      const sy = pt.y + (rand() - 0.5) * spread * 2;

      if (isGalaxy) {
        // Authentic OneNote Galaxy starfield: tiny white/cyan pinpoint stars + occasional 4-point star glint
        const starTint = rand() > 0.72 ? "#bae6fd" : rand() > 0.85 ? "#f5d0fe" : "#ffffff";
        ctx.fillStyle = starTint;
        const r = 0.32 + rand() * 0.85;
        ctx.globalAlpha = alpha * (0.55 + rand() * 0.45);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();

        if (rand() > 0.78 && stroke.style.width >= 2.2) {
          const arm = Math.min(stroke.style.width * 0.55, 2.2 + rand() * 1.4);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 0.45;
          ctx.globalAlpha = alpha * 0.85;
          ctx.beginPath();
          ctx.moveTo(sx - arm, sy);
          ctx.lineTo(sx + arm, sy);
          ctx.moveTo(sx, sy - arm);
          ctx.lineTo(sx, sy + arm);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = effect.sparkleColor;
        const r = isMaroonBlack ? 0.35 + rand() * 0.65 : 0.35 + rand() * 0.65;
        ctx.globalAlpha = alpha * (0.45 + rand() * 0.55);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private renderPolygonBrush(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    alpha: number,
  ): void {
    const { polygon } = this.strokeEngine.buildStrokeOutline(stroke);
    if (polygon.length < 3) return;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.resolvePaintStyle(ctx, stroke);
    ctx.beginPath();
    ctx.moveTo(polygon[0].x, polygon[0].y);

    // Quadratic midpoint curve along polygon boundary for ultra-smooth calligraphic edges
    for (let i = 1; i < polygon.length - 1; i++) {
      const mx = (polygon[i].x + polygon[i + 1].x) * 0.5;
      const my = (polygon[i].y + polygon[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(polygon[i].x, polygon[i].y, mx, my);
    }
    const last = polygon[polygon.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.closePath();
    ctx.fill();
    this.renderEffectSparkles(ctx, stroke, alpha);
  }

  private renderSmoothLineBrush(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    alpha: number,
  ): void {
    const pts = stroke.points;
    const paint = this.resolvePaintStyle(ctx, stroke);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = paint;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (pts.length === 1) {
      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, stroke.style.width * 0.5, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const curve = this.strokeEngine.getPressureCurve();
    // Pieces of nearly the same width share one path: a translucent stroke then has no darker joints
    let width = 0;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const r = curve.computePointRadius(p1, p0, stroke.style, i / (pts.length - 1), pts.length);
      if (i === 1 || Math.abs(r * 2 - width) > 0.1) {
        if (i > 1) ctx.stroke();
        width = r * 2;
        ctx.lineWidth = width;
        ctx.beginPath();
        // Where the previous piece ended
        if (i > 1) ctx.moveTo((pts[i - 2].x + p0.x) * 0.5, (pts[i - 2].y + p0.y) * 0.5);
      }
      if (i === 1) {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo((p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
      } else {
        const prev = pts[i - 2];
        const m1x = (p0.x + p1.x) * 0.5;
        const m1y = (p0.y + p1.y) * 0.5;
        ctx.quadraticCurveTo(p0.x, p0.y, m1x, m1y);
      }
    }
    // The smoothing ends halfway along the last segment
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
    this.renderEffectSparkles(ctx, stroke, alpha);
  }

  /**
   * Procedural graphite pencil with deterministic paper-grain stippling and
   * tilt-based shading width (works great with S Pen & Wacom tilt!).
   */
  private renderPencil(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    alpha: number,
  ): void {
    const pts = stroke.points;
    const seedHex = computeChecksum(stroke.id).slice(-8);
    const rand = mulberry32(parseInt(seedHex, 16) || 1337);
    const curve = this.strokeEngine.getPressureCurve();

    ctx.fillStyle = stroke.style.color;

    // Soft core pass
    ctx.save();
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = stroke.style.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(0.8, stroke.style.width * 0.72);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.restore();

    // Deterministic graphite grain pass
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const prev = i > 0 ? pts[i - 1] : curr;
      const segLen = i > 0 ? dist(prev, curr) : 1;
      const steps = Math.max(1, Math.min(24, Math.ceil(segLen / 1.4)));
      const radius = curve.computePointRadius(curr, prev, stroke.style, i / Math.max(1, pts.length - 1), pts.length);
      const tiltMag = Math.hypot(curr.tiltX, curr.tiltY) / 90;
      const grainDensity = Math.max(2, Math.round(3 + curr.pressure * 5 + tiltMag * 4));

      for (let s = 0; s < steps; s++) {
        const t = steps === 1 ? 1 : s / steps;
        const cx = prev.x + (curr.x - prev.x) * t;
        const cy = prev.y + (curr.y - prev.y) * t;
        for (let g = 0; g < grainDensity; g++) {
          const angle = rand() * Math.PI * 2;
          const r = Math.sqrt(rand()) * radius;
          const gx = cx + Math.cos(angle) * r;
          const gy = cy + Math.sin(angle) * r;
          const dotSize = 0.55 + rand() * 0.95;
          ctx.globalAlpha = alpha * (0.25 + rand() * 0.55) * (0.45 + curr.pressure * 0.55);
          ctx.fillRect(gx, gy, dotSize, dotSize);
        }
      }
    }
  }

  private renderHighlighter(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    alpha: number,
  ): void {
    const pts = stroke.points;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = stroke.style.color;
    ctx.lineWidth = stroke.style.width;
    ctx.lineJoin = "round";
    ctx.lineCap = stroke.style.brush === "highlighter-round" ? "round" : "butt";

    // Multiply blending keeps dark ink & PDF text razor-sharp under highlighters
    if (ctx.globalCompositeOperation === "source-over") {
      ctx.globalCompositeOperation = "multiply";
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 1) {
      ctx.lineTo(pts[0].x + 0.1, pts[0].y);
    } else if (pts.length === 2 || stroke.style.brush === "highlighter-straight") {
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
  }

  private renderHalo(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    color: string,
  ): void {
    const pts = stroke.points;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = stroke.style.width + 8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }
}
