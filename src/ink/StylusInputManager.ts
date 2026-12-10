/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PointerInputKind } from "../types/ink";
import type { StylusButtonAction, StylusSettings } from "../types/settings";

/**
 * Minimal normalized pointer event interface so StylusInputManager works identically
 * with browser DOM PointerEvents (S Pen on Android, Wacom on Linux/Windows/macOS,
 * Apple Pencil on iPadOS) AND deterministic unit tests without requiring jsdom.
 */
export interface NormalizedPointerInput {
  pointerId: number;
  pointerType: string; // "pen" | "touch" | "mouse"
  clientX: number;
  clientY: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  width: number;
  height: number;
  button: number;
  buttons: number;
  timeStamp: number;
  isPrimary: boolean;
}

export interface HoverState {
  active: boolean;
  clientX: number;
  clientY: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  isEraserEnd: boolean;
  primaryButtonHeld: boolean;
  secondaryButtonHeld: boolean;
}

export type StylusDecisionKind =
  | "draw"
  | "erase-override"
  | "lasso-override"
  | "trigger-undo"
  | "trigger-palette"
  | "gesture-only"
  | "rejected-palm";

export interface StylusInputDecision {
  kind: StylusDecisionKind;
  inputKind: PointerInputKind;
  reason?: string;
}

/**
 * Hardware Stylus & Palm Rejection Manager.
 *
 * Specifically engineered for:
 * - **Samsung S Pen (EMR)**: hover detection, side barrel button (`buttons & 2` or `buttons & 32`),
 *   pressure + tilt, high-frequency `getCoalescedEvents()`, hover cursor ring, and wrist cooldown.
 * - **Wacom Pen (Intuos / Cintiq / One / EMR / AES)**: flipped tail eraser end
 *   (`button === 5` or `buttons & 32` without side-button press), primary & secondary barrel buttons
 *   (`buttons & 2`, `buttons & 4`), tiltX/tiltY/twist rotation, hover preview.
 * - **Multi-layered Palm Rejection**:
 *   1. Pen-in-range / hover lock: whenever a pen is hovering or touching, all touch contacts are rejected.
 *   2. Post-pen cooldown window (`palmRejectionCooldownMs`): rejects resting palm touches right after pen lift.
 *   3. Contact geometry heuristic (`palmMaxTouchRadiusPx`): rejects large palm/heel touch footprints.
 *   4. Pen-only ink mode (`palmRejection: true`): routes finger touches strictly to pan/zoom gestures, never ink.
 */
export class StylusInputManager {
  private settings: StylusSettings;
  private activePenPointerId: number | null = null;
  private penHovering = false;
  private lastPenActivityMs = -Infinity;
  private hoverPrimaryBarrelHeld = false;
  private lastHoverBarrelMs = -Infinity;
  private hoverState: HoverState = {
    active: false,
    clientX: 0,
    clientY: 0,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    isEraserEnd: false,
    primaryButtonHeld: false,
    secondaryButtonHeld: false,
  };
  private toggledOverride: "eraser" | "lasso" | null = null;

  constructor(settings: StylusSettings) {
    this.settings = { ...settings };
  }

  updateSettings(settings: StylusSettings): void {
    this.settings = { ...settings };
  }

  getHoverState(): HoverState {
    return { ...this.hoverState };
  }

  getToggledOverride(): "eraser" | "lasso" | null {
    return this.toggledOverride;
  }

  clearToggledOverride(): void {
    this.toggledOverride = null;
  }

  /**
   * Normalizes a browser PointerEvent (including Wacom/S Pen coalesced samples) into clean inputs.
   */
  extractSamples(event: PointerEvent): NormalizedPointerInput[] {
    const rawList: PointerEvent[] =
      this.settings.useCoalescedEvents && typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [event];
    const source = rawList.length > 0 ? rawList : [event];
    return source.map((e) => ({
      pointerId: e.pointerId,
      pointerType: e.pointerType || "mouse",
      clientX: e.clientX,
      clientY: e.clientY,
      pressure: typeof e.pressure === "number" ? e.pressure : 0.5,
      tiltX: typeof e.tiltX === "number" ? e.tiltX : 0,
      tiltY: typeof e.tiltY === "number" ? e.tiltY : 0,
      twist: typeof e.twist === "number" ? e.twist : 0,
      width: typeof e.width === "number" ? e.width : 1,
      height: typeof e.height === "number" ? e.height : 1,
      button: typeof e.button === "number" ? e.button : 0,
      buttons: typeof e.buttons === "number" ? e.buttons : 0,
      timeStamp: typeof e.timeStamp === "number" ? e.timeStamp : Date.now(),
      isPrimary: e.isPrimary !== false,
    }));
  }

