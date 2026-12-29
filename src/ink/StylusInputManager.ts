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
  /** True when this sample was a "touch" re-identified as the Samsung S Pen with its side button held. */
  spenViaTouch?: boolean;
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

export type StylusTransitionKind =
  | "hover"
  | "barrel-down"
  | "barrel-up"
  | "nib-down"
  | "nib-up"
  | "tail-eraser"
  | "move";

export interface StylusStateSnapshot {
  hovering: boolean;
  nibDown: boolean;
  barrelDown: boolean;
  secondaryBarrelDown: boolean;
  tailEraserActive: boolean;
  lastButtons: number;
  lastTransition: StylusTransitionKind;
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
/**
 * Minimum time the Samsung zero-pressure barrel state must persist before it can turn the next
 * contact into a barrel action. A normal stroke whose first sample merely has pressure 0 is
 * followed by a pressured sample within a few ms; a deliberate button hold lasts far longer.
 */
export const ZERO_PRESSURE_BARREL_MIN_MS = 80;

/** A "touch" must start this close (px) to the last S Pen hover point to be re-identified as the pen. */
export const SPEN_TOUCH_MAX_DIST_PX = 48;
/** ...and within this long (ms) after the last S Pen hover sample. */
export const SPEN_TOUCH_MAX_GAP_MS = 300;

/** Hover click = side button pressed and released in the air, with no nib contact in between. */
export const HOVER_CLICK_MIN_MS = 40;
export const HOVER_CLICK_MAX_MS = 700;
/** A release must stay released this long to count (S Pen button state flickers between samples). */
export const HOVER_CLICK_RELEASE_DEBOUNCE_MS = 80;

/**
 * Samsung S Pen on Android WebView, side button held with the nib ON the glass: after a brief normal
 * contact, the WebView ends it (pointerup) and keeps streaming the drag as "hover" samples with
 * `buttons=1, pressure=0` until the pen lifts (then a `contextmenu`). Zero-pressure barrel samples
 * that start within this window of a contact ending are that eraser drag. (In the air, the same
 * signature only appears as short bursts right before Android's immediate secondary click.)
 */
export const BARREL_DRAG_START_MS = 200;
/** A barrel drag whose samples stop for longer than this has ended (pen lifted out of range). */
export const BARREL_DRAG_MAX_GAP_MS = 300;
/**
 * Once a barrel drag is running, Android soon fires its secondary-click `contextmenu` and from then on
 * reports `buttons=0` even though the button is still held and the nib still scribbling; the only
 * remaining sign of the held button is a recurring cycle of short `buttons=1` bursts + `contextmenu`.
 * The drag stays alive while that evidence keeps recurring within this window.
 */
export const BARREL_DRAG_HOLD_MS = 900;

/**
 * Android also fires `contextmenu` for a genuine long-press: the pen held still past the platform
 * long-press timeout. A mid-contact `contextmenu` that arrives later than this AND with less
 * movement than the slop is that long-press, not the side button.
 */
export const CONTACT_LONG_PRESS_MS = 450;
export const CONTACT_LONG_PRESS_SLOP_PX = 10;

/**
 * On Samsung the side button's `buttons` bit is dropped as soon as Android fires its hover
 * `contextmenu`, so a press that is really a HOLD looks like a click and toggles the eraser.
 * If a contact then proves the button is held within this window, that toggle is reverted.
 */
export const HOVER_CLICK_REVERT_MS = 1500;

/**
 * Samsung S Pen on Android WebView: while the side button is HELD in hover, the pen reports short
 * `buttons=1, pressure=0` bursts, Android fires a secondary-click `contextmenu`, then `buttons`
 * reads 0 until the next burst. The nib contact that follows carries no button bit at all. So
 * "button held" = button evidence seen within this window before the contact.
 */
export const QUIRK_BARREL_ARMED_MS = 800;

export interface StylusInputManagerOptions {
  /**
   * Samsung S Pen on Android WebView: the side button is delivered as a pen "contact"
   * (`buttons === 1`) with `pressure === 0` while hovering, instead of `buttons & 2` / `& 32`.
   * When enabled, that signature is treated as "barrel held, nib in the air".
   */
  zeroPressureBarrelQuirk?: boolean;
}

export class StylusInputManager {
  private settings: StylusSettings;
  private zeroPressureBarrelQuirk: boolean;
  private barrelLatchStartMs = -Infinity;
  private lastPenHoverX = 0;
  private lastPenHoverY = 0;
  private lastPenHoverMs = -Infinity;
  /** Touch pointer ids currently re-identified as the S Pen (side button held). */
  private readonly spenTouchIds = new Set<number>();
  private activePenPointerId: number | null = null;
  private penHovering = false;
  private lastPenActivityMs = -Infinity;
  private nibDown = false;
  private hoverPrimaryBarrelHeld = false;
  private tailEraserActive = false;
  private secondaryBarrelHeld = false;
  private lastPenButtons = 0;
  private lastTransition: StylusTransitionKind = "hover";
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
  /** Bumped whenever toggledOverride changes, so the view can show feedback. */
  private toggleVersion = 0;
  private clickPressStartMs: number | null = null;
  private clickLastHeldMs = -Infinity;
  private clickHadContact = false;
  private lastNibUpMs = -Infinity;
  private barrelDragActive = false;
  /** Last pen sample of any kind during a barrel drag (gap detection). */
  private barrelDragLastSampleMs = -Infinity;
  /** Last sign that the button is still held during a barrel drag (zero-pressure burst or contextmenu). */
  private barrelDragEvidenceMs = -Infinity;
  private lastClickToggleMs = -Infinity;
  private preClickOverride: "eraser" | "lasso" | null = null;

