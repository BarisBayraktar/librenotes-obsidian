import { describe, expect, it } from "vitest";
import {
  buildReviewText,
  collectRegionText,
  defaultCourseFolder,
  findCourse,
  groupRevealSteps,
  lectureNeighbours,
  lectureTemplateRegions,
  lectureTitle,
  listCourses,
  markerCounts,
  regionAt,
  type LectureEntry,
} from "../src/lecture/LectureModel";
import { parseNotebookMetadata, sanitizeLectureInfo } from "../src/notebook/FormatSchema";
import { renderNotebookMarkdown } from "../src/notebook/MarkdownBridge";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { applySlideLayout } from "../src/lecture/SlideLayouts";
import type { LectureInfo, NotebookMetadata } from "../src/types/notebook";

function lecture(over: Partial<LectureInfo> = {}): LectureInfo {
  return { course: "PHY 310", number: 14, date: "2026-12-11", topic: "Central Forces", mode: "live", markers: [], ...over };
}

function entry(dirPath: string, info: LectureInfo, folder = "Courses/PHY 310"): LectureEntry {
  return {
    dirPath,
    metadata: { title: lectureTitle(info), folder, createdAt: 0, lecture: info } as unknown as NotebookMetadata,
  };
}

describe("lecture courses", () => {
  const entries = [
    entry("a", lecture({ number: 2, topic: "Coordinates", color: "#7f1d1d" })),
    entry("b", lecture({ number: 1, topic: "Lagrangian" })),
    entry("c", lecture({ course: "phy  310", number: 3, topic: "Constraints" })),
    entry("d", lecture({ course: "MAT 201", number: 5, topic: "Series" }), "Courses/MAT 201"),
  ];

  it("groups lectures by course regardless of case and spacing, with the next number", () => {
    const courses = listCourses(entries);
    expect(courses.map((c) => c.name)).toEqual(["MAT 201", "phy  310"]);
    const phy = findCourse(courses, "PHY 310")!;
    expect(phy.lectureCount).toBe(3);
    expect(phy.lastNumber).toBe(3);
    expect(phy.last?.topic).toBe("Constraints");
    expect(phy.color).toBe("#7f1d1d");
    expect(phy.folder).toBe("Courses/PHY 310");
  });

  it("finds the previous and next lecture in teaching order", () => {
    const { prev, next } = lectureNeighbours(entries, "a");
    expect(prev?.dirPath).toBe("b");
    expect(next?.dirPath).toBe("c");
    expect(lectureNeighbours(entries, "d")).toEqual({ prev: undefined, next: undefined });
  });

  it("names lectures and their default folder", () => {
    expect(lectureTitle(lecture())).toBe("PHY 310 · Lecture 14 — Central Forces");
    expect(lectureTitle(lecture({ number: undefined, topic: "" }))).toBe("PHY 310");
    expect(defaultCourseFolder("PHY/310: Mechanics")).toBe("Courses/PHY 310 Mechanics");
  });
});

describe("lecture markers", () => {
  const info = lecture({
    markers: [
      { id: "1", kind: "exam", pageId: "p1", audioId: "aud", timeMs: 1_363_000, note: "Effective potential derivation", createdAt: 1 },
      { id: "2", kind: "question", pageId: "p2", note: "Why does ṙ vanish at turning points?", createdAt: 2 },
      { id: "3", kind: "question", pageId: "p2", note: "Answered one", done: true, createdAt: 3 },
      { id: "4", kind: "review", pageId: "p1", createdAt: 4 },
    ],
  });

  it("counts open questions and reviews only", () => {
    const c = markerCounts(info);
    expect(c.exam).toBe(1);
    expect(c.question).toBe(1);
    expect(c.review).toBe(1);
  });

  it("builds a review sheet from the markers without AI", () => {
    const text = buildReviewText(info, (id) => (id === "p1" ? 1 : id === "p2" ? 2 : undefined));
    expect(text).toContain("! EXAM");
    expect(text).toContain("Effective potential derivation   [22:43, p. 1]");
    expect(text).toContain("Why does ṙ vanish at turning points?");
    expect(text).not.toContain("Answered one");
    expect(text).toContain("(no note yet)");
  });

  it("survives a round trip through notebook.json and drops malformed markers", () => {
    const raw = JSON.stringify({ title: "L", lecture: { ...info, markers: [...info.markers, { kind: "nope" }, { kind: "exam", timeMs: -5 }] } });
    const parsed = parseNotebookMetadata(raw).data.lecture!;
    expect(parsed.course).toBe("PHY 310");
    expect(parsed.markers).toHaveLength(5);
    expect(parsed.markers[4].timeMs).toBeUndefined();
    expect(sanitizeLectureInfo({ mode: "weird", date: "yesterday" })?.mode).toBe("live");
    expect(sanitizeLectureInfo("x")).toBeUndefined();
  });
});

