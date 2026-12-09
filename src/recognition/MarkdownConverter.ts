/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Stroke } from "../types/ink";
import type { RecognizedRegion } from "../types/notebook";
import { HandwritingRecognizer } from "./HandwritingRecognizer";
import { MathRecognizer } from "./MathRecognizer";

export type ConversionTarget =
  | "markdown"
  | "latex"
  | "wikilink"
  | "heading"
  | "tag"
  | "plain-text";

export interface ConversionResult {
  target: ConversionTarget;
  output: string;
  confidence: number;
}

/**
 * Converts selected or full-page handwriting directly into Obsidian-native formats:
 * - Markdown (headings, bullet lists, checklists, paragraphs, math blocks)
 * - LaTeX equations (`$$...$$`)
 * - Obsidian `[[Wikilinks]]`
 * - Obsidian `#tags`
 * - Markdown `# Headings`
 */
export class MarkdownConverter {
  private readonly mathRecognizer: MathRecognizer;

  constructor(private readonly recognizer: HandwritingRecognizer) {
    this.mathRecognizer = new MathRecognizer(recognizer);
  }

  convertSelection(
    strokes: readonly Stroke[],
    target: ConversionTarget,
  ): ConversionResult {
    if (strokes.length === 0) {
      return { target, output: "", confidence: 0 };
    }

    if (target === "latex") {
      const math = this.mathRecognizer.recognizeEquation(strokes);
      return {
        target,
        output: math.latex ? `$$${math.latex}$$` : "",
        confidence: math.confidence,
      };
    }

    const regions = this.recognizer.recognizePageStrokes("selection", strokes);
    const rawText = regions.map((r) => r.text).join(" ").trim();
    const confidence =
      regions.reduce((acc, r) => acc + r.confidence, 0) / Math.max(1, regions.length);

    switch (target) {
      case "wikilink": {
        const cleaned = rawText.replace(/^\[+|\]+$/g, "").trim() || "Untitled Note";
        return { target, output: `[[${cleaned}]]`, confidence };
      }
      case "tag": {
        const slug = rawText
          .replace(/^#+/, "")
          .trim()
          .replace(/\s+/g, "-")
          .replace(/[^a-zA-Z0-9_/-]/g, "");
        return { target, output: `#${slug || "note"}`, confidence };
      }
      case "heading": {
        return { target, output: `## ${rawText || "Heading"}`, confidence };
      }
      case "plain-text": {
        return { target, output: rawText, confidence };
      }
      case "markdown":
      default: {
        return {
          target: "markdown",
          output: this.regionsToMarkdown(regions),
          confidence,
        };
      }
    }
  }

  regionsToMarkdown(regions: readonly RecognizedRegion[]): string {
    const lines: string[] = [];
    for (const r of regions) {
      const t = r.text.trim();
      if (!t) continue;
      if (r.kind === "math" && r.latex) {
        lines.push(`$$${r.latex}$$`);
      } else if (r.kind === "heading") {
        lines.push(`## ${t}`);
      } else if (r.kind === "wikilink") {
        lines.push(t.startsWith("[[") ? t : `[[${t}]]`);
      } else if (r.kind === "tag") {
        lines.push(t.startsWith("#") ? t : `#${t}`);
      } else if (/^[-*•]\s*/.test(t)) {
        lines.push(`- ${t.replace(/^[-*•]\s*/, "")}`);
      } else {
        lines.push(t);
      }
    }
    return lines.join("\n\n");
  }
}
