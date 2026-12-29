/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, Stroke, Transform2D } from "../types/ink";
import type { PageElement } from "../types/elements";
import type { PageData } from "../types/notebook";
import { generateId } from "../utils/id";
import {
  applyTransformToPoint,
  bboxContainsPoint,
  bboxIntersects,
  computeBBox,
  mergeBBoxes,
  pointInPolygon,
} from "../utils/math";
import { sanitizeHexColor } from "../utils/sanitize";

/** Copies of PDF text marks carry their line boxes along (boxes are in page coordinates). */
function shiftMarkRects(el: PageElement, dx: number, dy: number): void {
  if (el.type !== "pdf-annotation") return;
  el.rects = el.rects.map((r) => ({ minX: r.minX + dx, minY: r.minY + dy, maxX: r.maxX + dx, maxY: r.maxY + dy }));
}

export type LassoMode = "freeform" | "rectangle";

/** Selection transform handles (matches PageRenderer.renderSelectionBox layout). */
export type SelectionHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "rotate";

/** Padding between the selection bbox and the drawn marquee (world units). */
export const SELECTION_PAD = 6;
/** Distance of the rotation knob above the marquee (world units). */
export const SELECTION_ROTATE_OFFSET = 22;

export interface SelectionState {
  strokeIds: string[];
  elementIds: string[];
  bbox: BoundingBox | null;
}

export interface ClipboardPayload {
  strokes: Stroke[];
  elements: PageElement[];
  originBBox: BoundingBox;
  /** Where the copy came from, so pasting elsewhere can bring pictures along */
  sourceDir?: string;
  sourcePageId?: string;
}

/** One ink clipboard for every open notebook, so a copy can be pasted in another tab. */
let sharedClipboard: ClipboardPayload | null = null;

/**
 * Full-featured Lasso & Selection Transformation Tool:
 * - Freeform polygon OR rectangular marquee selection
 * - Automatic group expansion (selecting one item in a group selects the whole group)
 * - Move, Resize (with aspect ratio option), Rotate (with 15° snap option)
 * - Recolor & adjust stroke thickness
 * - Duplicate, Copy/Paste across pages or notebooks, Group/Ungroup, Delete
 */
export class LassoTool {
  private lassoPath: Point2D[] = [];
  private selectedStrokeIds = new Set<string>();
  private selectedElementIds = new Set<string>();
  public mode: LassoMode = "freeform";

  beginLasso(p: Point2D): void {
    this.lassoPath = [{ ...p }];
  }

  updateLasso(p: Point2D): void {
    if (this.lassoPath.length === 0) {
      this.lassoPath.push({ ...p });
      return;
    }
    const last = this.lassoPath[this.lassoPath.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= 3) {
      this.lassoPath.push({ ...p });
    }
  }

  getLassoPath(): Point2D[] {
    return this.lassoPath;
  }

  /**
   * Finalizes the lasso path and selects all strokes & elements whose points/centers fall inside.
   */
  completeLasso(page: PageData): SelectionState {
    this.selectedStrokeIds.clear();
    this.selectedElementIds.clear();

    if (this.lassoPath.length >= 2) {
      const polygon = this.buildSelectionPolygon();
      const polyBox = computeBBox(polygon);

      const hitGroupIds = new Set<string>();

      for (const stroke of page.strokes) {
        if (!bboxIntersects(stroke.bbox, polyBox)) continue;
        // Select if at least 40% of points lie inside the lasso polygon
        let insideCount = 0;
        for (const pt of stroke.points) {
          if (pointInPolygon(pt, polygon)) insideCount++;
        }
        if (insideCount > 0 && insideCount / stroke.points.length >= 0.4) {
          this.selectedStrokeIds.add(stroke.id);
          if (stroke.groupId) hitGroupIds.add(stroke.groupId);
        }
      }

      for (const el of page.elements) {
        if (el.locked) continue; // printed planner and slide text stays with the paper
        const elBox: BoundingBox = {
          minX: el.x,
          minY: el.y,
          maxX: el.x + el.width,
          maxY: el.y + el.height,
        };
        if (!bboxIntersects(elBox, polyBox)) continue;
        const center = { x: el.x + el.width * 0.5, y: el.y + el.height * 0.5 };
        if (pointInPolygon(center, polygon)) {
          this.selectedElementIds.add(el.id);
          if (el.groupId) hitGroupIds.add(el.groupId);
        }
      }

      // Expand selection to include complete groups
      if (hitGroupIds.size > 0) {
        for (const s of page.strokes) {
          if (s.groupId && hitGroupIds.has(s.groupId)) this.selectedStrokeIds.add(s.id);
        }
        for (const e of page.elements) {
          if (!e.locked && e.groupId && hitGroupIds.has(e.groupId)) this.selectedElementIds.add(e.id);
        }
      }
    }

    this.lassoPath = [];
    return this.getSelectionState(page);
  }

