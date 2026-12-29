/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Point2D } from "../types/ink";

export interface RulerState {
  visible: boolean;
  /** Center position in world page points */
  centerX: number;
  centerY: number;
  /** Rotation in radians */
  angleRad: number;
  /** Length and thickness in page points */
  length: number;
  thickness: number;
}

const SNAP_ANGLES_DEG = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];

/** Page points are 1/72 inch. */
const PT_PER_CM = 72 / 2.54;

/**
 * Interactive Straight-Edge Ruler tool (like Noteshelf / Notability / OneNote).
 * - Move and rotate freely with angle snapping (0°, 15°, 30°, 45°, 60°, 90°).
 * - When the user draws near either long edge of the ruler, strokes automatically
 *   magnetically snap cleanly along that straight edge!
 */
export class RulerTool {
  private state: RulerState = {
    visible: false,
    centerX: 300,
    centerY: 360,
    angleRad: 0,
    length: 440,
    thickness: 44,
  };

  private lockedEdgeSign: 1 | -1 | null = null;

  getState(): RulerState {
    return { ...this.state };
  }

  toggle(centerX?: number, centerY?: number): boolean {
    this.state.visible = !this.state.visible;
    if (this.state.visible && centerX !== undefined && centerY !== undefined) {
      this.state.centerX = centerX;
      this.state.centerY = centerY;
    }
    return this.state.visible;
  }

  setVisible(visible: boolean): void {
    this.state.visible = visible;
    if (!visible) this.lockedEdgeSign = null;
  }

  moveBy(dx: number, dy: number): void {
    this.state.centerX += dx;
    this.state.centerY += dy;
  }

  setAngleDegrees(deg: number, snap = true): void {
    let normalized = ((deg % 180) + 180) % 180;
    if (snap) {
      for (const s of SNAP_ANGLES_DEG) {
        if (Math.abs(normalized - s) < 3.2) {
          normalized = s % 180;
          break;
        }
      }
    }
    this.state.angleRad = (normalized * Math.PI) / 180;
  }

  getAngleDegrees(): number {
    return Math.round((((this.state.angleRad * 180) / Math.PI) % 180 + 180) % 180);
  }

  /**
   * Tests whether a world point hits one of the ruler's circular end rotation handles.
   */
  hitTestRotateHandle(p: Point2D): boolean {
    if (!this.state.visible) return false;
    const local = this.worldToLocal(p);
    const handleX = this.state.length * 0.5 - 24;
    return (
      Math.hypot(local.x - handleX, local.y) <= 18 ||
      Math.hypot(local.x + handleX, local.y) <= 18
    );
  }

  /**
   * Rotates the ruler so its axis points toward the given world point.
   */
  rotateToward(worldPoint: Point2D, snap = true): void {
    const dx = worldPoint.x - this.state.centerX;
    const dy = worldPoint.y - this.state.centerY;
    if (Math.hypot(dx, dy) < 12) return;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Normalize into [0, 180) so dragging either end stays smooth
    deg = ((deg % 180) + 180) % 180;
    this.setAngleDegrees(deg, snap);
  }

  /**
   * Tests whether a world point falls inside the ruler body (for dragging/rotating the ruler).
   */
  hitTestBody(p: Point2D): boolean {
    if (!this.state.visible) return false;
    const local = this.worldToLocal(p);
    return (
      Math.abs(local.x) <= this.state.length * 0.5 &&
      Math.abs(local.y) <= this.state.thickness * 0.5
    );
  }

  /**
   * Tests whether a stroke starting near the ruler edge should lock onto the straight edge.
   */
  beginStrokeNearRuler(p: Point2D, snapThresholdPt = 18): Point2D {
    this.lockedEdgeSign = null;
    if (!this.state.visible) return p;

    const local = this.worldToLocal(p);
    const halfThick = this.state.thickness * 0.5;
    const halfLen = this.state.length * 0.5 + 16;

    if (Math.abs(local.x) <= halfLen) {
      const distTop = Math.abs(local.y - -halfThick);
      const distBottom = Math.abs(local.y - halfThick);
      if (distTop <= snapThresholdPt && distTop <= distBottom) {
        this.lockedEdgeSign = -1;
        return this.localToWorld({ x: local.x, y: -halfThick - 1 });
      }
      if (distBottom <= snapThresholdPt) {
        this.lockedEdgeSign = 1;
        return this.localToWorld({ x: local.x, y: halfThick + 1 });
      }
    }
    return p;
  }

