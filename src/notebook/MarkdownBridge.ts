/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type {
  HandwritingIndex,
  NotebookMetadata,
  PageData,
} from "../types/notebook";
import type {
  StickyNoteElement,
  TextElement,
  WikilinkElement,
} from "../types/elements";
import { escapeYamlString } from "../utils/sanitize";
import { neutralizeMarkup, paragraphsToMarkdown, safeDisplayMath } from "../canvas/MarkdownRich";
import { getParagraphs } from "../canvas/RichText";
import {
  collectRegionText,
  formatClock,
  markersOfKind,
  MARKER_KINDS,
} from "../lecture/LectureModel";

/**
 * Stable Obsidian block ID for a LibreNotes page, derived from its immutable page ID so links
 * survive reordering. Obsidian block IDs may only contain letters, digits and dashes, so any
 * other character (e.g. the underscores produced by generateId) is mapped to a dash.
 */
export function pageBlockId(pageId: string): string {
  return `ln-page-${pageId.replace(/[^A-Za-z0-9-]/g, "-")}`;
}

/**
 * Generates the Obsidian-native `<Notebook>.note.md` companion file.
 *
 * This is the core of LibreNotes' Obsidian integration:
 * - Obsidian's native Graph View, Backlinks, Outgoing Links, Tags, and Vault Search
 *   automatically index every notebook's wikilinks, tags, headings, LaTeX math,
 *   text boxes, sticky notes, bookmarks, and recognized handwriting!
 * - Even if LibreNotes is uninstalled tomorrow, the user still has a clean,
 *   human-readable Markdown summary + open JSON `.ink` files in their vault.
 */