  selectByIds(strokeIds: readonly string[], elementIds: readonly string[], page: PageData): SelectionState {
    this.selectedStrokeIds = new Set(strokeIds);
    this.selectedElementIds = new Set(elementIds);
    return this.getSelectionState(page);
  }

  clearSelection(): void {
    this.selectedStrokeIds.clear();
    this.selectedElementIds.clear();
    this.lassoPath = [];
  }

  hasSelection(): boolean {
    return this.selectedStrokeIds.size > 0 || this.selectedElementIds.size > 0;
  }

  getSelectionState(page: PageData): SelectionState {
    const boxes: BoundingBox[] = [];
    const strokeIds: string[] = [];
    const elementIds: string[] = [];

    for (const s of page.strokes) {
      if (this.selectedStrokeIds.has(s.id)) {
        strokeIds.push(s.id);
        boxes.push(s.bbox);
      }
    }
    for (const e of page.elements) {
      if (this.selectedElementIds.has(e.id)) {
        elementIds.push(e.id);
        boxes.push({ minX: e.x, minY: e.y, maxX: e.x + e.width, maxY: e.y + e.height });
      }
    }

    return {
      strokeIds,
      elementIds,
      bbox: boxes.length > 0 ? mergeBBoxes(boxes) : null,
    };
  }

  hitTestSelection(page: PageData, p: Point2D, pad = 8): boolean {
    const sel = this.getSelectionState(page);
    if (!sel.bbox) return false;
    return bboxContainsPoint(
      {
        minX: sel.bbox.minX - pad,
        minY: sel.bbox.minY - pad,
        maxX: sel.bbox.maxX + pad,
        maxY: sel.bbox.maxY + pad,
      },
      p,
    );
  }

