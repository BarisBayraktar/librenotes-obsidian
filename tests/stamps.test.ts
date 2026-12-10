import { describe, expect, it } from "vitest";
import {
  BUILTIN_STAMPS,
  BUILTIN_STAMP_SIZE,
  builtinStampStrokes,
  myStampStrokes,
  sanitizeMyStamps,
  stampFromStrokes,
  stampThumbnailSvg,
} from "../src/tools/Stamps";

describe("stamps", () => {
  it("built-in stamps become editable strokes centred where they are placed, in the pen colour", () => {
    const check = BUILTIN_STAMPS.find((s) => s.id === "check")!;
    const strokes = builtinStampStrokes(check, 200, 300, "#ff0000", 3);
    expect(strokes).toHaveLength(1);
    const s = strokes[0];
    expect(s.style.color).toBe("#ff0000");
    expect(s.style.width).toBe(3);
    const half = BUILTIN_STAMP_SIZE / 2;
    for (const p of s.points) {
      expect(p.x).toBeGreaterThanOrEqual(200 - half);
      expect(p.x).toBeLessThanOrEqual(200 + half);
      expect(p.y).toBeGreaterThanOrEqual(300 - half);
      expect(p.y).toBeLessThanOrEqual(300 + half);
    }
    expect(new Set(builtinStampStrokes(check, 0, 0, "#000", 2).map((x) => x.id)).has(s.id)).toBe(false);
  });

  it("every built-in stamp has drawable paths and a thumbnail", () => {
    for (const def of BUILTIN_STAMPS) {
      expect(def.paths.every((p) => p.length >= 2)).toBe(true);
      expect(stampThumbnailSvg(def)).toContain("<polyline");
    }
  });

  it("a saved selection keeps its shape and colours and can be placed again elsewhere", () => {
    const original = builtinStampStrokes(BUILTIN_STAMPS.find((s) => s.id === "cross")!, 500, 500, "#2563eb", 4);
    const stamp = stampFromStrokes(original, "  My cross  ")!;
    expect(stamp.name).toBe("My cross");
    expect(stamp.kind).toBe("ink");
    expect(stamp.strokes![0].color).toBe("#2563eb");
    const placed = myStampStrokes(stamp, 100, 100);
    // Same size: the spread of the first stroke is unchanged
    const span = (pts: { x: number }[]) => Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    expect(span(placed[0].points)).toBeCloseTo(span(original[0].points), 1);
    // Shrinks to fit when asked
    const small = myStampStrokes(stamp, 100, 100, stamp.width / 2);
    expect(span(small[0].points)).toBeCloseTo(span(original[0].points) / 2, 1);
  });

  it("ignores malformed stamps in settings", () => {
    const good = stampFromStrokes(builtinStampStrokes(BUILTIN_STAMPS[0], 0, 0, "#000", 2), "ok")!;
    const out = sanitizeMyStamps([
      good,
      { id: "x", name: "bad", kind: "ink", width: 10, height: 10, strokes: [{ points: [["a", 1]], color: "#000" }] },
      { id: "y", name: "pic", kind: "image", width: 10, height: 10, imageDataUrl: "javascript:alert(1)" },
      { id: "z", name: "pic", kind: "image", width: 10, height: 10, imageDataUrl: "data:image/png;base64,AAAA" },
      null,
      "nope",
    ]);
    expect(out.map((s) => s.id)).toEqual([good.id, "z"]);
    expect(sanitizeMyStamps(undefined)).toEqual([]);
  });
});
