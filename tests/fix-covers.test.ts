import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COVER_CATALOG, generateCoverSvg } from "../src/ui/CoverArt";

const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const svg = (style: string, title?: string) =>
  generateCoverSvg({ style, accentColor: "#38bdf8" } as Parameters<typeof generateCoverSvg>[0], title);
const ids = (markup: string) => [...markup.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
/** Declarations of the first rule whose selector list has exactly this selector. */
const rule = (selector: string): string => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].split(",").some((s) => s.trim() === selector)) return m[2];
  }
  return "";
};
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("cover art", () => {
  it("gives every rendered cover its own element ids", () => {
    for (const { style } of COVER_CATALOG) {
      const first = ids(svg(style));
      const second = new Set(ids(svg(style)));
      expect(first.filter((id) => second.has(id)), style).toEqual([]);
    }
  });

  it("points every url() reference at an id of the same cover", () => {
    for (const { style } of COVER_CATALOG) {
      const markup = svg(style, "Title");
      const own = new Set(ids(markup));
      const refs = [...markup.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
      expect(refs.filter((r) => !own.has(r)), style).toEqual([]);
    }
  });

  it("never cuts an emoji in half when shortening a title", () => {
    for (const { style } of COVER_CATALOG) {
      for (const pad of [15, 17, 19]) {
        expect(loneSurrogate.test(svg(style, `${"a".repeat(pad)}😀😀😀`)), `${style} ${pad}`).toBe(false);
      }
    }
  });

  it("writes a composition title inside the white label", () => {
    const text = /<text x="([\d.]+)" y="([\d.]+)"[^>]*fill="#1e293b">Physics<\/text>/.exec(svg("composition-obsidian", "Physics"));
    expect(text).not.toBeNull();
    // The label is <rect x="44" y="48" width="106" height="58">
    expect(Number(text![1])).toBeGreaterThan(44);
    expect(Number(text![1])).toBeLessThan(150);
    expect(Number(text![2])).toBeGreaterThan(58);
    expect(Number(text![2])).toBeLessThan(106);
  });

  it("frames every leather cover alike", () => {
    const stitching = /stroke-dasharray/;
    for (const style of ["leather-navy", "leather-burgundy", "leather-forest", "leather-espresso"]) {
      expect(stitching.test(svg(style)), style).toBe(true);
    }
  });
});

describe("stylesheet", () => {
  it("restates the selected tool after the button reset", () => {
    expect(rule(".ln-canvas-root button.ln-icon-btn.is-active")).toContain("--interactive-accent");
  });

  it("moves the tools to their own row in a narrow view", () => {
    expect(css).toMatch(/@container ln-canvas \(max-width: 600px\)/);
  });

  it("keeps the favourites dock inside a short stage", () => {
    expect(rule(".ln-fav-pens-dock")).toContain("max-height");
    expect(css).toMatch(/@container ln-stage \(max-height: 512px\)\s*\{\s*\.ln-fav-pens-dock\s*\{[^}]*overflow: hidden auto/);
  });

  it("colours the LaTeX editor and calculator text for their dark panels", () => {
    expect(rule(".ln-inline-editor.is-latex")).toContain("color: #e2e8f0");
    expect(rule(".ln-calc-expr-input:not(#librenotes-boost)")).toContain("color: #e2e8f0");
  });

  it("sizes the lecture dashboard on the modal element itself", () => {
    expect(rule(".modal.ln-lecture-dash-modal")).toContain("width");
  });

  it("draws the spine crease on the specimen cover only", () => {
    expect(rule(".ln-nb-cover::after")).toBe("");
    expect(rule(".ln-nb-stage .ln-nb-cover::after")).toContain("content");
  });

  it("shows delete crosses on touch screens", () => {
    expect(css).toMatch(/@media \(hover: none\)\s*\{\s*\.ln-stamp-delete,\s*\.ln-create-mycover-del\s*\{\s*display: inline-flex/);
  });

  it("outlines focused buttons", () => {
    expect(rule(".ln-canvas-root button:focus-visible:not(#librenotes-boost)")).toContain("outline: 2px solid");
  });
});