  constructor(settings: StylusSettings, options: StylusInputManagerOptions = {}) {
    this.settings = { ...settings };
    this.zeroPressureBarrelQuirk = Boolean(options.zeroPressureBarrelQuirk);
  }

  isZeroPressureBarrelQuirkEnabled(): boolean {
    return this.zeroPressureBarrelQuirk;
  }

  /**
   * Samsung quirk: button evidence (a zero-pressure burst that lasted long enough to be deliberate,
   * or Android's secondary-click `contextmenu`) was seen recently, so the button is still held even
   * though `buttons` currently reads 0. Always false without the quirk.
   */
  isBarrelArmed(nowMs = Date.now()): boolean {
    return (
      this.zeroPressureBarrelQuirk &&
      nowMs - this.lastHoverBarrelMs <= QUIRK_BARREL_ARMED_MS &&
      this.lastHoverBarrelMs - this.barrelLatchStartMs >= 0 &&
      nowMs - this.barrelLatchStartMs >= ZERO_PRESSURE_BARREL_MIN_MS
    );
  }

  /**
   * Android's secondary-click `contextmenu` while the pen hovers = side button pressed. On Samsung it
   * is often the only sign left once `buttons` has dropped back to 0.
   */
  noteHoverBarrelContextMenu(nowMs = Date.now()): void {
    if (!this.zeroPressureBarrelQuirk || this.nibDown) return;
    // Confirmed press: count it as already past the zero-pressure debounce.
    if (nowMs - this.lastHoverBarrelMs > QUIRK_BARREL_ARMED_MS) {
      this.barrelLatchStartMs = nowMs - ZERO_PRESSURE_BARREL_MIN_MS;
    } else {
      this.barrelLatchStartMs = Math.min(this.barrelLatchStartMs, nowMs - ZERO_PRESSURE_BARREL_MIN_MS);
    }
    this.lastHoverBarrelMs = nowMs;
    this.hoverState.primaryButtonHeld = true;
    if (this.settings.stylusPrimaryButtonAction === "eraser-hold" || this.barrelDragActive) {
      // Android's secondary click is confirmed button evidence: start (or keep) the button-held erase.
      this.barrelDragLastSampleMs = nowMs;
      this.barrelDragActive = true;
      this.barrelDragEvidenceMs = nowMs;
    }
  }

