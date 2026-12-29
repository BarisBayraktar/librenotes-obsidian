import { afterEach, describe, expect, it, vi } from "vitest";
import { BrushEngine } from "../src/ink/BrushEngine";
import { EraserEngine } from "../src/ink/EraserEngine";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { StylusInputManager } from "../src/ink/StylusInputManager";
import { HandwritingRecognizer } from "../src/recognition/HandwritingRecognizer";
import { LassoTool } from "../src/tools/LassoTool";
import { RulerTool } from "../src/tools/RulerTool";
import { BUILTIN_STAMPS, builtinStampStrokes, myStampStrokes, sanitizeMyStamps, stampFromStrokes } from "../src/tools/Stamps";
import type { TextElement } from "../src/types/elements";
import type { BrushType, Stroke, StrokeStyle } from "../src/types/ink";
import type { PageData } from "../src/types/notebook";
import { DEFAULT_PEN_PRESETS, DEFAULT_SETTINGS } from "../src/types/settings";
import { computeBBox, pointToSegmentDistance, simplifyStrokePoints } from "../src/utils/math";

type XY = [number, number];

const style = (brush: BrushType, extra: Partial<StrokeStyle> = {}): StrokeStyle => ({
  brush, width: 2, color: "#000000", opacity: 1, smoothing: 0, pressureSensitivity: 0, tiltSensitivity: 0, ...extra,
});

function stroke(xy: XY[], s: StrokeStyle, id = "s1"): Stroke {
  const points = xy.map(([x, y], i) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: i }));
  return { id, points, style: s, bbox: computeBBox(points, 3), createdAt: 0, layer: "ink" };
}

/** Renders one stroke and returns every painted path as a polyline, with the number of paint calls. */
function paint(s: Stroke) {
  const lines: XY[][] = [];
  let at: XY = [0, 0];
  let current: XY[] = [];
  let paints = 0;
  const to = (p: XY) => { current.push(p); at = p; };
  const commit = () => { paints++; if (current.length) lines.push(current); };
  const ctx = {
    save() {}, restore() {}, closePath() {}, arc() {}, fillRect() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() { current = []; },
    moveTo(x: number, y: number) { if (current.length) lines.push(current); current = []; to([x, y]); },
    lineTo(x: number, y: number) {
      const [ax, ay] = at;
      for (let k = 1; k <= 40; k++) to([ax + ((x - ax) * k) / 40, ay + ((y - ay) * k) / 40]);
    },
    quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
      const [ax, ay] = at;
      for (let k = 1; k <= 40; k++) {
        const t = k / 40, u = 1 - t;
        to([u * u * ax + 2 * u * t * cx + t * t * x, u * u * ay + 2 * u * t * cy + t * t * y]);
      }
    },
    stroke: commit,
    fill: commit,
  };
  new BrushEngine(new StrokeEngine()).renderStroke(ctx as unknown as CanvasRenderingContext2D, s);
  return { points: lines.flat(), paints };
}

const nearest = (path: XY[], [x, y]: XY) => Math.min(...path.map(([px, py]) => Math.hypot(px - x, py - y)));

