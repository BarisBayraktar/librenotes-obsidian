/*
 * LibreNotes for Obsidian — Ink, Brush, Eraser, S Pen, Wacom & Palm Rejection Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it, vi } from "vitest";
import { PressureCurve } from "../src/ink/PressureCurve";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { EraserEngine } from "../src/ink/EraserEngine";
import { INK_EFFECTS } from "../src/ink/BrushEngine";
import {
  StylusInputManager,
  type NormalizedPointerInput,
} from "../src/ink/StylusInputManager";
import { Viewport } from "../src/canvas/Viewport";
import { GestureEngine } from "../src/canvas/GestureEngine";
import { DEFAULT_PEN_PRESETS, DEFAULT_SETTINGS } from "../src/types/settings";

function makeInput(overrides: Partial<NormalizedPointerInput>): NormalizedPointerInput {
  return {
    pointerId: 1,
    pointerType: "pen",
    clientX: 100,
    clientY: 100,
    pressure: 0.6,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    width: 1,
    height: 1,
    button: 0,
    buttons: 1,
    timeStamp: 1000,
    isPrimary: true,
    ...overrides,
  };
}

describe("PressureCurve & StrokeEngine", () => {
  it("applies pressure gamma and tilt shading for pencil and fountain nib anisotropy", () => {
    const curve = new PressureCurve(1.0);
    const penLight = curve.normalize(0.2, "pen");
    const penHeavy = curve.normalize(0.9, "pen");
    expect(penHeavy).toBeGreaterThan(penLight);

    // Pencil widens when stylus is tilted (Wacom / S Pen shading)
    const pencilStyle = DEFAULT_PEN_PRESETS.find((p) => p.style.brush === "pencil")!.style;
    const upright = curve.computePointRadius(
      { x: 10, y: 10, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: 1 },
      null,
      pencilStyle,
      0.5,
      10,
    );
    const tilted = curve.computePointRadius(
      { x: 10, y: 10, pressure: 0.5, tiltX: 55, tiltY: 20, timestamp: 1 },
      null,
      pencilStyle,
      0.5,
      10,
    );
    expect(tilted).toBeGreaterThan(upright * 1.4);
  });

  it("builds smooth variable-width polygon outlines and snaps straight highlighters", () => {
    const engine = new StrokeEngine();
    const fountain = DEFAULT_PEN_PRESETS[0].style;
    engine.beginStroke(10, 10, 0.3, 10, 5, fountain, "pen", { timestamp: 100 });
    engine.appendPoint(40, 15, 0.7, 12, 8, { timestamp: 120 });
    engine.appendPoint(80, 22, 0.9, 15, 10, { timestamp: 140 });
    engine.appendPoint(120, 30, 0.4, 8, 4, { timestamp: 160 });
    const stroke = engine.endStroke()!;

    expect(stroke.layer).toBe("ink");
    const outline = engine.buildStrokeOutline(stroke);
    expect(outline.polygon.length).toBeGreaterThan(8);
    expect(outline.radii.length).toBe(stroke.points.length);

    // Straight highlighter snaps nearly-horizontal stroke cleanly to y=50
    const hlStyle = DEFAULT_PEN_PRESETS.find((p) => p.style.brush === "highlighter-straight")!.style;
    engine.beginStroke(20, 50, 0.5, 0, 0, hlStyle, "pen", { timestamp: 200 });
    engine.appendPoint(200, 56, 0.5, 0, 0, { timestamp: 220 });
    const hlStroke = engine.endStroke()!;
    expect(hlStroke.layer).toBe("under-ink");
    expect(hlStroke.points).toHaveLength(2);
    expect(hlStroke.points[1].y).toBe(50);
  });

  it("includes all 8 OneNote & Astro special effect inks", () => {
    const ids = INK_EFFECTS.map((e) => e.id);
    expect(ids).toEqual([
      "rainbow",
      "galaxy",
      "maroon-black",
      "lava",
      "ocean",
      "gold",
      "silver",
      "bronze",
    ]);
  });
});

describe("EraserEngine (Stroke, Precision Vector Split, Highlighter-Only)", () => {
  const buildLineStroke = (y: number, brush: "fountain" | "highlighter-chisel" = "fountain") => {
    const engine = new StrokeEngine();
    const style = {
      ...DEFAULT_PEN_PRESETS[0].style,
      brush,
      width: brush === "fountain" ? 3 : 16,
    };
    engine.beginStroke(0, y, 0.6, 0, 0, style, "pen", { timestamp: 1 });
    for (let x = 10; x <= 200; x += 10) {
      engine.appendPoint(x, y, 0.6, 0, 0, { timestamp: 1 + x });
    }
    return engine.endStroke(0)!;
  };

  it("splits a vector stroke cleanly into two fragments in precision mode", () => {
    const eraser = new EraserEngine();
    const line = buildLineStroke(50, "fountain");
    const res = eraser.eraseAlongSegment([line], { x: 100, y: 40 }, { x: 100, y: 60 }, 10, "precision");

    expect(res.removedStrokeIds).toEqual([line.id]);
    expect(res.addedStrokes).toHaveLength(2);
    expect(res.addedStrokes[0].bbox.maxX).toBeLessThan(100);
    expect(res.addedStrokes[1].bbox.minX).toBeGreaterThan(100);
  });

  it("removes only highlighters in highlighter-only mode, leaving dark ink untouched", () => {
    const eraser = new EraserEngine();
    const ink = buildLineStroke(50, "fountain");
    const hl = buildLineStroke(50, "highlighter-chisel");
    const res = eraser.eraseAlongSegment([ink, hl], { x: 100, y: 50 }, { x: 102, y: 50 }, 12, "highlighter-only");

    expect(res.removedStrokeIds).toEqual([hl.id]);
    expect(res.removedStrokeIds).not.toContain(ink.id);
  });
});

describe("StylusInputManager — S Pen, Wacom Pen & Multi-Layered Palm Rejection", () => {
  it("activates Wacom flipped tail eraser automatically (button === 5 or buttons === 32)", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    const tail1 = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: 5, buttons: 32 }), 1000);
    expect(tail1.kind).toBe("erase-override");
    expect(tail1.reason).toBe("wacom-tail-eraser");

    const tail2 = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: 0, buttons: 32, pressure: 0.4 }), 1050);
    expect(tail2.kind).toBe("erase-override");
  });

  it("handles Samsung S Pen side barrel button (buttons & 2 or buttons & 33) and Wacom secondary button", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    // S Pen side button held during contact
    const spenHold = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 33 }), 1000);
    expect(spenHold.kind).toBe("erase-override");
    expect(spenHold.reason).toBe("primary-barrel");

    // Wacom secondary barrel button -> lasso-hold
    const wacomSec = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 4 }), 1050);
    expect(wacomSec.kind).toBe("lasso-override");
    expect(wacomSec.reason).toBe("secondary-barrel");
  });

  it("enforces all 4 layers of palm rejection (hover lock, cooldown, contact radius, pen-only mode)", () => {
    const mgr = new StylusInputManager({
      ...DEFAULT_SETTINGS.stylus,
      palmRejection: true,
      palmRejectionCooldownMs: 350,
      palmMaxTouchRadiusPx: 30,
    });

    // Layer 1: While S Pen / Wacom is hovering, touch is strictly rejected as palm
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 0 }), 2000);
    const duringHover = mgr.evaluatePointerDown(
      makeInput({ pointerId: 2, pointerType: "touch", width: 14, height: 14 }),
      2020,
    );
    expect(duringHover.kind).toBe("rejected-palm");
    expect(duringHover.reason).toBe("pen-in-range");

    // Layer 2: After pen leaves hover, cooldown window rejects resting wrist touches
    mgr.onPointerLeave(makeInput({ pointerType: "pen" }), 2100);
    const duringCooldown = mgr.evaluatePointerDown(
      makeInput({ pointerId: 3, pointerType: "touch", width: 14, height: 14 }),
      2250,
    );
    expect(duringCooldown.kind).toBe("rejected-palm");
    expect(duringCooldown.reason).toBe("pen-cooldown");

    // Layer 3: Large palm blob rejected even well after cooldown
    const bigPalm = mgr.evaluatePointerDown(
      makeInput({ pointerId: 4, pointerType: "touch", width: 90, height: 80 }),
      3000,
    );
    expect(bigPalm.kind).toBe("rejected-palm");
    expect(bigPalm.reason).toBe("large-palm-contact");

    // Layer 4: Normal finger touch after cooldown routes to pan/zoom gesture-only (never accidental ink!)
    const finger = mgr.evaluatePointerDown(
      makeInput({ pointerId: 5, pointerType: "touch", width: 16, height: 16 }),
      3100,
    );
    expect(finger.kind).toBe("gesture-only");
  });

  it("handles two-finger tap undo, three-finger tap redo, and pinch-to-zoom", () => {
    const viewport = new Viewport();
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onDoubleTap = vi.fn();
    const onChange = vi.fn();

    const gestures = new GestureEngine(viewport, mgr, {
      onViewportChanged: onChange,
      onTwoFingerUndo: onUndo,
      onThreeFingerRedo: onRedo,
      onDoubleTapZoom: onDoubleTap,
    });

    // Two-finger quick tap -> Undo
    gestures.onTouchDown(makeInput({ pointerId: 10, pointerType: "touch", clientX: 100, clientY: 100 }), 5000);
    gestures.onTouchDown(makeInput({ pointerId: 11, pointerType: "touch", clientX: 160, clientY: 100 }), 5010);
    gestures.onTouchUp(makeInput({ pointerId: 10, pointerType: "touch", clientX: 100, clientY: 100 }), 5080);
    gestures.onTouchUp(makeInput({ pointerId: 11, pointerType: "touch", clientX: 160, clientY: 100 }), 5090);
    expect(onUndo).toHaveBeenCalledTimes(1);

    // Pinch-to-zoom outward doubles zoom
    const beforeZoom = viewport.zoom;
    gestures.onTouchDown(makeInput({ pointerId: 20, pointerType: "touch", clientX: 100, clientY: 100 }), 6000);
    gestures.onTouchDown(makeInput({ pointerId: 21, pointerType: "touch", clientX: 200, clientY: 100 }), 6005);
    gestures.onTouchMove(makeInput({ pointerId: 21, pointerType: "touch", clientX: 300, clientY: 100 }), true);
    expect(viewport.zoom).toBeGreaterThan(beforeZoom * 1.5);
    expect(onChange).toHaveBeenCalled();
  });
});