  /**
   * Projects subsequent stroke points along the locked straight edge while drawing.
   */
  constrainStrokePoint(p: Point2D): Point2D {
    if (!this.state.visible || this.lockedEdgeSign === null) return p;
    const local = this.worldToLocal(p);
    const halfThick = this.state.thickness * 0.5;
    return this.localToWorld({
      x: local.x,
      y: this.lockedEdgeSign * (halfThick + 1),
    });
  }

  endStroke(): void {
    this.lockedEdgeSign = null;
  }

  /**
   * Renders the ruler overlay with metric tick marks and live degree badge.
   */
  render(ctx: CanvasRenderingContext2D): void {
    if (!this.state.visible) return;
    const { centerX, centerY, angleRad, length, thickness } = this.state;
    const halfL = length * 0.5;
    const halfT = thickness * 0.5;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(angleRad);

    // Translucent frosted acrylic/metal ruler body with crisp drop shadow
    ctx.save();
    ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    const grad = ctx.createLinearGradient(0, -halfT, 0, halfT);
    grad.addColorStop(0, "rgba(248, 250, 252, 0.94)");
    grad.addColorStop(0.5, "rgba(226, 232, 240, 0.90)");
    grad.addColorStop(1, "rgba(241, 245, 249, 0.94)");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfT, length, thickness, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Millimeter / centimeter graduation ticks along both edges, zero 10 pt from the left end
    const zero = -halfL + 10;
    const mm = PT_PER_CM / 10;
    const lastTick = Math.floor((length - 20) / mm);
    ctx.strokeStyle = "#334155";
    ctx.fillStyle = "#475569";
    ctx.font = "500 8px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 0; i <= lastTick; i++) {
      const x = zero + i * mm;
      const tickH = i % 10 === 0 ? 11 : i % 5 === 0 ? 7.5 : 4.2;
      ctx.moveTo(x, -halfT);
      ctx.lineTo(x, -halfT + tickH);
      ctx.moveTo(x, halfT);
      ctx.lineTo(x, halfT - tickH);
    }
    ctx.stroke();

    // Centimeter labels
    for (let cm = 1; cm * 10 <= lastTick; cm++) {
      const x = zero + cm * PT_PER_CM;
      if (Math.abs(x) > 26 && Math.abs(x) < halfL - 36) ctx.fillText(String(cm), x, -halfT + 12);
    }

    // Center degree pill
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(-24, -10, 48, 20, 10);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${this.getAngleDegrees()}°`, 0, 0);

    // Interactive end rotation grab handles
    for (const sign of [-1, 1]) {
      const hx = sign * (halfL - 24);
      ctx.fillStyle = "rgba(99, 102, 241, 0.16)";
      ctx.strokeStyle = "#4f46e5";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(hx, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#4f46e5";
      ctx.beginPath();
      ctx.arc(hx, 0, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private worldToLocal(p: Point2D): Point2D {
    const dx = p.x - this.state.centerX;
    const dy = p.y - this.state.centerY;
    const cos = Math.cos(-this.state.angleRad);
    const sin = Math.sin(-this.state.angleRad);
    return {
      x: dx * cos - dy * sin,
      y: dx * sin + dy * cos,
    };
  }

  private localToWorld(local: Point2D): Point2D {
    const cos = Math.cos(this.state.angleRad);
    const sin = Math.sin(this.state.angleRad);
    return {
      x: local.x * cos - local.y * sin + this.state.centerX,
      y: local.x * sin + local.y * cos + this.state.centerY,
    };
  }
}
