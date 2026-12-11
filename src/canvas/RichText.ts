/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type {
  RichParagraphStyle,
  RichTextParagraph,
  RichTextRun,
  TextElement,
} from "../types/elements";

/** Highlighter palette offered in the text editor (OneNote-like). */
export const TEXT_HIGHLIGHT_COLORS: readonly { label: string; color: string }[] = [
  { label: "Yellow", color: "#fde047" },
  { label: "Green", color: "#86efac" },
  { label: "Cyan", color: "#67e8f9" },
  { label: "Pink", color: "#f9a8d4" },
  { label: "Orange", color: "#fdba74" },
  { label: "Lavender", color: "#c4b5fd" },
  { label: "Gray", color: "#d1d5db" },
];

export const TEXT_COLORS: readonly string[] = [
  "#111827",
  "#475569",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#0d9488",
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#db2777",
  "#ffffff",
];

export const TEXT_FONTS: readonly { label: string; css: string }[] = [
  { label: "Sans", css: "sans-serif" },
  { label: "Serif", css: "Georgia, 'Times New Roman', serif" },
  { label: "Mono", css: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
  { label: "Rounded", css: "'Nunito', 'Varela Round', 'Segoe UI', sans-serif" },
  { label: "Handwriting", css: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive" },
];

export const PARAGRAPH_STYLES: readonly { id: RichParagraphStyle; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "title", label: "Title" },
  { id: "h1", label: "Heading 1" },
  { id: "h2", label: "Heading 2" },
  { id: "h3", label: "Heading 3" },
  { id: "quote", label: "Quote" },
  { id: "code", label: "Code" },
];

const HEX_RE = /^#[0-9a-fA-F]{3,8}$/;

export function paragraphScale(style: RichParagraphStyle | undefined): number {
  switch (style) {
    case "title":
      return 1.9;
    case "h1":
      return 1.55;
    case "h2":
      return 1.3;
    case "h3":
      return 1.12;
    case "code":
      return 0.92;
    default:
      return 1;
  }
}

export function paragraphIsBold(style: RichParagraphStyle | undefined): boolean {
  return style === "title" || style === "h1" || style === "h2" || style === "h3";
}

/** Validates paragraphs loaded from disk; returns null when absent/invalid. */
export function normalizeParagraphs(raw: unknown): RichTextParagraph[] | null {
  if (!Array.isArray(raw)) return null;
  const out: RichTextParagraph[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") continue;
    const rec = p as Record<string, unknown>;
    const runs: RichTextRun[] = [];
    if (Array.isArray(rec.runs)) {
      for (const r of rec.runs) {
        if (!r || typeof r !== "object") continue;
        const rr = r as Record<string, unknown>;
        if (typeof rr.text !== "string") continue;
        const run: RichTextRun = { text: rr.text };
        if (rr.bold === true) run.bold = true;
        if (rr.italic === true) run.italic = true;
        if (rr.underline === true) run.underline = true;
        if (rr.strike === true) run.strike = true;
        if (typeof rr.color === "string" && HEX_RE.test(rr.color)) run.color = rr.color;
        if (typeof rr.highlight === "string" && HEX_RE.test(rr.highlight)) run.highlight = rr.highlight;
        runs.push(run);
      }
    }
    const para: RichTextParagraph = { runs };
    if (typeof rec.style === "string" && PARAGRAPH_STYLES.some((s) => s.id === rec.style)) {
      para.style = rec.style as RichParagraphStyle;
    }
    if (rec.list === "bullet" || rec.list === "number" || rec.list === "check") para.list = rec.list;
    if (rec.checked === true) para.checked = true;
    if (typeof rec.indent === "number" && Number.isFinite(rec.indent)) {
      para.indent = Math.max(0, Math.min(6, Math.round(rec.indent)));
    }
    if (rec.align === "left" || rec.align === "center" || rec.align === "right") para.align = rec.align;
    out.push(para);
  }
  return out.length > 0 ? out : null;
}

/** Returns the element's rich paragraphs, converting legacy plain content on the fly. */
export function getParagraphs(el: TextElement): RichTextParagraph[] {
  const norm = normalizeParagraphs(el.paragraphs);
  if (norm) return norm;
  return (el.content ?? "").split("\n").map((line) => ({ runs: line ? [{ text: line }] : [] }));
}

/** Plain-text mirror (keeps list markers so search/export stay meaningful). */
export function paragraphsToPlainText(paragraphs: readonly RichTextParagraph[]): string {
  let n = 0;
  return paragraphs
    .map((p) => {
      const text = p.runs.map((r) => r.text).join("");
      const pad = "  ".repeat(p.indent ?? 0);
      if (p.list === "number") {
        n++;
        return `${pad}${n}. ${text}`;
      }
      n = 0;
      if (p.list === "bullet") return `${pad}• ${text}`;
      if (p.list === "check") return `${pad}${p.checked ? "☑" : "☐"} ${text}`;
      return pad + text;
    })
    .join("\n");
}

interface LayoutPiece {
  text: string;
  run: RichTextRun;
  font: string;
  x: number;
  width: number;
}

interface LayoutLine {
  pieces: LayoutPiece[];
  y: number;
  height: number;
  fontSize: number;
  /** Paragraph-level decorations drawn once on the first line of a paragraph. */
  marker?: { kind: "bullet" | "number" | "check"; label: string; checked?: boolean; x: number };
  para: RichTextParagraph;
  isFirst: boolean;
  isLast: boolean;
  lineWidth: number;
  areaLeft: number;
  areaWidth: number;
}

export interface RichTextLayout {
  lines: LayoutLine[];
  contentHeight: number;
}

const PAD_X = 8;
const PAD_Y = 6;

function runFont(el: TextElement, para: RichTextParagraph, run: RichTextRun, size: number): string {
  const bold = run.bold || el.bold || paragraphIsBold(para.style);
  const italic = run.italic || el.italic || para.style === "quote";
  const family =
    para.style === "code" ? "ui-monospace, Menlo, Consolas, monospace" : el.fontFamily || "sans-serif";
  return `${italic ? "italic " : ""}${bold ? "700 " : ""}${size}px ${family}`;
}

/** Word-wraps rich paragraphs to the element width. */
export function layoutRichText(ctx: CanvasRenderingContext2D, el: TextElement): RichTextLayout {
  const paragraphs = getParagraphs(el);
  const spacing = el.lineSpacing && el.lineSpacing > 0.8 ? el.lineSpacing : 1.38;
  const lines: LayoutLine[] = [];
  let y = el.y + PAD_Y;
  let numberCounter = 0;

  for (const para of paragraphs) {
    const size = Math.max(6, el.fontSize * paragraphScale(para.style));
    const lineH = size * spacing;
    const indentPx = (para.indent ?? 0) * size * 1.4;
    const markerW = para.list ? size * 1.35 : 0;
    const quoteW = para.style === "quote" ? 12 : 0;
    const areaLeft = el.x + PAD_X + indentPx + quoteW;
    const textLeft = areaLeft + markerW;
    const maxW = Math.max(20, el.x + el.width - PAD_X - textLeft);

    if (para.list === "number") numberCounter++;
    else numberCounter = 0;

    // Tokenize every run into words + spaces, keeping style.
    const tokens: { text: string; run: RichTextRun; font: string }[] = [];
    for (const run of para.runs) {
      const font = runFont(el, para, run, size);
      for (const t of run.text.split(/(\s+)/)) if (t) tokens.push({ text: t, run, font });
    }

    let cur: LayoutPiece[] = [];
    let curW = 0;
    const paraLines: LayoutLine[] = [];
    const flush = () => {
      // Trim trailing whitespace width
      while (cur.length && /^\s+$/.test(cur[cur.length - 1].text)) {
        curW -= cur[cur.length - 1].width;
        cur.pop();
      }
      paraLines.push({
        pieces: cur,
        y,
        height: lineH,
        fontSize: size,
        para,
        isFirst: paraLines.length === 0,
        isLast: false,
        lineWidth: curW,
        areaLeft: textLeft,
        areaWidth: maxW,
      });
      y += lineH;
      cur = [];
      curW = 0;
    };

    for (const tok of tokens) {
      ctx.font = tok.font;
      let w = ctx.measureText(tok.text).width;
      const isSpace = /^\s+$/.test(tok.text);
      if (isSpace && cur.length === 0) continue;
      if (curW + w > maxW && cur.length > 0 && !isSpace) flush();
      // Hard-break words longer than the whole line
      if (!isSpace && w > maxW) {
        let chunk = "";
        for (const ch of tok.text) {
          const cw = ctx.measureText(chunk + ch).width;
          if (curW + cw > maxW && (chunk || cur.length)) {
            if (chunk) {
              const pw = ctx.measureText(chunk).width;
              cur.push({ text: chunk, run: tok.run, font: tok.font, x: 0, width: pw });
              curW += pw;
            }
            flush();
            chunk = ch;
          } else chunk += ch;
        }
        if (chunk) {
          w = ctx.measureText(chunk).width;
          cur.push({ text: chunk, run: tok.run, font: tok.font, x: 0, width: w });
          curW += w;
        }
        continue;
      }
      if (isSpace && curW + w > maxW) continue;
      cur.push({ text: tok.text, run: tok.run, font: tok.font, x: 0, width: w });
      curW += w;
    }
    flush();
    paraLines[paraLines.length - 1].isLast = true;

    const align = para.align ?? el.align ?? "left";
    for (const line of paraLines) {
      let x =
        align === "center"
          ? textLeft + (maxW - line.lineWidth) / 2
          : align === "right"
            ? textLeft + maxW - line.lineWidth
            : textLeft;
      for (const piece of line.pieces) {
        piece.x = x;
        x += piece.width;
      }
    }
    if (para.list) {
      paraLines[0].marker = {
        kind: para.list,
        label: para.list === "number" ? `${numberCounter}.` : para.list === "bullet" ? bulletFor(para.indent) : "",
        checked: para.checked,
        x: areaLeft,
      };
    }
    if (para.style === "code" || para.style === "quote") y += size * 0.2;
    lines.push(...paraLines);
  }

  return { lines, contentHeight: y - el.y + PAD_Y };
}

/**
 * OneNote-style auto-sizing: width follows the longest line (wrapping only at `maxWidth`) and
 * height follows the text, measured with the same layout the canvas draws with.
 */
export function fitTextBox(ctx: CanvasRenderingContext2D, el: TextElement, maxWidth: number): void {
  const minWidth = Math.max(48, el.fontSize * 3);
  if (el.autoWidth) {
    const probe = { ...el, width: Math.max(minWidth, maxWidth) };
    let right = 0;
    for (const line of layoutRichText(ctx, probe).lines) {
      const last = line.pieces[line.pieces.length - 1];
      const end = last ? last.x + last.width : line.areaLeft;
      right = Math.max(right, end - el.x);
    }
    // A little slack so the editor's DOM text never wraps earlier than the canvas
    el.width = Math.min(Math.max(minWidth, maxWidth), Math.max(minWidth, Math.ceil(right + PAD_X + 6)));
  }
  el.height = Math.max(el.fontSize * 1.6, Math.ceil(layoutRichText(ctx, el).contentHeight));
}

function bulletFor(indent: number | undefined): string {
  const glyphs = ["•", "◦", "▪"];
  return glyphs[(indent ?? 0) % glyphs.length];
}

/** Draws the element's rich text (background box is drawn by the caller). */
export function drawRichText(ctx: CanvasRenderingContext2D, el: TextElement): RichTextLayout {
  const layout = layoutRichText(ctx, el);
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Block backgrounds (code / quote) first
  let i = 0;
  while (i < layout.lines.length) {
    const first = layout.lines[i];
    let j = i;
    while (j + 1 < layout.lines.length && layout.lines[j + 1].para === first.para) j++;
    const last = layout.lines[j];
    const top = first.y - 2;
    const bottom = last.y + last.height + 2;
    if (first.para.style === "code") {
      ctx.fillStyle = "rgba(100, 116, 139, 0.14)";
      ctx.beginPath();
      ctx.roundRect(el.x + 4, top, el.width - 8, bottom - top, 4);
      ctx.fill();
    } else if (first.para.style === "quote") {
      ctx.fillStyle = "rgba(100, 116, 139, 0.55)";
      ctx.fillRect(first.areaLeft - (first.para.list ? first.fontSize * 1.35 : 0) - 10, top, 3, bottom - top);
    }
    i = j + 1;
  }

  for (const line of layout.lines) {
    const size = line.fontSize;
    const baseline = line.y + size * 0.95 + (line.height - size * 1.2) * 0.5;

    // Highlights (merged visually by drawing each piece's box)
    for (const piece of line.pieces) {
      if (!piece.run.highlight) continue;
      ctx.fillStyle = piece.run.highlight;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(piece.x - 0.5, line.y + (line.height - size * 1.25) * 0.5, piece.width + 1, size * 1.25);
      ctx.globalAlpha = 1;
    }

    if (line.marker) {
      const m = line.marker;
      ctx.fillStyle = el.color;
      if (m.kind === "check") {
        const box = size * 0.78;
        const bx = m.x + 1;
        const by = baseline - box * 0.92;
        ctx.strokeStyle = el.color;
        ctx.lineWidth = Math.max(1, size / 12);
        ctx.beginPath();
        ctx.roundRect(bx, by, box, box, 2);
        ctx.stroke();
        if (m.checked) {
          ctx.beginPath();
          ctx.moveTo(bx + box * 0.2, by + box * 0.52);
          ctx.lineTo(bx + box * 0.42, by + box * 0.75);
          ctx.lineTo(bx + box * 0.82, by + box * 0.25);
          ctx.stroke();
        }
      } else {
        ctx.font = `${size}px ${el.fontFamily || "sans-serif"}`;
        ctx.fillText(m.label, m.x, baseline);
      }
    }

    for (const piece of line.pieces) {
      ctx.font = piece.font;
      const color = piece.run.color || el.color;
      ctx.fillStyle = color;
      const dimmed = line.para.list === "check" && line.para.checked;
      if (dimmed) ctx.globalAlpha = 0.55;
      ctx.fillText(piece.text, piece.x, baseline);
      if (piece.run.underline || piece.run.strike || dimmed) {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, size / 14);
        if (piece.run.underline) {
          ctx.beginPath();
          ctx.moveTo(piece.x, baseline + size * 0.12);
          ctx.lineTo(piece.x + piece.width, baseline + size * 0.12);
          ctx.stroke();
        }
        if (piece.run.strike || dimmed) {
          ctx.beginPath();
          ctx.moveTo(piece.x, baseline - size * 0.3);
          ctx.lineTo(piece.x + piece.width, baseline - size * 0.3);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
  return layout;
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Height (world units) required to show all of the element's text. */
export function measureRichTextHeight(el: TextElement): number {
  if (!measureCtx && typeof document !== "undefined") {
    measureCtx = createEl("canvas").getContext("2d");
  }
  if (!measureCtx) return el.height;
  return layoutRichText(measureCtx, el).contentHeight;
}
