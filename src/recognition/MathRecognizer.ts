/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Stroke } from "../types/ink";
import { HandwritingRecognizer, type RecognizedSymbol } from "./HandwritingRecognizer";

export interface MathRecognitionResult {
  latex: string;
  plainText: string;
  symbols: RecognizedSymbol[];
  confidence: number;
}

/**
 * 100% Offline 2D Spatial STEM Math / Equation Recognizer -> LaTeX.
 *
 * Designed specifically for physics, astrophysics, and mathematics note-taking:
 * - Recognizes digits, variables, operators, Greek symbols (`\alpha`, `\theta`, `\lambda`, `\pi`, `\Delta`),
 *   integrals (`\int`), summations (`\sum`), infinity (`\infty`), and arrows (`\rightarrow`).
 * - Performs 2D spatial layout analysis to reconstruct:
 *   - Fractions (`\frac{num}{den}`) from horizontal fraction bars with symbols above & below
 *   - Superscripts / exponents (`x^{2}`, `E = mc^{2}`)
 *   - Subscripts (`M_{0}`, `v_{e}`)
 *   - Square roots (`\sqrt{...}`) enclosing symbols inside the radical canopy
 */
export class MathRecognizer {
  constructor(private readonly recognizer: HandwritingRecognizer) {}

  recognizeEquation(strokes: readonly Stroke[]): MathRecognitionResult {
    const inkStrokes = strokes.filter((s) => s.layer !== "under-ink" && s.points.length > 0);
    if (inkStrokes.length === 0) {
      return { latex: "", plainText: "", symbols: [], confidence: 0 };
    }

    const groups = this.recognizer.clusterIntoGlyphGroups(inkStrokes);
    const symbols = groups.map((g) => this.recognizer.recognizeGlyph(g.strokes, { mathBias: true }));
    const latex = this.parseExpression2D(symbols).trim();
    const confidence =
      symbols.reduce((acc, s) => acc + s.confidence, 0) / Math.max(1, symbols.length);

    return {
      latex,
      plainText: symbols.map((s) => s.label).join(""),
      symbols,
      confidence,
    };
  }

