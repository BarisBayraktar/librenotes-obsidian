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
    `created: ${escapeYamlString(new Date(meta.createdAt).toISOString())}`,
    `updated: ${escapeYamlString(new Date(meta.updatedAt).toISOString())}`,
    "tags:",
    ...Array.from(allTags)
      .sort()
      .map((t) => `  - ${escapeYamlString(t)}`),
    "---",
    "",
    `# ${meta.title}`,
    "",
    `> **LibreNotes Notebook** · ${meta.pageOrder.length} page${meta.pageOrder.length === 1 ? "" : "s"} · Mode: \`${meta.pageMode}\` · Open in LibreNotes to draw & annotate.`,
    "",
  ];

  // Bookmarks summary
  const bookmarked = pages.filter((p) => p.bookmark);
  if (bookmarked.length > 0) {
    lines.push("## Bookmarks", "");
    for (const p of bookmarked) {
      lines.push(`- Page ${p.pageNumber}: **${p.bookmark!.title}** (#page-${p.pageNumber})`);
    }
    lines.push("");
  }

  // Linked Obsidian Notes
  if (wikilinks.size > 0) {
    lines.push("## Linked Notes", "");
    for (const link of Array.from(wikilinks).sort()) {
      lines.push(`- ${link}`);
    }
    lines.push("");
  }

  // Synchronized Audio Recordings
  if (meta.audioRecordings.length > 0) {
    lines.push("## Synchronized Audio Recordings", "");
    for (const rec of meta.audioRecordings) {
      const secs = Math.round(rec.durationMs / 1000);
      lines.push(`- **${rec.title}** (${formatDuration(secs)}) — ![[${rec.filePath}]]`);
      if (rec.transcript && rec.transcript.length > 0) {
        const joined = rec.transcript.map((s) => s.text).join(" ");
        lines.push(`  > ${joined}`);
      }
    }
    lines.push("");
  }

  // Per-page searchable index (headings, text boxes, sticky notes, recognized handwriting, LaTeX)
  lines.push("## Pages", "");
  for (const page of pages) {
    const bookmarkLabel = page.bookmark ? ` — ${page.bookmark.title}` : "";
    lines.push(`### Page ${page.pageNumber}${bookmarkLabel} ^page-${page.pageNumber}`, "");

    const textEls = page.elements.filter((e): e is TextElement => e.type === "text");
    const stickyEls = page.elements.filter((e): e is StickyNoteElement => e.type === "sticky-note");
    const linkEls = page.elements.filter((e): e is WikilinkElement => e.type === "wikilink");
    const regions = index?.pages[page.id] ?? [];

    if (linkEls.length > 0) {
      lines.push(`Links: ${linkEls.map(formatWikilink).join(" · ")}`, "");
    }

    for (const t of textEls) {
      if (t.latex) {
        lines.push(`$$${t.latex}$$`, "");
      } else if (t.content.trim()) {
        lines.push(t.content.trim(), "");
      }
    }

    for (const s of stickyEls) {
      if (s.content.trim()) {
        const heading = s.title ? `**${s.title}**: ` : "";
        lines.push(`> [!note] Sticky Note`, `> ${heading}${s.content.trim().replace(/\n/g, "\n> ")}`, "");
      }
    }

    for (const r of regions) {
      if (r.kind === "math" && r.latex) {
        lines.push(`$$${r.latex}$$`, "");
      } else if (r.kind === "heading") {
        lines.push(`#### ${r.text}`, "");
      } else if (r.text.trim()) {
        lines.push(r.text.trim(), "");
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
  const tagRe = /(?:^|\s)#([a-zA-Z0-9_/-]+)/g;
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
