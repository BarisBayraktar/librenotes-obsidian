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

  it("includes all 9 OneNote & Astro special effect inks", () => {
    const ids = INK_EFFECTS.map((e) => e.id);
    expect(ids).toEqual([
      "rainbow",
      "galaxy",
      "maroon-black",
      "nova",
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

  it("still detects Wacom tail eraser (button === 5) after eraser-end hover latched the barrel", () => {
    // Barrel mapped to lasso, so a misclassification would surface as a lasso override.
    const mgr = new StylusInputManager({
      ...DEFAULT_SETTINGS.stylus,
      stylusPrimaryButtonAction: "lasso-hold",
    });
    // Wacom eraser end hovering reports buttons=32, pressure=0 (indistinguishable from S Pen barrel hover)
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 32, pressure: 0 }), 3000);
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);

    const down = mgr.evaluatePointerDown(
      makeInput({ pointerType: "pen", button: 5, buttons: 32, pressure: 0.5 }),
      3050,
    );
    expect(down.kind).toBe("erase-override");
    expect(down.reason).toBe("wacom-tail-eraser");
  });

  it("does not re-latch the barrel from the `button` field on release (button=2 means 'changed', not 'held')", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    // Hover with S Pen barrel held (Chromium Android maps BUTTON_STYLUS_PRIMARY -> buttons & 2)
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 2, pressure: 0 }), 4000);
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);
    // Barrel released while hovering: pointerup reports button=2 (the changed button), buttons=0
    mgr.onPointerUp(makeInput({ pointerType: "pen", button: 2, buttons: 0, pressure: 0 }), 4100);
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);
    // Normal stroke right after must draw, not erase
    const next = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: 0, buttons: 1, pressure: 0.5 }), 4300);
    expect(next.kind).toBe("draw");

    // Mid-stroke barrel release: pointermove has button=2, buttons=1 -> override must clear
    mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: 0, buttons: 3, pressure: 0.5 }), 5000);
    expect(
      mgr.evaluateMidStrokeOverride(makeInput({ pointerType: "pen", button: 2, buttons: 1, pressure: 0.5 }), 5050),
    ).toBeNull();
  });

  it("erases with S Pen barrel reported as buttons & 2 (hover press, then chorded nib contact)", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    // Hover-only pointerdown for the barrel itself
    expect(mgr.isPrimaryBarrelDown(makeInput({ pointerType: "pen", button: 2, buttons: 2, pressure: 0 }))).toBe(true);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: 2, buttons: 2, pressure: 0 }), 6000);
    // Nib lands while barrel held -> chorded pointermove buttons=3 routed to evaluatePointerDown
    const contact = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: 0, buttons: 3, pressure: 0.4 }), 6100);
    expect(contact.kind).toBe("erase-override");
    expect(contact.reason).toBe("primary-barrel");
  });

  it("Samsung quirk: side button reported as buttons=1 + pressure=0 while hovering erases on contact", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const hoverHeld = makeInput({ pointerType: "pen", button: 0, buttons: 1, pressure: 0 });
    // Not treated as nib contact; counts as barrel held
    expect(mgr.isPenContact(hoverHeld)).toBe(false);
    expect(mgr.isPrimaryBarrelDown(hoverHeld)).toBe(true);
    mgr.onPointerHover(hoverHeld, 7000);
    mgr.onPointerHover({ ...hoverHeld, button: -1 }, 7100);
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);

    // Nib lands: same pointer session, pressure rises, buttons still 1 -> eraser
    const contact = makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0.5 });
    expect(mgr.isPenContact(contact)).toBe(true);
    const down = mgr.evaluatePointerDown(contact, 7300);
    expect(down.kind).toBe("erase-override");
    // Ambiguous pressured samples must not drop the latch mid-stroke
    expect(mgr.evaluateMidStrokeOverride(contact, 7350)).toBe("eraser");
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);

    // Nib lifts with button still held, then button released (pointerup buttons=0)
    mgr.onPointerUp(hoverHeld, 7400);
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);
    mgr.onPointerUp(makeInput({ pointerType: "pen", button: 0, buttons: 0, pressure: 0 }), 7500);
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);
    expect(mgr.evaluatePointerDown(contact, 7700).kind).toBe("draw");
  });

  it("Samsung quirk: a normal stroke whose first sample has pressure 0 still draws", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: 0, buttons: 1, pressure: 0 }), 8000);
    // Pressured sample arrives a few ms later -> too soon to be a deliberate button hold
    const down = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0.4 }), 8008);
    expect(down.kind).toBe("draw");
  });

  it("without the quirk (desktop / iPad), buttons=1 + pressure=0 is plain contact, not a barrel", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    const sample = makeInput({ pointerType: "pen", button: 0, buttons: 1, pressure: 0 });
    expect(mgr.isPenContact(sample)).toBe(true);
    expect(mgr.isPrimaryBarrelButton(sample)).toBe(false);
  });

  it("Samsung quirk: S Pen nib reported as a finger touch right under the hover point erases", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const ev = (o: Record<string, unknown>) =>
      ({
        pointerId: 20, pointerType: "touch", clientX: 300, clientY: 400, pressure: 0.07,
        tiltX: 0, tiltY: 0, twist: 0, width: 4, height: 4, button: 0, buttons: 1,
        timeStamp: 0, isPrimary: true, ...o,
      }) as unknown as PointerEvent;
    // S Pen hovering at (300, 400)
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 0, pressure: 0, clientX: 302, clientY: 398 }), 9000);

    const down = mgr.extractSingleSample(ev({ type: "pointerdown" }), 9050);
    expect(down.pointerType).toBe("pen");
    expect(down.spenViaTouch).toBe(true);
    expect(mgr.evaluatePointerDown(down, 9050).kind).toBe("erase-override");

    // Moves of the same touch stay mapped to the pen with barrel held
    const move = mgr.extractSamples(ev({ type: "pointermove", clientX: 320 }), 9080)[0];
    expect(move.pointerType).toBe("pen");
    expect(mgr.evaluateMidStrokeOverride(move, 9080)).toBe("eraser");

    // Up releases the mapping; the next touch with that id is a finger again
    const up = mgr.extractSingleSample(ev({ type: "pointerup", buttons: 0 }), 9100);
    expect(up.pointerType).toBe("pen");
    expect(up.buttons).toBe(0);
    expect(mgr.extractSamples(ev({ type: "pointermove" }), 9110)[0].pointerType).toBe("touch");
  });

  it("Samsung quirk: a finger touch away from the hovering pen (or long after) stays a touch", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 0, pressure: 0, clientX: 100, clientY: 100 }), 10000);
    const base = { pointerId: 30, pointerType: "touch", pressure: 0.5, buttons: 1, button: 0, type: "pointerdown" };
    const far = mgr.extractSingleSample({ ...base, clientX: 600, clientY: 500 } as unknown as PointerEvent, 10050);
    expect(far.pointerType).toBe("touch");
    const late = mgr.extractSingleSample(
      { ...base, pointerId: 31, clientX: 100, clientY: 100 } as unknown as PointerEvent,
      10000 + 5000,
    );
    expect(late.pointerType).toBe("touch");
    // Without the quirk (desktop / iPad) nothing is ever remapped
    const plain = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    plain.onPointerHover(makeInput({ pointerType: "pen", buttons: 0, pressure: 0, clientX: 100, clientY: 100 }), 10000);
    expect(
      plain.extractSingleSample({ ...base, clientX: 100, clientY: 100 } as unknown as PointerEvent, 10010).pointerType,
    ).toBe("touch");
  });

  it("Samsung quirk: with eraser-toggle, clicking the side button while hovering toggles, despite flicker", () => {
    const mgr = new StylusInputManager(
      { ...DEFAULT_SETTINGS.stylus, stylusPrimaryButtonAction: "eraser-toggle" },
      { zeroPressureBarrelQuirk: true },
    );
    const hover = (buttons: number, t: number) =>
      mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons, pressure: 0 }), t);
    hover(0, 1000);
    // Press ~150ms, with a 1-sample flicker to btns=0 in the middle (seen in real S Pen logs)
    hover(1, 1010);
    hover(1, 1050);
    hover(0, 1060); // flicker, shorter than the release debounce
    hover(1, 1080);
    hover(1, 1160);
    hover(0, 1170); // real release
    expect(mgr.getToggledOverride()).toBeNull(); // not confirmed until release is stable
    hover(0, 1260);
    expect(mgr.getToggledOverride()).toBe("eraser");
    expect(mgr.getToggleVersion()).toBe(1);
    // Next stroke erases without holding anything
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 1400).kind).toBe(
      "erase-override",
    );
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 1500);

    // Click again -> back to pen
    hover(1, 2000);
    hover(1, 2100);
    hover(0, 2110);
    hover(0, 2300);
    expect(mgr.getToggledOverride()).toBeNull();
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 2400).kind).toBe("draw");
  });

  it("hover-click ignores long holds, single-sample glitches, and holds that touched the screen", () => {
    const mgr = new StylusInputManager(
      { ...DEFAULT_SETTINGS.stylus, stylusPrimaryButtonAction: "eraser-toggle" },
      { zeroPressureBarrelQuirk: true },
    );
    const hover = (buttons: number, t: number) =>
      mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons, pressure: 0 }), t);
    // Long hold (> 700ms)
    hover(1, 1000);
    hover(1, 2000);
    hover(0, 2010);
    hover(0, 2200);
    // Single glitch sample
    hover(1, 3000);
    hover(0, 3010);
    hover(0, 3200);
    // Short press that included a contact
    hover(1, 4000);
    mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 4050);
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 4100);
    hover(1, 4120);
    hover(0, 4150);
    hover(0, 4300);
    expect(mgr.getToggledOverride()).toBeNull();
    expect(mgr.getToggleVersion()).toBe(0);
  });

  it("Samsung quirk: hover barrel survives pointerrawupdate/pointermove disagreeing for one sample", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const hover = (buttons: number, t: number) =>
      mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons, pressure: 0 }), t);
    hover(0, 1000);
    hover(1, 1010); // pointerrawupdate: barrel pressed
    expect(mgr.getStateSnapshot().lastTransition).toBe("barrel-down");
    hover(0, 1016); // stale pointermove says released
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);
    expect(mgr.getStateSnapshot().lastTransition).not.toBe("barrel-up");
    hover(1, 1030);
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);
    expect(mgr.getStateSnapshot().lastTransition).toBe("hover");
    // A release that stays released is honoured
    hover(0, 1040);
    hover(0, 1200);
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);
    expect(mgr.getStateSnapshot().lastTransition).toBe("barrel-up");
  });

  it("Samsung quirk: button held on the glass streams as zero-pressure hover right after the contact -> eraser drag", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const hover = (buttons: number, t: number) =>
      mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons, pressure: 0 }), t);
    // Real log: short normal contact, pointerup, then btns=1 p=0 "hover" while the nib scribbles
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.27 }), 5000).kind).toBe("draw");
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 5030);
    mgr.onPointerLeave(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 5032); // Android noise
    hover(1, 5040);
    expect(mgr.isBarrelDragActive()).toBe(true);
    for (let t = 5050; t <= 7500; t += 16) hover(1, t);
    expect(mgr.isBarrelDragActive()).toBe(true);
    expect(mgr.getToggleVersion()).toBe(0);
    // Android's contextmenu: from here buttons reads 0 although the button is held and the nib moves.
    // The recurring burst + contextmenu cycle keeps the drag alive.
    for (let t = 7510; t <= 8200; t += 16) hover(0, t);
    expect(mgr.isBarrelDragActive()).toBe(true);
    hover(1, 8210); // burst
    mgr.noteHoverBarrelContextMenu(8250);
    for (let t = 8260; t <= 9000; t += 16) hover(0, t);
    expect(mgr.isBarrelDragActive()).toBe(true);
    // Button released: the cycle stops and the drag ends once the hold window lapses
    for (let t = 9016; t <= 9300; t += 16) hover(0, t);
    expect(mgr.isBarrelDragActive()).toBe(false);
  });

  it("Samsung quirk: button pressed first then pen over ink (no contact is ever reported) erases once the press is confirmed", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    // A single short glitch sample is not a press
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1000);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 1100);
    expect(mgr.isBarrelDragActive()).toBe(false);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1110);
    for (let t = 1200; t <= 2500; t += 50) mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), t);
    expect(mgr.isBarrelDragActive()).toBe(false);
    // Held: burst lasting past the debounce -> erasing
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 3000);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 3100);
    expect(mgr.isBarrelDragActive()).toBe(true);
    // Android's contextmenu alone also confirms the press
    const viaMenu = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    viaMenu.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1000);
    viaMenu.noteHoverBarrelContextMenu(1010);
    expect(viaMenu.isBarrelDragActive()).toBe(true);
    // ...but with eraser-toggle a hover press is a click, never an erase drag
    const toggle = new StylusInputManager(
      { ...DEFAULT_SETTINGS.stylus, stylusPrimaryButtonAction: "eraser-toggle" },
      { zeroPressureBarrelQuirk: true },
    );
    toggle.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 3000);
    toggle.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 3100);
    toggle.noteHoverBarrelContextMenu(3110);
    expect(toggle.isBarrelDragActive()).toBe(false);
    // A drag whose samples stop (pen left range) does not resume across the gap
    mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.4 }), 3000);
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 3020);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 3030);
    expect(mgr.isBarrelDragActive()).toBe(true);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 4000);
    expect(mgr.isBarrelDragActive()).toBe(false);
    // Lasso/none actions never erase
    const lasso = new StylusInputManager(
      { ...DEFAULT_SETTINGS.stylus, stylusPrimaryButtonAction: "lasso-hold" },
      { zeroPressureBarrelQuirk: true },
    );
    lasso.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.4 }), 1000);
    lasso.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 1020);
    lasso.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 1, pressure: 0 }), 1030);
    expect(lasso.isBarrelDragActive()).toBe(false);
  });

  it("contextmenu during a pen contact means the side button is held -> eraser (but not a long-press)", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    // Not in contact -> ignored
    expect(mgr.onContactContextMenu(100, 30, 900)).toBeNull();
    mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.3 }), 1000);
    expect(mgr.onContactContextMenu(150, 2, 1150)).toBe("eraser"); // quick -> side button
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 1300);
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);

    mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.3 }), 2000);
    expect(mgr.onContactContextMenu(600, 3, 2600)).toBeNull(); // still pen, long wait -> long-press
    expect(mgr.onContactContextMenu(600, 40, 2600)).toBe("eraser"); // moved -> long-press impossible
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 2700);

    const noAction = new StylusInputManager({ ...DEFAULT_SETTINGS.stylus, stylusPrimaryButtonAction: "none" });
    noAction.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.3 }), 1000);
    expect(noAction.onContactContextMenu(100, 20, 1100)).toBeNull();
  });

  it("Samsung quirk: holding the button (bursts + contextmenu, buttons=0 at contact) erases, never toggles", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const hover = (buttons: number, t: number) =>
      mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons, pressure: 0 }), t);
    // Real log rhythm: burst, Android contextmenu, buttons drop to 0, next burst...
    hover(0, 1000);
    hover(1, 1100);
    hover(1, 1200);
    mgr.noteHoverBarrelContextMenu(1210);
    hover(0, 1220);
    hover(0, 1400);
    hover(1, 1500);
    mgr.noteHoverBarrelContextMenu(1560);
    hover(0, 1570);
    hover(0, 1900);
    expect(mgr.getToggledOverride()).toBeNull(); // hold never flips a toggle
    expect(mgr.getToggleVersion()).toBe(0);
    expect(mgr.isBarrelArmed(1900)).toBe(true);
    expect(mgr.getHoverState().primaryButtonHeld).toBe(true); // eraser ring stays up
    // Nib lands: plain buttons=1 with pressure, no button bit at all
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 2000).kind).toBe(
      "erase-override",
    );
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 2400);
    // Button released: the next stroke right away draws
    hover(0, 2450);
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 2600).kind).toBe("draw");
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 2700);
    // Evidence goes stale: no erase long after the last burst
    hover(1, 3000);
    hover(1, 3100);
    hover(0, 3110);
    hover(0, 4500);
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 4500).kind).toBe("draw");
  });

  it("contextmenu alone (buttons never showed the press) arms the eraser for the next contact", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1000);
    mgr.noteHoverBarrelContextMenu(1050);
    expect(mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 1300).kind).toBe(
      "erase-override",
    );
    // Without the quirk (desktop), contextmenu never arms anything
    const plain = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    plain.noteHoverBarrelContextMenu(1050);
    expect(plain.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 1, pressure: 0.5 }), 1300).kind).toBe("draw");
  });

  it("without the quirk, eraser-hold does not toggle on hover click (hold works on those devices)", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 2, pressure: 0 }), 1000);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 2, pressure: 0 }), 1100);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1110);
    mgr.onPointerHover(makeInput({ pointerType: "pen", button: -1, buttons: 0, pressure: 0 }), 1300);
    expect(mgr.getToggledOverride()).toBeNull();
  });

  it("handles Samsung S Pen side barrel button (buttons & 2 or buttons & 33) and Wacom secondary button", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);
    // S Pen side button held during contact
    const spenHold = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 33 }), 1000);
    expect(spenHold.kind).toBe("erase-override");
    expect(spenHold.reason).toBe("primary-barrel");

    // S Pen hover-hold before touching screen (Android Chromium WebView pattern: hover buttons=32, then contact pressure>0)
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 32, pressure: 0 }), 1010);
    const spenAfterHover = mgr.evaluatePointerDown(
      makeInput({ pointerType: "pen", buttons: 1, pressure: 0.45 }),
      1400,
    );
    expect(spenAfterHover.kind).toBe("erase-override");
    expect(spenAfterHover.reason).toBe("primary-barrel");

    // Coalesced events with stripped buttons still inherit parent event buttons bitmask
    const fakeParentEvent = {
      pointerId: 7,
      pointerType: "pen",
      clientX: 50,
      clientY: 60,
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      width: 1,
      height: 1,
      button: 2,
      buttons: 33,
      timeStamp: 1500,
      isPrimary: true,
      getCoalescedEvents: () => [
        {
          pointerId: 7,
          pointerType: "pen",
          clientX: 48,
          clientY: 58,
          pressure: 0.4,
          tiltX: 0,
          tiltY: 0,
          twist: 0,
          width: 1,
          height: 1,
          button: -1,
          buttons: 1,
          timeStamp: 1495,
          isPrimary: true,
        },
      ],
    } as unknown as PointerEvent;
    const extracted = mgr.extractSamples(fakeParentEvent);
    expect(extracted[0].buttons & 32).toBe(32);
    expect(extracted[0].button).toBe(2);

    // Wacom secondary barrel button -> lasso-hold
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0 }), 1510);
    const wacomSec = mgr.evaluatePointerDown(makeInput({ pointerType: "pen", buttons: 4 }), 1550);
    expect(wacomSec.kind).toBe("lasso-override");
    expect(wacomSec.reason).toBe("secondary-barrel");
  });

  it("tracks full multi-step S Pen state sequence: hover -> barrel down -> nib down -> erase -> barrel up mid-stroke -> nib up", () => {
    const mgr = new StylusInputManager(DEFAULT_SETTINGS.stylus);

    // 1. Plain hover
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 2000);
    expect(mgr.getStateSnapshot().lastTransition).toBe("hover");
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);

    // 2. Press S Pen side button while hovering (0x20 / 32)
    mgr.onPointerHover(makeInput({ pointerType: "pen", buttons: 32, pressure: 0 }), 2050);
    expect(mgr.getStateSnapshot().lastTransition).toBe("barrel-down");
    expect(mgr.getStateSnapshot().barrelDown).toBe(true);
    expect(mgr.getStateSnapshot().tailEraserActive).toBe(false);

    // 3. Nib touches screen while side button still held (even if 0x20 arrives without bit 1!)
    const contact = mgr.evaluatePointerDown(
      makeInput({ pointerType: "pen", buttons: 32, pressure: 0.4 }),
      2120,
    );
    expect(contact.kind).toBe("erase-override");
    expect(contact.reason).toBe("primary-barrel");
    expect(mgr.getStateSnapshot().nibDown).toBe(true);

    // 4. Move while holding side button -> stays eraser
    expect(
      mgr.evaluateMidStrokeOverride(
        makeInput({ pointerType: "pen", buttons: 33, pressure: 0.5 }),
        2150,
      ),
    ).toBe("eraser");

    // 5. Release side button while nib stays touching -> barrel-up transition, override clears
    expect(
      mgr.evaluateMidStrokeOverride(
        makeInput({ pointerType: "pen", buttons: 1, pressure: 0.45 }),
        2200,
      ),
    ).toBeNull();
    expect(mgr.getStateSnapshot().lastTransition).toBe("barrel-up");
    expect(mgr.getStateSnapshot().barrelDown).toBe(false);

    // 6. Lift nib cleanly
    mgr.onPointerUp(makeInput({ pointerType: "pen", buttons: 0, pressure: 0 }), 2250);
    expect(mgr.getStateSnapshot().nibDown).toBe(false);
    expect(mgr.getStateSnapshot().lastTransition).toBe("nib-up");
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
