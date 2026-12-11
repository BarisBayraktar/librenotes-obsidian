import { describe, expect, it } from "vitest";
import { renderNotebookMarkdown } from "../src/notebook/MarkdownBridge";
import type { HandwritingIndex, NotebookMetadata, PageData } from "../src/types/notebook";

const meta: NotebookMetadata = {
  formatVersion: 1,
  id: "nb_test",
  title: "Physics",
  folder: "University",
  cover: { style: "composition-obsidian", accentColor: "#000000" },
  pageMode: "paginated",
  defaultPageSize: "a4",
  defaultOrientation: "portrait",
  defaultTemplate: { kind: "blank", paperTint: "white" },
  tags: ["physics"],
  isFavorite: false,
  pageOrder: ["pg_stable_abc"],
  pageFiles: { pg_stable_abc: "001.ink" },
  audioRecordings: [],
  createdAt: 1,
  updatedAt: 2,
  lastOpenedAt: 2,
};

const page: PageData = {
  formatVersion: 1,
  id: "pg_stable_abc",
  pageNumber: 12,
  width: 595.28,
  height: 841.89,
  orientation: "portrait",
  sizePreset: "a4",
  template: { kind: "blank", paperTint: "white" },
  rotation: 0,
  strokes: [],
  elements: [],
  bookmark: { id: "bm_1", title: "Lagrangian Mechanics", color: "#7c3aed", createdAt: 3 },
  createdAt: 1,
  updatedAt: 2,
};

const index: HandwritingIndex = {
  formatVersion: 1,
  notebookId: "nb_test",
  updatedAt: 3,
  pages: {
    pg_stable_abc: [{
      id: "rec_1",
      pageId: "pg_stable_abc",
      strokeIds: [],
      bbox: { minX: 10, minY: 10, maxX: 110, maxY: 30 },
      text: "Euler Lagrange equation",
      kind: "text",
      confidence: 0.95,
      updatedAt: 3,
    }],
  },
};

describe("Obsidian deep integration Markdown bridge", () => {
  it("uses a stable page UUID block anchor rather than the mutable page number", () => {
    const md = renderNotebookMarkdown(meta, [page], index);
    expect(md).toContain("### Page 12 — Lagrangian Mechanics ^ln-page-pg-stable-abc");
    expect(md).not.toContain("^page-12");
  });

  it("makes bookmarks native links to the stable page block", () => {
    const md = renderNotebookMarkdown(meta, [page], index);
    expect(md).toContain("[[#^ln-page-pg-stable-abc|Page 12: Lagrangian Mechanics]]");
  });

  it("puts recognized handwriting into Obsidian-indexable Markdown", () => {
    const md = renderNotebookMarkdown(meta, [page], index);
    expect(md).toContain("Euler Lagrange equation");
  });
});
