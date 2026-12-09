/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox } from "../types/ink";
import { bboxIntersects } from "../utils/math";

export interface SpatialItem {
  id: string;
  bbox: BoundingBox;
}

/**
 * Uniform spatial hash grid enabling O(1)-amortized viewport culling and hit-testing
 * across notebooks with 10,000+ vector strokes.
 */
export class SpatialIndex<T extends SpatialItem> {
  private readonly cells = new Map<string, Set<T>>();
  private readonly itemCells = new Map<string, string[]>();
  private readonly itemsById = new Map<string, T>();

  constructor(private readonly cellSize = 128) {}

  clear(): void {
    this.cells.clear();
    this.itemCells.clear();
    this.itemsById.clear();
  }

  get size(): number {
    return this.itemsById.size;
  }

  rebuild(items: readonly T[]): void {
    this.clear();
    for (const item of items) {
      this.insert(item);
    }
  }

  insert(item: T): void {
    if (this.itemsById.has(item.id)) {
      this.remove(item.id);
    }
    this.itemsById.set(item.id, item);
    const keys = this.keysForBox(item.bbox);
    this.itemCells.set(item.id, keys);
    for (const k of keys) {
      let bucket = this.cells.get(k);
      if (!bucket) {
        bucket = new Set<T>();
        this.cells.set(k, bucket);
      }
      bucket.add(item);
    }
  }

  remove(id: string): void {
    const item = this.itemsById.get(id);
    if (!item) return;
    const keys = this.itemCells.get(id);
    if (keys) {
      for (const k of keys) {
        const bucket = this.cells.get(k);
        if (bucket) {
          bucket.delete(item);
          if (bucket.size === 0) this.cells.delete(k);
        }
      }
    }
    this.itemCells.delete(id);
    this.itemsById.delete(id);
  }

  /**
   * Returns all items whose bounding box intersects `region`.
   */
  query(region: BoundingBox): T[] {
    const keys = this.keysForBox(region);
    const seen = new Set<T>();
    const out: T[] = [];
    for (const k of keys) {
      const bucket = this.cells.get(k);
      if (!bucket) continue;
      for (const item of bucket) {
        if (!seen.has(item)) {
          seen.add(item);
          if (bboxIntersects(item.bbox, region)) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }

  private keysForBox(box: BoundingBox): string[] {
    const minCx = Math.floor(box.minX / this.cellSize);
    const maxCx = Math.floor(box.maxX / this.cellSize);
    const minCy = Math.floor(box.minY / this.cellSize);
    const maxCy = Math.floor(box.maxY / this.cellSize);
    const keys: string[] = [];
    // Cap absurdly huge single-stroke cell fanout gracefully
    const spanX = Math.min(200, maxCx - minCx);
    const spanY = Math.min(200, maxCy - minCy);
    for (let cx = minCx; cx <= minCx + spanX; cx++) {
      for (let cy = minCy; cy <= minCy + spanY; cy++) {
        keys.push(`${cx},${cy}`);
      }
    }
    return keys;
  }
}
