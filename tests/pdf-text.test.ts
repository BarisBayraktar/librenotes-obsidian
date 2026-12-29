/*
 * LibreNotes for Obsidian — selecting, copying and marking PDF text
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { buildPdfWords, pdfRangeRects, pdfRangeText, pdfWordAt, selectPdfWords, type PdfTextItem } from "../src/pdf/PdfTextLayer";
import { PdfAnnotator } from "../src/pdf/PdfAnnotator";
import { LassoTool } from "../src/tools/LassoTool";
import { SvgExporter } from "../src/export/SvgExporter";
import type { PdfAnnotationElement } from "../src/types/elements";
import type { PageData } from "../src/types/notebook";

const VIEW = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };

/** A 10pt run whose characters are 6pt wide, with its baseline `y` points below the page top. */
function run(str: string, x: number, y: number, over: Partial<PdfTextItem> = {}): PdfTextItem {
  return { str, dir: "ltr", transform: [10, 0, 0, 10, x, 800 - y], width: str.length * 6, hasEOL: false, ...over };
}

const words = (items: unknown[], w = 600, h = 800) => buildPdfWords({ items }, VIEW, w, h);
const all = (items: unknown[]) => {
  const list = words(items);
  return pdfRangeText(list, { from: 0, to: list.length - 1 });
};

function page(): PageData {
  return {
    formatVersion: 1, id: "pg", pageNumber: 1, width: 600, height: 800, orientation: "portrait", sizePreset: "custom",
    template: { kind: "pdf", paperTint: "white" }, rotation: 0, strokes: [], elements: [], createdAt: 1, updatedAt: 1,
  };
}

describe("PDF words", () => {
  it("places words on the page and follows a page scaled to another size", () => {
    const [hello, world] = words([run("Hello world", 100, 200)]);
    expect(hello.text).toBe("Hello");
    expect([hello.box.minX, hello.box.maxX]).toEqual([100, 130]);
    expect([world.box.minX, world.box.maxX]).toEqual([136, 166]);
    expect(hello.box.minY).toBeLessThan(200);
    expect(hello.box.maxY).toBeGreaterThan(200);
    expect(words([run("Hello", 100, 200)], 1200, 1600)[0].box.minX).toBe(200);
  });

  it("handles vertical text and ignores marked-content entries", () => {
    const [w] = words([{ type: "beginMarkedContent" }, run("Side", 50, 400, { transform: [0, 10, -10, 0, 50, 400] })]);
    expect(w.box.maxY - w.box.minY).toBeCloseTo(24, 5);
    expect(w.box.maxX - w.box.minX).toBeLessThan(12);
  });

  it("keeps a word stored in pieces whole, and splits runs that are visibly apart", () => {
    const items = [run("photo", 100, 200), run("sphere", 130, 200), run("next", 180, 200)];
    const list = words(items);
    expect(selectPdfWords(list, { x: 105, y: 198 }, { x: 115, y: 198 })).toEqual({ from: 0, to: 1 });
    expect(all(items)).toBe("photosphere next");
  });
});

describe("selecting and copying", () => {
  const lines = [
    run("The first line of a para-", 100, 200, { hasEOL: true }),
    run("graph wraps onto here and", 100, 213, { hasEOL: true }),
    run("ends.", 100, 226, { hasEOL: true }),
    run("New paragraph.", 100, 260, { hasEOL: true }),
    run("1. item", 100, 273, { hasEOL: true }),
    run("2. ef\uFB01cient", 100, 286),
  ];

  it("joins wrapped lines, keeps paragraphs and lists, and expands ligatures", () => {
    expect(all(lines)).toBe("The first line of a paragraph wraps onto here and ends.\n\nNew paragraph.\n1. item\n2. efficient");
  });

  it("selects in reading order whichever way the pen moves, with one box per line", () => {
    const list = words(lines);
    const a = { x: 130, y: 198 };
    const b = { x: 150, y: 211 };
    const range = selectPdfWords(list, a, b)!;
    expect(selectPdfWords(list, b, a)).toEqual(range);
    expect(pdfRangeText(list, range)).toBe("first line of a paragraph wraps");
    expect(pdfRangeRects(list, range)).toHaveLength(2);
  });

  it("stays in its column", () => {
    const list = words([
      run("left one", 50, 200, { hasEOL: true }), run("left two", 50, 213, { hasEOL: true }),
      run("right one", 350, 200, { hasEOL: true }), run("right two", 350, 213),
    ]);
    const range = selectPdfWords(list, { x: 52, y: 198 }, { x: 95, y: 211 })!;
    expect(pdfRangeText(list, range)).toBe("left one left two");
  });

  it("ignores drags and taps that are nowhere near text", () => {
    const list = words(lines);
    expect(selectPdfWords(list, { x: 400, y: 600 }, { x: 500, y: 700 })).toBeNull();
    expect(pdfWordAt(list, { x: 400, y: 600 }, 4)).toBe(-1);
  });
});

describe("marks on PDF text", () => {
  it("stay on the printed text when a lasso selection moves, and are exported to SVG", () => {
    const p = page();
    const el = new PdfAnnotator().addAnnotation(p, "highlight", [{ minX: 10, minY: 10, maxX: 60, maxY: 22 }], { color: "#93c5fd" });
    const lasso = new LassoTool();
    lasso.selectByIds([], [el.id], p);
    lasso.applyTransform(p, { dx: 50, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 0, pivotY: 0 });
    expect([el.x, el.rects[0].minX]).toEqual([10, 10]);
    lasso.duplicateSelection(p, 5, 7);
    const copy = p.elements[1] as PdfAnnotationElement;
    expect([copy.x, copy.rects[0].minX, copy.rects[0].minY]).toEqual([15, 15, 17]);
    expect(el.rects[0].minX).toBe(10);
    expect(new SvgExporter().exportPageToSvg(p)).toContain('fill="#93c5fd"');
  });
});