  /**
   * Detects Wacom flipped tail eraser end (W3C Pointer Events spec: button 5 / buttons bitmask 32).
   * Note: On some Samsung Galaxy tablets, S Pen side button sends buttons=32 when pressed during
   * contact OR buttons=2 while hovering. We distinguish Wacom tail eraser (button === 5 or
   * buttons === 32 without tip button 1) cleanly from S Pen side button (buttons & 1 && buttons & 32).
   */
  isWacomTailEraser(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen" || !this.settings.wacomTailEraser) return false;
    if (input.button === 5) return true;
    // Wacom tail eraser sends bit 32 (0x20) exclusively without primary tip bit 1 (0x01)
    if ((input.buttons & 32) !== 0 && (input.buttons & 1) === 0 && input.pressure > 0) {
      return true;
    }
    return false;
  }

  /**
   * Detects S Pen barrel button or Wacom primary barrel button.
   * - S Pen on Android Chromium/WebView: sets `buttons & 2`, `button === 2`, or `buttons & 32`
   *   (both while hovering with pressure===0 and while touching the screen!)
   * - Wacom primary barrel button: sets `buttons & 2` (secondary/right click bit)
   */
  isPrimaryBarrelButton(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen") return false;
    if ((input.buttons & 2) !== 0 || input.button === 2) return true;
    // S Pen pressed side-button while nib touches screen (bit 32 + bit 1) OR hovering (bit 32 + pressure 0)
    if ((input.buttons & 32) !== 0 && ((input.buttons & 1) !== 0 || input.pressure === 0)) {
      return true;
    }
    return false;
  }

  /**
   * Detects Wacom secondary barrel button (middle/aux button: `buttons & 4` or `button === 1`).
   */
  isSecondaryBarrelButton(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen") return false;
    return (input.buttons & 4) !== 0 || input.button === 1;
  }

  /**
   * Evaluates a pointer hover/move event when no tip is down (S Pen & Wacom hover detection).
   * Keeping track of hover is critical for palm rejection: as soon as the EMR digitizer detects
   * the S Pen or Wacom nib hovering 10–15mm above the screen, palm touches are blocked!
   */
  onPointerHover(input: NormalizedPointerInput, nowMs = Date.now()): HoverState {
    if (input.pointerType === "pen") {
      this.penHovering = true;
      this.lastPenActivityMs = nowMs;
      const primaryHeld = this.isPrimaryBarrelButton(input);
      this.hoverPrimaryBarrelHeld = primaryHeld;
      if (primaryHeld) {
        this.lastHoverBarrelMs = nowMs;
      }
      this.hoverState = {
        active: this.settings.showHoverCursor,
        clientX: input.clientX,
        clientY: input.clientY,
        tiltX: input.tiltX,
        tiltY: input.tiltY,
        twist: input.twist,
        isEraserEnd: this.isWacomTailEraser(input),
        primaryButtonHeld: primaryHeld,
        secondaryButtonHeld: this.isSecondaryBarrelButton(input),
      };
    }
    return this.getHoverState();
  }

  /**
   * Evaluates mid-stroke hardware overrides on `pointermove` (crucial for Samsung S Pen on Android,
   * where holding the side button right as the nib lands or mid-stroke sets `buttons & 2` / `buttons & 32`).
   */
  evaluateMidStrokeOverride(input: NormalizedPointerInput): "eraser" | "lasso" | null {
    if (input.pointerType !== "pen") return null;
    if (this.isWacomTailEraser(input)) return "eraser";
    if (this.isPrimaryBarrelButton(input)) {
      const act = this.settings.stylusPrimaryButtonAction;
      if (act === "eraser-hold" || act === "eraser-toggle") return "eraser";
      if (act === "lasso-hold" || act === "lasso-toggle") return "lasso";
    }
    if (this.isSecondaryBarrelButton(input)) {
      const act = this.settings.stylusSecondaryButtonAction;
      if (act === "eraser-hold" || act === "eraser-toggle") return "eraser";
      if (act === "lasso-hold" || act === "lasso-toggle") return "lasso";
    }
    return null;
  }

  onPointerLeave(input: NormalizedPointerInput, nowMs = Date.now()): void {
    if (input.pointerType === "pen") {
      this.penHovering = false;
      this.lastPenActivityMs = nowMs;
      if (this.activePenPointerId === input.pointerId) {
        this.activePenPointerId = null;
      }
      this.hoverState.active = false;
    }
  }