  /**
   * Returns which transform handle (if any) lies under `p`. `zoom` keeps the touch target
   * a comfortable size on screen regardless of zoom level.
   */
  hitTestHandle(page: PageData, p: Point2D, zoom = 1): SelectionHandle | null {
    const sel = this.getSelectionState(page);
    if (!sel.bbox) return null;
    const x = sel.bbox.minX - SELECTION_PAD;
    const y = sel.bbox.minY - SELECTION_PAD;
    const w = sel.bbox.maxX - sel.bbox.minX + SELECTION_PAD * 2;
    const h = sel.bbox.maxY - sel.bbox.minY + SELECTION_PAD * 2;
    const r = Math.max(7, 14 / Math.max(0.1, zoom));
    const candidates: [SelectionHandle, number, number][] = [
      ["rotate", x + w * 0.5, y - SELECTION_ROTATE_OFFSET],
      ["nw", x, y],
      ["ne", x + w, y],
      ["se", x + w, y + h],
      ["sw", x, y + h],
      ["n", x + w * 0.5, y],
      ["e", x + w, y + h * 0.5],
      ["s", x + w * 0.5, y + h],
      ["w", x, y + h * 0.5],
    ];
    let best: SelectionHandle | null = null;
    let bestD = r;
    for (const [id, hx, hy] of candidates) {
      const d = Math.hypot(p.x - hx, p.y - hy);
      if (d <= bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  /** Selected elements (for UI that reacts to e.g. a selected sticker). */
  getSelectedElements(page: PageData): PageElement[] {
    return page.elements.filter((e) => this.selectedElementIds.has(e.id));
  }

  /**
   * Applies an affine 2D transform (move / resize / rotate) to all selected strokes & elements.
   */
  applyTransform(page: PageData, transform: Transform2D): void {
    const scaleAvg = (Math.abs(transform.scaleX) + Math.abs(transform.scaleY)) * 0.5;

    for (const s of page.strokes) {
      if (!this.selectedStrokeIds.has(s.id)) continue;
      for (const pt of s.points) {
        const next = applyTransformToPoint(pt, transform);
        pt.x = next.x;
        pt.y = next.y;
      }
      if (Math.abs(scaleAvg - 1) > 1e-4) {
        s.style.width = Math.max(0.4, s.style.width * scaleAvg);
      }
      s.bbox = computeBBox(s.points, s.style.width * 1.5);
    }

    for (const el of page.elements) {
      if (!this.selectedElementIds.has(el.id)) continue;
      if (el.type === "pdf-annotation") continue; // marks printed text, which does not move
      const center = { x: el.x + el.width * 0.5, y: el.y + el.height * 0.5 };
      const nextCenter = applyTransformToPoint(center, transform);
      const vertices = el.type === "shape" ? el.vertices : undefined;
      // Shapes drawn from vertices may be flat (a horizontal line), and their vertices scale along
      const minSize = vertices ? 1 : 8;
      const oldWidth = el.width;
      const oldHeight = el.height;
      el.width = Math.max(minSize, el.width * Math.abs(transform.scaleX));
      el.height = Math.max(minSize, el.height * Math.abs(transform.scaleY));
      for (const v of vertices ?? []) {
        v.x *= el.width / oldWidth;
        v.y *= el.height / oldHeight;
      }
      el.x = nextCenter.x - el.width * 0.5;
      el.y = nextCenter.y - el.height * 0.5;
      el.rotation = (el.rotation ?? 0) + transform.rotation;
      el.updatedAt = Date.now();
    }
  }

  recolorSelection(page: PageData, newColor: string): void {
    const safe = sanitizeHexColor(newColor);
    for (const s of page.strokes) {
      if (this.selectedStrokeIds.has(s.id)) {
        s.style.color = safe;
        delete s.style.effect; // the picked color replaces a gradient ink
      }
    }
    for (const el of page.elements) {
      if (!this.selectedElementIds.has(el.id)) continue;
      if (el.type === "shape") {
        el.strokeColor = safe;
        delete el.effect; // the picked color replaces a gradient ink
      }
      else if (el.type === "text") {
        el.color = safe;
        if (Array.isArray(el.paragraphs)) {
          for (const para of el.paragraphs) for (const run of para.runs ?? []) delete run.color;
        }
      }
      else if (el.type === "connector") el.strokeColor = safe;
      else if (el.type === "wikilink" || el.type === "pdf-annotation") el.color = safe;
      el.updatedAt = Date.now();
    }
  }

  resizeStrokeWidth(page: PageData, factor: number): void {
    for (const s of page.strokes) {
      if (this.selectedStrokeIds.has(s.id)) {
        s.style.width = Math.max(0.5, Math.min(80, s.style.width * factor));
        s.bbox = computeBBox(s.points, s.style.width * 1.5);
      }
    }
  }

  groupSelection(page: PageData): string | null {
    if (!this.hasSelection()) return null;
    const groupId = generateId("grp");
    for (const s of page.strokes) {
      if (this.selectedStrokeIds.has(s.id)) s.groupId = groupId;
    }
    for (const e of page.elements) {
      if (this.selectedElementIds.has(e.id)) e.groupId = groupId;
    }
    return groupId;
  }

  ungroupSelection(page: PageData): void {
    for (const s of page.strokes) {
      if (this.selectedStrokeIds.has(s.id)) delete s.groupId;
    }
    for (const e of page.elements) {
      if (this.selectedElementIds.has(e.id)) delete e.groupId;
    }
  }

  duplicateSelection(page: PageData, offsetX = 20, offsetY = 20): SelectionState {
    const newStrokeIds: string[] = [];
    const newElementIds: string[] = [];

    for (const s of page.strokes.slice()) {
      if (!this.selectedStrokeIds.has(s.id)) continue;
      const clonedPts = s.points.map((pt) => ({ ...pt, x: pt.x + offsetX, y: pt.y + offsetY }));
      const copy: Stroke = {
        ...s,
        id: generateId("str"),
        points: clonedPts,
        style: { ...s.style },
        bbox: computeBBox(clonedPts, s.style.width * 1.5),
        createdAt: Date.now(),
      };
      delete copy.groupId;
      delete copy.by; // a copy is new work of this device
      page.strokes.push(copy);
      newStrokeIds.push(copy.id);
    }

    for (const el of page.elements.slice()) {
      if (!this.selectedElementIds.has(el.id)) continue;
      const copy: PageElement = {
        ...(JSON.parse(JSON.stringify(el)) as PageElement),
        id: generateId("el"),
        x: el.x + offsetX,
        y: el.y + offsetY,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      delete copy.groupId;
      delete copy.by;
      shiftMarkRects(copy, offsetX, offsetY);
      page.elements.push(copy);
      newElementIds.push(copy.id);
    }

    return this.selectByIds(newStrokeIds, newElementIds, page);
  }

  getClipboard(): ClipboardPayload | null {
    return sharedClipboard;
  }

  copySelection(page: PageData, sourceDir?: string): ClipboardPayload | null {
    const sel = this.getSelectionState(page);
    if (!sel.bbox) return null;
    const strokes = page.strokes
      .filter((s) => this.selectedStrokeIds.has(s.id))
      .map((s) => JSON.parse(JSON.stringify(s)) as Stroke);
    const elements = page.elements
      .filter((e) => this.selectedElementIds.has(e.id))
      .map((e) => JSON.parse(JSON.stringify(e)) as PageElement);
    sharedClipboard = { strokes, elements, originBBox: { ...sel.bbox }, sourceDir, sourcePageId: page.id };
    return sharedClipboard;
  }

  pasteClipboard(
    page: PageData,
    targetCenter?: Point2D,
    payload: ClipboardPayload | null = sharedClipboard,
  ): SelectionState | null {
    if (!payload) return null;
    const origCx = (payload.originBBox.minX + payload.originBBox.maxX) * 0.5;
    const origCy = (payload.originBBox.minY + payload.originBBox.maxY) * 0.5;
    const dx = targetCenter ? targetCenter.x - origCx : 24;
    const dy = targetCenter ? targetCenter.y - origCy : 24;

    const newStrokeIds: string[] = [];
    const newElementIds: string[] = [];
    // Pasted groups get their own ids, or selecting the copy would select the original too
    const groupIds = new Map<string, string>();
    const regroup = (item: { groupId?: string }) => {
      if (!item.groupId) return;
      const next = groupIds.get(item.groupId) ?? generateId("grp");
      groupIds.set(item.groupId, next);
      item.groupId = next;
    };

    for (const s of payload.strokes) {
      const cloned = JSON.parse(JSON.stringify(s)) as Stroke;
      cloned.id = generateId("str");
      delete cloned.by;
      regroup(cloned);
      for (const pt of cloned.points) {
        pt.x += dx;
        pt.y += dy;
      }
      cloned.bbox = computeBBox(cloned.points, cloned.style.width * 1.5);
      page.strokes.push(cloned);
      newStrokeIds.push(cloned.id);
    }

    for (const e of payload.elements) {
      const cloned = JSON.parse(JSON.stringify(e)) as PageElement;
      cloned.id = generateId("el");
      delete cloned.by;
      regroup(cloned);
      cloned.x += dx;
      cloned.y += dy;
      shiftMarkRects(cloned, dx, dy);
      page.elements.push(cloned);
      newElementIds.push(cloned.id);
    }

    return this.selectByIds(newStrokeIds, newElementIds, page);
  }

  deleteSelection(page: PageData): { removedStrokes: Stroke[]; removedElements: PageElement[] } {
    const removedStrokes: Stroke[] = [];
    const removedElements: PageElement[] = [];

    page.strokes = page.strokes.filter((s) => {
      if (this.selectedStrokeIds.has(s.id)) {
        removedStrokes.push(s);
        return false;
      }
      return true;
    });
    page.elements = page.elements.filter((e) => {
      if (this.selectedElementIds.has(e.id)) {
        removedElements.push(e);
        return false;
      }
      return true;
    });

    this.clearSelection();
    return { removedStrokes, removedElements };
  }

  getSelectedStrokes(page: PageData): Stroke[] {
    return page.strokes.filter((s) => this.selectedStrokeIds.has(s.id));
  }

  private buildSelectionPolygon(): Point2D[] {
    if (this.mode === "rectangle" && this.lassoPath.length >= 2) {
      const first = this.lassoPath[0];
      const last = this.lassoPath[this.lassoPath.length - 1];
      const minX = Math.min(first.x, last.x);
      const maxX = Math.max(first.x, last.x);
      const minY = Math.min(first.y, last.y);
      const maxY = Math.max(first.y, last.y);
      return [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
    }
    return this.lassoPath;
  }
}
