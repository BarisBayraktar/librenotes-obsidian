/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox } from "../types/ink";
import type { PdfAnnotationElement } from "../types/elements";
import type { PageData } from "../types/notebook";
import { generateId } from "../utils/id";
import { mergeBBoxes } from "../utils/math";
import { sanitizeHexColor } from "../utils/sanitize";

/**
 * Serious PDF Annotation helpers: highlight, underline, strikeout, bookmarks, and links.
 */
export class PdfAnnotator {
  addAnnotation(
    page: PageData,
    kind: PdfAnnotationElement["annotationKind"],
    rects: readonly BoundingBox[],
    options?: { color?: string; opacity?: number; note?: string; linkTarget?: string },
  ): PdfAnnotationElement {
    const merged = mergeBBoxes(rects);
    const defaultColor =
      kind === "highlight"
        ? "#fde047"
        : kind === "underline"
          ? "#2563eb"
          : kind === "strikeout"
            ? "#dc2626"
            : "#7c3aed";

    const el: PdfAnnotationElement = {
      id: generateId("pdfa"),
      type: "pdf-annotation",
      annotationKind: kind,
      x: merged.minX,
      y: merged.minY,
      width: Math.max(1, merged.maxX - merged.minX),
      height: Math.max(1, merged.maxY - merged.minY),
      rotation: 0,
      zIndex: page.elements.length,
      color: sanitizeHexColor(options?.color ?? defaultColor, defaultColor),
      opacity: options?.opacity ?? (kind === "highlight" ? 0.35 : 0.9),
      rects: rects.map((r) => ({ ...r })),
      note: options?.note,
      linkTarget: options?.linkTarget,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    page.elements.push(el);
    return el;
  }

  toggleBookmark(page: PageData, title?: string, color = "#f59e0b"): boolean {
    if (page.bookmark && !title) {
      delete page.bookmark;
      return false;
    }
    page.bookmark = {
      id: page.bookmark?.id ?? generateId("bm"),
      title: title?.trim() || `Page ${page.pageNumber}`,
      color: sanitizeHexColor(color, "#f59e0b"),
      createdAt: page.bookmark?.createdAt ?? Date.now(),
    };
    return true;
  }
}
