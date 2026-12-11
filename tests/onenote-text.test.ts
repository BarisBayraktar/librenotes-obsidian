import { describe, expect, it } from "vitest";
import { fitTextBox } from "../src/canvas/RichText";
import { parsePageData, serializePageData } from "../src/notebook/FormatSchema";
import { renderNotebookMarkdown } from "../src/notebook/MarkdownBridge";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { SvgExporter } from "../src/export/SvgExporter";
import type { TextElement } from "../src/types/elements";

/** Monospace stand-in for canvas text measurement: every character is half the font size wide. */
function fakeCtx(): CanvasRenderingContext2D {
  let size = 15;
  return {
    set font(f: string) {
      size = Number(/(\d+(?:\.\d+)?)px/.exec(f)?.[1] ?? 15);
    },
    get font() {
      return `${size}px sans-serif`;
    },
    measureText: (t: string) => ({ width: t.length * size * 0.5 }),
  } as unknown as CanvasRenderingContext2D;
}

function box(text: string, over: Partial<TextElement> = {}): TextElement {
  return {
    id: "t", type: "text", content: text, paragraphs: [{ runs: [{ text }] }],
    fontFamily: "sans-serif", fontSize: 20, color: "#000", backgroundColor: "transparent", align: "left",
    x: 100, y: 100, width: 60, height: 30, rotation: 0, zIndex: 0, createdAt: 0, updatedAt: 0,
    autoWidth: true, ...over,
  };
}

describe("OneNote-style text containers", () => {
  it("grow in width with the text and wrap only at the page edge", () => {
    const ctx = fakeCtx();
    const el = box("Hello world");
    fitTextBox(ctx, el, 400);
    // 11 chars × 10 px + 8 padding + 8 padding + 6 slack
    expect(el.width).toBe(132);
    expect(el.height).toBeCloseTo(20 * 1.38 + 12, 0);

    const long = box("word ".repeat(40).trim());
    fitTextBox(ctx, long, 300);
    // Wrapped: never wider than the page allows, tight to the longest wrapped line
    expect(long.width).toBeLessThanOrEqual(300);
    expect(long.width).toBeGreaterThan(240);
    expect(long.height).toBeGreaterThan(20 * 1.38 * 3);
  });

  it("keep a hand-set width and only follow the text in height", () => {
    const el = box("a b c d e f g h i j k l m n o p", { autoWidth: false, width: 90 });
    fitTextBox(fakeCtx(), el, 600);
    expect(el.width).toBe(90);
    expect(el.height).toBeGreaterThan(60);
  });
});

describe("page titles", () => {
  it("survive saving and appear in the Markdown note and SVG export", async () => {
    const store = new NotebookStore(new InMemoryFileSystemAdapter(), "Notebooks");
    const loaded = await store.createNotebook({ title: "Physics", template: { kind: "ruled-college", paperTint: "white" } });
    const page = loaded.pages[0];
    page.title = "Central forces";
    const parsed = parsePageData(serializePageData(page)).data;
    expect(parsed.title).toBe("Central forces");

    const md = renderNotebookMarkdown(loaded.handle.metadata, [parsed], loaded.index);
    expect(md).toContain("### Page 1 — Central forces ^ln-page-");

    const svg = new SvgExporter().exportPageToSvg(parsed);
    expect(svg).toContain('id="page-title"');
    expect(svg).toContain(">Central forces</text>");

    delete page.title;
    expect(parsePageData(serializePageData(page)).data.title).toBeUndefined();
  });
});
