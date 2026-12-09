/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, Stroke } from "../types/ink";
import type { RecognizedRegion } from "../types/notebook";
import { BUILTIN_PROTOTYPES, type StrokePrototype } from "./InkPrototypes";
import { generateId } from "../utils/id";
import { computeBBox, dist, mergeBBoxes, resamplePolyline } from "../utils/math";

interface NormalizedCloud {
  points: Point2D[];
  aspectRatio: number;
  strokeCount: number;
  proto: StrokePrototype;
}

export interface RecognizedSymbol {
  label: string;
  latex?: string;
  category: StrokePrototype["category"];
  confidence: number;
  bbox: BoundingBox;
  strokeIds: string[];
}

export interface HandwritingProfileData {
  version: number;
  customPrototypes: StrokePrototype[];
}

const SAMPLE_POINTS = 32;

/**
 * 100% Offline Multi-Stroke Handwriting Recognizer ($P Point-Cloud + Geometric Features)
 * with personal user handwriting training!
 *
 * - Runs completely locally on Desktop & Mobile (zero network, zero external binaries).
 * - Segments strokes into lines, words, and multi-stroke glyph groups (`+`, `=`, `t`, `A`, `E`, `π`, etc.).
 * - Learns custom handwriting samples via `trainSymbol(label, strokes)` and serializes them
 *   cleanly to `<vault>/Notebooks/.librenotes-handwriting-profile.json`.
 */
export class HandwritingRecognizer {
  private clouds: NormalizedCloud[] = [];
  private userPrototypes: StrokePrototype[] = [];

  constructor(initialProfile?: HandwritingProfileData) {
    if (initialProfile?.customPrototypes) {
      this.userPrototypes = initialProfile.customPrototypes.map((p) => ({
        ...p,
        userTrained: true,
      }));
    }
    this.rebuildClouds();
  }

  /**
   * Trains the offline recognizer on the user's own handwriting for any letter, digit, or math symbol.
   */
  trainSymbol(
    label: string,
    strokes: readonly Stroke[],
    category: StrokePrototype["category"] = "letter",
    latex?: string,
  ): StrokePrototype {
    const rawStrokes = strokes.map((s) => s.points.map((pt) => ({ x: pt.x, y: pt.y })));
    const normalized = this.normalizeRawStrokesToBox100(rawStrokes);
    const proto: StrokePrototype = {
      label,
      latex,
      category,
      strokes: normalized,
      userTrained: true,
    };
    this.userPrototypes.push(proto);
    this.rebuildClouds();
    return proto;
  }

  exportProfile(): HandwritingProfileData {
    return {
      version: 1,
      customPrototypes: this.userPrototypes,
    };
  }

  getUserPrototypeCount(): number {
    return this.userPrototypes.length;
  }

  /**
   * Recognizes a single glyph (1 to 4 strokes belonging to one character/symbol).
   */
  recognizeGlyph(
    strokes: readonly Stroke[],
    options?: { mathBias?: boolean },
  ): RecognizedSymbol {
    const rawStrokes = strokes.map((s) => s.points.map((pt) => ({ x: pt.x, y: pt.y })));
    const bbox = mergeBBoxes(strokes.map((s) => s.bbox));
    const width = Math.max(1, bbox.maxX - bbox.minX);
    const height = Math.max(1, bbox.maxY - bbox.minY);
    const aspect = width / height;

    // Fast geometric disambiguators for unmistakable horizontal/vertical single strokes
    if (strokes.length === 1) {
      if (aspect > 3.4) {
        return {
          label: "-",
          latex: "-",
          category: "math",
          confidence: 0.96,
          bbox,
          strokeIds: strokes.map((s) => s.id),
        };
      }
      if (aspect < 0.24) {
        return {
          label: options?.mathBias ? "1" : "I",
          latex: options?.mathBias ? "1" : undefined,
          category: options?.mathBias ? "digit" : "letter",
          confidence: 0.9,
          bbox,
          strokeIds: strokes.map((s) => s.id),
        };
      }
    }

    const queryPts = this.buildPointCloud(rawStrokes);
    let bestScore = Infinity;
    let bestProto: StrokePrototype = BUILTIN_PROTOTYPES[0];

    for (const cloud of this.clouds) {
      // Soft penalty if stroke count differs significantly
      const strokeCountDiff = Math.abs(cloud.strokeCount - strokes.length);
      if (strokeCountDiff > 2) continue;

      const d1 = this.greedyCloudDistance(queryPts, cloud.points);
      const d2 = this.greedyCloudDistance(cloud.points, queryPts);
      let score = Math.min(d1, d2);

      // Gentle aspect-ratio consistency bonus/penalty
      const aspectRatioDiff = Math.abs(Math.log(Math.max(0.15, aspect) / Math.max(0.15, cloud.aspectRatio)));
      score += aspectRatioDiff * 0.14;
      score += strokeCountDiff * 0.16;

      // Prioritize user-trained handwriting prototypes slightly
      if (cloud.proto.userTrained) score *= 0.88;
      // Math bias boosts digits & math symbols when invoked from MathRecognizer
      if (options?.mathBias && (cloud.proto.category === "math" || cloud.proto.category === "digit")) {
        score *= 0.92;
      }

      if (score < bestScore) {
        bestScore = score;
        bestProto = cloud.proto;
      }
    }

    const confidence = Math.max(0.05, Math.min(0.99, Math.exp(-bestScore * 0.9)));
    return {
      label: bestProto.label,
      latex: bestProto.latex,
      category: bestProto.category,
      confidence,
      bbox,
      strokeIds: strokes.map((s) => s.id),
    };
  }

