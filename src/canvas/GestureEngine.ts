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
  /** The tap's place inside the canvas */
  onDoubleTapZoom: (screenX: number, screenY: number) => void;
  /** Where the canvas starts in the window; zooming needs places inside the canvas. Default: the corner. */
  canvasOrigin?: () => { x: number; y: number };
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
  /** Some finger of this gesture moved, stayed or was cancelled, so lifting the last one is no tap */
  private notATap = false;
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
    if (tracked.movedDistance >= 14) this.notATap = true;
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
        const origin = this.callbacks.canvasOrigin?.() ?? { x: 0, y: 0 };
        this.viewport.zoomByFactor(scaleFactor, midX - origin.x, midY - origin.y);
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
    if (elapsed >= 280 || tracked.movedDistance >= 14) this.notATap = true;

    this.touches.delete(input.pointerId);

    if (this.touches.size < 2) {
      this.lastPinchDistance = null;
    }

    if (this.touches.size === 0) {
      if (!this.notATap) {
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
              const origin = this.callbacks.canvasOrigin?.() ?? { x: 0, y: 0 };
              this.callbacks.onDoubleTapZoom(tracked.x - origin.x, tracked.y - origin.y);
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
      this.notATap = false;
    }
  }

  /** The system took a touch away (palm, edge swipe): it must not count as a tap. */
  onTouchCancel(input: NormalizedPointerInput): void {
    if (!this.touches.has(input.pointerId)) return;
    this.notATap = true;
    this.onTouchUp(input);
  }

  reset(): void {
    this.notATap = false;
    this.touches.clear();
    this.lastPinchDistance = null;
    this.maxConcurrentTouches = 0;
  }
}