describe("lecture template regions", () => {
  it("maps recognised handwriting in the boxes to Key ideas / Questions / Summary", () => {
    const w = 595;
    const h = 842;
    const regions = lectureTemplateRegions(w, h);
    const key = regions.find((r) => r.id === "keyIdeas")!;
    const q = regions.find((r) => r.id === "questions")!;
    const box = (r: typeof key) => ({ minX: r.x + 10, minY: r.y + 30, maxX: r.x + 60, maxY: r.y + 40 });
    expect(regionAt(regions, box(key))).toBe("keyIdeas");
    const recognised = {
      p1: [
        { id: "r1", pageId: "p1", strokeIds: [], bbox: box(key), text: "Angular momentum is conserved", kind: "text" as const, confidence: 1, updatedAt: 0 },
        { id: "r2", pageId: "p1", strokeIds: [], bbox: box(q), text: "Why planar?", kind: "text" as const, confidence: 1, updatedAt: 0 },
        { id: "r3", pageId: "p1", strokeIds: [], bbox: { minX: 100, minY: 200, maxX: 200, maxY: 220 }, text: "main notes", kind: "text" as const, confidence: 1, updatedAt: 0 },
      ],
    };
    const out = collectRegionText([{ id: "p1", width: w, height: h, template: { kind: "lecture" } }], recognised);
    expect(out.keyIdeas).toEqual(["Angular momentum is conserved"]);
    expect(out.questions).toEqual(["Why planar?"]);
    expect(out.summary).toEqual([]);
  });
});

describe("lecture notebooks", () => {
  it("writes lecture frontmatter and marker sections into the Markdown note", async () => {
    const store = new NotebookStore(new InMemoryFileSystemAdapter(), "Notebooks");
    const loaded = await store.createNotebook({ title: "PHY 310 · Lecture 14", template: { kind: "lecture", paperTint: "white" } });
    const meta = loaded.handle.metadata;
    meta.lecture = lecture({
      markers: [{ id: "m", kind: "exam", pageId: loaded.pages[0].id, timeMs: 5000, note: "Know this", createdAt: 1 }],
    });
    const md = renderNotebookMarkdown(meta, loaded.pages, loaded.index);
    expect(md).toContain("type: lecture");
    expect(md).toContain('course: "PHY 310"');
    expect(md).toContain("lecture: 14");
    expect(md).toContain("exam-markers: 1");
    expect(md).toMatch(/## Exam\n\n- Know this — 00:05, \[\[#\^ln-page-[A-Za-z0-9-]+\|page 1\]\]/);
  });

  it("interleaves a notes page after every slide", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({ title: "Slides", initialPageCount: 3, template: { kind: "blank", paperTint: "white" } });
    const slideIds = loaded.pages.map((p) => p.id);
    await applySlideLayout("interleaved", store, fs, loaded, { kind: "ruled-college", paperTint: "white" }, {
      renderPdfPageToCanvas: async () => null,
    });
    expect(loaded.pages).toHaveLength(6);
    expect(loaded.pages.filter((_, i) => i % 2 === 0).map((p) => p.id)).toEqual(slideIds);
    expect(loaded.pages.filter((_, i) => i % 2 === 1).every((p) => p.template.kind === "ruled-college")).toBe(true);
    expect(loaded.handle.metadata.pageOrder).toEqual(loaded.pages.map((p) => p.id));
  });

  it("side notes doubles non-PDF slide pages and keeps their content on the left", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({ title: "Deck", initialPageCount: 2, template: { kind: "blank", paperTint: "white" } });
    const w = loaded.pages[0].width;
    await applySlideLayout("side", store, fs, loaded, { kind: "grid-5mm", paperTint: "white" }, {
      renderPdfPageToCanvas: async () => null,
    });
    expect(loaded.pages.every((p) => p.width === w * 2)).toBe(true);
  });
});

describe("instructor reveal", () => {
  it("splits ink into steps at pauses and keeps lasso groups together", () => {
    const steps = groupRevealSteps([
      { id: "b", createdAt: 1300 },
      { id: "a", createdAt: 1000 },
      { id: "c", createdAt: 5000 },
      { id: "g1", createdAt: 9000, groupId: "G" },
      { id: "g2", createdAt: 20000, groupId: "G" },
      { id: "d", createdAt: 20100 },
    ]);
    expect(steps).toEqual([["a", "b"], ["c"], ["g1", "g2"], ["d"]]);
  });
});