  /**
   * Segments an arbitrary set of strokes on a page into lines, words, and glyphs,
   * producing searchable `RecognizedRegion` entries for the offline search index.
   */
  recognizePageStrokes(pageId: string, strokes: readonly Stroke[]): RecognizedRegion[] {
    const inkStrokes = strokes.filter((s) => s.layer !== "under-ink" && s.points.length > 0);
    if (inkStrokes.length === 0) return [];

    // 1. Group strokes into horizontal writing lines
    const lines = this.clusterIntoLines(inkStrokes);
    const regions: RecognizedRegion[] = [];

    for (const line of lines) {
      // 2. Group overlapping/crossing strokes within the line into glyphs
      const glyphClusters = this.clusterLineIntoGlyphs(line);
      if (glyphClusters.length === 0) continue;

      const avgGlyphWidth =
        glyphClusters.reduce((acc, g) => acc + Math.max(8, g.bbox.maxX - g.bbox.minX), 0) /
        glyphClusters.length;

      let lineText = "";
      let confSum = 0;

      for (let i = 0; i < glyphClusters.length; i++) {
        const g = glyphClusters[i];
        if (i > 0) {
          const prev = glyphClusters[i - 1];
          const gap = g.bbox.minX - prev.bbox.maxX;
          if (gap > Math.max(12, avgGlyphWidth * 0.65)) {
            lineText += " ";
          }
        }
        const sym = this.recognizeGlyph(g.strokes);
        lineText += sym.label;
        confSum += sym.confidence;
      }

      const lineBBox = mergeBBoxes(line.map((s) => s.bbox));
      const trimmed = lineText.trim();
      if (!trimmed) continue;

      let kind: RecognizedRegion["kind"] = "text";
      if (/^\[\[.*\]\]$/.test(trimmed)) kind = "wikilink";
      else if (/^#[a-zA-Z0-9_-]+$/.test(trimmed)) kind = "tag";
      else if (lineBBox.maxY - lineBBox.minY > 42) kind = "heading";

      regions.push({
        id: generateId("rec"),
        pageId,
        strokeIds: line.map((s) => s.id),
        bbox: lineBBox,
        text: trimmed,
        kind,
        confidence: confSum / glyphClusters.length,
        updatedAt: Date.now(),
      });
    }

    return regions;
  }

  /**
   * Clusters a flat list of strokes into individual character/symbol groups (used by MathRecognizer too).
   */
  clusterIntoGlyphGroups(strokes: readonly Stroke[]): { strokes: Stroke[]; bbox: BoundingBox }[] {
    const sorted = strokes.slice().sort((a, b) => a.bbox.minX - b.bbox.minX);
    const groups: { strokes: Stroke[]; bbox: BoundingBox }[] = [];

    for (const s of sorted) {
      let merged = false;
      for (const g of groups) {
        const overlapX = Math.min(g.bbox.maxX, s.bbox.maxX) - Math.max(g.bbox.minX, s.bbox.minX);
        const overlapY = Math.min(g.bbox.maxY, s.bbox.maxY) - Math.max(g.bbox.minY, s.bbox.minY);
        const minW = Math.min(g.bbox.maxX - g.bbox.minX, s.bbox.maxX - s.bbox.minX);
        const minH = Math.min(g.bbox.maxY - g.bbox.minY, s.bbox.maxY - s.bbox.minY);

        // Merge strokes that directly intersect or strongly overlap horizontally & vertically
        // (e.g. `+`, `=`, `t`, `A`, `E`, `H`, `π`, `θ`).
        // Keep wide horizontal fraction bars separate from vertically non-overlapping numerator/denominator glyphs!
        const gW = Math.max(1, g.bbox.maxX - g.bbox.minX);
        const gH = Math.max(1, g.bbox.maxY - g.bbox.minY);
        const sW = Math.max(1, s.bbox.maxX - s.bbox.minX);
        const sH = Math.max(1, s.bbox.maxY - s.bbox.minY);
        const gIsWideBar = g.strokes.length === 1 && gW / gH > 3.2;
        const sIsWideBar = sW / sH > 3.2;
        const bothWideBars = gIsWideBar && sIsWideBar;

        const hRatio = overlapX / Math.max(8, minW);
        const vClose =
          (gIsWideBar || sIsWideBar) && !bothWideBars
            ? overlapY > 0
            : overlapY > -Math.max(10, minH * 0.45);
        if (hRatio > 0.32 && vClose) {
          g.strokes.push(s);
          g.bbox = mergeBBoxes([g.bbox, s.bbox]);
          merged = true;
          break;
        }
      }
      if (!merged) {
        groups.push({ strokes: [s], bbox: { ...s.bbox } });
      }
    }
    return groups.sort((a, b) => a.bbox.minX - b.bbox.minX);
  }

  private clusterIntoLines(strokes: readonly Stroke[]): Stroke[][] {
    const sorted = strokes
      .slice()
      .sort((a, b) => (a.bbox.minY + a.bbox.maxY) * 0.5 - (b.bbox.minY + b.bbox.maxY) * 0.5);
    const lines: { strokes: Stroke[]; minY: number; maxY: number }[] = [];

    for (const s of sorted) {
      const cy = (s.bbox.minY + s.bbox.maxY) * 0.5;
      let placed = false;
      for (const line of lines) {
        const lineH = Math.max(18, line.maxY - line.minY);
        if (cy >= line.minY - lineH * 0.35 && cy <= line.maxY + lineH * 0.35) {
          line.strokes.push(s);
          line.minY = Math.min(line.minY, s.bbox.minY);
          line.maxY = Math.max(line.maxY, s.bbox.maxY);
          placed = true;
          break;
        }
      }
      if (!placed) {
        lines.push({ strokes: [s], minY: s.bbox.minY, maxY: s.bbox.maxY });
      }
    }

    return lines.map((l) => l.strokes.sort((a, b) => a.bbox.minX - b.bbox.minX));
  }

  private clusterLineIntoGlyphs(line: readonly Stroke[]): { strokes: Stroke[]; bbox: BoundingBox }[] {
    return this.clusterIntoGlyphGroups(line);
  }

  private rebuildClouds(): void {
    const all = [...BUILTIN_PROTOTYPES, ...this.userPrototypes];
    this.clouds = all.map((proto) => {
      const flat = proto.strokes.flat();
      const box = computeBBox(flat);
      const w = Math.max(1, box.maxX - box.minX);
      const h = Math.max(1, box.maxY - box.minY);
      return {
        points: this.buildPointCloud(proto.strokes),
        aspectRatio: w / h,
        strokeCount: proto.strokes.length,
        proto,
      };
    });
  }

  private buildPointCloud(strokes: Point2D[][]): Point2D[] {
    const totalStrokes = Math.max(1, strokes.length);
    const perStroke = Math.max(4, Math.round(SAMPLE_POINTS / totalStrokes));
    const sampled: Point2D[] = [];
    for (const s of strokes) {
      sampled.push(...resamplePolyline(s, perStroke));
    }
    // Scale uniformly to unit box & translate centroid to origin
    const box = computeBBox(sampled);
    const scale = Math.max(1e-5, Math.max(box.maxX - box.minX, box.maxY - box.minY));
    let cx = 0;
    let cy = 0;
    const scaled = sampled.map((pt) => {
      const x = (pt.x - box.minX) / scale;
      const y = (pt.y - box.minY) / scale;
      cx += x;
      cy += y;
      return { x, y };
    });
    cx /= Math.max(1, scaled.length);
    cy /= Math.max(1, scaled.length);
    return scaled.map((pt) => ({ x: pt.x - cx, y: pt.y - cy }));
  }

  /**
   * Symmetric $P point-cloud distance (order-independent across multi-stroke characters).
   */
  private greedyCloudDistance(a: readonly Point2D[], b: readonly Point2D[]): number {
    const n = a.length;
    const m = b.length;
    if (n === 0 || m === 0) return 10;

    const matched = new Uint8Array(m);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      let minDist = Infinity;
      let minIdx = -1;
      for (let j = 0; j < m; j++) {
        if (matched[j]) continue;
        const d = dist(a[i], b[j]);
        if (d < minDist) {
          minDist = d;
          minIdx = j;
        }
      }
      if (minIdx !== -1) {
        matched[minIdx] = 1;
        sum += minDist;
      } else {
        // Fallback nearest point if sizes differ
        let nearest = Infinity;
        for (let j = 0; j < m; j++) {
          const d = dist(a[i], b[j]);
          if (d < nearest) nearest = d;
        }
        sum += nearest;
      }
    }
    return sum / n;
  }

  private normalizeRawStrokesToBox100(strokes: Point2D[][]): Point2D[][] {
    const all = strokes.flat();
    const box = computeBBox(all);
    const scale = Math.max(1, Math.max(box.maxX - box.minX, box.maxY - box.minY));
    return strokes.map((s) =>
      resamplePolyline(s, 12).map((pt) => ({
        x: Math.round(((pt.x - box.minX) / scale) * 80 + 10),
        y: Math.round(((pt.y - box.minY) / scale) * 80 + 10),
      })),
    );
  }
}
