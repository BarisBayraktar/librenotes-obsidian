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
import {
  PARAGRAPH_STYLES,
  TEXT_COLORS,
  TEXT_FONTS,
  TEXT_HIGHLIGHT_COLORS,
  getParagraphs,
  measureRichTextHeight,
  paragraphScale,
  paragraphsToPlainText,
} from "../canvas/RichText";
import { applyMarkdownShortcut, looksLikeMarkdown, markdownToParagraphs } from "../canvas/MarkdownRich";

export interface RichTextEditorOptions {
  zoom: number;
  /** Called after every edit (content / formatting) with the element already updated. */
  onChange: () => void;
  /** Escape / explicit finish. */
  onDone: () => void;
  /**
   * OneNote-style: the editor sits exactly over the text on the page (same scale, padding and
   * transparent background), so typing looks like writing straight onto the paper.
   */
  frameless?: boolean;
}

/** A caret / selection end expressed in the paragraph model (not the DOM). */
interface ModelPos {
  para: number;
  offset: number;
}

interface ModelSelection {
  start: ModelPos;
  end: ModelPos;
}

/** The settings of the whole box that the ribbon changes, so undo can put them back. */
type BoxLook = Pick<TextElement, "fontFamily" | "fontSize" | "lineSpacing" | "backgroundColor">;

interface HistoryEntry {
  box: BoxLook;
  paragraphs: string;
  selection: ModelSelection | null;
}

const PASTE_TOKENS = /`[^`\n]+`|\\.|!?\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*+|~~+|==+/g;

/**
 * Pasted text prepared for the Markdown converter, or null when it should go in exactly as copied.
 * Markers that cannot be formatting (`a**2 + b**2`, `x==1`) are escaped so no character is lost, and
 * links keep their address, which a text box cannot store otherwise: "[site](https://…)" → "site (https://…)".
 */
export function markdownFromPaste(text: string): string | null {
  let inFence = false;
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    const openRuns: Record<string, number> = {};
    return line.replace(PASTE_TOKENS, (token: string, label: string | undefined, url: string | undefined, at: number) => {
      if (label !== undefined && url !== undefined) {
        const address = url.replace(/[\\`*_~=[\]]/g, "\\$&");
        return label === url ? address : `${label} (${address})`;
      }
      if (!/^[*~=]/.test(token)) return token; // code span or an escape
      // CommonMark's flanking rule decides whether a marker can open or close formatting
      const before = line[at - 1] ?? " ";
      const after = line[at + token.length] ?? " ";
      const space = /\s/;
      const punct = /[\p{P}\p{S}]/u;
      const opens = !space.test(after) && (!punct.test(after) || space.test(before) || punct.test(before));
      const closes = !space.test(before) && (!punct.test(before) || space.test(after) || punct.test(after));
      if (!opens && !closes) return token; // "* item", "***", " == "
      const pending = openRuns[token] ?? 0;
      if (closes && pending > 0) {
        openRuns[token] = pending - 1;
        return token;
      }
      if (opens && !closes) {
        openRuns[token] = pending + 1;
        return token;
      }
      return token.replace(/./g, "\\$&");
    });
  });
  const prepared = lines.join("\n");
  return looksLikeMarkdown(prepared) ? prepared : null;
}

type BoolRunProp = "bold" | "italic" | "underline" | "strike";

const BOX_FILLS: readonly { label: string; color: string }[] = [
  { label: "None", color: "transparent" },
  { label: "Paper", color: "#fffdf5" },
  { label: "Lemon", color: "#fef9c3" },
  { label: "Mint", color: "#dcfce7" },
  { label: "Sky", color: "#e0f2fe" },
  { label: "Blush", color: "#fce7f3" },
  { label: "Lilac", color: "#ede9fe" },
  { label: "Slate", color: "#1e293b" },
];