  /**
   * Core decision engine called on `pointerdown`.
   * Determines whether this input draws, invokes an S Pen / Wacom hardware override
   * (eraser, lasso, undo, quick palette), routes to touch gestures, or is rejected as palm.
   */
  evaluatePointerDown(
    input: NormalizedPointerInput,
    nowMs = Date.now(),
  ): StylusInputDecision {
    const inputKind = toPointerInputKind(input.pointerType);

    if (inputKind === "pen") {
      this.activePenPointerId = input.pointerId;
      this.penHovering = true;
      this.lastPenActivityMs = nowMs;

      // 1. Wacom flipped tail eraser has highest hardware priority
      if (this.isWacomTailEraser(input)) {
        return { kind: "erase-override", inputKind: "pen", reason: "wacom-tail-eraser" };
      }

      // 2. S Pen / Wacom primary barrel button (including recent hover-barrel latch for Android WebView)
      const recentlyHoveredBarrel =
        this.hoverPrimaryBarrelHeld && nowMs - this.lastHoverBarrelMs <= 220;
      if (this.isPrimaryBarrelButton(input) || recentlyHoveredBarrel) {
        return this.resolveBarrelAction(this.settings.stylusPrimaryButtonAction, "primary-barrel");
      }

      // 3. Wacom secondary barrel button
      if (this.isSecondaryBarrelButton(input)) {
        return this.resolveBarrelAction(
          this.settings.stylusSecondaryButtonAction,
          "secondary-barrel",
        );
      }

      // 4. Persisted toggle from a previous barrel-button tap
      if (this.toggledOverride === "eraser") {
        return { kind: "erase-override", inputKind: "pen", reason: "barrel-toggle-eraser" };
      }
      if (this.toggledOverride === "lasso") {
        return { kind: "lasso-override", inputKind: "pen", reason: "barrel-toggle-lasso" };
      }

      return { kind: "draw", inputKind: "pen" };
    }

    if (inputKind === "touch") {
      // Palm Rejection Layer 1: Pen is currently active or hovering over digitizer
      if (this.activePenPointerId !== null || this.penHovering) {
        return { kind: "rejected-palm", inputKind: "touch", reason: "pen-in-range" };
      }

      // Palm Rejection Layer 2: Post-pen cooldown window prevents wrist touches after lifting S Pen / Wacom
      const sincePen = nowMs - this.lastPenActivityMs;
      if (sincePen >= 0 && sincePen < this.settings.palmRejectionCooldownMs) {
        return { kind: "rejected-palm", inputKind: "touch", reason: "pen-cooldown" };
      }

      // Palm Rejection Layer 3: Large touch contact geometry (palm/heel of hand)
      const contactRadius = Math.max(input.width, input.height) * 0.5;
      if (contactRadius > this.settings.palmMaxTouchRadiusPx) {
        return { kind: "rejected-palm", inputKind: "touch", reason: "large-palm-contact" };
      }

      // Palm Rejection Layer 4: Pen-only ink mode routes finger touches to pan/zoom gestures
      if (this.settings.palmRejection) {
        return { kind: "gesture-only", inputKind: "touch", reason: "pen-only-ink-mode" };
      }

      return { kind: "draw", inputKind: "touch" };
    }

    // Mouse input: left-click draws, right/middle click handled by UI/pan
    if (input.button === 0) {
      return { kind: "draw", inputKind: "mouse" };
    }
    return { kind: "gesture-only", inputKind: "mouse", reason: "mouse-non-primary" };
  }

  onPointerUp(input: NormalizedPointerInput, nowMs = Date.now()): void {
    if (input.pointerType === "pen") {
      this.lastPenActivityMs = nowMs;
      this.hoverPrimaryBarrelHeld = false;
      if (this.activePenPointerId === input.pointerId) {
        this.activePenPointerId = null;
      }
    }
  }

  /**
   * Returns true if a touch event should be completely ignored even by pan/zoom gestures
   * (e.g., palm resting while S Pen/Wacom is active or oversized palm blob).
   */
  shouldRejectTouchForGestures(input: NormalizedPointerInput, nowMs = Date.now()): boolean {
    if (input.pointerType !== "touch") return false;
    if (this.activePenPointerId !== null || this.penHovering) return true;
    const sincePen = nowMs - this.lastPenActivityMs;
    if (sincePen >= 0 && sincePen < this.settings.palmRejectionCooldownMs) return true;
    const contactRadius = Math.max(input.width, input.height) * 0.5;
    return contactRadius > this.settings.palmMaxTouchRadiusPx;
  }

  private resolveBarrelAction(
    action: StylusButtonAction,
    reason: string,
  ): StylusInputDecision {
    switch (action) {
      case "eraser-hold":
        return { kind: "erase-override", inputKind: "pen", reason };
      case "eraser-toggle":
        this.toggledOverride = this.toggledOverride === "eraser" ? null : "eraser";
        return this.toggledOverride === "eraser"
          ? { kind: "erase-override", inputKind: "pen", reason }
          : { kind: "draw", inputKind: "pen", reason };
      case "lasso-hold":
        return { kind: "lasso-override", inputKind: "pen", reason };
      case "lasso-toggle":
        this.toggledOverride = this.toggledOverride === "lasso" ? null : "lasso";
        return this.toggledOverride === "lasso"
          ? { kind: "lasso-override", inputKind: "pen", reason }
          : { kind: "draw", inputKind: "pen", reason };
      case "undo":
        return { kind: "trigger-undo", inputKind: "pen", reason };
      case "quick-palette":
        return { kind: "trigger-palette", inputKind: "pen", reason };
      case "none":
      default:
        return { kind: "draw", inputKind: "pen", reason };
    }
  }
}

export function toPointerInputKind(pointerType: string): PointerInputKind {
  if (pointerType === "pen") return "pen";
  if (pointerType === "touch") return "touch";
  return "mouse";
}
