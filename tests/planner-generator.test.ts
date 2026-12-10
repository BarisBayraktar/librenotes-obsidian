import { describe, expect, it } from "vitest";
import { buildPlannerPages, createPlannerNotebook, weekNumber, type PlannerOptions } from "../src/planner/PlannerGenerator";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";

const base: PlannerOptions = {
  title: "Planner",
  year: 2026,
  span: "calendar",
  startMonth: 0,
  language: "en",
  weekStart: "monday",
};

function count(pages: ReturnType<typeof buildPlannerPages>, kind: string): number {
  return pages.filter((p) => p.kind === kind).length;
}

describe("planner generator", () => {
  it("builds one year page, 12 months, every week and every day of a calendar year", () => {
    const pages = buildPlannerPages(base);
    expect(pages[0].kind).toBe("planner-year");
    expect(count(pages, "planner-year")).toBe(1);
    expect(count(pages, "planner-month")).toBe(12);
    expect(count(pages, "planner-day")).toBe(365);
    // 2026-01-01 is a Thursday: Monday weeks run from 2025-12-29 to the week of 2026-12-28 → 53
    expect(count(pages, "planner-week")).toBe(53);
  });

  it("counts 366 days in a leap year", () => {
    expect(count(buildPlannerPages({ ...base, year: 2028 }), "planner-day")).toBe(366);
  });

  it("academic years run September to August across the leap day", () => {
    const pages = buildPlannerPages({ ...base, year: 2027, span: "academic", startMonth: 8 });
    // Sep 2027 – Aug 2028 includes 29 Feb 2028
    expect(count(pages, "planner-day")).toBe(366);
    const yearTitle = pages[0].elements[0].content;
    expect(yearTitle).toBe("2027–2028");
  });

  it("every link points at a page that exists, and days follow their week", () => {
    const pages = buildPlannerPages(base);
    const ids = new Set(pages.map((p) => p.id));
    expect(ids.size).toBe(pages.length);
    let links = 0;
    for (const p of pages) {
      for (const l of p.links) {
        links++;
        expect(l.action.kind).toBe("page");
        if (l.action.kind === "page") expect(ids.has(l.action.pageId)).toBe(true);
      }
    }
    expect(links).toBeGreaterThan(365);
    // Pages are ordered: year, months, then each week followed by its days
    const firstWeek = pages.findIndex((p) => p.kind === "planner-week");
    expect(pages.slice(1, firstWeek).every((p) => p.kind === "planner-month")).toBe(true);
    expect(pages[firstWeek + 1].kind).toBe("planner-day");
  });

  it("uses ISO week numbers for Monday weeks", () => {
    // Monday 2025-12-29 starts ISO week 1 of 2026; Monday 2026-12-28 is week 53
    expect(weekNumber(Date.UTC(2025, 11, 29), "monday")).toBe(1);
    expect(weekNumber(Date.UTC(2026, 11, 28), "monday")).toBe(53);
  });

  it("writes month names in the chosen language", () => {
    const pages = buildPlannerPages({ ...base, language: "it" });
    const month = pages.find((p) => p.kind === "planner-month")!;
    expect(month.elements.map((e) => e.content).join(" ")).toMatch(/Gennaio/);
  });

  it("creates a notebook whose page links survive saving and reloading", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await createPlannerNotebook(store, { ...base, title: "Planner 2026" });
    const reloaded = await store.loadNotebook(loaded.handle.dirPath);
    const ids = new Set(reloaded.pages.map((p) => p.id));
    // Cover page + generated pages
    expect(reloaded.pages.length).toBe(1 + 1 + 12 + 53 + 365);
    const targets = reloaded.pages.flatMap((p) => p.pdfLinks ?? []).map((l) => (l.action.kind === "page" ? l.action.pageId : ""));
    expect(targets.length).toBeGreaterThan(365);
    expect(targets.every((t) => ids.has(t))).toBe(true);
    expect(reloaded.handle.metadata.tags).toContain("planner");
  });
});