export function renderNotebookMarkdown(
  meta: NotebookMetadata,
  pages: readonly PageData[],
  index?: HandwritingIndex,
): string {
  const allTags = new Set<string>(["librenotes", ...meta.tags.map(normalizeTag)]);
  const wikilinks = new Set<string>();

  for (const page of pages) {
    for (const el of page.elements) {
      if (el.type === "wikilink") {
        wikilinks.add(formatWikilink(el));
      } else if (el.type === "text" || el.type === "sticky-note") {
        extractInlineTagsAndLinks(el.content, allTags, wikilinks);
      }
    }
    const regions = index?.pages[page.id] ?? [];
    for (const region of regions) {
      if (region.kind === "tag") {
        allTags.add(normalizeTag(region.text));
      } else if (region.kind === "wikilink") {
        wikilinks.add(region.text);
      } else {
        extractInlineTagsAndLinks(region.text, allTags, wikilinks);
      }
    }
  }

  const lines: string[] = [
    "---",
    "librenotes: true",
    `librenotes-version: ${meta.formatVersion}`,
    `librenotes-id: ${escapeYamlString(meta.id)}`,
    `title: ${escapeYamlString(meta.title)}`,
    `folder: ${escapeYamlString(meta.folder)}`,
    `page-mode: ${escapeYamlString(meta.pageMode)}`,
    `pages: ${meta.pageOrder.length}`,
    `favorite: ${meta.isFavorite ? "true" : "false"}`,
    `cover: ${escapeYamlString(meta.cover.style)}`,
    ...lectureFrontmatter(meta),
    `created: ${escapeYamlString(new Date(meta.createdAt).toISOString())}`,
    `updated: ${escapeYamlString(new Date(meta.updatedAt).toISOString())}`,
    "tags:",
    ...Array.from(allTags)
      .sort()
      .map((t) => `  - ${escapeYamlString(t)}`),
    "---",
    "",
    `# ${inlineText(meta.title)}`,
    "",
    `> **LibreNotes Notebook** · ${meta.pageOrder.length} page${meta.pageOrder.length === 1 ? "" : "s"} · Mode: \`${meta.pageMode}\` · Open in LibreNotes to draw & annotate.`,
    "",
  ];

  if (meta.lecture) lines.push(...renderLectureSections(meta, pages, index));

  // Bookmarks summary
  const bookmarked = pages.filter((p) => p.bookmark);
  if (bookmarked.length > 0) {
    lines.push("## Bookmarks", "");
    for (const p of bookmarked) {
      lines.push(`- [[#^${pageBlockId(p.id)}|Page ${p.pageNumber}: ${inlineText(p.bookmark!.title.replace(/[[\]|]/g, " "))}]]`);
    }
    lines.push("");
  }

  // Linked Obsidian Notes
  if (wikilinks.size > 0) {
    lines.push("## Linked Notes", "");
    for (const link of Array.from(wikilinks).sort()) {
      lines.push(`- ${inlineText(link)}`);
    }
    lines.push("");
  }

  // Synchronized Audio Recordings
  if (meta.audioRecordings.length > 0) {
    lines.push("## Synchronized Audio Recordings", "");
    for (const rec of meta.audioRecordings) {
      const secs = Math.round(rec.durationMs / 1000);
      lines.push(`- **${inlineText(rec.title)}** (${formatDuration(secs)}) — ![[${inlineText(rec.filePath)}]]`);
      if (rec.transcript && rec.transcript.length > 0) {
        const joined = rec.transcript.map((s) => s.text).join(" ");
        lines.push(`  > ${inlineText(joined)}`);
      }
    }
    lines.push("");
  }

  // Per-page searchable index (headings, text boxes, sticky notes, recognized handwriting, LaTeX)
  lines.push("## Pages", "");
  for (const page of pages) {
    const bookmarkLabel = page.bookmark ? ` — ${inlineText(page.bookmark.title)}` : "";
    const titleLabel = page.title?.trim() ? ` — ${inlineText(page.title.trim())}` : "";
    lines.push(`### Page ${page.pageNumber}${titleLabel}${bookmarkLabel} ^${pageBlockId(page.id)}`, "");

    const textEls = page.elements.filter((e): e is TextElement => e.type === "text");
    const stickyEls = page.elements.filter((e): e is StickyNoteElement => e.type === "sticky-note");
    const linkEls = page.elements.filter((e): e is WikilinkElement => e.type === "wikilink");
    const regions = index?.pages[page.id] ?? [];

    if (linkEls.length > 0) {
      lines.push(`Links: ${linkEls.map((l) => inlineText(formatWikilink(l))).join(" · ")}`, "");
    }

    for (const t of textEls) {
      if (t.latex) {
        lines.push(safeDisplayMath(t.latex), "");
      } else if (t.paragraphs && t.paragraphs.length > 0) {
        // Rich boxes come back out as real Markdown (headings, **bold**, lists, tasks, quotes…)
        // Headings sit under the "### Page N" heading, so they start at ####
        const md = paragraphsToMarkdown(getParagraphs(t), 3).trim();
        if (md) lines.push(md, "");
      } else if (t.content.trim()) {
        lines.push(neutralizeMarkup(t.content.trim()), "");
      }
    }

    for (const s of stickyEls) {
      if (s.content.trim()) {
        const heading = s.title ? `**${inlineText(s.title)}**: ` : "";
        lines.push(`> [!note] Sticky Note`, `> ${heading}${neutralizeMarkup(s.content.trim()).replace(/\n/g, "\n> ")}`, "");
      }
    }

    for (const r of regions) {
      if (r.kind === "math" && r.latex) {
        lines.push(safeDisplayMath(r.latex), "");
      } else if (r.kind === "heading") {
        lines.push(`#### ${inlineText(r.text)}`, "");
      } else if (r.text.trim()) {
        lines.push(neutralizeMarkup(r.text.trim()), "");
      }
    }

    if (
      textEls.length === 0 &&
      stickyEls.length === 0 &&
      linkEls.length === 0 &&
      regions.length === 0
    ) {
      lines.push(
        `_Handwritten page (${page.strokes.length} stroke${page.strokes.length === 1 ? "" : "s"}, ${page.elements.length} element${page.elements.length === 1 ? "" : "s"})._`,
        "",
      );
    }
  }

  return lines.join("\n");
}

/** One line of untrusted text for a heading, list item or link. */
function inlineText(text: string): string {
  return neutralizeMarkup(text.replace(/\s*[\r\n]+\s*/g, " "));
}