describe("strokes stored with few points", () => {
  const shapes: XY[][] = [
    [[0, 0], [100, 0]],
    [[0, 0], [0, 40], [30, 40]],
    [[0, 0], [80, 0], [80, 60], [0, 60], [0, 0]],
  ];
  for (const brush of ["ballpoint", "felt", "highlighter-round", "highlighter-chisel"] as const) {
    it(`draws ${brush} through every point, to the end, without cutting corners`, () => {
      for (const xy of shapes) {
        const path = paint(stroke(xy, style(brush))).points;
        for (const p of xy) expect(nearest(path, p)).toBeLessThan(0.8);
      }
    });
  }

  it("draws effect inks to the end too", () => {
    const path = paint(stroke([[0, 0], [100, 0]], style("ballpoint", { effect: "rainbow" }))).points;
    expect(nearest(path, [100, 0])).toBeLessThan(0.1);
  });

  it("keeps the fountain outline along the whole corner", () => {
    const path = paint(stroke([[0, 0], [0, 40], [30, 40]], style("fountain"))).points;
    for (const p of [[0, 0], [0, 20], [0, 40], [15, 40], [30, 40]] as XY[]) expect(nearest(path, p)).toBeLessThan(1.8);
  });

  it("draws one point as before", () => {
    for (const brush of ["ballpoint", "felt", "fountain", "pencil", "highlighter-round"] as const) {
      expect(() => paint(stroke([[5, 5]], style(brush)))).not.toThrow();
    }
  });

  it("paints an even translucent line in one go, so its joints are not darker", () => {
    expect(paint(stroke([[0, 0], [100, 0], [100, 80]], style("felt", { opacity: 0.4 }))).paints).toBe(1);
  });

  it("looks the same while drawing and after pen lift", () => {
    for (const brush of ["ballpoint", "felt", "highlighter-round"] as const) {
      const engine = new StrokeEngine();
      engine.beginStroke(0, 0, 0.5, 0, 0, style(brush, { smoothing: 0.3 }), "pen", { timestamp: 0 });
      for (let k = 1; k <= 20; k++) engine.appendPoint(0, k * 2, 0.5, 0, 0, { timestamp: k * 8 });
      for (let k = 1; k <= 20; k++) engine.appendPoint(k * 1.5, 40, 0.5, 0, 0, { timestamp: 160 + k * 8 });
      const live = paint({ ...engine.getActiveStroke()!, points: engine.getActiveStroke()!.points.slice() }).points;
      const lifted = paint(engine.endStroke()!).points;
      for (const p of live) expect(nearest(lifted, p)).toBeLessThan(1.2);
      for (const p of lifted) expect(nearest(live, p)).toBeLessThan(1.2);
    }
  });

  it("draws every line of a built-in stamp in full", () => {
    for (const def of BUILTIN_STAMPS) {
      for (const s of builtinStampStrokes(def, 0, 0, "#000000", 2, 100)) {
        const path = paint(s).points;
        for (const p of s.points) expect(nearest(path, [p.x, p.y])).toBeLessThan(0.8);
      }
    }
  });
});

describe("simplification", () => {
  it("keeps the points where pressure changes along a straight line", () => {
    const points = stroke(Array.from({ length: 41 }, (_, i) => [i, 0] as XY), style("fountain")).points;
    points.forEach((p, i) => (p.pressure = i <= 20 ? 0.2 + i * 0.035 : 0.9 - (i - 20) * 0.035));
    const kept = simplifyStrokePoints(points, 0.25);
    expect(kept.map((p) => p.x)).toEqual([0, 20, 40]);
    points.forEach((p) => (p.pressure = 0.5));
    expect(simplifyStrokePoints(points, 0.25)).toHaveLength(2);
  });
});

describe("eraser", () => {
  it("catches a swipe that only crosses the middle of a long segment", () => {
    const line = stroke([[0, 0], [200, 0]], style("ballpoint"));
    const eraser = new EraserEngine();
    expect(eraser.strokeIntersectsSegment(line, { x: 100, y: -80 }, { x: 100, y: 80 }, 6)).toBe(true);
    expect(eraser.strokeIntersectsSegment(line, { x: 100, y: 20 }, { x: 100, y: 80 }, 6)).toBe(false);
    const cut = eraser.eraseAlongSegment([line], { x: 100, y: -80 }, { x: 100, y: 80 }, 6, "precision");
    expect(cut.addedStrokes).toHaveLength(2);
  });
});

