/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { NormalizedPointerInput, StylusInputManager } from "../ink/StylusInputManager";
import type { Viewport } from "./Viewport";

export interface GestureCallbacks {
  onViewportChanged: () => void;
  onTwoFingerUndo: () => void;
  onThreeFingerRedo: () => void;
  onDoubleTapZoom: (screenX: number, screenY: number) => void;
  /** Optional single-finger tap hook (e.g. tapping PDF navigation tabs/links while S Pen palm rejection is ON). Return true if handled. */
  onSingleTap?: (clientX: number, clientY: number) => boolean;
}

interface TrackedTouch {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  startTime: number;
  movedDistance: number;
}

/**
 * Multi-touch Gesture Engine designed for Android tablets (Samsung Galaxy Tab + S Pen),
 * iPads, and Wacom Touch displays:
 * - Pinch-to-zoom + simultaneous two-finger pan
 * - Single-finger pan when Palm Rejection (pen-only ink mode) is active
 * - Two-finger quick tap -> Undo
 * - Three-finger quick tap -> Redo
 * - Double-tap -> Smart Zoom toggle
 * - Strict palm suppression via StylusInputManager!
 */
export class GestureEngine {
  private readonly touches = new Map<number, TrackedTouch>();
  private maxConcurrentTouches = 0;
  private lastPinchDistance: number | null = null;
  private lastPinchMidX = 0;
  private lastPinchMidY = 0;
  private lastSingleTapTime = 0;
  private lastSingleTapX = 0;
  private lastSingleTapY = 0;

  public touchUndoRedoEnabled = true;
  public doubleTapZoomEnabled = true;

  constructor(
    private readonly viewport: Viewport,
    private readonly stylusManager: StylusInputManager,
    private readonly callbacks: GestureCallbacks,
  ) {}

  activeTouchCount(): number {
    return this.touches.size;
  }

  onTouchDown(input: NormalizedPointerInput, nowMs = Date.now()): boolean {
    if (this.stylusManager.shouldRejectTouchForGestures(input, nowMs)) {
      return false;
    }

    this.touches.set(input.pointerId, {
      pointerId: input.pointerId,
      startX: input.clientX,
      startY: input.clientY,
      x: input.clientX,
      y: input.clientY,
      startTime: nowMs,
      movedDistance: 0,
    });
    if (this.touches.size > this.maxConcurrentTouches) {
      this.maxConcurrentTouches = this.touches.size;
    }

    if (this.touches.size === 2) {
      const [a, b] = Array.from(this.touches.values());
      this.lastPinchDistance = Math.hypot(b.x - a.x, b.y - a.y);
      this.lastPinchMidX = (a.x + b.x) * 0.5;
      this.lastPinchMidY = (a.y + b.y) * 0.5;
    }
    return true;
  }

  onTouchMove(input: NormalizedPointerInput, allowSingleFingerPan: boolean): boolean {
    const tracked = this.touches.get(input.pointerId);
    if (!tracked) return false;

    const dx = input.clientX - tracked.x;
    const dy = input.clientY - tracked.y;
    tracked.movedDistance += Math.hypot(dx, dy);
    tracked.x = input.clientX;
    tracked.y = input.clientY;

    if (this.touches.size === 1 && allowSingleFingerPan) {
      this.viewport.panBy(dx, dy);
      this.callbacks.onViewportChanged();
      return true;
    }

    if (this.touches.size >= 2) {
      const [a, b] = Array.from(this.touches.values());
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;

      if (this.lastPinchDistance && this.lastPinchDistance > 8) {
        const scaleFactor = dist / this.lastPinchDistance;
        this.viewport.panBy(midX - this.lastPinchMidX, midY - this.lastPinchMidY);
        this.viewport.zoomByFactor(scaleFactor, midX, midY);
        this.callbacks.onViewportChanged();
      }
      this.lastPinchDistance = dist;
      this.lastPinchMidX = midX;
      this.lastPinchMidY = midY;
      return true;
    }

    return false;
  }

  onTouchUp(input: NormalizedPointerInput, nowMs = Date.now()): void {
    const tracked = this.touches.get(input.pointerId);
    if (!tracked) return;

    const elapsed = nowMs - tracked.startTime;
    const wasTap = elapsed < 280 && tracked.movedDistance < 14;

    this.touches.delete(input.pointerId);

    if (this.touches.size < 2) {
      this.lastPinchDistance = null;
    }

    if (this.touches.size === 0) {
      if (wasTap) {
        if (this.touchUndoRedoEnabled && this.maxConcurrentTouches === 2) {
          this.callbacks.onTwoFingerUndo();
        } else if (this.touchUndoRedoEnabled && this.maxConcurrentTouches === 3) {
          this.callbacks.onThreeFingerRedo();
        } else if (this.maxConcurrentTouches === 1) {
          // Let interactive canvas hotspots (PDF navigation tabs/links, study tape, wikilinks) claim a clean single finger tap first!
          if (this.callbacks.onSingleTap?.(tracked.x, tracked.y)) {
            this.lastSingleTapTime = 0;
          } else if (this.doubleTapZoomEnabled) {
            const dt = nowMs - this.lastSingleTapTime;
            const tapDist = Math.hypot(
              tracked.x - this.lastSingleTapX,
              tracked.y - this.lastSingleTapY,
            );
            if (dt < 320 && tapDist < 36) {
              this.callbacks.onDoubleTapZoom(tracked.x, tracked.y);
              this.lastSingleTapTime = 0;
            } else {
              this.lastSingleTapTime = nowMs;
              this.lastSingleTapX = tracked.x;
              this.lastSingleTapY = tracked.y;
            }
          }
        }
      }
      this.maxConcurrentTouches = 0;
    }
  }

  reset(): void {
    this.touches.clear();
    this.lastPinchDistance = null;
    this.maxConcurrentTouches = 0;
  }
}