  /**
   * Recursive 2D spatial parser converting positioned symbols into structured LaTeX.
   */
  private parseExpression2D(symbols: RecognizedSymbol[]): string {
    if (symbols.length === 0) return "";
    const sorted = symbols.slice().sort((a, b) => a.bbox.minX - b.bbox.minX);

    // 1. Check for horizontal fraction bars (a wide '-' with symbols both above and below its X-span)
    for (let i = 0; i < sorted.length; i++) {
      const sym = sorted[i];
      const w = sym.bbox.maxX - sym.bbox.minX;
      const h = Math.max(1, sym.bbox.maxY - sym.bbox.minY);
      if (sym.label === "-" && w / h > 2.8) {
        const barY = (sym.bbox.minY + sym.bbox.maxY) * 0.5;
        const padX = Math.max(8, w * 0.15);
        const above = sorted.filter(
          (other) =>
            other !== sym &&
            other.bbox.maxY <= barY + 4 &&
            (other.bbox.minX + other.bbox.maxX) * 0.5 >= sym.bbox.minX - padX &&
            (other.bbox.minX + other.bbox.maxX) * 0.5 <= sym.bbox.maxX + padX,
        );
        const below = sorted.filter(
          (other) =>
            other !== sym &&
            other.bbox.minY >= barY - 4 &&
            (other.bbox.minX + other.bbox.maxX) * 0.5 >= sym.bbox.minX - padX &&
            (other.bbox.minX + other.bbox.maxX) * 0.5 <= sym.bbox.maxX + padX,
        );

        if (above.length > 0 && below.length > 0) {
          const consumed = new Set([sym, ...above, ...below]);
          const left = sorted.filter((s) => !consumed.has(s) && s.bbox.maxX <= sym.bbox.minX + padX);
          const right = sorted.filter((s) => !consumed.has(s) && s.bbox.minX >= sym.bbox.maxX - padX);
          const frac = `\\frac{${this.parseExpression2D(above)}}{${this.parseExpression2D(below)}}`;
          return [
            this.parseExpression2D(left),
            frac,
            this.parseExpression2D(right),
          ]
            .filter(Boolean)
            .join(" ");
        }
      }
    }

    // 2. Check for square roots enclosing inner symbols
    for (let i = 0; i < sorted.length; i++) {
      const sym = sorted[i];
      if (sym.label === "√") {
        const inside = sorted.filter(
          (other) =>
            other !== sym &&
            other.bbox.minX >= sym.bbox.minX + (sym.bbox.maxX - sym.bbox.minX) * 0.25 &&
            other.bbox.maxX <= sym.bbox.maxX + 10 &&
            other.bbox.minY >= sym.bbox.minY - 6 &&
            other.bbox.maxY <= sym.bbox.maxY + 12,
        );
        if (inside.length > 0) {
          const consumed = new Set([sym, ...inside]);
          const left = sorted.filter((s) => !consumed.has(s) && s.bbox.maxX <= sym.bbox.minX + 6);
          const right = sorted.filter((s) => !consumed.has(s) && s.bbox.minX > sym.bbox.maxX);
          const rad = `\\sqrt{${this.parseExpression2D(inside)}}`;
          return [
            this.parseExpression2D(left),
            rad,
            this.parseExpression2D(right),
          ]
            .filter(Boolean)
            .join(" ");
        }
      }
    }

    // 3. Linear baseline scan with superscript & subscript detection
    const out: string[] = [];
    let idx = 0;
    while (idx < sorted.length) {
      const curr = sorted[idx];
      const token = this.symbolToLatex(curr);
      const currH = Math.max(12, curr.bbox.maxY - curr.bbox.minY);
      const currMidY = (curr.bbox.minY + curr.bbox.maxY) * 0.5;

      // Look ahead for superscripts or subscripts attached to this base token
      const canHaveScript = !["+", "-", "=", "\\times", "\\rightarrow"].includes(token);
      if (canHaveScript && idx + 1 < sorted.length) {
        const supGroup: RecognizedSymbol[] = [];
        const subGroup: RecognizedSymbol[] = [];
        let look = idx + 1;

        while (look < sorted.length) {
          const next = sorted[look];
          const nextMidY = (next.bbox.minY + next.bbox.maxY) * 0.5;
          const nextH = Math.max(6, next.bbox.maxY - next.bbox.minY);
          const horizGap = next.bbox.minX - sorted[look - 1].bbox.maxX;
          const isSmallerOrShifted = nextH <= currH * 0.85 || Math.abs(nextMidY - currMidY) > currH * 0.34;

          if (horizGap > currH * 1.4) break;

          // Superscript: center significantly above base midline
          if (isSmallerOrShifted && nextMidY < currMidY - currH * 0.28 && next.bbox.maxY <= curr.bbox.maxY - currH * 0.2) {
            supGroup.push(next);
            look++;
            continue;
          }
          // Subscript: center significantly below base midline
          if (isSmallerOrShifted && nextMidY > currMidY + currH * 0.28 && next.bbox.minY >= curr.bbox.minY + currH * 0.2) {
            subGroup.push(next);
            look++;
            continue;
          }
          break;
        }

        if (supGroup.length > 0 || subGroup.length > 0) {
          let combined = token;
          if (subGroup.length > 0) {
            combined += `_{${this.parseExpression2D(subGroup)}}`;
          }
          if (supGroup.length > 0) {
            combined += `^{${this.parseExpression2D(supGroup)}}`;
          }
          out.push(combined);
          idx = look;
          continue;
        }
      }

      out.push(token);
      idx++;
    }

    return out
      .join(" ")
      .replace(/\s+\^/g, "^")
      .replace(/\s+_/g, "_")
      .replace(/\(\s+/g, "(")
      .replace(/\s+\)/g, ")")
      .trim();
  }

  private symbolToLatex(sym: RecognizedSymbol): string {
    if (sym.latex) return sym.latex;
    return sym.label;
  }
}