describe("S Pen reported as touch", () => {
  it("stops blocking fingers once the contact ends", () => {
    const manager = new StylusInputManager(DEFAULT_SETTINGS.stylus, { zeroPressureBarrelQuirk: true });
    const ev = (type: string, pointerType: string, pointerId: number) =>
      ({ type, pointerType, pointerId, clientX: 10, clientY: 10, pressure: 0.3, buttons: 1, button: 0, width: 2, height: 2, timeStamp: 0, isPrimary: true }) as unknown as PointerEvent;
    manager.onPointerHover(manager.extractSingleSample(ev("pointermove", "pen", 1), 1000), 1000);
    manager.onPointerLeave(manager.extractSingleSample(ev("pointerleave", "pen", 1), 1010), 1010);
    manager.evaluatePointerDown(manager.extractSingleSample(ev("pointerdown", "touch", 2), 1012), 1012);
    manager.onPointerUp(manager.extractSingleSample(ev("pointerup", "touch", 2), 1500), 1500);
    const finger = manager.extractSingleSample(ev("pointerdown", "touch", 3), 11500);
    expect(manager.shouldRejectTouchForGestures(finger, 11500)).toBe(false);
  });
});

const page = (strokes: Stroke[], elements: TextElement[] = []) => ({ strokes, elements }) as unknown as PageData;
const text = (id: string, extra: Partial<TextElement> = {}) =>
  ({ id, type: "text", x: 10, y: 10, width: 20, height: 10, rotation: 0, zIndex: 0, createdAt: 0, updatedAt: 0, content: "a", ...extra }) as TextElement;

describe("lasso", () => {
  it("leaves locked printed text alone, also through a group", () => {
    const p = page(
      [{ ...stroke([[5, 5], [6, 6]], style("ballpoint")), groupId: "g" }],
      [text("printed", { locked: true }), text("grouped", { locked: true, groupId: "g" }), text("mine")],
    );
    const lasso = new LassoTool();
    lasso.mode = "rectangle";
    lasso.beginLasso({ x: 0, y: 0 });
    lasso.updateLasso({ x: 100, y: 100 });
    expect(lasso.completeLasso(p).elementIds).toEqual(["mine"]);
  });

  it("copies do not keep the collaborator's id", () => {
    const p = page([{ ...stroke([[5, 5], [6, 6]], style("ballpoint")), by: "other" }], [text("t", { by: "other" })]);
    const lasso = new LassoTool();
    lasso.selectByIds(["s1"], ["t"], p);
    lasso.duplicateSelection(p);
    lasso.selectByIds(["s1"], ["t"], p);
    lasso.copySelection(p);
    lasso.pasteClipboard(p);
    for (const item of [...p.strokes.slice(1), ...p.elements.slice(1)]) expect(item.by).toBeUndefined();
    expect(p.strokes[0].by).toBe("other");
    expect(p.elements[0].by).toBe("other");
  });

  it("a picked colour replaces the gradient of a pen stroke", () => {
    const p = page([stroke([[5, 5], [6, 6]], style("ballpoint", { effect: "galaxy" }))]);
    const lasso = new LassoTool();
    lasso.selectByIds(["s1"], [], p);
    lasso.recolorSelection(p, "#ff0000");
    expect(p.strokes[0].style).not.toHaveProperty("effect");
    expect(p.strokes[0].style.color).toBe("#ff0000");
  });
});

describe("stamps", () => {
  it("keep special ink and pressure, and old stamps still load", () => {
    const original = stroke([[0, 0], [10, 10]], { ...DEFAULT_PEN_PRESETS[0].style, effect: "rainbow" });
    original.points[0].pressure = 0.2;
    original.points[1].pressure = 0.9;
    const saved = JSON.parse(JSON.stringify([stampFromStrokes([original], "x")]));
    const [placed] = myStampStrokes(sanitizeMyStamps(saved)[0], 50, 50);
    expect(placed.style).toMatchObject({ effect: "rainbow", pressureSensitivity: original.style.pressureSensitivity, taperEnds: true });
    expect(placed.points.map((p) => p.pressure)).toEqual([0.2, 0.9]);

    const old = [{ id: "o", name: "old", kind: "ink", width: 10, height: 10, createdAt: 1, strokes: [{ points: [[0, 0], [10, 10]], width: 2, color: "#000000", opacity: 1, brush: "felt", layer: "ink" }] }];
    const [plain] = myStampStrokes(sanitizeMyStamps(old)[0], 0, 0);
    expect(plain.style).toEqual(style("felt"));
    expect(plain.points.map((p) => p.pressure)).toEqual([0.5, 0.5]);
  });
});