  /** Samsung signature: pen reports the tip bit with exactly zero pressure = side button held while hovering. */
  isZeroPressureBarrel(input: NormalizedPointerInput): boolean {
    return (
      this.zeroPressureBarrelQuirk &&
      input.pointerType === "pen" &&
      (input.buttons & 1) !== 0 &&
      input.pressure === 0
    );
  }

  /**
   * Whether the nib is physically on the glass. Spec-compliant pens without pressure sensing report
   * 0.5 while in contact, so `pressure > 0` is the primary signal; the tip bit alone only counts when
   * the Samsung zero-pressure barrel quirk does not explain it.
   */
  isPenContact(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen") return input.buttons !== 0;
    if (input.pressure > 0) return true;
    return (input.buttons & 1) !== 0 && !this.isZeroPressureBarrel(input);
  }

  updateSettings(settings: StylusSettings): void {
    this.settings = { ...settings };
  }

  getHoverState(): HoverState {
    return { ...this.hoverState };
  }

  getStateSnapshot(): StylusStateSnapshot {
    return {
      hovering: this.penHovering,
      nibDown: this.nibDown,
      barrelDown: this.hoverPrimaryBarrelHeld,
      secondaryBarrelDown: this.secondaryBarrelHeld,
      tailEraserActive: this.tailEraserActive,
      lastButtons: this.lastPenButtons,
      lastTransition: this.lastTransition,
    };
  }

  getToggledOverride(): "eraser" | "lasso" | null {
    return this.toggledOverride;
  }

  clearToggledOverride(): void {
    if (this.toggledOverride === null) return;
    this.toggledOverride = null;
    this.toggleVersion++;
  }

  /**
   * Normalizes a single DOM PointerEvent directly (used on pointerdown / pointerup / pointerleave
   * so Android Chromium WebView's getCoalescedEvents() can never strip `button` or `buttons` bits).
   */
  extractSingleSample(event: PointerEvent, nowMs = Date.now()): NormalizedPointerInput {
    return this.remapSpenTouch(this.normalizeSingle(event), event.type, nowMs);
  }

  private normalizeSingle(event: PointerEvent): NormalizedPointerInput {
    return {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      clientX: event.clientX,
      clientY: event.clientY,
      pressure: typeof event.pressure === "number" ? event.pressure : 0.5,
      tiltX: typeof event.tiltX === "number" ? event.tiltX : 0,
      tiltY: typeof event.tiltY === "number" ? event.tiltY : 0,
      twist: typeof event.twist === "number" ? event.twist : 0,
      width: typeof event.width === "number" ? event.width : 1,
      height: typeof event.height === "number" ? event.height : 1,
      button: typeof event.button === "number" ? event.button : 0,
      buttons: typeof event.buttons === "number" ? event.buttons : 0,
      timeStamp: typeof event.timeStamp === "number" ? event.timeStamp : Date.now(),
      isPrimary: event.isPrimary !== false,
    };
  }

  /**
   * Normalizes a browser PointerEvent (including Wacom/S Pen coalesced samples) into clean inputs.
   * Always ORs parent `event.buttons` and preserves parent `event.button` because Android Chromium
   * WebView frequently zeroes out `button`/`buttons` on `getCoalescedEvents()` entries for S Pen.
   */
  extractSamples(event: PointerEvent, nowMs = Date.now()): NormalizedPointerInput[] {
    return this.normalizeCoalesced(event).map((sample) => this.remapSpenTouch(sample, event.type, nowMs));
  }

  /**
   * Samsung S Pen quirk (Android WebView): while the side button is held, some devices deliver the
   * nib contact as a FINGER touch (`pointerType === "touch"`), which palm rejection would drop.
   * A touch that starts right under where the S Pen was just hovering is re-identified as the pen
   * with its barrel held (`buttons | 2`) for the rest of that pointer's lifetime.
   */
  private remapSpenTouch(
    sample: NormalizedPointerInput,
    eventType: string,
    nowMs: number,
  ): NormalizedPointerInput {
    if (!this.zeroPressureBarrelQuirk || sample.pointerType !== "touch") return sample;
    if (eventType === "pointerdown" && !this.spenTouchIds.has(sample.pointerId)) {
      const recent = nowMs - this.lastPenHoverMs <= SPEN_TOUCH_MAX_GAP_MS;
      const near =
        Math.hypot(sample.clientX - this.lastPenHoverX, sample.clientY - this.lastPenHoverY) <=
        SPEN_TOUCH_MAX_DIST_PX;
      if (recent && near) this.spenTouchIds.add(sample.pointerId);
    }
    if (!this.spenTouchIds.has(sample.pointerId)) return sample;
    const ending = eventType === "pointerup" || eventType === "pointercancel";
    if (ending) this.spenTouchIds.delete(sample.pointerId);
    return {
      ...sample,
      pointerType: "pen",
      buttons: ending ? 0 : sample.buttons | 2,
      spenViaTouch: true,
    };
  }

