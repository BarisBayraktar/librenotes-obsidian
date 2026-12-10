/*
 * LibreNotes for Obsidian — Shapes, Ruler, Lasso & Undo/Redo Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { ShapeRecognizer } from "../src/tools/ShapeRecognizer";
import { RulerTool } from "../src/tools/RulerTool";
import { LassoTool } from "../src/tools/LassoTool";
import { UndoManager } from "../src/history/UndoManager";
import {
  evaluateExpression,
  formatCalcResult,
  formatLatexForCanvas,
} from "../src/tools/ScientificCalculator";
import { StylusInputManager } from "../src/ink/StylusInputManager";
import { DEFAULT_SETTINGS } from "../src/types/settings";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { DEFAULT_PEN_PRESETS } from "../src/types/settings";
import type { PageData } from "../src/types/notebook";

function makeStrokeFromCoords(coords: [number, number][]) {
  const engine = new StrokeEngine();
  const style = DEFAULT_PEN_PRESETS[0].style;
  engine.beginStroke(coords[0][0], coords[0][1], 0.6, 0, 0, style, "pen", { timestamp: 1 });
  for (let i = 1; i < coords.length; i++) {
    engine.appendPoint(coords[i][0], coords[i][1], 0.6, 0, 0, { timestamp: 1 + i * 10 });
  }
  return engine.endStroke(0)!;
}

function emptyPage(): PageData {
  return {
    formatVersion: 1,
    id: "pg_test",
    pageNumber: 1,
    width: 600,
    height: 800,
    orientation: "portrait",
    sizePreset: "a4",
    template: { kind: "blank", paperTint: "white" },
    rotation: 0,
    strokes: [],
    elements: [],
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("ShapeRecognizer", () => {
  const rec = new ShapeRecognizer();

  it("recognizes straight lines and snaps near-horizontal angles", () => {
    const pts: [number, number][] = Array.from({ length: 20 }, (_, i) => [50 + i * 10, 100 + Math.sin(i) * 0.8]);
    const res = rec.recognize(makeStrokeFromCoords(pts));
    expect(res).not.toBeNull();
    expect(res!.kind).toBe("line");
    expect(res!.confidence).toBeGreaterThan(0.9);
  });

  it("recognizes circles", () => {
    const pts: [number, number][] = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 39) * Math.PI * 2;
      return [200 + Math.cos(a) * 60, 200 + Math.sin(a) * 60];
    });
    const res = rec.recognize(makeStrokeFromCoords(pts));
    expect(res).not.toBeNull();
    expect(res!.kind).toBe("circle");
  });

  it("recognizes rectangles", () => {
    const pts: [number, number][] = [];
    for (let x = 50; x <= 250; x += 10) pts.push([x, 50]);
    for (let y = 60; y <= 170; y += 10) pts.push([250, y]);
    for (let x = 240; x >= 50; x -= 10) pts.push([x, 170]);
    for (let y = 160; y >= 50; y -= 10) pts.push([50, y]);
    const res = rec.recognize(makeStrokeFromCoords(pts));
    expect(res).not.toBeNull();
    expect(res!.kind).toBe("rectangle");
  });
});

describe("RulerTool", () => {
  it("snaps angle to 15-degree increments and constrains strokes cleanly along its edge", () => {
    const ruler = new RulerTool();
    ruler.toggle(200, 200);
    ruler.setAngleDegrees(44, true);
    expect(ruler.getAngleDegrees()).toBe(45);

    ruler.setAngleDegrees(0, true);
    const start = ruler.beginStrokeNearRuler({ x: 150, y: 175 });
    const mid = ruler.constrainStrokePoint({ x: 250, y: 155 });
    // Both points locked onto exact same horizontal ruler edge Y
    expect(mid.y).toBeCloseTo(start.y, 4);
    expect(mid.x).toBeCloseTo(250, 4);
  });
});

describe("LassoTool", () => {
  it("selects strokes, moves/rotates/recolors/duplicates, and handles clipboard paste", () => {
    const page = emptyPage();
    const s1 = makeStrokeFromCoords([[100, 100], [130, 110], [160, 120]]);
    const s2 = makeStrokeFromCoords([[400, 400], [430, 420]]);
    page.strokes.push(s1, s2);

    const lasso = new LassoTool();
    lasso.beginLasso({ x: 80, y: 80 });
    lasso.updateLasso({ x: 180, y: 80 });
    lasso.updateLasso({ x: 180, y: 150 });
    lasso.updateLasso({ x: 80, y: 150 });
    const sel = lasso.completeLasso(page);

    expect(sel.strokeIds).toEqual([s1.id]);

    // Move right by +50
    lasso.applyTransform(page, { dx: 50, dy: 20, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 130, pivotY: 110 });
    expect(s1.points[0].x).toBeCloseTo(150, 1);
    expect(s1.points[0].y).toBeCloseTo(120, 1);

    // Recolor
    lasso.recolorSelection(page, "#dc2626");
    expect(s1.style.color).toBe("#dc2626");
    expect(s2.style.color).not.toBe("#dc2626");

    // Duplicate & copy/paste
    lasso.duplicateSelection(page, 15, 15);
    expect(page.strokes).toHaveLength(3);

    lasso.copySelection(page);
    lasso.pasteClipboard(page, { x: 260, y: 260 });
    expect(page.strokes).toHaveLength(4);
  });
});

describe("UndoManager", () => {
  it("executes, undoes, redoes, and handles atomic batches", () => {
    const mgr = new UndoManager(50);
    const items: string[] = [];

    mgr.execute({
      label: "add A",
      timestamp: 1,
      execute: () => items.push("A"),
      undo: () => { items.pop(); },
    });
    mgr.executeBatch("add B+C", [
      { label: "B", timestamp: 2, execute: () => items.push("B"), undo: () => { items.pop(); } },
      { label: "C", timestamp: 3, execute: () => items.push("C"), undo: () => { items.pop(); } },
    ]);

    expect(items).toEqual(["A", "B", "C"]);
    mgr.undo();
    expect(items).toEqual(["A"]);
    mgr.redo();
    expect(items).toEqual(["A", "B", "C"]);
    mgr.undo();
    mgr.undo();
    expect(items).toEqual([]);
  });
});

describe("ScientificCalculator & Android S Pen Barrel Detection", () => {
  it("evaluates scientific expressions, trig, fractions, derivatives, integrals, and LaTeX formatting safely", () => {
    expect(evaluateExpression("2 + 3 * 4^2", { angleUnit: "DEG", ans: 0 })).toBe(50);
    expect(evaluateExpression("sin(30)", { angleUnit: "DEG", ans: 0 })).toBeCloseTo(0.5, 6);
    expect(evaluateExpression("cos(pi)", { angleUnit: "RAD", ans: 0 })).toBeCloseTo(-1, 6);
    expect(evaluateExpression("5!", { angleUnit: "DEG", ans: 0 })).toBe(120);
    expect(evaluateExpression("deriv(x^2, 3)", { angleUnit: "RAD", ans: 0 })).toBeCloseTo(6, 4);
    expect(evaluateExpression("integ(x^2, 0, 1)", { angleUnit: "RAD", ans: 0 })).toBeCloseTo(1 / 3, 4);
    expect(formatCalcResult(0.75, true)).toBe("3/4");
    expect(formatLatexForCanvas("\\frac{\\alpha^2}{2}")).toContain("α²");
  });

  it("detects Samsung S Pen side eraser button via Android hover latch and mid-stroke override", () => {
    const mgr = new StylusInputManager({ ...DEFAULT_SETTINGS.stylus });
    // Android S Pen hovering with side button pressed (pressure 0, buttons 32)
    mgr.onPointerHover(
      {
        pointerId: 1,
        pointerType: "pen",
        clientX: 100,
        clientY: 100,
        pressure: 0,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        width: 1,
        height: 1,
        button: -1,
        buttons: 32,
        timeStamp: 1000,
        isPrimary: true,
      },
      1000,
    );
    // Nib lands 40ms later even if Android drops barrel bit on first contact frame
    const down = mgr.evaluatePointerDown(
      {
        pointerId: 1,
        pointerType: "pen",
        clientX: 102,
        clientY: 102,
        pressure: 0.4,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        width: 1,
        height: 1,
        button: 0,
        buttons: 1,
        timeStamp: 1040,
        isPrimary: true,
      },
      1040,
    );
    expect(down.kind).toBe("erase-override");

    // Mid-stroke barrel button press during pointermove
    const mid = mgr.evaluateMidStrokeOverride({
      pointerId: 1,
      pointerType: "pen",
      clientX: 120,
      clientY: 120,
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      width: 1,
      height: 1,
      button: 0,
      buttons: 33, // 32 | 1
      timeStamp: 1060,
      isPrimary: true,
    });
    expect(mid).toBe("eraser");
  });
});