function normalizeTag(raw: string): string {
  return raw.replace(/^#+/, "").trim().replace(/\s+/g, "-");
}

function formatWikilink(el: WikilinkElement): string {
  const target = el.targetPage ? `${el.target}#page-${el.targetPage}` : el.target;
  return el.alias && el.alias !== el.target ? `[[${target}|${el.alias}]]` : `[[${target}]]`;
}

function extractInlineTagsAndLinks(
  text: string,
  tagsOut: Set<string>,
  linksOut: Set<string>,
): void {
  const linkRe = /\[\[([^\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(text)) !== null) {
    linksOut.add(`[[${m[1]}]]`);
  }
  const tagRe = /(?:^|\s)#([\p{L}\p{M}\p{N}_/-]+)/gu;
  while ((m = tagRe.exec(text)) !== null) {
    tagsOut.add(normalizeTag(m[1]));
  }
}

function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Checks whether a Markdown file's frontmatter marks it as a LibreNotes notebook entry file.
 */
export function isLibreNotesMarkdown(content: string): { isNotebook: boolean; notebookId?: string } {
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) return { isNotebook: false };
  const fm = fmMatch[1];
  const isNb = /^librenotes:\s*true\s*$/m.test(fm);
  if (!isNb) return { isNotebook: false };
  const idMatch = fm.match(/^librenotes-id:\s*"?([^"\r\n]+)"?\s*$/m);
  return { isNotebook: true, notebookId: idMatch?.[1] };
}

function lectureFrontmatter(meta: NotebookMetadata): string[] {
  const l = meta.lecture;
  if (!l) return [];
  return [
    "type: lecture",
    `course: ${escapeYamlString(l.course)}`,
    ...(l.number ? [`lecture: ${l.number}`] : []),
    `date: ${escapeYamlString(l.date)}`,
    `topic: ${escapeYamlString(l.topic)}`,
    `lecture-mode: ${escapeYamlString(l.mode)}`,
    ...MARKER_KINDS.filter((k) => k.kind !== "understand").map(
      (k) => `${k.kind}-markers: ${markersOfKind(l, k.kind).length}`,
    ),
  ];
}

/**
 * Lecture sections: what you wrote in the template's Key ideas / Questions / Summary boxes
 * (recognised handwriting) plus every quick marker with its time, so Obsidian search can answer
 * "everything marked Exam in PHY 310" (`course: "PHY 310"` + `## Exam`).
 */
function renderLectureSections(
  meta: NotebookMetadata,
  pages: readonly PageData[],
  index?: HandwritingIndex,
): string[] {
  const l = meta.lecture!;
  const out: string[] = [];
  const boxes = collectRegionText(pages, index?.pages);
  const pageNo = new Map(pages.map((p) => [p.id, p.pageNumber]));
  const audioTitle = new Map(meta.audioRecordings.map((r) => [r.id, r.title]));

  const markerLine = (m: (typeof l.markers)[number]): string => {
    const where: string[] = [];
    if (m.timeMs !== undefined) where.push(`${formatClock(m.timeMs)}${m.audioId && audioTitle.get(m.audioId) ? ` in ${audioTitle.get(m.audioId)}` : ""}`);
    const n = pageNo.get(m.pageId);
    if (n) where.push(`[[#^${pageBlockId(m.pageId)}|page ${n}]]`);
    const text = m.note?.trim() || "(no note yet)";
    const tick = m.kind === "question" || m.kind === "review" ? (m.done ? "[x] " : "[ ] ") : "";
    return `- ${tick}${text}${where.length ? ` — ${where.join(", ")}` : ""}`;
  };

  const section = (heading: string, handwritten: string[], kinds: (typeof MARKER_KINDS)[number]["kind"][]): void => {
    const marked = kinds.flatMap((k) => markersOfKind(l, k));
    if (handwritten.length === 0 && marked.length === 0) return;
    out.push(`## ${heading}`, "");
    for (const t of handwritten) out.push(`- ${inlineText(t)}`);
    for (const m of marked) out.push(inlineText(markerLine(m)));
    out.push("");
  };

  section("Key ideas", boxes.keyIdeas, ["important"]);
  section("Questions", boxes.questions, ["question"]);
  section("Exam", [], ["exam"]);
  section("To review", [], ["review"]);
  section("Examples", [], ["example"]);
  section("Understood", [], ["understand"]);
  if (boxes.summary.length > 0) {
    out.push("## Summary", "", neutralizeMarkup(boxes.summary.join(" ").replace(/\s+/g, " ")), "");
  }
  return out;
}