  private normalizeCoalesced(event: PointerEvent): NormalizedPointerInput[] {
    const parentButtons = typeof event.buttons === "number" ? event.buttons : 0;
    const parentButton = typeof event.button === "number" ? event.button : 0;
    const rawList: PointerEvent[] =
      this.settings.useCoalescedEvents && typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [event];
    const source = rawList.length > 0 ? rawList : [event];
    return source.map((e) => {
      const subButtons = typeof e.buttons === "number" ? e.buttons : 0;
      const subButton = typeof e.button === "number" ? e.button : -1;
      return {
        pointerId: e.pointerId,
        pointerType: e.pointerType || event.pointerType || "mouse",
        clientX: e.clientX,
        clientY: e.clientY,
        pressure: typeof e.pressure === "number" ? e.pressure : event.pressure ?? 0.5,
        tiltX: typeof e.tiltX === "number" ? e.tiltX : event.tiltX ?? 0,
        tiltY: typeof e.tiltY === "number" ? e.tiltY : event.tiltY ?? 0,
        twist: typeof e.twist === "number" ? e.twist : event.twist ?? 0,
        width: typeof e.width === "number" ? e.width : event.width ?? 1,
        height: typeof e.height === "number" ? e.height : event.height ?? 1,
        button: subButton > 0 ? subButton : parentButton,
        buttons: subButtons | parentButtons,
        timeStamp: typeof e.timeStamp === "number" ? e.timeStamp : Date.now(),
        isPrimary: e.isPrimary !== false,
      };
    });
  }

  /**
   * Distinguishes Wacom flipped tail eraser end from Samsung S Pen barrel button using
   * observed state transitions (avoiding 0x20 semantic ambiguity):
   * - `button === 5` -> Wacom tail eraser, always (unambiguous per W3C Pointer Events; a Wacom
   *   eraser hovering reports `buttons=32, pressure=0`, which also latches the hover barrel, so this
   *   check must come before the latch).
   * - `buttons & 32` without tip bit `1`, with `pressure > 0`, and WITHOUT prior hover-barrel press
   *   -> Wacom tail eraser.
   * - If barrel button was already pressed during hover (`hoverPrimaryBarrelHeld`) or tip bit `1`
   *   is set (`buttons & 33`), `0x20` is classified as S Pen primary barrel button.
   */
  isWacomTailEraser(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen" || !this.settings.wacomTailEraser) return false;
    if (input.button === 5) return true;
    if (this.hoverPrimaryBarrelHeld) return false;
    if ((input.buttons & 32) !== 0 && (input.buttons & 1) === 0 && input.pressure > 0) {
      return true;
    }
    return false;
  }

