/*
 * LibreNotes for Obsidian — snap shapes, snips, clipboard & selection undo
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Menu } from "./mocks/obsidian";
import { describe, expect, it, vi } from "vitest";
import { ShapeRecognizer } from "../src/tools/ShapeRecognizer";
import { adjustSnappedShape, regularPolygon, shapeWorldVertices } from "../src/tools/ShapeGeometry";
import { boxFromCorners, snipFileName, snipRegion, snipScale } from "../src/tools/Snip";
import { LassoTool } from "../src/tools/LassoTool";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { Viewport } from "../src/canvas/Viewport";
import { SvgExporter } from "../src/export/SvgExporter";
import { CanvasView } from "../src/ui/CanvasView";
import { DEFAULT_PEN_PRESETS, DEFAULT_SETTINGS } from "../src/types/settings";
import type { Point2D, Stroke } from "../src/types/ink";
import type { PageElement, ShapeElement } from "../src/types/elements";
import type { PageData } from "../src/types/notebook";
import { mulberry32 } from "../src/utils/math";

function stroke(pts: Point2D[]): Stroke {
  const engine = new StrokeEngine();
  engine.beginStroke(pts[0].x, pts[0].y, 0.6, 0, 0, DEFAULT_PEN_PRESETS[0].style, "pen", { timestamp: 1 });
  pts.slice(1).forEach((p, i) => engine.appendPoint(p.x, p.y, 0.6, 0, 0, { timestamp: 10 + i * 8 }));
  return engine.endStroke(0)!;
}

/** Traces a closed path the way a hand does: smooth wobble, and not quite closing. */
function handDrawn(path: Point2D[], seed: number, wobble: number): Point2D[] {
  const rand = mulberry32(seed);
  const phases = [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const out: Point2D[] = [];
  const closed = [...path, path[0]];
  for (let i = 1; i < closed.length; i++) {
    const a = closed[i - 1];
    const b = closed[i];
    const n = Math.max(3, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 4));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out.slice(0, Math.round(out.length * 0.985)).map((p, i, all) => {
    const t = (i / all.length) * Math.PI * 2;
    return {
      x: p.x + wobble * (Math.sin(t * 2 + phases[0]) + 0.5 * Math.sin(t * 7 + phases[1])),
      y: p.y + wobble * (Math.sin(t * 3 + phases[2]) + 0.5 * Math.sin(t * 9 + phases[3])),
    };
  });
}

const C = { x: 300, y: 300 };
const R = 80;

function page(id = "pg"): PageData {
  return {
    formatVersion: 1, id, pageNumber: 1, width: 600, height: 800, orientation: "portrait", sizePreset: "a4",
    template: { kind: "blank", paperTint: "white" }, rotation: 0, strokes: [], elements: [], createdAt: 1, updatedAt: 1,
  };
}

function shape(over: Partial<ShapeElement>): ShapeElement {
  return {
    id: "s", type: "shape", shapeKind: "rectangle", x: 100, y: 100, width: 100, height: 50, rotation: 0, zIndex: 0,
    createdAt: 1, updatedAt: 1, strokeColor: "#000000", strokeWidth: 2, fillColor: "transparent", opacity: 1, ...over,
  };
}

describe("snapping more shapes", () => {
  const rec = new ShapeRecognizer();
  const rate = (make: (seed: number) => Point2D[], ok: (kind: string, vertices: number) => boolean) => {
    let hits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const res = rec.recognize(stroke(make(seed)));
      if (res && res.confidence >= 0.84 && ok(res.kind, res.element.vertices?.length ?? 0)) hits++;
    }
    return hits / 40;
  };

  for (const [name, sides] of [["pentagon", 5], ["hexagon", 6], ["octagon", 8]] as const) {
    it(`recognizes a wobbly ${name} at any angle`, () => {
      const r = rate((s) => handDrawn(regularPolygon(C, R, sides, s * 0.37), s, 1.2), (k, v) => k === "polygon" && v === sides);
      expect(r).toBeGreaterThanOrEqual(0.9);
    });
  }

  it("recognizes stars, outlined or drawn in one crossing stroke", () => {
    const star = (k: string, v: number) => k === "polygon" && v === 10;
    expect(rate((s) => handDrawn(regularPolygon(C, R, 5, s * 0.37, 0.42), s, 1.2), star)).toBeGreaterThanOrEqual(0.9);
    const crossing = (s: number) => {
      const tips = regularPolygon(C, R, 5, -Math.PI / 2 + (s % 5) * 0.05);
      return handDrawn([0, 2, 4, 1, 3].map((i) => tips[i]), s, 1.2);
    };
    expect(rate(crossing, star)).toBeGreaterThanOrEqual(0.9);
  });

  it("still sees circles, ellipses, rectangles and triangles as themselves", () => {
    const round = (rx: number, ry: number) => (s: number) =>
      handDrawn(Array.from({ length: 60 }, (_, i) => {
        const a = (i / 60) * Math.PI * 2 + s;
        return { x: C.x + Math.cos(a) * rx, y: C.y + Math.sin(a) * ry };
      }), s, 1.2);
    expect(rate(round(80, 80), (k) => k === "circle")).toBeGreaterThanOrEqual(0.95);
    expect(rate(round(110, 65), (k) => k === "ellipse")).toBeGreaterThanOrEqual(0.95);
    const box = (w: number, h: number) => (s: number) =>
      handDrawn([{ x: 100, y: 100 }, { x: 100 + w, y: 100 }, { x: 100 + w, y: 100 + h }, { x: 100, y: 100 + h }], s, 1.2);
    expect(rate(box(160, 90), (k) => k === "rectangle")).toBeGreaterThanOrEqual(0.95);
    expect(rate(box(120, 120), (k) => k === "rectangle")).toBeGreaterThanOrEqual(0.95);
    const triangle = (s: number) => handDrawn(regularPolygon(C, R, 3, -Math.PI / 2), s, 1.2);
    expect(rate(triangle, (k) => k === "triangle")).toBeGreaterThanOrEqual(0.9);
  });
});

