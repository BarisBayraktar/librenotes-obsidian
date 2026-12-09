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

    // Translucent frosted ruler body
    ctx.fillStyle = "rgba(241, 245, 249, 0.86)";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.rect(-halfL, -halfT, length, thickness);
    ctx.fill();
    ctx.stroke();

    // Millimeter / point graduation ticks along both edges
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let x = -halfL + 10; x <= halfL - 10; x += 5) {
      const idx = Math.round((x + halfL) / 5);
      const tickH = idx % 10 === 0 ? 11 : idx % 5 === 0 ? 7.5 : 4.5;
      ctx.moveTo(x, -halfT);
      ctx.lineTo(x, -halfT + tickH);
      ctx.moveTo(x, halfT);
      ctx.lineTo(x, halfT - tickH);
    }
    ctx.stroke();

    // Center degree pill
    ctx.fillStyle = "#1e293b";
    ctx.font = "600 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${this.getAngleDegrees()}°`, 0, 0);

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