  /**
   * Detects S Pen barrel button or Wacom primary barrel button using explicit state transitions.
   * - Standard barrel flags: `buttons & 2`, `button === 2`, `buttons & 8`/`16`/`64`, `button === 3`/`4`.
   * - Bit `32` (`0x20`) when hovering (`pressure === 0`), combined with tip (`buttons & 1`),
   *   or continuing an already-latched hover barrel press (`hoverPrimaryBarrelHeld`).
   */
  isPrimaryBarrelButton(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen") return false;
    // Only `buttons` (the CURRENT held-state bitmask) is consulted here. `button` names the button
    // whose state just CHANGED, so on pointerup / barrel-release pointermove it is still 2 even
    // though the barrel was just let go — trusting it would re-latch the eraser after release.
    if ((input.buttons & (2 | 8 | 16 | 64)) !== 0) {
      return true;
    }
    if (this.isZeroPressureBarrel(input)) {
      return true;
    }
    if (
      (input.buttons & 32) !== 0 &&
      (this.hoverPrimaryBarrelHeld || (input.buttons & 1) !== 0 || input.pressure === 0)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Detects Wacom secondary barrel button (middle/aux button: `buttons & 4` or `button === 1`).
   */
  isSecondaryBarrelButton(input: NormalizedPointerInput): boolean {
    if (input.pointerType !== "pen") return false;
    return (input.buttons & 4) !== 0;
  }

  /**
   * On `pointerdown` only, `button` reliably names the button that went down; use it as an extra
   * signal in case a WebView reports a stale `buttons` mask on the down event itself.
   */
  isPrimaryBarrelDown(input: NormalizedPointerInput): boolean {
    return (
      this.isPrimaryBarrelButton(input) ||
      (input.pointerType === "pen" && (input.button === 2 || input.button === 3 || input.button === 4))
    );
  }

  isSecondaryBarrelDown(input: NormalizedPointerInput): boolean {
    return this.isSecondaryBarrelButton(input) || (input.pointerType === "pen" && input.button === 1);
  }

  /**
   * Evaluates a pointer hover/move event when no tip is down (S Pen & Wacom hover detection).
   * Keeping track of hover is critical for palm rejection: as soon as the EMR digitizer detects
   * the S Pen or Wacom nib hovering 10–15mm above the screen, palm touches are blocked!
   */
  onPointerHover(input: NormalizedPointerInput, nowMs = Date.now()): HoverState {
    if (input.pointerType === "pen") {
      this.penHovering = true;
      this.nibDown = false;
      this.lastPenActivityMs = nowMs;
      if (!input.spenViaTouch) {
        this.lastPenHoverX = input.clientX;
        this.lastPenHoverY = input.clientY;
        this.lastPenHoverMs = nowMs;
      }
      const prevBarrel = this.hoverPrimaryBarrelHeld;
      const rawHeld = this.isPrimaryBarrelButton(input);
      this.trackBarrelDrag(input, nowMs);
      // S Pen button state flickers between samples (and pointerrawupdate / pointermove can disagree),
      // so a release only counts once it has stayed released for the debounce window.
      const releasePending =
        !rawHeld && prevBarrel && nowMs - this.lastHoverBarrelMs < HOVER_CLICK_RELEASE_DEBOUNCE_MS;
      const primaryHeld = rawHeld || releasePending;
      const secondaryHeld = this.isSecondaryBarrelButton(input);
      const tailActive = this.isWacomTailEraser(input);

      this.hoverPrimaryBarrelHeld = primaryHeld;
      this.secondaryBarrelHeld = secondaryHeld;
      this.tailEraserActive = tailActive;
      this.lastPenButtons = input.buttons;
      this.trackHoverClick(rawHeld, nowMs);

      if (rawHeld && !prevBarrel) {
        this.lastTransition = "barrel-down";
        // A held Samsung button arrives as repeated bursts; only a burst after a quiet gap starts a new press.
        if (!this.zeroPressureBarrelQuirk || nowMs - this.lastHoverBarrelMs > QUIRK_BARREL_ARMED_MS) {
          this.barrelLatchStartMs = nowMs;
        }
        this.lastHoverBarrelMs = nowMs;
      } else if (!primaryHeld && prevBarrel) {
        this.lastTransition = "barrel-up";
      } else if (releasePending) {
        this.lastTransition = "hover";
      } else if (primaryHeld) {
        this.lastHoverBarrelMs = nowMs;
        this.lastTransition = "hover";
      } else {
        this.lastTransition = tailActive ? "tail-eraser" : "hover";
      }

      this.hoverState = {
        active: this.settings.showHoverCursor,
        clientX: input.clientX,
        clientY: input.clientY,
        tiltX: input.tiltX,
        tiltY: input.tiltY,
        twist: input.twist,
        isEraserEnd: tailActive,
        primaryButtonHeld: primaryHeld || this.isBarrelArmed(nowMs),
        secondaryButtonHeld: secondaryHeld,
      };
    }
    return this.getHoverState();
  }

  /**
   * Evaluates mid-stroke hardware transitions on `pointermove`:
   * tracks `barrel-down` and `barrel-up` transitions while `nibDown` remains true,
   * returning the active override (`"eraser"` | `"lasso"`) or `null` when released.
   */
  evaluateMidStrokeOverride(input: NormalizedPointerInput, nowMs = Date.now()): "eraser" | "lasso" | null {
    if (input.pointerType !== "pen") return null;
    this.lastPenActivityMs = nowMs;
    this.lastPenButtons = input.buttons;

    const prevBarrel = this.hoverPrimaryBarrelHeld;
    const tailActive = this.isWacomTailEraser(input);
    // With the Samsung quirk, a pressured contact reporting only the tip bit cannot tell us whether
    // the side button is still held (tip and button share bit 1), so keep the previous state.
    const ambiguousQuirkContact =
      this.zeroPressureBarrelQuirk && input.buttons === 1 && input.pressure > 0;
    const primaryHeld = ambiguousQuirkContact ? prevBarrel : this.isPrimaryBarrelButton(input);
    const secondaryHeld = this.isSecondaryBarrelButton(input);

    this.tailEraserActive = tailActive;
    this.hoverPrimaryBarrelHeld = primaryHeld;
    this.secondaryBarrelHeld = secondaryHeld;

    if (primaryHeld && !prevBarrel) {
      this.lastTransition = "barrel-down";
      this.lastHoverBarrelMs = nowMs;
      this.barrelLatchStartMs = nowMs;
    } else if (!primaryHeld && prevBarrel) {
      this.lastTransition = "barrel-up";
    } else {
      this.lastTransition = "move";
    }

    if (tailActive) return "eraser";
    if (primaryHeld) {
      const act = this.settings.stylusPrimaryButtonAction;
      if (act === "eraser-hold" || act === "eraser-toggle") return "eraser";
      if (act === "lasso-hold" || act === "lasso-toggle") return "lasso";
    }
    if (secondaryHeld) {
      const act = this.settings.stylusSecondaryButtonAction;
      if (act === "eraser-hold" || act === "eraser-toggle") return "eraser";
      if (act === "lasso-hold" || act === "lasso-toggle") return "lasso";
    }
    return null;
  }

  getToggleVersion(): number {
    return this.toggleVersion;
  }

  /**
   * Debounced detection of a side-button click while hovering. Used for "toggle" actions, and — on
   * devices with the Samsung quirk, where a nib contact made while the button is held is never
   * reported — also for "hold" actions, which otherwise could not work at all there.
   */
  private trackHoverClick(primaryHeld: boolean, nowMs: number): void {
    if (primaryHeld) {
      if (this.clickPressStartMs === null) {
        this.clickPressStartMs = nowMs;
        this.clickHadContact = false;
      }
      this.clickLastHeldMs = nowMs;
      return;
    }
    if (this.clickPressStartMs === null) return;
    if (nowMs - this.clickLastHeldMs < HOVER_CLICK_RELEASE_DEBOUNCE_MS) return;
    this.finishHoverClick(nowMs);
  }

  private finishHoverClick(nowMs: number): void {
    if (this.clickPressStartMs === null) return;
    const duration = this.clickLastHeldMs - this.clickPressStartMs;
    const isClick =
      !this.clickHadContact && duration >= HOVER_CLICK_MIN_MS && duration <= HOVER_CLICK_MAX_MS;
    this.clickPressStartMs = null;
    if (!isClick) return;

    const act = this.settings.stylusPrimaryButtonAction;
    // Only the "toggle" actions toggle. On Samsung a HELD button arrives as repeated short bursts that
    // each look like a click, so mapping "hold" onto clicks flipped the eraser on and off at random;
    // hold is served by isBarrelArmed() instead.
    let target: "eraser" | "lasso" | null = null;
    if (act === "eraser-toggle") target = "eraser";
    if (act === "lasso-toggle") target = "lasso";
    if (!target) return;
    this.preClickOverride = this.toggledOverride;
    this.lastClickToggleMs = nowMs;
    this.toggledOverride = this.toggledOverride === target ? null : target;
    this.toggleVersion++;
  }

  /**
   * Samsung S Pen on Android WebView: holding the side button during a nib contact never shows up in
   * `buttons` (Android swallows it into a secondary click); the only signal is a `contextmenu` event
   * (pointerType "pen") fired at the canvas mid-contact. Returns the override the live contact should
   * switch to, or null when this is a plain long-press or the button has no eraser/lasso action.
   */
  onContactContextMenu(elapsedMs: number, movedPx: number, nowMs = Date.now()): "eraser" | "lasso" | null {
    if (!this.nibDown) return null;
    if (elapsedMs >= CONTACT_LONG_PRESS_MS && movedPx < CONTACT_LONG_PRESS_SLOP_PX) return null;
    const act = this.settings.stylusPrimaryButtonAction;
    const override =
      act === "eraser-hold" || act === "eraser-toggle"
        ? "eraser"
        : act === "lasso-hold" || act === "lasso-toggle"
          ? "lasso"
          : null;
    if (!override) return null;
    this.hoverPrimaryBarrelHeld = true;
    this.lastHoverBarrelMs = nowMs;
    this.lastTransition = "barrel-down";
    this.clickHadContact = true;
    // The hover "click" that toggled just before this contact was really the start of this hold.
    if (nowMs - this.lastClickToggleMs <= HOVER_CLICK_REVERT_MS) {
      this.toggledOverride = this.preClickOverride;
      this.toggleVersion++;
      this.lastClickToggleMs = -Infinity;
    }
    return override;
  }

  /**
   * True while a Samsung button-held nib drag is streaming as zero-pressure "hover" samples: every
   * such sample should erase (see BARREL_DRAG_START_MS).
   */
  isBarrelDragActive(): boolean {
    return this.barrelDragActive;
  }

  endBarrelDrag(): void {
    this.barrelDragActive = false;
  }

  private trackBarrelDrag(input: NormalizedPointerInput, nowMs: number): void {
    const act = this.settings.stylusPrimaryButtonAction;
    if (!this.zeroPressureBarrelQuirk || (act !== "eraser-hold" && act !== "eraser-toggle")) {
      this.barrelDragActive = false;
      return;
    }
    if (this.barrelDragActive && nowMs - this.barrelDragLastSampleMs > BARREL_DRAG_MAX_GAP_MS) {
      this.barrelDragActive = false; // samples stopped (pen left range): never bridge the gap
    }
    if (this.isZeroPressureBarrel(input)) {
      // Start: right after a contact (button pressed with the nib down), or — with "eraser-hold" — a
      // deliberate press seen while hovering. Pressing the button BEFORE touching makes the WebView
      // report no contact at all (no pointerdown/touchstart), so contact cannot be required there.
      const afterContact = nowMs - this.lastNibUpMs <= BARREL_DRAG_START_MS;
      const heldInHover = act === "eraser-hold" && this.isBarrelArmed(nowMs);
      if (this.barrelDragActive || afterContact || heldInHover) {
        this.barrelDragActive = true;
        this.barrelDragEvidenceMs = nowMs;
        this.clickHadContact = true; // a drag is a hold, never a toggle click
      }
    } else if (this.barrelDragActive && nowMs - this.barrelDragEvidenceMs > BARREL_DRAG_HOLD_MS) {
      this.barrelDragActive = false; // the burst/contextmenu cycle stopped: button released
    }
    if (this.barrelDragActive) this.barrelDragLastSampleMs = nowMs;
  }

  /** Time of the last pen sample of any kind (hover, contact, lift). */
  getLastPenActivityMs(): number {
    return this.lastPenActivityMs;
  }

  onPointerLeave(input: NormalizedPointerInput, nowMs = Date.now()): void {
    if (input.pointerType === "pen") {
      if (this.clickPressStartMs !== null && nowMs - this.clickLastHeldMs >= HOVER_CLICK_RELEASE_DEBOUNCE_MS) {
        this.finishHoverClick(nowMs);
      }
      this.penHovering = false;
      this.nibDown = false;
      // barrelDragActive survives: Android fires pointerleave/pointerover around the contact ending
      // even though the nib never left the glass. A stale drag is dropped in trackBarrelDrag().
      this.hoverPrimaryBarrelHeld = false;
      this.barrelLatchStartMs = -Infinity;
      this.secondaryBarrelHeld = false;
      this.tailEraserActive = false;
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
      this.clickHadContact = true; // a contact during a button press means it was a hold, not a click
      this.barrelDragActive = false;
      this.activePenPointerId = input.pointerId;
      this.penHovering = true;
      this.nibDown = true;
      this.lastPenActivityMs = nowMs;
      this.lastPenButtons = input.buttons;

      // 1. Wacom flipped tail eraser has highest hardware priority (unless barrel was already latched in hover)
      if (this.isWacomTailEraser(input)) {
        this.tailEraserActive = true;
        this.lastTransition = "tail-eraser";
        return { kind: "erase-override", inputKind: "pen", reason: "wacom-tail-eraser" };
      }

      // 2. S Pen / Wacom primary barrel button (including hover-barrel transition latch for Android WebView)
      const recentlyHoveredBarrel =
        this.hoverPrimaryBarrelHeld &&
        nowMs - this.lastHoverBarrelMs <= 1200 &&
        (!this.zeroPressureBarrelQuirk || nowMs - this.barrelLatchStartMs >= ZERO_PRESSURE_BARREL_MIN_MS);
      // Toggle actions are served by the hover click; recent evidence there is that click, not a hold.
      const primaryAct = this.settings.stylusPrimaryButtonAction;
      const armedHold =
        primaryAct !== "eraser-toggle" && primaryAct !== "lasso-toggle" && this.isBarrelArmed(nowMs);
      if (this.isPrimaryBarrelDown(input) || recentlyHoveredBarrel || armedHold) {
        this.hoverPrimaryBarrelHeld = true;
        this.lastHoverBarrelMs = nowMs;
        this.lastTransition = "nib-down";
        return this.resolveBarrelAction(this.settings.stylusPrimaryButtonAction, "primary-barrel");
      }

      // 3. Wacom secondary barrel button
      if (this.isSecondaryBarrelDown(input)) {
        this.secondaryBarrelHeld = true;
        this.lastTransition = "nib-down";
        return this.resolveBarrelAction(
          this.settings.stylusSecondaryButtonAction,
          "secondary-barrel",
        );
      }

      this.lastTransition = "nib-down";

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
      this.lastNibUpMs = nowMs;
      this.nibDown = false;
      this.tailEraserActive = false;
      this.secondaryBarrelHeld = false;
      const wasHeld = this.hoverPrimaryBarrelHeld;
      this.hoverPrimaryBarrelHeld = this.isPrimaryBarrelButton(input);
      if (this.hoverPrimaryBarrelHeld && !wasHeld) this.barrelLatchStartMs = nowMs;
      // Button evidence from before this contact must not carry into the next one; a button still
      // held keeps producing fresh evidence while hovering.
      if (!this.hoverPrimaryBarrelHeld) this.lastHoverBarrelMs = -Infinity;
      this.lastPenButtons = input.buttons;
      this.lastTransition = "nib-up";
      if (this.activePenPointerId === input.pointerId) {
        this.activePenPointerId = null;
      }
      // A contact reported as touch gets no pen leave event, which would leave fingers blocked.
      // A pen that is still in range says so with its next hover sample.
      if (input.spenViaTouch) this.penHovering = false;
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
        this.toggleVersion++;
        return this.toggledOverride === "eraser"
          ? { kind: "erase-override", inputKind: "pen", reason }
          : { kind: "draw", inputKind: "pen", reason };
      case "lasso-hold":
        return { kind: "lasso-override", inputKind: "pen", reason };
      case "lasso-toggle":
        this.toggledOverride = this.toggledOverride === "lasso" ? null : "lasso";
        this.toggleVersion++;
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