describe("adjusting a shape after it snaps", () => {
  it("scales and turns around the centre", () => {
    const base = shape({ width: 100, height: 100 });
    const out = adjustSnappedShape(base, { x: 200, y: 150 }, { x: 150, y: 250 });
    expect([out.width, out.height]).toEqual([200, 200]);
    expect([out.x + out.width / 2, out.y + out.height / 2]).toEqual([150, 150]);
    expect(out.rotation).toBeCloseTo(Math.PI / 2, 5);
    expect(base.width).toBe(100);
  });

  it("keeps the start of a line fixed and moves its end", () => {
    const line = shape({ shapeKind: "line", x: 10, y: 20, width: 100, height: 1, vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }] });
    const out = adjustSnappedShape(line, { x: 110, y: 20 }, { x: 60, y: 90 });
    expect(shapeWorldVertices(out)).toEqual([{ x: 10, y: 20 }, { x: 60, y: 90 }]);
  });
});

describe("lasso on shapes", () => {
  it("resizes a polygon's vertices with it and does not shift a flat line", () => {
    const p = page();
    p.elements.push(
      shape({ id: "tri", shapeKind: "triangle", width: 100, height: 50, vertices: [{ x: 50, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }),
      shape({ id: "line", shapeKind: "line", x: 100, y: 300, width: 100, height: 1, vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }),
    );
    const lasso = new LassoTool();
    lasso.selectByIds([], ["tri", "line"], p);
    lasso.applyTransform(p, { dx: 0, dy: 0, scaleX: 2, scaleY: 2, rotation: 0, pivotX: 100, pivotY: 100 });
    expect((p.elements[0] as ShapeElement).vertices).toEqual([{ x: 100, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }]);
    lasso.selectByIds([], ["line"], p);
    const y = shapeWorldVertices(p.elements[1] as ShapeElement)[0].y;
    lasso.applyTransform(p, { dx: 5, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 0, pivotY: 0 });
    expect(shapeWorldVertices(p.elements[1] as ShapeElement)[0].y).toBeCloseTo(y, 6);
  });

  it("exports rotation and arrowheads to SVG", () => {
    const p = page();
    p.elements.push(shape({ rotation: Math.PI / 2 }), shape({ id: "a", shapeKind: "arrow", vertices: [{ x: 0, y: 0 }, { x: 100, y: 50 }] }));
    const svg = new SvgExporter().exportPageToSvg(p);
    // The transforms around the rectangle turn it a quarter about its middle (150, 125)
    let [x, y] = [100, 100];
    const before = svg.slice(0, svg.indexOf('d="M100 100 L200 100'));
    const steps = [...before.matchAll(/<g transform="(translate|rotate)\(([^)]*)\)"/g)].reverse();
    for (const [, kind, values] of steps) {
      const [a, b] = values.split(" ").map(Number);
      const r = (a * Math.PI) / 180;
      [x, y] = kind === "translate" ? [x + a, y + b] : [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
    }
    expect([Math.round(x), Math.round(y)]).toEqual([175, 75]);
    // The arrow runs to its tip, with both sides of the head starting there
    expect(svg).toContain('d="M100 100 L200 150"');
    expect(svg).toMatch(/d="M200 150 L[\d.]+ [\d.]+ M200 150 L[\d.]+ [\d.]+"/);
  });
});

describe("snips and fit", () => {
  it("keeps snips on the page, but not on infinite boards, and limits their size", () => {
    const p = page();
    expect(snipRegion(p, { minX: -50, minY: 10, maxX: 700, maxY: 60 })).toEqual({ minX: 0, minY: 10, maxX: 600, maxY: 60 });
    expect(snipRegion(p, boxFromCorners({ x: 9, y: 9 }, { x: 5, y: 5 }))).toBeNull();
    const board = { ...p, sizePreset: "infinite" as const };
    const region = snipRegion(board, { minX: -5000, minY: 0, maxX: 5000, maxY: 100 })!;
    expect(region.minX).toBe(-5000);
    expect(10000 * snipScale(region)).toBeLessThanOrEqual(4096);
    expect(snipFileName(new Date(2026, 0, 5, 9, 3, 7), "ab12")).toBe("snip-2026-01-05-090307-ab12.png");
  });

  it("fits a box into view", () => {
    const v = new Viewport();
    v.fitToBounds({ minX: -400, minY: 100, maxX: 1200, maxY: 500 }, 1000, 800);
    const a = v.worldToScreen(-400, 100);
    const b = v.worldToScreen(1200, 500);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x).toBeLessThanOrEqual(1000);
    expect((a.y + b.y) / 2).toBeCloseTo(400, 5);
  });
});

// ─── The canvas view itself, without its DOM ─────────────────────────────────

interface ViewInternals {
  notebook: unknown;
  lassoTool: LassoTool;
  undoManager: { undo(): unknown; redo(): unknown };
  activeTool: string;
  copySelection(p: PageData): void;
  cutSelection(p: PageData): void;
  pasteSelection(p: PageData): Promise<void>;
  deleteSelection(p: PageData, label: string): void;
  runCommand: CanvasView["runCommand"];
}

function openView(dirPath: string, p: PageData, files: Map<string, Uint8Array>): ViewInternals {
  const plugin = {
    settings: structuredClone(DEFAULT_SETTINGS),
    recognizer: {},
    saveSettings: async () => {},
    fsAdapter: {
      readBinary: async (path: string) => {
        const data = files.get(path);
        if (!data) throw new Error("missing");
        return data;
      },
    },
    store: {
      saveAttachment: async (dir: string, name: string, data: Uint8Array) => {
        files.set(`${dir}/attachments/${name}`, data);
        return `attachments/${name}`;
      },
    },
  };
  const view = new CanvasView({} as never, plugin as never);
  for (const name of ["buildWorkspaceDom", "resizeCanvas", "scheduleRender", "queueAutosave", "preloadCurrentPageAssets"]) {
    vi.spyOn(view as never, name as never).mockImplementation((() => undefined) as never);
  }
  const internals = view as unknown as ViewInternals;
  internals.notebook = { handle: { dirPath }, pages: [p] };
  return internals;
}

const image = (src: string): PageElement => ({
  id: "img", type: "image", src, opacity: 1, x: 0, y: 0, width: 50, height: 50, rotation: 0, zIndex: 0, createdAt: 1, updatedAt: 1,
});

describe("canvas clipboard and undo", () => {
  it("pastes into another notebook with its pictures, without recording links, as one undo step", async () => {
    const files = new Map([["A/attachments/x.png", new Uint8Array([1, 2, 3])]]);
    const from = page("a");
    const s = stroke([{ x: 10, y: 10 }, { x: 40, y: 40 }]);
    s.audioId = "rec";
    s.groupId = "g";
    from.strokes.push(s);
    from.elements.push(image("attachments/x.png"));
    const to = page("b");
    const a = openView("A", from, files);
    const b = openView("B", to, files);

    a.lassoTool.selectByIds([s.id], ["img"], from);
    a.copySelection(from);
    await b.pasteSelection(to);

    expect(to.strokes).toHaveLength(1);
    expect(to.strokes[0].audioId).toBeUndefined();
    expect(to.strokes[0].groupId).not.toBe("g");
    const pasted = to.elements[0] as { src: string };
    expect(pasted.src).not.toBe("attachments/x.png");
    expect(files.get(`B/${pasted.src}`)).toEqual(new Uint8Array([1, 2, 3]));
    expect(b.activeTool).toBe("lasso");
    expect(s.audioId).toBe("rec");

    b.undoManager.undo();
    expect(to.strokes.length + to.elements.length).toBe(0);
    b.undoManager.redo();
    expect(to.strokes.length + to.elements.length).toBe(2);
  });

  it("undoes cut and delete in place, keeping anything added since", () => {
    const p = page();
    p.elements.push({ ...image("a"), id: "1" }, { ...image("b"), id: "2" }, { ...image("c"), id: "3" });
    const v = openView("A", p, new Map());
    v.lassoTool.selectByIds([], ["2"], p);
    v.cutSelection(p);
    expect(p.elements.map((e) => e.id)).toEqual(["1", "3"]);
    p.elements.push({ ...image("d"), id: "4" });
    v.undoManager.undo();
    expect(p.elements.map((e) => e.id)).toEqual(["1", "2", "3", "4"]);
    v.undoManager.redo();
    expect(p.elements.map((e) => e.id)).toEqual(["1", "3", "4"]);
  });

  it("offers palette commands only when they apply", () => {
    const p = page();
    p.strokes.push(stroke([{ x: 10, y: 10 }, { x: 40, y: 40 }]));
    const v = openView("A", p, new Map());
    expect(v.runCommand({ kind: "copy" }, true)).toBe(false);
    expect(v.runCommand({ kind: "preset", highlighter: true, slot: 2 }, true)).toBe(true);
    expect(v.runCommand({ kind: "preset", highlighter: true, slot: 4 }, true)).toBe(false);
    v.runCommand({ kind: "tool", tool: "eraser" }, false);
    expect(v.activeTool).toBe("eraser");
    v.runCommand({ kind: "clear-ink" }, false);
    expect(p.strokes).toHaveLength(0);
    v.runCommand({ kind: "undo" }, false);
    expect(p.strokes).toHaveLength(1);
  });
});

describe("pointer gestures on the canvas", () => {
  function drive(v: ViewInternals) {
    const view = v as unknown as {
      canvasEl: unknown;
      saveSnip: (p: PageData, region: unknown) => Promise<void>;
      onPointerDown(ev: unknown): void;
      onPointerMove(ev: unknown): void;
      onPointerUp(ev: unknown): void;
    };
    view.canvasEl = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 800 }),
      setPointerCapture: () => {}, releasePointerCapture: () => {}, hasPointerCapture: () => false, style: {},
    };
    const ev = (type: string, p: Point2D, buttons: number) => ({
      type, pointerId: 7, pointerType: "pen", clientX: p.x, clientY: p.y, pressure: buttons ? 0.5 : 0, tiltX: 0, tiltY: 0,
      twist: 0, width: 1, height: 1, button: type === "pointermove" ? -1 : 0, buttons, timeStamp: Date.now(), isPrimary: true,
      preventDefault: () => {}, stopPropagation: () => {}, getCoalescedEvents: () => [],
    });
    return {
      view,
      down: (p: Point2D) => view.onPointerDown(ev("pointerdown", p, 1)),
      move: (p: Point2D) => view.onPointerMove(ev("pointermove", p, 1)),
      up: (p: Point2D) => view.onPointerUp(ev("pointerup", p, 0)),
      cancel: (p: Point2D) => view.onPointerUp(ev("pointercancel", p, 0)),
    };
  }

  it("keeps the gradient of a special effect ink when the shape snaps, and in exports", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    try {
      const p = page();
      const v = openView("A", p, new Map());
      const style = (v as unknown as { activeStyle: Stroke["style"] }).activeStyle;
      style.effect = "galaxy";
      const pen = drive(v);
      const path = handDrawn(regularPolygon(C, R, 4, 0.3), 3, 0.8);
      pen.down(path[0]);
      for (const q of path.slice(1)) pen.move(q);
      vi.advanceTimersByTime(600);
      pen.up(path[path.length - 1]);
      const el = p.elements[0] as ShapeElement;
      expect(el.effect).toBe("galaxy");
      const svg = new SvgExporter().exportPageToSvg(p);
      expect(svg).toContain(`stroke="url(#ln-shape-${el.id})"`);
      expect(svg).toContain(`<linearGradient id="ln-shape-${el.id}" gradientUnits="userSpaceOnUse"`);

      v.lassoTool.selectByIds([], [el.id], p);
      v.lassoTool.recolorSelection(p, "#ff0000");
      expect(new SvgExporter().exportPageToSvg(p)).not.toContain("ln-shape-");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("offers copy, cut and paste on a right-click with the lasso, but not on a right-drag", async () => {
    const p = page();
    const s = stroke([{ x: 10, y: 10 }, { x: 40, y: 40 }]);
    p.strokes.push(s);
    const v = openView("A", p, new Map());
    const { view } = drive(v);
    const rightClick = (from: Point2D, to = from) => {
      Menu.shown = null;
      const ev = (type: string, q: Point2D, button: number, buttons: number) => ({
        type, pointerId: 1, pointerType: "mouse", clientX: q.x, clientY: q.y, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0,
        width: 1, height: 1, button, buttons, timeStamp: Date.now(), isPrimary: true,
        preventDefault: () => {}, stopPropagation: () => {}, getCoalescedEvents: () => [],
      });
      view.onPointerDown(ev("pointerdown", from, 2, 2));
      if (to !== from) view.onPointerMove(ev("pointermove", to, -1, 2));
      view.onPointerUp(ev("pointerup", to, 2, 0));
      return Menu.shown as Menu | null;
    };
    const item = (menu: Menu | null, title: string) => menu!.items.find((i) => i.title === title)!;
    const internals = v as unknown as { activeTool: string; clientToWorld(x: number, y: number): Point2D };

    internals.activeTool = "pen";
    expect(rightClick({ x: 200, y: 200 })).toBeNull();
    internals.activeTool = "lasso";
    expect(item(rightClick({ x: 200, y: 200 }), "Copy").disabled).toBe(true);
    expect(rightClick({ x: 200, y: 200 }, { x: 260, y: 200 })).toBeNull();

    v.lassoTool.selectByIds([s.id], [], p);
    item(rightClick({ x: 200, y: 200 }), "Copy").run();
    expect(v.lassoTool.hasSelection()).toBe(true);
    const paste = item(rightClick({ x: 300, y: 250 }), "Paste here");
    expect(paste.disabled).toBe(false);
    paste.run();
    await vi.waitFor(() => expect(p.strokes).toHaveLength(2));
    const at = internals.clientToWorld(300, 250);
    const [a, b] = p.strokes[1].points;
    expect((a.x + b.x) / 2).toBeCloseTo(at.x, 3);
    expect((a.y + b.y) / 2).toBeCloseTo(at.y, 3);

    item(rightClick({ x: 300, y: 250 }), "Cut").run();
    expect(p.strokes.map((x) => x.id)).toEqual([s.id]);
    v.undoManager.undo();
    expect(p.strokes).toHaveLength(2);
  });

  it("snaps on a hold, then resizes the shape while the pen stays down", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    try {
      const p = page();
      const v = openView("A", p, new Map());
      const pen = drive(v);
      const path = handDrawn(regularPolygon(C, R, 6, 0), 3, 0.8);
      pen.down(path[0]);
      for (const q of path.slice(1)) pen.move(q);
      vi.advanceTimersByTime(600);
      expect(p.elements).toHaveLength(1);
      const before = p.elements[0].width;
      const tip = path[path.length - 1];
      pen.move({ x: C.x + (tip.x - C.x) * 1.5, y: C.y + (tip.y - C.y) * 1.5 });
      expect(p.elements[0].width / before).toBeCloseTo(1.5, 1);
      pen.up(tip);
      expect(p.strokes).toHaveLength(0);
      v.undoManager.undo();
      expect(p.elements).toHaveLength(0);
      // The next stroke is ordinary ink again
      pen.down({ x: 20, y: 20 });
      for (let i = 1; i < 12; i++) pen.move({ x: 20 + i * 6, y: 20 + (i % 3) * 5 });
      pen.up({ x: 86, y: 25 });
      expect(p.strokes).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("undoes and redoes added space", () => {
    const p = page();
    p.elements.push({ ...image("a"), id: "top", y: 50 }, { ...image("b"), id: "low", y: 300 });
    const v = openView("A", p, new Map());
    v.activeTool = "add-space";
    const pen = drive(v);
    pen.down({ x: 100, y: 200 });
    pen.move({ x: 100, y: 240 });
    pen.move({ x: 100, y: 280 });
    pen.up({ x: 100, y: 280 });
    expect(p.elements.map((e) => e.y)).toEqual([50, 380]);
    v.undoManager.undo();
    expect(p.elements.map((e) => e.y)).toEqual([50, 300]);
    v.undoManager.redo();
    expect(p.elements.map((e) => e.y)).toEqual([50, 380]);
  });

  it("snips the dragged box, and nothing when the drag is interrupted", () => {
    const p = page();
    const v = openView("A", p, new Map());
    v.activeTool = "snip";
    const pen = drive(v);
    const save = vi.spyOn(pen.view, "saveSnip").mockResolvedValue(undefined);
    pen.down({ x: 200, y: 200 });
    pen.move({ x: 100, y: 120 });
    pen.cancel({ x: 100, y: 120 });
    expect(save).not.toHaveBeenCalled();
    pen.down({ x: 200, y: 200 });
    pen.move({ x: 100, y: 120 });
    pen.up({ x: 100, y: 120 });
    expect(save).toHaveBeenCalledWith(p, { minX: 100, minY: 120, maxX: 200, maxY: 200 });
    expect(p.strokes).toHaveLength(0);
  });
});
