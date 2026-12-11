import { describe, expect, it } from "vitest";
import { allTips, searchTips, TIP_SECTIONS } from "../src/tips/TipsContent";

describe("tips page content", () => {
  it("has unique ids and a title and body for every tip", () => {
    const ids = allTips().map(({ tip }) => tip.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(TIP_SECTIONS.map((s) => s.id)).size).toBe(TIP_SECTIONS.length);
    for (const { tip } of allTips()) {
      expect(tip.title.length).toBeGreaterThan(3);
      expect(tip.body.length).toBeGreaterThan(40);
    }
    expect(allTips().length).toBeGreaterThanOrEqual(80);
  });

  it("searches titles, bodies and keys, ignoring case and accents", () => {
    expect(searchTips("LOSSLESS").some(({ tip }) => tip.id === "audio-lossless")).toBe(true);
    expect(searchTips("ctrl+f").some(({ tip }) => tip.id === "pages-search")).toBe(true);
    expect(searchTips("exam marker").length).toBeGreaterThan(0);
    expect(searchTips("zzzz-nothing")).toHaveLength(0);
    expect(searchTips("")).toHaveLength(allTips().length);
  });
});
