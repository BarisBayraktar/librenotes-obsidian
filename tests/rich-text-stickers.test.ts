import { describe, expect, it } from "vitest";
import { LassoTool } from "../src/tools/LassoTool";
import {
  BUILTIN_STICKERS,
  getStickerById,
  renderStickerSvg,
  tintStickerSvg,
} from "../src/tools/StickerLibrary";
import { getParagraphs, normalizeParagraphs, paragraphsToPlainText } from "../src/canvas/RichText";
import type { PageData } from "../src/types/notebook";
import type { StickerElement, TextElement } from "../src/types/elements";

function pageWith(elements: PageData["elements"]): PageData {
  return { strokes: [], elements } as unknown as PageData;
}

function sticker(x: number, y: number, w: number, h: number): StickerElement {
  return {
    id: "stc_1",
    type: "sticker",
    stickerId: "heading-ribbon",
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    zIndex: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("Selection transform handles", () => {
  it("hit-tests corner, edge and rotation handles around the padded selection box", () => {
    const tool = new LassoTool();
    const page = pageWith([sticker(100, 100, 200, 50)]);
    tool.selectByIds([], ["stc_1"], page);
    // Marquee is padded by 6: corners at (94,94) and (306,156)
    expect(tool.hitTestHandle(page, { x: 94, y: 94 })).toBe("nw");
    expect(tool.hitTestHandle(page, { x: 306, y: 156 })).toBe("se");
    expect(tool.hitTestHandle(page, { x: 306, y: 125 })).toBe("e");
    expect(tool.hitTestHandle(page, { x: 200, y: 94 - 22 })).toBe("rotate");
    expect(tool.hitTestHandle(page, { x: 200, y: 125 })).toBeNull();
  });

  it("scales a selected sticker around an anchor and keeps the anchor fixed", () => {
    const tool = new LassoTool();
    const el = sticker(100, 100, 200, 50);
    const page = pageWith([el]);
    tool.selectByIds([], ["stc_1"], page);
    tool.applyTransform(page, { dx: 0, dy: 0, scaleX: 1.5, scaleY: 1.5, rotation: 0, pivotX: 100, pivotY: 100 });
    expect(el.width).toBeCloseTo(300);
    expect(el.height).toBeCloseTo(75);
    expect(el.x).toBeCloseTo(100);
    expect(el.y).toBeCloseTo(100);
  });
});

describe("Sticker library tinting", () => {
  it("tints colorable stickers and leaves fixed-color stickers untouched", () => {
    const tintable = BUILTIN_STICKERS.find((s) => s.tintable);
    const fixed = BUILTIN_STICKERS.find((s) => !s.tintable);
    expect(tintable && fixed).toBeTruthy();
    const svg = renderStickerSvg(tintable!, "#dc2626");
    expect(svg).toContain("#dc2626");
    expect(svg).not.toContain("{{PRIMARY}}");
    expect(renderStickerSvg(fixed!, "#dc2626")).toBe(fixed!.svg);
  });

  it("rejects unsafe color input when tinting", () => {
    const out = tintStickerSvg('<path fill="{{PRIMARY}}"/>', '"/><script>alert(1)</script>');
    expect(out).not.toContain("<script>");
  });

  it("has unique ids and resolves stickers by id", () => {
    const ids = BUILTIN_STICKERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getStickerById(ids[0])?.id).toBe(ids[0]);
  });
});

describe("Rich text model", () => {
  const base: TextElement = {
    id: "txt_1",
    type: "text",
    content: "Line one\nLine two",
    fontFamily: "sans-serif",
    fontSize: 15,
    color: "#111827",
    backgroundColor: "transparent",
    align: "left",
    x: 0,
    y: 0,
    width: 200,
    height: 50,
    rotation: 0,
    zIndex: 0,
    createdAt: 0,
    updatedAt: 0,
  };

  it("converts legacy plain content into paragraphs", () => {
    const paras = getParagraphs(base);
    expect(paras.map((p) => p.runs.map((r) => r.text).join(""))).toEqual(["Line one", "Line two"]);
  });

  it("mirrors lists into plain text for search and export", () => {
    const text = paragraphsToPlainText([
      { runs: [{ text: "a" }], list: "number" },
      { runs: [{ text: "b" }], list: "number" },
      { runs: [{ text: "c" }], list: "check", checked: true },
      { runs: [{ text: "d" }], list: "bullet", indent: 1 },
    ]);
    expect(text).toBe("1. a\n2. b\n☑ c\n  • d");
  });

  it("drops malformed runs and unsafe colors from stored data", () => {
    const norm = normalizeParagraphs([
      { runs: [{ text: "ok", color: "#ff0000", highlight: "url(x)" }, { text: 42 }], list: "weird", indent: 99 },
      "garbage",
    ]);
    expect(norm).toHaveLength(1);
    expect(norm![0].runs).toEqual([{ text: "ok", color: "#ff0000" }]);
    expect(norm![0].list).toBeUndefined();
    expect(norm![0].indent).toBe(6);
  });
});