describe("ruler", () => {
  it("marks real millimetres and centimetres", () => {
    const xs: number[] = [];
    const labels: { text: string; x: number }[] = [];
    const ctx = new Proxy(
      {
        moveTo: (x: number) => xs.push(x),
        fillText: (t: string, x: number) => labels.push({ text: t, x }),
        createLinearGradient: () => ({ addColorStop() {} }),
      } as Record<string, unknown>,
      { get: (target, key: string) => target[key] ?? (() => {}), set: () => true },
    );
    const ruler = new RulerTool();
    ruler.toggle();
    ruler.render(ctx as unknown as CanvasRenderingContext2D);
    const ticks = [...new Set(xs)].sort((a, b) => a - b);
    expect(ticks[1] - ticks[0]).toBeCloseTo(72 / 25.4, 6);
    for (const l of labels.filter((l) => /^\d+$/.test(l.text))) {
      expect(l.x - ticks[0]).toBeCloseTo((Number(l.text) * 72) / 2.54, 6);
    }
    expect(labels.length).toBeGreaterThan(5);
  });
});

/** Scribbled glyphs on a few lines, the same every run. */
function scribbles(count: number): Stroke[] {
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    const x = (i % 20) * 30;
    const y = Math.floor(i / 20) * 40;
    const xy = Array.from({ length: 2 + Math.floor(rand() * 10) }, () => [x + rand() * 18, y + rand() * 20] as XY);
    return stroke(xy, style("fountain"), `g${i}`);
  });
}

const stable = (regions: { id: string; updatedAt: number }[]) => regions.map(({ id: _id, updatedAt: _at, ...rest }) => rest);

afterEach(() => void vi.unstubAllGlobals());

describe("handwriting recognition cache", () => {
  it("gives the same result as an uncached run, also after ink moved or samples were trained", () => {
    const strokes = scribbles(60);
    const cached = new HandwritingRecognizer();
    const fresh = () => stable(new HandwritingRecognizer(cached.exportProfile()).recognizePageStrokes("p", strokes));
    cached.recognizePageStrokes("p", strokes);
    expect(stable(cached.recognizePageStrokes("p", strokes))).toEqual(fresh());

    // Changed in place under the same id, as the lasso does
    for (const p of strokes[3].points) p.x = p.x * 1.7 - 20;
    strokes[3].bbox = computeBBox(strokes[3].points, 3);
    expect(stable(cached.recognizePageStrokes("p", strokes))).toEqual(fresh());

    cached.trainSymbol("Q", [strokes[5]]);
    expect(stable(cached.recognizePageStrokes("p", strokes))).toEqual(fresh());
    expect(cached.recognizeGlyph([strokes[5]]).label).toBe("Q");
  });

  it("async gives the same result, yields, and drops a stale run", async () => {
    vi.stubGlobal("window", globalThis);
    const strokes = scribbles(300);
    const recognizer = new HandwritingRecognizer();
    let ticks = 0;
    const timer = setInterval(() => ticks++, 0);
    const result = await recognizer.recognizePageStrokesAsync("p", strokes);
    clearInterval(timer);
    expect(stable(result!)).toEqual(stable(new HandwritingRecognizer().recognizePageStrokes("p", strokes)));
    expect(ticks).toBeGreaterThan(0);
    let calls = 0;
    expect(await recognizer.recognizePageStrokesAsync("p", strokes, () => ++calls > 3)).toBeNull();
  });
});