const NBSP_RE = /\u00a0/g;
const ZWSP_RE = /\u200b/g;
const WORD_CHAR_RE = /[\p{L}\p{N}_'-]/u;
const HISTORY_LIMIT = 100;

/** Normalizes DOM text exactly the same way for serialization and caret mapping. */
function normalizeText(text: string): string {
  return text.replace(NBSP_RE, " ").replace(ZWSP_RE, "");
}

function isElement(node: Node | null | undefined): node is HTMLElement {
  return !!node && node.nodeType === Node.ELEMENT_NODE;
}

function rgbToHex(value: string): string | undefined {
  const v = value.trim();
  if (!v || v === "transparent") return undefined;
  if (v.startsWith("#")) return v.length === 4 || v.length === 7 ? v.toLowerCase() : undefined;
  const m = v.match(/rgba?\(([^)]+)\)/i);
  if (!m) return undefined;
  const parts = m[1].split(",").map((p) => parseFloat(p.trim()));
  if (parts.length >= 4 && parts[3] === 0) return undefined;
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${hex(parts[0])}${hex(parts[1])}${hex(parts[2])}`;
}

function isLightColor(hex: string): boolean {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return false;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

function paragraphLength(p: RichTextParagraph): number {
  let n = 0;
  for (const r of p.runs) n += r.text.length;
  return n;
}

function sameRunStyle(a: RichTextRun, b: RichTextRun): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    a.color === b.color &&
    a.highlight === b.highlight
  );
}

function mergeRuns(runs: RichTextRun[]): RichTextRun[] {
  const out: RichTextRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = out[out.length - 1];
    if (prev && sameRunStyle(prev, r)) prev.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

/** Splits a paragraph's runs so that `offset` falls on a run boundary; returns the boundary index. */
function splitRunsAt(p: RichTextParagraph, offset: number): number {
  let pos = 0;
  for (let i = 0; i < p.runs.length; i++) {
    const r = p.runs[i];
    const end = pos + r.text.length;
    if (offset === pos) return i;
    if (offset < end) {
      const left: RichTextRun = { ...r, text: r.text.slice(0, offset - pos) };
      const right: RichTextRun = { ...r, text: r.text.slice(offset - pos) };
      p.runs.splice(i, 1, left, right);
      return i + 1;
    }
    pos = end;
  }
  return p.runs.length;
}

function comparePos(a: ModelPos, b: ModelPos): number {
  return a.para !== b.para ? a.para - b.para : a.offset - b.offset;
}

/**
 * OneNote-style WYSIWYG text editor mounted inside the inline editor card.
 *
 * Typing uses the native contenteditable; every formatting command is applied to the
 * paragraph model (`TextElement.paragraphs`) and re-rendered, so no deprecated
 * `document.execCommand` is involved and the canvas renderer always matches the editor.
 */
export class RichTextEditor {
  readonly editable: HTMLDivElement;
  private savedSelection: ModelSelection | null = null;
  private lastHighlight = TEXT_HIGHLIGHT_COLORS[0].color;
  private lastTextColor = "#dc2626";
  private readonly onSelectionChange = () => this.captureSelection();
  private readonly ribbon: HTMLDivElement;
  private styleSelect: HTMLSelectElement | null = null;
  /** Show the box settings again after undo / redo */
  private boxSelects: (() => void)[] = [];
  private readonly stateButtons: { prop: BoolRunProp; btn: HTMLButtonElement }[] = [];
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private lastCommitted: HistoryEntry;
  private typingBurstTimer: number | null = null;
  /** inputType of the last edit, so Markdown shortcuts only fire on typed characters */
  private lastInputType = "";

  constructor(
    private readonly host: HTMLElement,
    private readonly el: TextElement,
    private readonly opts: RichTextEditorOptions,
  ) {
    this.ribbon = host.createDiv({ cls: "ln-rich-ribbon" });
    this.editable = host.createDiv({
      cls: "ln-rich-editable",
      attr: { contenteditable: "true", spellcheck: "true", role: "textbox", "aria-multiline": "true" },
    });
    this.buildRibbon();
    this.renderModel(getParagraphs(this.el));
    this.applyElementLook();
    this.lastCommitted = { box: this.boxLook(), paragraphs: JSON.stringify(getParagraphs(this.el)), selection: null };

    this.editable.addEventListener("beforeinput", (ev) => this.onBeforeInput(ev));
    this.editable.addEventListener("input", () => this.onInput());
    this.editable.addEventListener("keydown", (ev) => this.onKeyDown(ev));
    this.editable.addEventListener("click", (ev) => this.onClick(ev));
    this.editable.addEventListener("paste", (ev) => this.onPaste(ev));
    activeDocument.addEventListener("selectionchange", this.onSelectionChange);
  }

  focus(): void {
    this.editable.focus();
    const paragraphs = this.serialize();
    const last = paragraphs.length - 1;
    const end: ModelPos = { para: last, offset: paragraphLength(paragraphs[last]) };
    this.setDomSelection({ start: end, end });
  }

  // ─── Ribbon ────────────────────────────────────────────────────────────────

  private btn(parent: HTMLElement, label: string, title: string, fn: () => void, extraCls = ""): HTMLButtonElement {
    const b = parent.createEl("button", {
      cls: `ln-rich-btn ${extraCls}`,
      text: label,
      attr: { type: "button", title, "aria-label": title },
    });
    // Keep focus (and the text selection) in the editor while clicking ribbon buttons
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      fn();
    });
    return b;
  }

  private dot(parent: HTMLElement, color: string, title: string, fn: () => void): HTMLButtonElement {
    const d = this.btn(parent, "", title, fn, "ln-rich-dot");
    d.setCssProps({ "--ln-dot-color": color });
    return d;
  }

  private group(row: HTMLElement): HTMLDivElement {
    return row.createDiv({ cls: "ln-rich-group" });
  }

  private buildRibbon(): void {
    const row1 = this.ribbon.createDiv({ cls: "ln-rich-row" });
    const row2 = this.ribbon.createDiv({ cls: "ln-rich-row" });

    // Font family & size (whole box)
    const fontG = this.group(row1);
    const fontSel = fontG.createEl("select", { cls: "ln-rich-select", attr: { title: "Font" } });
    for (const f of TEXT_FONTS) fontSel.createEl("option", { value: f.css, text: f.label });
    if (!TEXT_FONTS.some((f) => f.css === this.el.fontFamily)) {
      fontSel.createEl("option", { value: this.el.fontFamily, text: "Custom" });
    }
    this.showBoxValue(fontSel, () => this.el.fontFamily || "sans-serif");
    fontSel.addEventListener("change", () => {
      this.pushHistory();
      this.el.fontFamily = fontSel.value;
      this.commitBoxChange();
    });

    const sizeSel = fontG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Font size" } });
    const sizes = [10, 11, 12, 14, 15, 16, 18, 20, 24, 28, 32, 36, 42, 48, 60, 72];
    if (!sizes.includes(this.el.fontSize)) sizes.push(this.el.fontSize);
    sizes.sort((a, b) => a - b);
    for (const sz of sizes) sizeSel.createEl("option", { value: String(sz), text: String(sz) });
    this.showBoxValue(sizeSel, () => String(this.el.fontSize));
    sizeSel.addEventListener("change", () => {
      this.pushHistory();
      this.el.fontSize = parseInt(sizeSel.value, 10) || 15;
      this.commitBoxChange();
    });

    // Inline formatting
    const fmtG = this.group(row1);
    const stateBtn = (label: string, title: string, prop: BoolRunProp, cls: string) => {
      const b = this.btn(fmtG, label, title, () => this.toggleRunProp(prop), cls);
      this.stateButtons.push({ prop, btn: b });
    };
    stateBtn("B", "Bold (Ctrl+B)", "bold", "is-bold");
    stateBtn("I", "Italic (Ctrl+I)", "italic", "is-italic");
    stateBtn("U", "Underline (Ctrl+U)", "underline", "is-underline");
    stateBtn("S", "Strikethrough (Ctrl+-)", "strike", "is-strike");

    // Highlighter
    const hlG = this.group(row1);
    hlG.addClass("ln-rich-swatches");
    const hlMain = this.btn(hlG, "ab", "Highlight (Ctrl+Alt+H)", () => this.setRunColor("highlight", this.lastHighlight), "ln-rich-hl-main");
    hlMain.setCssProps({ "--ln-hl": this.lastHighlight });
    for (const hl of TEXT_HIGHLIGHT_COLORS) {
      this.dot(hlG, hl.color, `Highlight ${hl.label}`, () => {
        this.lastHighlight = hl.color;
        hlMain.setCssProps({ "--ln-hl": hl.color });
        this.setRunColor("highlight", hl.color);
      });
    }
    this.btn(hlG, "⌀", "Remove highlight", () => this.setRunColor("highlight", null), "ln-rich-dot is-none");

    // Text color
    const colG = this.group(row1);
    colG.addClass("ln-rich-swatches");
    const colMain = this.btn(colG, "A", "Font color", () => this.setRunColor("color", this.lastTextColor), "ln-rich-color-main");
    colMain.setCssProps({ "--ln-fc": this.lastTextColor });
    const flyout = colG.createDiv({ cls: "ln-rich-flyout" });
    this.btn(colG, "▾", "More font colors", () => flyout.toggleClass("is-open", !flyout.hasClass("is-open")), "ln-rich-caret");
    for (const c of TEXT_COLORS) {
      this.dot(flyout, c, c, () => {
        this.lastTextColor = c;
        colMain.setCssProps({ "--ln-fc": c });
        this.setRunColor("color", c);
        flyout.removeClass("is-open");
      });
    }
    this.btn(flyout, "Automatic", "Use the box's text color", () => {
      this.setRunColor("color", null);
      flyout.removeClass("is-open");
    }, "ln-rich-auto-color");
    const customCol = flyout.createEl("input", {
      cls: "ln-rich-custom-color",
      attr: { type: "color", value: this.lastTextColor, title: "Custom color" },
    });
    customCol.addEventListener("change", () => {
      this.lastTextColor = customCol.value;
      colMain.setCssProps({ "--ln-fc": customCol.value });
      this.setRunColor("color", customCol.value);
      flyout.removeClass("is-open");
    });

    // Row 2: paragraph styles, lists, indent, align, box options
    const styleG = this.group(row2);
    const styleSelect = styleG.createEl("select", { cls: "ln-rich-select", attr: { title: "Paragraph style" } });
    this.styleSelect = styleSelect;
    for (const st of PARAGRAPH_STYLES) styleSelect.createEl("option", { value: st.id, text: st.label });
    styleSelect.addEventListener("change", () => {
      const style = styleSelect.value as RichParagraphStyle;
      this.updateSelectedParagraphs((p) => {
        if (style === "normal") delete p.style;
        else p.style = style;
      });
      this.editable.focus();
    });

    const listG = this.group(row2);
    this.btn(listG, "•≡", "Bullets (Ctrl+.)", () => this.toggleList("bullet"));
    this.btn(listG, "1≡", "Numbering (Ctrl+/)", () => this.toggleList("number"));
    this.btn(listG, "☑", "To-do checkbox (Ctrl+1)", () => this.toggleList("check"));
    this.btn(listG, "⇤", "Decrease indent (Shift+Tab)", () => this.indent(-1));
    this.btn(listG, "⇥", "Increase indent (Tab)", () => this.indent(1));

    const alignG = this.group(row2);
    for (const [al, glyph] of [
      ["left", "⯇≡"],
      ["center", "≡"],
      ["right", "≡⯈"],
    ] as const) {
      this.btn(alignG, glyph, `Align ${al}`, () =>
        this.updateSelectedParagraphs((p) => {
          if (al === "left") delete p.align;
          else p.align = al;
        }),
      );
    }

    const boxG = this.group(row2);
    const spacing = boxG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Line spacing" } });
    for (const v of [1, 1.15, 1.38, 1.6, 2]) spacing.createEl("option", { value: String(v), text: `↕ ${v}` });
    this.showBoxValue(spacing, () => String(this.el.lineSpacing ?? 1.38));
    spacing.addEventListener("change", () => {
      this.pushHistory();
      this.el.lineSpacing = parseFloat(spacing.value);
      this.commitBoxChange();
    });
    const fillSel = boxG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Box fill" } });
    for (const f of BOX_FILLS) fillSel.createEl("option", { value: f.color, text: `▣ ${f.label}` });
    this.showBoxValue(fillSel, () =>
      BOX_FILLS.some((f) => f.color === this.el.backgroundColor) ? this.el.backgroundColor : "transparent",
    );
    fillSel.addEventListener("change", () => {
      this.pushHistory();
      this.el.backgroundColor = fillSel.value;
      this.commitBoxChange();
    });
    this.btn(boxG, "⨯A", "Clear formatting", () => this.clearFormatting());
  }

  private showBoxValue(select: HTMLSelectElement, value: () => string): void {
    const show = () => (select.value = value());
    show();
    this.boxSelects.push(show);
  }

  private commitBoxChange(): void {
    this.applyElementLook();
    this.commit();
    // Back into the text, so that Ctrl+Z reaches the editor and not the dropdown
    const sel = this.savedSelection;
    this.editable.focus();
    if (sel) this.setDomSelection(sel);
  }

  private boxLook(): BoxLook {
    const { fontFamily, fontSize, lineSpacing, backgroundColor } = this.el;
    return { fontFamily, fontSize, lineSpacing, backgroundColor };
  }

  // ─── Model ↔ DOM selection mapping ─────────────────────────────────────────

  private blocks(): HTMLElement[] {
    const out: HTMLElement[] = [];
    for (const child of Array.from(this.editable.children)) {
      if (isElement(child)) out.push(child);
    }
    return out;
  }

  private blockIndexOf(node: Node): number {
    let n: Node | null = node;
    while (n && n.parentNode !== this.editable) n = n.parentNode;
    return n ? this.blocks().indexOf(n as HTMLElement) : -1;
  }

  private domPointToModel(container: Node, offset: number): ModelPos | null {
    const blocks = this.blocks();
    if (blocks.length === 0) return null;
    if (container === this.editable) {
      if (offset >= blocks.length) {
        const last = blocks.length - 1;
        return { para: last, offset: normalizeText(blocks[last].textContent ?? "").length };
      }
      return { para: Math.max(0, offset), offset: 0 };
    }
    const para = this.blockIndexOf(container);
    if (para < 0) return null;
    const range = activeDocument.createRange();
    range.setStart(blocks[para], 0);
    range.setEnd(container, offset);
    return { para, offset: normalizeText(range.toString()).length };
  }

  private readDomSelection(): ModelSelection | null {
    const sel = activeDocument.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!this.editable.contains(range.commonAncestorContainer)) return null;
    const start = this.domPointToModel(range.startContainer, range.startOffset);
    const end = this.domPointToModel(range.endContainer, range.endOffset);
    if (!start || !end) return null;
    return comparePos(start, end) <= 0 ? { start, end } : { start: end, end: start };
  }

  private modelPointToDom(pos: ModelPos): { node: Node; offset: number } | null {
    const blocks = this.blocks();
    if (blocks.length === 0) return null;
    const block = blocks[Math.max(0, Math.min(blocks.length - 1, pos.para))];
    let remaining = pos.offset;
    const walker = activeDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let lastText: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n as Text;
      const raw = text.data;
      const len = normalizeText(raw).length;
      if (remaining <= len) {
        // Map the normalized offset back to a raw offset (skipping zero-width chars)
        let rawI = 0;
        let normI = 0;
        while (rawI < raw.length && normI < remaining) {
          if (raw[rawI] !== "\u200b") normI++;
          rawI++;
        }
        return { node: text, offset: rawI };
      }
      remaining -= len;
      lastText = text;
    }
    if (lastText) return { node: lastText, offset: lastText.data.length };
    return { node: block, offset: 0 };
  }

  private setDomSelection(selection: ModelSelection): void {
    const a = this.modelPointToDom(selection.start);
    const b = this.modelPointToDom(selection.end);
    const sel = activeDocument.getSelection();
    if (!a || !b || !sel) return;
    const range = activeDocument.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    sel.removeAllRanges();
    sel.addRange(range);
    this.savedSelection = selection;
  }

  private currentSelection(): ModelSelection | null {
    return this.readDomSelection() ?? this.savedSelection;
  }

  private captureSelection(): void {
    if (!this.editable.isConnected) {
      activeDocument.removeEventListener("selectionchange", this.onSelectionChange);
      return;
    }
    const sel = this.readDomSelection();
    if (sel) {
      this.savedSelection = sel;
      this.refreshRibbonState();
    }
  }

  // ─── Formatting commands (model based) ─────────────────────────────────────

  /** Expands a collapsed caret to the word around it (OneNote behavior). */
  private effectiveRange(paragraphs: RichTextParagraph[], sel: ModelSelection): ModelSelection | null {
    if (comparePos(sel.start, sel.end) !== 0) return sel;
    const p = paragraphs[sel.start.para];
    if (!p) return null;
    const text = p.runs.map((r) => r.text).join("");
    let a = sel.start.offset;
    let b = sel.start.offset;
    while (a > 0 && WORD_CHAR_RE.test(text[a - 1])) a--;
    while (b < text.length && WORD_CHAR_RE.test(text[b])) b++;
    if (a === b) return null;
    return { start: { para: sel.start.para, offset: a }, end: { para: sel.start.para, offset: b } };
  }

  /** Splits runs at the range boundaries and returns the runs inside the range. */
  private runsInRange(paragraphs: RichTextParagraph[], range: ModelSelection): RichTextRun[] {
    const out: RichTextRun[] = [];
    for (let pi = range.start.para; pi <= range.end.para; pi++) {
      const p = paragraphs[pi];
      if (!p) continue;
      const from = pi === range.start.para ? range.start.offset : 0;
      const to = pi === range.end.para ? range.end.offset : paragraphLength(p);
      if (to <= from) continue;
      splitRunsAt(p, from);
      splitRunsAt(p, to);
      // After both splits every run lies entirely inside or outside [from, to)
      let pos = 0;
      for (const r of p.runs) {
        const end = pos + r.text.length;
        if (r.text && pos >= from && end <= to) out.push(r);
        pos = end;
      }
    }
    return out;
  }

  private applyToSelection(mutate: (runs: RichTextRun[]) => void): void {
    const sel = this.currentSelection();
    if (!sel) return;
    const paragraphs = this.serialize();
    const range = this.effectiveRange(paragraphs, sel);
    if (!range) return;
    const runs = this.runsInRange(paragraphs, range);
    if (runs.length === 0) return;
    this.pushHistory();
    mutate(runs);
    for (const p of paragraphs) p.runs = mergeRuns(p.runs);
    this.renderModel(paragraphs);
    this.commit();
    this.setDomSelection(sel);
    this.refreshRibbonState();
  }

  private toggleRunProp(prop: BoolRunProp): void {
    this.applyToSelection((runs) => {
      const allOn = runs.every((r) => r[prop] === true);
      for (const r of runs) {
        if (allOn) delete r[prop];
        else r[prop] = true;
      }
    });
  }

  private setRunColor(prop: "color" | "highlight", color: string | null): void {
    this.applyToSelection((runs) => {
      for (const r of runs) {
        if (color) r[prop] = color;
        else delete r[prop];
      }
    });
  }

  private clearFormatting(): void {
    const sel = this.currentSelection();
    if (!sel) return;
    const paragraphs = this.serialize();
    this.pushHistory();
    const range = this.effectiveRange(paragraphs, sel);
    if (range) {
      for (const r of this.runsInRange(paragraphs, range)) {
        delete r.bold;
        delete r.italic;
        delete r.underline;
        delete r.strike;
        delete r.color;
        delete r.highlight;
      }
    }
    for (let i = sel.start.para; i <= sel.end.para; i++) {
      const p = paragraphs[i];
      if (!p) continue;
      delete p.style;
      delete p.list;
      delete p.checked;
      delete p.indent;
      delete p.align;
    }
    for (const p of paragraphs) p.runs = mergeRuns(p.runs);
    this.renderModel(paragraphs);
    this.commit();
    this.setDomSelection(sel);
  }

  private updateSelectedParagraphs(fn: (p: RichTextParagraph) => void): void {
    const sel = this.currentSelection();
    if (!sel) return;
    const paragraphs = this.serialize();
    this.pushHistory();
    for (let i = sel.start.para; i <= sel.end.para; i++) {
      if (paragraphs[i]) fn(paragraphs[i]);
    }
    this.renderModel(paragraphs);
    this.commit();
    this.setDomSelection(sel);
    this.refreshRibbonState();
  }

  private toggleList(kind: "bullet" | "number" | "check"): void {
    const sel = this.currentSelection();
    if (!sel) return;
    const paragraphs = this.serialize();
    let allOn = true;
    for (let i = sel.start.para; i <= sel.end.para; i++) {
      if (paragraphs[i] && paragraphs[i].list !== kind) allOn = false;
    }
    this.updateSelectedParagraphs((p) => {
      if (allOn) {
        delete p.list;
        delete p.checked;
      } else {
        p.list = kind;
        if (kind !== "check") delete p.checked;
      }
    });
  }

  private indent(delta: number): void {
    this.updateSelectedParagraphs((p) => {
      const next = Math.max(0, Math.min(6, (p.indent ?? 0) + delta));
      if (next === 0) delete p.indent;
      else p.indent = next;
    });
  }

  private refreshRibbonState(): void {
    const sel = this.savedSelection;
    if (!sel) return;
    const paragraphs = this.serialize();
    const state = (prop: BoolRunProp): boolean => {
      if (comparePos(sel.start, sel.end) === 0) {
        const p = paragraphs[sel.start.para];
        if (!p) return false;
        // Style of the character before the caret (or after it at the paragraph start)
        let pos = 0;
        for (const r of p.runs) {
          const end = pos + r.text.length;
          if ((sel.start.offset > pos && sel.start.offset <= end) || (sel.start.offset === 0 && pos === 0)) {
            return r[prop] === true;
          }
          pos = end;
        }
        return false;
      }
      const clone = paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r })) }));
      const runs = this.runsInRange(clone, sel);
      return runs.length > 0 && runs.every((r) => r[prop] === true);
    };
    for (const { prop, btn } of this.stateButtons) btn.toggleClass("is-active", state(prop));
    const p = paragraphs[sel.start.para];
    if (p && this.styleSelect) this.styleSelect.value = p.style ?? "normal";
  }

  // ─── Text insertion (paste / Shift+Enter) ──────────────────────────────────

  private insertPlainText(text: string): ModelPos | null {
    const sel = this.currentSelection();
    if (!sel) return null;
    this.pushHistory();
    const paragraphs = this.serialize();
    const { start, end } = sel;

    // Delete the selected range, joining the start and end paragraphs
    const first = paragraphs[start.para];
    const last = paragraphs[end.para];
    if (!first || !last) return null;
    const firstCut = splitRunsAt(first, start.offset);
    const head = first.runs.slice(0, firstCut);
    const tailIdx = splitRunsAt(last, end.offset);
    const tail = last.runs.slice(tailIdx);
    const styleRun: RichTextRun = head.length > 0 ? { ...head[head.length - 1], text: "" } : tail.length > 0 ? { ...tail[0], text: "" } : { text: "" };

    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const built: RichTextParagraph[] = [];
    // Enter at the start of a ticked item: the tick stays with its text, not with the new blank line
    const ticked = head.length === 0 && tail.length > 0 && start.para === end.para ? lines.length - 1 : 0;
    lines.forEach((line, i) => {
      const runs: RichTextRun[] = [];
      if (i === 0) runs.push(...head);
      if (line) runs.push({ ...styleRun, text: line });
      if (i === lines.length - 1) runs.push(...tail);
      // New paragraphs keep the block formatting (list, indent, align) of the first one
      const para: RichTextParagraph = { ...first, runs: mergeRuns(runs) };
      if (i !== ticked) delete para.checked;
      built.push(para);
    });
    paragraphs.splice(start.para, end.para - start.para + 1, ...built);

    const caretPara = start.para + lines.length - 1;
    const caretOffset = (lines.length === 1 ? start.offset : 0) + lines[lines.length - 1].length;
    this.renderModel(paragraphs);
    this.commit();
    const caret = { para: caretPara, offset: caretOffset };
    this.setDomSelection({ start: caret, end: caret });
    return caret;
  }

  // ─── History (own stack; native undo cannot follow model re-renders) ───────

  private snapshot(): HistoryEntry {
    return { box: this.boxLook(), paragraphs: JSON.stringify(this.serialize()), selection: this.currentSelection() };
  }

  /** The next typed character starts a new undo step. */
  private endTypingBurst(): void {
    if (this.typingBurstTimer === null) return;
    window.clearTimeout(this.typingBurstTimer);
    this.typingBurstTimer = null;
  }

  private pushHistory(): void {
    this.endTypingBurst();
    this.undoStack.push(this.lastCommitted);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  private restoreEntry(entry: HistoryEntry): void {
    const paragraphs = JSON.parse(entry.paragraphs) as RichTextParagraph[];
    Object.assign(this.el, entry.box);
    if (entry.box.lineSpacing === undefined) delete this.el.lineSpacing;
    for (const show of this.boxSelects) show();
    this.renderModel(paragraphs);
    this.applyElementLook();
    this.commit();
    if (entry.selection) this.setDomSelection(entry.selection);
  }

  private undo(): void {
    this.endTypingBurst();
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.redoStack.push(this.snapshot());
    this.restoreEntry(entry);
  }

  private redo(): void {
    this.endTypingBurst();
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.undoStack.push(this.snapshot());
    this.restoreEntry(entry);
  }

  // ─── Events ────────────────────────────────────────────────────────────────

  private onInput(): void {
    this.normalizeBlocksKeepingCaret();
    if (this.lastInputType === "insertText" && this.applyTypedMarkdown()) return;
    // Group a burst of typing into a single undo step
    if (this.typingBurstTimer === null) this.pushHistory();
    else window.clearTimeout(this.typingBurstTimer);
    this.typingBurstTimer = window.setTimeout(() => {
      this.typingBurstTimer = null;
    }, 700);
    this.commit();
  }

  private onBeforeInput(ev: InputEvent): void {
    this.lastInputType = ev.isComposing ? "composing" : ev.inputType;
    switch (ev.inputType) {
      case "historyUndo":
        ev.preventDefault();
        this.undo();
        return;
      case "historyRedo":
        ev.preventDefault();
        this.redo();
        return;
      case "formatBold":
        ev.preventDefault();
        this.toggleRunProp("bold");
        return;
      case "formatItalic":
        ev.preventDefault();
        this.toggleRunProp("italic");
        return;
      case "formatUnderline":
        ev.preventDefault();
        this.toggleRunProp("underline");
        return;
      case "formatStrikeThrough":
        ev.preventDefault();
        this.toggleRunProp("strike");
        return;
      case "insertLineBreak":
      case "insertParagraph":
        // Enter / Shift+Enter (incl. soft keyboards that skip keydown): new model paragraph
        ev.preventDefault();
        if (!ev.isComposing) this.handleEnter();
        return;
      default:
        if (ev.inputType.startsWith("format")) ev.preventDefault();
    }
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.isComposing) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (ev.key === "Escape") {
      ev.preventDefault();
      this.opts.onDone();
      return;
    }
    if (ev.key === "Tab") {
      ev.preventDefault();
      this.indent(ev.shiftKey ? -1 : 1);
      return;
    }
    if (ev.key === "Enter" && !mod) {
      ev.preventDefault();
      this.handleEnter();
      return;
    }
    if (!mod) return;
    const k = ev.key.toLowerCase();
    if (k === "z" && !ev.shiftKey) {
      ev.preventDefault();
      this.undo();
    } else if ((k === "z" && ev.shiftKey) || k === "y") {
      ev.preventDefault();
      this.redo();
    } else if (ev.altKey && k === "h") {
      ev.preventDefault();
      this.setRunColor("highlight", this.lastHighlight);
    } else if (ev.altKey && (k === "1" || k === "2" || k === "3")) {
      ev.preventDefault();
      const style = `h${k}` as RichParagraphStyle;
      const sel = this.currentSelection();
      const current = sel ? this.serialize()[sel.start.para]?.style : undefined;
      this.updateSelectedParagraphs((p) => {
        if (current === style) delete p.style;
        else p.style = style;
      });
    } else if (!ev.altKey && k === "1") {
      ev.preventDefault();
      this.toggleList("check");
    } else if (k === ".") {
      ev.preventDefault();
      this.toggleList("bullet");
    } else if (k === "/") {
      ev.preventDefault();
      this.toggleList("number");
    } else if (k === "-") {
      ev.preventDefault();
      this.toggleRunProp("strike");
    } else if (k === "b" || k === "i" || k === "u") {
      ev.preventDefault();
      this.toggleRunProp(k === "b" ? "bold" : k === "i" ? "italic" : "underline");
    }
  }

  /** Enter / Shift+Enter: split into a new model paragraph with OneNote list & heading rules. */
  private handleEnter(): void {
    const sel = this.currentSelection();
    const before = this.serialize();
    const p = sel ? before[sel.start.para] : undefined;
    if (sel && p && p.list && paragraphLength(p) === 0 && comparePos(sel.start, sel.end) === 0) {
      // Enter on an empty list item ends the list (OneNote / Word behavior)
      this.updateSelectedParagraphs((para) => {
        delete para.list;
        delete para.checked;
      });
      return;
    }
    const caret = this.insertPlainText("\n");
    if (!caret) return;
    // Enter at the end of a heading/title continues with a Normal paragraph
    const after = this.serialize();
    const next = after[caret.para];
    if (next && paragraphLength(next) === 0 && next.style && next.style !== "code" && next.style !== "quote") {
      delete next.style;
      this.renderModel(after);
      this.commit();
      this.setDomSelection({ start: caret, end: caret });
    }
  }

  private onClick(ev: MouseEvent): void {
    const target = ev.target as Node | null;
    if (!target) return;
    const para = this.blockIndexOf(target);
    const block = this.blocks()[para];
    if (!block || block.dataset.list !== "check") return;
    const rect = block.getBoundingClientRect();
    const padLeft = parseFloat(getComputedStyle(block).paddingLeft) || 0;
    if (ev.clientX - rect.left > padLeft + 2) return;
    const paragraphs = this.serialize();
    const p = paragraphs[para];
    if (!p) return;
    this.pushHistory();
    if (p.checked) delete p.checked;
    else p.checked = true;
    this.renderModel(paragraphs);
    this.commit();
  }

  private onPaste(ev: ClipboardEvent): void {
    // Paste as plain text so foreign HTML never leaks into the notebook format; Markdown
    // (headings, lists, **bold**, callouts…) is converted to formatting
    const text = ev.clipboardData?.getData("text/plain");
    if (text === undefined) return;
    ev.preventDefault();
    const markdown = markdownFromPaste(text);
    if (markdown !== null) {
      const paragraphs = markdownToParagraphs(markdown);
      if (paragraphs.length > 0) {
        this.insertParagraphs(paragraphs);
        return;
      }
    }
    this.insertPlainText(text);
  }

  /** "# " → heading, "- " → bullet, "**bold**" → bold… applied the moment the marker is typed. */
  private applyTypedMarkdown(): boolean {
    const sel = this.readDomSelection();
    if (!sel || sel.start.para !== sel.end.para || sel.start.offset !== sel.end.offset) return false;
    const paragraphs = this.serialize();
    const para = paragraphs[sel.start.para];
    if (!para) return false;
    const result = applyMarkdownShortcut(para, sel.start.offset);
    if (!result) return false;
    this.pushHistory();
    paragraphs[sel.start.para] = result.paragraph;
    this.renderModel(paragraphs);
    this.commit();
    const caret = { para: sel.start.para, offset: result.caret };
    this.setDomSelection({ start: caret, end: caret });
    return true;
  }

  /** Inserts whole paragraphs (converted Markdown) at the caret, replacing any selection. */
  private insertParagraphs(inserted: RichTextParagraph[]): void {
    const sel = this.currentSelection();
    if (!sel) return;
    this.pushHistory();
    const paragraphs = this.serialize();
    const { start, end } = sel;
    const first = paragraphs[start.para];
    const last = paragraphs[end.para];
    if (!first || !last) return;
    const head = first.runs.slice(0, splitRunsAt(first, start.offset));
    const tail = last.runs.slice(splitRunsAt(last, end.offset));
    const hasHead = head.some((r) => r.text.trim());
    const hasTail = tail.some((r) => r.text);
    // Plain pasted text joins the line it is pasted into; headings, lists and the like stand alone
    const isPlain = (p: RichTextParagraph) =>
      !p.style && !p.list && !p.indent && p.runs.map((r) => r.text).join("") !== "────────────";

    const built = inserted.map((p) => ({ ...p }));
    if (isPlain(built[0])) built[0] = { ...first, runs: mergeRuns([...head, ...built[0].runs]) };
    else if (hasHead) built.unshift({ ...first, runs: mergeRuns(head) });

    let at = built.length - 1;
    const caretOffset = paragraphLength(built[at]);
    if (hasTail) {
      const joins = isPlain(inserted[inserted.length - 1]);
      // One line that joined both ends is still the target line, with its own formatting
      const rest: RichTextParagraph = joins && at === 0 ? built[0] : { ...last, runs: [] };
      rest.runs = mergeRuns(joins ? [...built[at].runs, ...tail] : tail);
      if (rest !== built[0]) {
        // The tick stays where the item's own text begins
        if (hasHead || start.para !== end.para) delete rest.checked;
        else if (isPlain(inserted[0])) delete built[0].checked;
      }
      if (joins) built[at] = rest;
      else built.push(rest);
    }
    const caret = { para: start.para + at, offset: caretOffset };
    paragraphs.splice(start.para, end.para - start.para + 1, ...built);
    this.renderModel(paragraphs);
    this.commit();
    this.setDomSelection({ start: caret, end: caret });
  }

  // ─── DOM rendering & serialization ─────────────────────────────────────────

  private renderModel(paragraphs: RichTextParagraph[]): void {
    this.editable.empty();
    for (const para of paragraphs.length > 0 ? paragraphs : [{ runs: [] }]) {
      const div = this.editable.createDiv();
      if (para.style && para.style !== "normal") div.dataset.style = para.style;
      if (para.list) div.dataset.list = para.list;
      if (para.checked) div.dataset.checked = "true";
      if (para.indent) div.dataset.indent = String(para.indent);
      if (para.align && para.align !== "left") div.dataset.align = para.align;
      const runs = para.runs.filter((r) => r.text);
      if (runs.length === 0) {
        div.createEl("br");
        continue;
      }
      for (const run of runs) {
        // Underline + strikethrough together: nest spans (decorations propagate to descendants)
        const parent = run.underline && run.strike ? div.createSpan({ cls: "ln-rt-underline" }) : div;
        const span = parent.createSpan({ text: run.text });
        if (run.bold) span.addClass("ln-rt-bold");
        if (run.italic) span.addClass("ln-rt-italic");
        if (run.underline && !run.strike) span.addClass("ln-rt-underline");
        if (run.strike) span.addClass("ln-rt-strike");
        if (run.color) {
          span.addClass("ln-rt-color");
          span.setCssProps({ "--ln-run-color": run.color });
        }
        if (run.highlight) {
          span.addClass("ln-rt-hl");
          span.setCssProps({ "--ln-run-hl": run.highlight });
        }
      }
    }
    this.decorateBlocks();
  }

  private normalizeBlocksKeepingCaret(): void {
    const sel = activeDocument.getSelection();
    const anchor = sel?.anchorNode ?? null;
    const anchorOffset = sel?.anchorOffset ?? 0;
    const focus = sel?.focusNode ?? null;
    const focusOffset = sel?.focusOffset ?? 0;
    if (!this.normalizeBlocks()) return;
    // Re-parenting a node collapses live ranges onto its old parent; put the caret back
    if (sel && anchor && focus && this.editable.contains(anchor) && this.editable.contains(focus)) {
      sel.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
    }
  }

  /** Wrap stray top-level nodes (Chrome sometimes leaves text / <br> at root) into block divs. */
  private normalizeBlocks(): boolean {
    let changed = false;
    let pending: Node[] = [];
    const flush = (before: Node | null) => {
      if (pending.length === 0) return;
      changed = true;
      const div = createDiv();
      this.editable.insertBefore(div, before);
      for (const n of pending) div.appendChild(n);
      pending = [];
    };
    const blockTags = ["DIV", "P", "LI", "H1", "H2", "H3", "UL", "OL", "BLOCKQUOTE", "PRE"];
    for (const node of Array.from(this.editable.childNodes)) {
      if (isElement(node) && blockTags.includes(node.tagName)) {
        flush(node);
        if (node.tagName !== "DIV") {
          changed = true;
          // Convert foreign blocks to our div model
          const div = createDiv();
          for (const [k, v] of Object.entries(node.dataset)) if (v !== undefined) div.dataset[k] = v;
          if (node.tagName === "H1") div.dataset.style = "h1";
          if (node.tagName === "H2") div.dataset.style = "h2";
          if (node.tagName === "H3") div.dataset.style = "h3";
          while (node.firstChild) div.appendChild(node.firstChild);
          node.replaceWith(div);
        }
      } else {
        pending.push(node);
      }
    }
    flush(null);
    return changed;
  }

  /** Visual block formatting inside the editor (mirrors the canvas renderer). */
  private decorateBlocks(): void {
    const base = this.editorFontPx();
    let num = 0;
    for (const block of this.blocks()) {
      const style = block.dataset.style as RichParagraphStyle | undefined;
      const list = block.dataset.list;
      const indent = parseInt(block.dataset.indent ?? "0", 10) || 0;
      const size = base * paragraphScale(style);
      const markerLeft = indent * size * 1.4 + (style === "quote" ? 12 : 0);
      const pad = markerLeft + (list ? size * 1.35 : 0);
      block.setCssProps({
        "--ln-block-size": `${size}px`,
        "--ln-block-pad": `${pad}px`,
        "--ln-marker-left": `${markerLeft}px`,
      });
      if (list === "number") {
        num++;
        block.dataset.marker = `${num}.`;
      } else {
        num = 0;
        if (list === "bullet") block.dataset.marker = ["•", "◦", "▪"][indent % 3];
        else if (list === "check") block.dataset.marker = block.dataset.checked === "true" ? "☑" : "☐";
        else delete block.dataset.marker;
      }
    }
  }

  private editorFontPx(): number {
    if (this.opts.frameless) return Math.max(4, this.el.fontSize * this.opts.zoom);
    return Math.max(11, Math.min(64, this.el.fontSize * this.opts.zoom));
  }

  private applyElementLook(): void {
    const fill = this.el.backgroundColor && this.el.backgroundColor !== "transparent" ? this.el.backgroundColor : null;
    const textColor = this.el.color || "#111827";
    const bg = fill ?? (this.opts.frameless ? "transparent" : isLightColor(textColor) ? "#1f2937" : "#fffef8");
    if (this.opts.frameless) {
      // Same padding as the canvas text layout (8 × 6 page units)
      this.editable.setCssProps({
        "--ln-rt-pad-x": `${8 * this.opts.zoom}px`,
        "--ln-rt-pad-y": `${6 * this.opts.zoom}px`,
      });
      this.editable.addClass("is-frameless");
    }
    this.editable.setCssProps({
      "--ln-rt-bg": bg,
      "--ln-rt-fg": textColor,
      "--ln-rt-font": this.el.fontFamily || "sans-serif",
      "--ln-rt-line": String(this.el.lineSpacing ?? 1.38),
    });
    this.editable.toggleClass("is-bold", !!this.el.bold);
    this.editable.toggleClass("is-italic", !!this.el.italic);
    this.decorateBlocks();
  }

  private serialize(): RichTextParagraph[] {
    const baseColor = rgbToHex(getComputedStyle(this.editable).color);
    const paragraphs: RichTextParagraph[] = [];

    for (const block of this.blocks()) {
      const p: RichTextParagraph = { runs: [] };
      const st = block.dataset.style as RichParagraphStyle | undefined;
      if (st && st !== "normal") p.style = st;
      const list = block.dataset.list;
      if (list === "bullet" || list === "number" || list === "check") p.list = list;
      if (block.dataset.checked === "true") p.checked = true;
      const ind = parseInt(block.dataset.indent ?? "0", 10);
      if (ind > 0) p.indent = ind;
      const al = block.dataset.align;
      if (al === "center" || al === "right") p.align = al;

      const walker = activeDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = normalizeText(n.textContent ?? "");
        if (!text) continue;
        const run = this.runStyleFor(n, block, baseColor);
        run.text = text;
        p.runs.push(run);
      }
      p.runs = mergeRuns(p.runs);
      paragraphs.push(p);
    }
    if (paragraphs.length === 0) paragraphs.push({ runs: [] });
    return paragraphs;
  }

  /** Reads run styling from our classes, plus inline styles/tags the browser may create while typing. */
  private runStyleFor(node: Node, block: HTMLElement, baseColor: string | undefined): RichTextRun {
    const run: RichTextRun = { text: "" };
    let bold: boolean | undefined;
    let italic: boolean | undefined;
    let color: string | undefined;
    let highlight: string | undefined;
    let n: Node | null = node.parentNode;
    while (n && n !== block && isElement(n)) {
      const tag = n.tagName;
      const st = n.style;
      if (bold === undefined) {
        if (n.hasClass("ln-rt-bold") || tag === "B" || tag === "STRONG") bold = true;
        else if (st.fontWeight) bold = st.fontWeight === "bold" || st.fontWeight === "bolder" || parseInt(st.fontWeight, 10) >= 600;
      }
      if (italic === undefined) {
        if (n.hasClass("ln-rt-italic") || tag === "I" || tag === "EM") italic = true;
        else if (st.fontStyle) italic = st.fontStyle === "italic" || st.fontStyle === "oblique";
      }
      const deco = `${st.textDecoration} ${st.textDecorationLine}`;
      if (n.hasClass("ln-rt-underline") || tag === "U" || deco.includes("underline")) run.underline = true;
      if (n.hasClass("ln-rt-strike") || tag === "S" || tag === "STRIKE" || tag === "DEL" || deco.includes("line-through")) {
        run.strike = true;
      }
      if (color === undefined) {
        const varColor = st.getPropertyValue("--ln-run-color").trim();
        const c = varColor || st.color || (tag === "FONT" ? n.getAttribute("color") ?? "" : "");
        if (c) color = rgbToHex(c);
      }
      if (highlight === undefined) {
        const varHl = st.getPropertyValue("--ln-run-hl").trim();
        if (varHl) highlight = rgbToHex(varHl) ?? "";
        else if (st.backgroundColor) highlight = rgbToHex(st.backgroundColor) ?? "";
        else if (tag === "MARK") highlight = TEXT_HIGHLIGHT_COLORS[0].color;
      }
      n = n.parentNode;
    }
    if (bold) run.bold = true;
    if (italic) run.italic = true;
    if (color && color !== baseColor) run.color = color;
    if (highlight) run.highlight = highlight;
    return run;
  }

  private commit(): void {
    this.decorateBlocks();
    const paragraphs = this.serialize();
    this.el.paragraphs = paragraphs;
    this.el.content = paragraphsToPlainText(paragraphs);
    this.el.updatedAt = Date.now();
    this.el.height = Math.max(32, Math.ceil(measureRichTextHeight(this.el)));
    this.lastCommitted = { box: this.boxLook(), paragraphs: JSON.stringify(paragraphs), selection: this.currentSelection() };
    this.opts.onChange();
  }
}
