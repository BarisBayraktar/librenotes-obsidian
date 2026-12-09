/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox } from "../types/ink";
import type { HandwritingIndex, NotebookMetadata, PageData } from "../types/notebook";

export type SearchMatchSource =
  | "title"
  | "tag"
  | "handwriting"
  | "math"
  | "text-element"
  | "sticky-note"
  | "wikilink"
  | "bookmark"
  | "audio-transcript";

export interface SearchHit {
  notebookId: string;
  notebookTitle: string;
  notebookDir: string;
  pageId?: string;
  pageNumber?: number;
  source: SearchMatchSource;
  snippet: string;
  score: number;
  bbox?: BoundingBox;
  audioId?: string;
  audioTimeMs?: number;
}

interface IndexedDocument {
  notebookId: string;
  notebookTitle: string;
  notebookDir: string;
  pageId?: string;
  pageNumber?: number;
  source: SearchMatchSource;
  text: string;
  textLower: string;
  bbox?: BoundingBox;
  audioId?: string;
  audioTimeMs?: number;
}

/**
 * Vault-wide 100% offline search engine across LibreNotes notebooks:
 * indexes titles, tags, recognized handwriting, LaTeX equations, text boxes,
 * sticky notes, wikilinks, bookmarks, and audio transcripts with bounding-box jump targets.
 */
export class SearchEngine {
  private readonly docsByNotebook = new Map<string, IndexedDocument[]>();

  indexNotebook(
    dirPath: string,
    meta: NotebookMetadata,
    pages: readonly PageData[],
    handwritingIndex?: HandwritingIndex,
  ): void {
    const docs: IndexedDocument[] = [];

    const push = (doc: Omit<IndexedDocument, "textLower">) => {
      const trimmed = doc.text.trim();
      if (!trimmed) return;
      docs.push({ ...doc, text: trimmed, textLower: trimmed.toLowerCase() });
    };

    // Notebook title & tags
    push({
      notebookId: meta.id,
      notebookTitle: meta.title,
      notebookDir: dirPath,
      source: "title",
      text: `${meta.title} ${meta.folder}`,
    });
    for (const tag of meta.tags) {
      push({
        notebookId: meta.id,
        notebookTitle: meta.title,
        notebookDir: dirPath,
        source: "tag",
        text: `#${tag.replace(/^#/, "")}`,
      });
    }

    // Audio transcripts
    for (const rec of meta.audioRecordings) {
      if (!rec.transcript) continue;
      for (const seg of rec.transcript) {
        push({
          notebookId: meta.id,
          notebookTitle: meta.title,
          notebookDir: dirPath,
          pageId: rec.startPageId,
          source: "audio-transcript",
          text: seg.text,
          audioId: rec.id,
          audioTimeMs: seg.startMs,
        });
      }
    }

    // Pages: bookmarks, elements, recognized handwriting & math
    for (const page of pages) {
      if (page.bookmark) {
        push({
          notebookId: meta.id,
          notebookTitle: meta.title,
          notebookDir: dirPath,
          pageId: page.id,
          pageNumber: page.pageNumber,
          source: "bookmark",
          text: page.bookmark.title,
        });
      }

      for (const el of page.elements) {
        const bbox: BoundingBox = {
          minX: el.x,
          minY: el.y,
          maxX: el.x + el.width,
          maxY: el.y + el.height,
        };
        if (el.type === "text") {
          push({
            notebookId: meta.id,
            notebookTitle: meta.title,
            notebookDir: dirPath,
            pageId: page.id,
            pageNumber: page.pageNumber,
            source: el.latex ? "math" : "text-element",
            text: el.latex ? `${el.content} ${el.latex}` : el.content,
            bbox,
          });
        } else if (el.type === "sticky-note") {
          push({
            notebookId: meta.id,
            notebookTitle: meta.title,
            notebookDir: dirPath,
            pageId: page.id,
            pageNumber: page.pageNumber,
            source: "sticky-note",
            text: `${el.title ?? ""} ${el.content}`,
            bbox,
          });
        } else if (el.type === "wikilink") {
          push({
            notebookId: meta.id,
            notebookTitle: meta.title,
            notebookDir: dirPath,
            pageId: page.id,
            pageNumber: page.pageNumber,
            source: "wikilink",
            text: `${el.target} ${el.alias ?? ""}`,
            bbox,
          });
        }
      }

      const regions = handwritingIndex?.pages[page.id] ?? [];
      for (const region of regions) {
        push({
          notebookId: meta.id,
          notebookTitle: meta.title,
          notebookDir: dirPath,
          pageId: page.id,
          pageNumber: page.pageNumber,
          source: region.kind === "math" ? "math" : "handwriting",
          text: region.latex ? `${region.text} ${region.latex}` : region.text,
          bbox: region.bbox,
        });
      }
    }

    this.docsByNotebook.set(meta.id, docs);
  }

  removeNotebook(notebookId: string): void {
    this.docsByNotebook.delete(notebookId);
  }

  clear(): void {
    this.docsByNotebook.clear();
  }

  search(
    query: string,
    options?: { notebookId?: string; limit?: number },
  ): SearchHit[] {
    const terms = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0);
    if (terms.length === 0) return [];

    const hits: SearchHit[] = [];
    const limit = options?.limit ?? 50;

    const notebooks = options?.notebookId
      ? [this.docsByNotebook.get(options.notebookId) ?? []]
      : Array.from(this.docsByNotebook.values());

    for (const docs of notebooks) {
      for (const doc of docs) {
        let matchedCount = 0;
        let exactPhraseBoost = 0;

        for (const term of terms) {
          if (doc.textLower.includes(term)) matchedCount++;
        }
        if (matchedCount === 0) continue;

        if (doc.textLower.includes(terms.join(" "))) {
          exactPhraseBoost = 2.0;
        }
        const coverage = matchedCount / terms.length;
        const sourceWeight =
          doc.source === "title"
            ? 1.5
            : doc.source === "bookmark" || doc.source === "tag"
              ? 1.35
              : 1.0;

        const score = (coverage * 3 + exactPhraseBoost) * sourceWeight;
        hits.push({
          notebookId: doc.notebookId,
          notebookTitle: doc.notebookTitle,
          notebookDir: doc.notebookDir,
          pageId: doc.pageId,
          pageNumber: doc.pageNumber,
          source: doc.source,
          snippet: buildSnippet(doc.text, terms[0]),
          score,
          bbox: doc.bbox,
          audioId: doc.audioId,
          audioTimeMs: doc.audioTimeMs,
        });
      }
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit);
  }
}

function buildSnippet(text: string, firstTerm: string, maxLen = 110): string {
  if (text.length <= maxLen) return text;
  const idx = text.toLowerCase().indexOf(firstTerm);
  if (idx === -1) return `${text.slice(0, maxLen - 1)}…`;
  const start = Math.max(0, idx - 32);
  const end = Math.min(text.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}
