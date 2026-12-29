/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PageElement } from "../types/elements";
import type { BoundingBox } from "../types/ink";

/** Numbers go into exported files as they are, so anything else in a damaged page file becomes 0. */
export function num(value: unknown, fallback = 0): number {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

function safeBoxes(value: unknown): BoundingBox[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
    .map((r) => ({ minX: num(r.minX), minY: num(r.minY), maxX: num(r.maxX), maxY: num(r.maxY) }));
}

/** A copy whose numeric fields are certain to be numbers. */
export function withSafeNumbers(el: PageElement): PageElement {
  const safe = {
    ...el,
    x: num(el.x),
    y: num(el.y),
    width: num(el.width),
    height: num(el.height),
    rotation: num(el.rotation),
    zIndex: num(el.zIndex),
  };
  if (safe.type === "shape") {
    safe.strokeWidth = num(safe.strokeWidth, 1);
    safe.opacity = num(safe.opacity, 1);
    safe.vertices = Array.isArray(safe.vertices)
      ? safe.vertices.map((v) => ({ x: num(v?.x), y: num(v?.y) }))
      : undefined;
  } else if (safe.type === "pdf-annotation") {
    safe.opacity = num(safe.opacity, 1);
    safe.rects = safeBoxes(safe.rects);
  } else if (safe.type === "text") {
    safe.fontSize = num(safe.fontSize, 16);
  } else if (safe.type === "image") {
    safe.opacity = num(safe.opacity, 1);
  } else if (safe.type === "connector") {
    safe.strokeWidth = num(safe.strokeWidth, 1);
    const point = (p: unknown) => ({ x: num((p as { x?: unknown })?.x), y: num((p as { y?: unknown })?.y) });
    safe.startPoint = point(safe.startPoint);
    safe.endPoint = point(safe.endPoint);
    if (safe.controlPoint) safe.controlPoint = point(safe.controlPoint);
  }
  return safe;
}
