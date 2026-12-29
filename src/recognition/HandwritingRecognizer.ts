/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, Stroke } from "../types/ink";
import type { RecognizedRegion } from "../types/notebook";
import { BUILTIN_PROTOTYPES, type StrokePrototype } from "./InkPrototypes";
import { generateId } from "../utils/id";
import { computeBBox, mergeBBoxes, resamplePolyline } from "../utils/math";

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
/** Remembered glyphs, about 100 bytes each; more than a very full page holds. */
const GLYPH_CACHE_LIMIT = 20_000;
/** Longest stretch of recognition between two chances for the UI to react. */
const SLICE_MS = 8;

type GlyphMatch = Pick<RecognizedSymbol, "label" | "latex" | "category" | "confidence">;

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
  /** Recognition results by glyph shape, least recently used first. */
  private readonly glyphCache = new Map<string, GlyphMatch>();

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
    const bbox = mergeBBoxes(strokes.map((s) => s.bbox));
    const width = Math.max(1, bbox.maxX - bbox.minX);
    const height = Math.max(1, bbox.maxY - bbox.minY);
    const key = this.glyphKey(strokes, width, height, Boolean(options?.mathBias));
    let match = this.glyphCache.get(key);
    if (match) {
      this.glyphCache.delete(key); // re-inserted below as the most recently used
    } else {
      match = this.matchGlyph(strokes, width / height, options);
      if (this.glyphCache.size >= GLYPH_CACHE_LIMIT) {
        this.glyphCache.delete(this.glyphCache.keys().next().value!);
      }
    }
    this.glyphCache.set(key, match);
    return { ...match, bbox, strokeIds: strokes.map((s) => s.id) };
  }

  /** Everything the match depends on: the points stroke by stroke, the box they fill and the bias. */
  private glyphKey(strokes: readonly Stroke[], width: number, height: number, mathBias: boolean): string {
    const bytes = new Float64Array(1);
    const words = new Uint32Array(bytes.buffer);
    let a = 0x811c9dc5;
    let b = 0x01000193;
    const add = (value: number) => {
      bytes[0] = value;
      a = Math.imul(a ^ words[0], 0x01000193);
      a = Math.imul(a ^ words[1], 0x01000193);
      b = Math.imul(b ^ words[1], 0x5bd1e995) ^ (b >>> 15);
      b = Math.imul(b ^ words[0], 0x5bd1e995) ^ (b >>> 13);
    };
    add(width);
    add(height);
    for (const s of strokes) {
      add(s.points.length);
      for (const pt of s.points) {
        add(pt.x);
        add(pt.y);
      }
    }
    return `${mathBias ? "m" : "t"}${strokes.length}:${a >>> 0}:${b >>> 0}`;
  }

  private matchGlyph(
    strokes: readonly Stroke[],
    aspect: number,
    options?: { mathBias?: boolean },
  ): GlyphMatch {
    const rawStrokes = strokes.map((s) => s.points.map((pt) => ({ x: pt.x, y: pt.y })));

    // Fast geometric disambiguators for unmistakable horizontal/vertical single strokes
    if (strokes.length === 1) {
      if (aspect > 3.4) {
        return {
          label: "-",
          latex: "-",
          category: "math",
          confidence: 0.96,
        };
      }
      if (aspect < 0.24) {
        return {
          label: options?.mathBias ? "1" : "I",
          latex: options?.mathBias ? "1" : undefined,
          category: options?.mathBias ? "digit" : "letter",
          confidence: 0.9,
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

      // Gentle aspect-ratio consistency penalty and stroke count penalty
      const aspectRatioDiff = Math.abs(Math.log(Math.max(0.15, aspect) / Math.max(0.15, cloud.aspectRatio)));
      const aspectPenalty = aspectRatioDiff * 0.14;
      const countPenalty = strokeCountDiff * 0.16;
      // Prioritize user-trained handwriting prototypes slightly
      const trained = cloud.proto.userTrained ? 0.88 : 1;
      // Math bias boosts digits & math symbols when invoked from MathRecognizer
      const math =
        options?.mathBias && (cloud.proto.category === "math" || cloud.proto.category === "digit") ? 0.92 : 1;

      // A distance above this cannot beat the best match, so it need not be computed to the end
      const limit = bestScore / (trained * math) - aspectPenalty - countPenalty + 1e-9;
      const d1 = this.greedyCloudDistance(queryPts, cloud.points, limit);
      const d2 = this.greedyCloudDistance(cloud.points, queryPts, Math.min(limit, d1));
      // The order of these operations decides ties between prototypes of the same shape (x and ×)
      const score = (Math.min(d1, d2) + aspectPenalty + countPenalty) * trained * math;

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
    };
  }

  /**
   * Segments an arbitrary set of strokes on a page into lines, words, and glyphs,
   * producing searchable `RecognizedRegion` entries for the offline search index.
   */
  recognizePageStrokes(pageId: string, strokes: readonly Stroke[]): RecognizedRegion[] {
    const steps = this.recognizeLines(pageId, strokes);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }

  /**
   * The same result without blocking the UI for long. Resolves to null as soon as `isStale` says the
   * page has changed or is no longer wanted; glyphs recognized until then stay cached.
   */
  async recognizePageStrokesAsync(
    pageId: string,
    strokes: readonly Stroke[],
    isStale: () => boolean = () => false,
  ): Promise<RecognizedRegion[] | null> {
    const steps = this.recognizeLines(pageId, strokes);
    let sliceStart = Date.now();
    for (;;) {
      if (isStale()) return null;
      const step = steps.next();
      if (step.done) return step.value;
      if (Date.now() - sliceStart >= SLICE_MS) {
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
        sliceStart = Date.now();
      }
    }
  }

  /** Recognizes line by line, pausing after every glyph. */
  private *recognizeLines(pageId: string, strokes: readonly Stroke[]): Generator<void, RecognizedRegion[]> {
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
        yield;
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
    this.glyphCache.clear(); // new samples change what a shape matches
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
   * Returns Infinity once the distance is certain to exceed `limit`.
   */
  private greedyCloudDistance(a: readonly Point2D[], b: readonly Point2D[], limit: number): number {
    const n = a.length;
    const m = b.length;
    if (n === 0 || m === 0) return 10;

    const matched = new Uint8Array(m);
    const maxSum = limit * n;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      // Squared distances find the same nearest point much faster than Math.hypot
      const { x, y } = a[i];
      let minSq = Infinity;
      let minIdx = -1;
      for (let j = 0; j < m; j++) {
        if (matched[j]) continue;
        const dx = b[j].x - x;
        const dy = b[j].y - y;
        const sq = dx * dx + dy * dy;
        if (sq < minSq) {
          minSq = sq;
          minIdx = j;
        }
      }
      if (minIdx !== -1) {
        matched[minIdx] = 1;
      } else {
        // Fallback nearest point if sizes differ
        for (let j = 0; j < m; j++) {
          const dx = b[j].x - x;
          const dy = b[j].y - y;
          minSq = Math.min(minSq, dx * dx + dy * dy);
        }
      }
      // Math.hypot once per point: it differs from sqrt in the last bit, which matters in a tie
      sum += minIdx !== -1 ? Math.hypot(b[minIdx].x - x, b[minIdx].y - y) : Math.sqrt(minSq);
      if (sum > maxSum) return Infinity;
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
