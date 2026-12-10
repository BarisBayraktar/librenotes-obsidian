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
  paragraphIsBold,
  paragraphScale,
  paragraphsToPlainText,
} from "../canvas/RichText";

export interface RichTextEditorOptions {
  zoom: number;
  /** Called after every edit (content / formatting) with the element already updated. */
  onChange: () => void;
  /** Escape / explicit finish. */
  onDone: () => void;
}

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

/**
 * OneNote-style WYSIWYG text editor mounted inside the inline editor card.
 * Edits are serialized into `TextElement.paragraphs` (+ a plain-text `content` mirror)
 * which PageRenderer draws on the canvas with identical formatting.
 */
export class RichTextEditor {
  readonly editable: HTMLDivElement;
  private savedRange: Range | null = null;
  private lastHighlight = TEXT_HIGHLIGHT_COLORS[0].color;
  private lastTextColor = "#dc2626";
  private readonly onSelectionChange = () => this.captureSelection();
  private readonly ribbon: HTMLDivElement;
  private styleSelect!: HTMLSelectElement;
  private stateButtons: { cmd: string; btn: HTMLButtonElement }[] = [];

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
    this.loadContent();
    this.applyElementLook();

    this.editable.addEventListener("input", () => this.commit());
    this.editable.addEventListener("keydown", (ev) => this.onKeyDown(ev));
    this.editable.addEventListener("click", (ev) => this.onClick(ev));
    this.editable.addEventListener("paste", (ev) => this.onPaste(ev));
    document.addEventListener("selectionchange", this.onSelectionChange);
  }

  focus(): void {
    this.editable.focus();
    const sel = window.getSelection();
    if (sel && this.editable.lastChild) {
      const r = document.createRange();
      r.selectNodeContents(this.editable);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  }

  // ─── Ribbon ────────────────────────────────────────────────────────────────

  private noFocusSteal(btn: HTMLElement): void {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
  }

  private btn(parent: HTMLElement, label: string, title: string, fn: () => void, extraCls = ""): HTMLButtonElement {
    const b = parent.createEl("button", {
      cls: `ln-rich-btn ${extraCls}`,
      text: label,
      attr: { type: "button", title, "aria-label": title },
    });
    this.noFocusSteal(b);
    b.addEventListener("click", (e) => {
      e.preventDefault();
      fn();
    });
    return b;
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
    fontSel.value = this.el.fontFamily || "sans-serif";
    fontSel.addEventListener("change", () => {
      this.el.fontFamily = fontSel.value;
      this.applyElementLook();
      this.commit();
    });

    const sizeSel = fontG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Font size" } });
    const sizes = [10, 11, 12, 14, 15, 16, 18, 20, 24, 28, 32, 36, 42, 48, 60, 72];
    if (!sizes.includes(this.el.fontSize)) sizes.push(this.el.fontSize);
    sizes.sort((a, b) => a - b);
    for (const sz of sizes) sizeSel.createEl("option", { value: String(sz), text: String(sz) });
    sizeSel.value = String(this.el.fontSize);
    sizeSel.addEventListener("change", () => {
      this.el.fontSize = parseInt(sizeSel.value, 10) || 15;
      this.applyElementLook();
      this.commit();
    });

    // Inline formatting
    const fmtG = this.group(row1);
    const stateBtn = (label: string, title: string, cmd: string, cls: string) => {
      const b = this.btn(fmtG, label, title, () => this.exec(cmd), cls);
      this.stateButtons.push({ cmd, btn: b });
    };
    stateBtn("B", "Bold (Ctrl+B)", "bold", "is-bold");
    stateBtn("I", "Italic (Ctrl+I)", "italic", "is-italic");
    stateBtn("U", "Underline (Ctrl+U)", "underline", "is-underline");
    stateBtn("S", "Strikethrough (Ctrl+-)", "strikeThrough", "is-strike");

    // Highlighter
    const hlG = this.group(row1);
    hlG.addClass("ln-rich-swatches");
    const hlMain = this.btn(hlG, "ab", "Highlight (Ctrl+Alt+H)", () => this.highlight(this.lastHighlight), "ln-rich-hl-main");
    hlMain.style.setProperty("--ln-hl", this.lastHighlight);
    for (const hl of TEXT_HIGHLIGHT_COLORS) {
      const dot = this.btn(hlG, "", `Highlight ${hl.label}`, () => {
        this.lastHighlight = hl.color;
        hlMain.style.setProperty("--ln-hl", hl.color);
        this.highlight(hl.color);
      }, "ln-rich-dot");
      dot.style.backgroundColor = hl.color;
    }
    this.btn(hlG, "⌀", "Remove highlight", () => this.highlight(null), "ln-rich-dot is-none");

    // Text color
    const colG = this.group(row1);
    colG.addClass("ln-rich-swatches");
    const colMain = this.btn(colG, "A", "Font color", () => this.exec("foreColor", this.lastTextColor), "ln-rich-color-main");
    colMain.style.setProperty("--ln-fc", this.lastTextColor);
    const flyout = colG.createDiv({ cls: "ln-rich-flyout" });
    this.btn(colG, "▾", "More font colors", () => flyout.toggleClass("is-open", !flyout.hasClass("is-open")), "ln-rich-caret");
    for (const c of TEXT_COLORS) {
      const dot = this.btn(flyout, "", c, () => {
        this.lastTextColor = c;
        colMain.style.setProperty("--ln-fc", c);
        this.exec("foreColor", c);
        flyout.removeClass("is-open");
      }, "ln-rich-dot");
      dot.style.backgroundColor = c;
    }
    const customCol = flyout.createEl("input", {
      cls: "ln-rich-custom-color",
      attr: { type: "color", value: this.lastTextColor, title: "Custom color" },
    });
    customCol.addEventListener("change", () => {
      this.lastTextColor = customCol.value;
      colMain.style.setProperty("--ln-fc", customCol.value);
      this.restoreSelection();
      this.exec("foreColor", customCol.value);
      flyout.removeClass("is-open");
    });

    // Row 2: paragraph styles, lists, indent, align, box options
    const styleG = this.group(row2);
    this.styleSelect = styleG.createEl("select", { cls: "ln-rich-select", attr: { title: "Paragraph style" } });
    for (const st of PARAGRAPH_STYLES) this.styleSelect.createEl("option", { value: st.id, text: st.label });
    this.styleSelect.addEventListener("change", () => {
      this.restoreSelection();
      const style = this.styleSelect.value as RichParagraphStyle;
      this.forSelectedBlocks((b) => {
        if (style === "normal") delete b.dataset.style;
        else b.dataset.style = style;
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
        this.forSelectedBlocks((b) => {
          if (al === "left") delete b.dataset.align;
          else b.dataset.align = al;
        }),
      );
    }

    const boxG = this.group(row2);
    const spacing = boxG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Line spacing" } });
    for (const v of [1, 1.15, 1.38, 1.6, 2]) spacing.createEl("option", { value: String(v), text: `↕ ${v}` });
    spacing.value = String(this.el.lineSpacing ?? 1.38);
    spacing.addEventListener("change", () => {
      this.el.lineSpacing = parseFloat(spacing.value);
      this.applyElementLook();
      this.commit();
    });
    const fillSel = boxG.createEl("select", { cls: "ln-rich-select is-narrow", attr: { title: "Box fill" } });
    for (const f of BOX_FILLS) fillSel.createEl("option", { value: f.color, text: `▣ ${f.label}` });
    fillSel.value = BOX_FILLS.some((f) => f.color === this.el.backgroundColor)
      ? this.el.backgroundColor
      : "transparent";
    fillSel.addEventListener("change", () => {
      this.el.backgroundColor = fillSel.value;
      this.applyElementLook();
      this.commit();
    });
    this.btn(boxG, "⨯A", "Clear formatting", () => {
      this.exec("removeFormat");
      this.exec("hiliteColor", "transparent");
      this.forSelectedBlocks((b) => {
        delete b.dataset.style;
        delete b.dataset.list;
        delete b.dataset.checked;
        delete b.dataset.indent;
        delete b.dataset.align;
      });
    });
  }

  // ─── Commands ──────────────────────────────────────────────────────────────

  private exec(cmd: string, value?: string): void {
    this.restoreSelection();
    try {
      document.execCommand("styleWithCSS", false, "true");
      document.execCommand(cmd, false, value);
    } catch {
      // execCommand unsupported in this WebView; ignore gracefully
    }
    this.commit();
  }

  private highlight(color: string | null): void {
    this.exec("hiliteColor", color ?? "transparent");
  }

  private captureSelection(): void {
    if (!this.editable.isConnected) {
      document.removeEventListener("selectionchange", this.onSelectionChange);
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    if (this.editable.contains(r.commonAncestorContainer)) {
      this.savedRange = r.cloneRange();
      this.refreshRibbonState();
    }
  }

  private restoreSelection(): void {
    const sel = window.getSelection();
    if (!sel) return;
    if (sel.rangeCount > 0 && this.editable.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    if (this.savedRange) {
      sel.removeAllRanges();
      sel.addRange(this.savedRange);
    } else {
      this.focus();
    }
  }

  private refreshRibbonState(): void {
    for (const { cmd, btn } of this.stateButtons) {
      let on = false;
      try {
        on = document.queryCommandState(cmd);
      } catch {
        on = false;
      }
      btn.toggleClass("is-active", on);
    }
    const block = this.selectedBlocks()[0];
    if (block && this.styleSelect) this.styleSelect.value = block.dataset.style ?? "normal";
  }

  private blockOf(node: Node | null): HTMLElement | null {
    let n: Node | null = node;
    while (n && n.parentNode !== this.editable) n = n.parentNode;
    return n instanceof HTMLElement ? n : null;
  }

  private selectedBlocks(): HTMLElement[] {
    this.normalizeBlocks();
    const sel = window.getSelection();
    const range =
      sel && sel.rangeCount > 0 && this.editable.contains(sel.getRangeAt(0).commonAncestorContainer)
        ? sel.getRangeAt(0)
        : this.savedRange;
    if (!range) return [];
    const start = this.blockOf(range.startContainer === this.editable
      ? this.editable.childNodes[range.startOffset] ?? this.editable.lastChild
      : range.startContainer);
    const end = this.blockOf(range.endContainer === this.editable
      ? this.editable.childNodes[Math.max(0, range.endOffset - 1)] ?? this.editable.lastChild
      : range.endContainer);
    if (!start) return [];
    const out: HTMLElement[] = [];
    let cur: Element | null = start;
    while (cur) {
      if (cur instanceof HTMLElement) out.push(cur);
      if (cur === end || !end) break;
      cur = cur.nextElementSibling;
    }
    return out;
  }

  private forSelectedBlocks(fn: (b: HTMLElement) => void): void {
    const blocks = this.selectedBlocks();
    if (blocks.length === 0) return;
    for (const b of blocks) fn(b);
    this.decorateBlocks();
    this.commit();
  }

  private toggleList(kind: "bullet" | "number" | "check"): void {
    const blocks = this.selectedBlocks();
    const allOn = blocks.length > 0 && blocks.every((b) => b.dataset.list === kind);
    this.forSelectedBlocks((b) => {
      if (allOn) {
        delete b.dataset.list;
        delete b.dataset.checked;
      } else {
        b.dataset.list = kind;
        if (kind !== "check") delete b.dataset.checked;
      }
    });
  }

  private indent(delta: number): void {
    this.forSelectedBlocks((b) => {
      const next = Math.max(0, Math.min(6, (parseInt(b.dataset.indent ?? "0", 10) || 0) + delta));
      if (next === 0) delete b.dataset.indent;
      else b.dataset.indent = String(next);
    });
  }

  private onKeyDown(ev: KeyboardEvent): void {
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
    if (ev.key === "Enter" && !ev.shiftKey) {
      const block = this.selectedBlocks()[0];
      if (block && block.dataset.list && !(block.textContent ?? "").trim()) {
        // Enter on an empty list item ends the list (OneNote / Word behavior)
        ev.preventDefault();
        delete block.dataset.list;
        delete block.dataset.checked;
        this.decorateBlocks();
        this.commit();
        return;
      }
      if (block && block.dataset.style && block.dataset.style !== "code" && block.dataset.style !== "quote") {
        // After a heading, continue with a Normal paragraph
        window.setTimeout(() => {
          const nb = this.selectedBlocks()[0];
          if (nb && nb !== block && !(nb.textContent ?? "").trim()) {
            delete nb.dataset.style;
            this.decorateBlocks();
            this.commit();
          }
        }, 0);
      }
    }
    if (!mod) return;
    const k = ev.key.toLowerCase();
    if (ev.altKey && k === "h") {
      ev.preventDefault();
      this.highlight(this.lastHighlight);
    } else if (ev.altKey && (k === "1" || k === "2" || k === "3")) {
      ev.preventDefault();
      const style = `h${k}` as RichParagraphStyle;
      this.forSelectedBlocks((b) => {
        if (b.dataset.style === style) delete b.dataset.style;
        else b.dataset.style = style;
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
      this.exec("strikeThrough");
    } else if (k === "b" || k === "i" || k === "u") {
      // native contenteditable handles these; refresh after
      window.setTimeout(() => {
        this.commit();
        this.refreshRibbonState();
      }, 0);
    }
  }

  private onClick(ev: MouseEvent): void {
    const block = this.blockOf(ev.target as Node);
    if (!block || block.dataset.list !== "check") return;
    const rect = block.getBoundingClientRect();
    const padLeft = parseFloat(getComputedStyle(block).paddingLeft) || 0;
    if (ev.clientX - rect.left <= padLeft + 2) {
      if (block.dataset.checked === "true") delete block.dataset.checked;
      else block.dataset.checked = "true";
      this.decorateBlocks();
      this.commit();
    }
  }

  private onPaste(ev: ClipboardEvent): void {
    // Paste as plain text so foreign HTML never leaks into the notebook format
    const text = ev.clipboardData?.getData("text/plain");
    if (text === undefined) return;
    ev.preventDefault();
    try {
      document.execCommand("insertText", false, text);
    } catch {
      // ignore
    }
    this.commit();
  }

  // ─── DOM <-> model ─────────────────────────────────────────────────────────

  private loadContent(): void {
    this.editable.empty();
    for (const para of getParagraphs(this.el)) {
      const div = this.editable.createDiv();
      if (para.style && para.style !== "normal") div.dataset.style = para.style;
      if (para.list) div.dataset.list = para.list;
      if (para.checked) div.dataset.checked = "true";
      if (para.indent) div.dataset.indent = String(para.indent);
      if (para.align && para.align !== "left") div.dataset.align = para.align;
      if (para.runs.length === 0 || para.runs.every((r) => !r.text)) {
        div.createEl("br");
        continue;
      }
      for (const run of para.runs) {
        const span = div.createSpan({ text: run.text });
        if (run.bold) span.style.fontWeight = "700";
        if (run.italic) span.style.fontStyle = "italic";
        const deco = [run.underline ? "underline" : "", run.strike ? "line-through" : ""].filter(Boolean);
        if (deco.length) span.style.textDecoration = deco.join(" ");
        if (run.color) span.style.color = run.color;
        if (run.highlight) span.style.backgroundColor = run.highlight;
      }
    }
    if (!this.editable.firstChild) this.editable.createDiv().createEl("br");
    this.decorateBlocks();
  }

  /** Wrap stray top-level nodes (Chrome sometimes leaves text / <br> at root) into block divs. */
  private normalizeBlocks(): void {
    let pending: Node[] = [];
    const flush = (before: Node | null) => {
      if (pending.length === 0) return;
      const div = document.createElement("div");
      this.editable.insertBefore(div, before);
      for (const n of pending) div.appendChild(n);
      pending = [];
    };
    for (const node of Array.from(this.editable.childNodes)) {
      const isBlock =
        node instanceof HTMLElement && ["DIV", "P", "LI", "H1", "H2", "H3", "UL", "OL", "BLOCKQUOTE", "PRE"].includes(node.tagName);
      if (isBlock) {
        flush(node);
        if (node instanceof HTMLElement && node.tagName !== "DIV") {
          // Convert foreign blocks to our div model
          const div = document.createElement("div");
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
  }

  /** Visual block formatting inside the editor (mirrors the canvas renderer). */
  private decorateBlocks(): void {
    const base = this.editorFontPx();
    let num = 0;
    for (const child of Array.from(this.editable.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const style = child.dataset.style as RichParagraphStyle | undefined;
      const list = child.dataset.list;
      const indent = parseInt(child.dataset.indent ?? "0", 10) || 0;
      const size = base * paragraphScale(style);
      child.style.fontSize = `${size}px`;
      child.style.fontWeight = paragraphIsBold(style) ? "700" : "";
      child.style.fontStyle = style === "quote" ? "italic" : "";
      child.style.fontFamily = style === "code" ? "ui-monospace, Menlo, Consolas, monospace" : "";
      child.style.textAlign = child.dataset.align ?? "";
      const markerW = list ? size * 1.35 : 0;
      child.style.paddingLeft = `${indent * size * 1.4 + markerW + (style === "quote" ? 12 : 0)}px`;
      child.style.setProperty("--ln-marker-left", `${indent * size * 1.4 + (style === "quote" ? 12 : 0)}px`);
      if (list === "number") {
        num++;
        child.dataset.marker = `${num}.`;
      } else {
        num = 0;
        if (list === "bullet") child.dataset.marker = ["•", "◦", "▪"][indent % 3];
        else if (list === "check") child.dataset.marker = child.dataset.checked === "true" ? "☑" : "☐";
        else delete child.dataset.marker;
      }
    }
  }

  private editorFontPx(): number {
    return Math.max(11, Math.min(64, this.el.fontSize * this.opts.zoom));
  }

  private applyElementLook(): void {
    const fill = this.el.backgroundColor && this.el.backgroundColor !== "transparent" ? this.el.backgroundColor : null;
    const textColor = this.el.color || "#111827";
    const bg = fill ?? (isLightColor(textColor) ? "#1f2937" : "#fffef8");
    this.editable.style.backgroundColor = bg;
    this.editable.style.color = textColor;
    this.editable.style.fontFamily = this.el.fontFamily || "sans-serif";
    this.editable.style.lineHeight = String(this.el.lineSpacing ?? 1.38);
    this.editable.style.fontWeight = this.el.bold ? "700" : "";
    this.editable.style.fontStyle = this.el.italic ? "italic" : "";
    this.decorateBlocks();
  }

  private serialize(): RichTextParagraph[] {
    this.normalizeBlocks();
    const baseColor = rgbToHex(getComputedStyle(this.editable).color);
    const paragraphs: RichTextParagraph[] = [];

    for (const block of Array.from(this.editable.children)) {
      if (!(block instanceof HTMLElement)) continue;
      const makePara = (): RichTextParagraph => {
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
        return p;
      };
      let para = makePara();
      const blockBold = paragraphIsBold(block.dataset.style as RichParagraphStyle | undefined);

      const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = (node.textContent ?? "").replace(/ /g, " ").replace(/​/g, "");
          if (!text) return;
          const run = this.runStyleFor(node, block, baseColor, blockBold);
          run.text = text;
          para.runs.push(run);
          return;
        }
        if (node instanceof HTMLElement && node.tagName === "BR") {
          // A <br> that is not the trailing placeholder splits the paragraph (Shift+Enter)
          const isTrailing = !node.nextSibling && node.parentNode === block;
          if (!isTrailing) {
            paragraphs.push(para);
            para = makePara();
            if (para.list === "number") para.list = undefined;
          }
          return;
        }
        for (const c of Array.from(node.childNodes)) walk(c);
      };
      for (const c of Array.from(block.childNodes)) walk(c);
      paragraphs.push(para);
    }

    // Merge adjacent runs with identical styling
    for (const p of paragraphs) {
      const merged: RichTextRun[] = [];
      for (const r of p.runs) {
        const prev = merged[merged.length - 1];
        if (
          prev &&
          !!prev.bold === !!r.bold &&
          !!prev.italic === !!r.italic &&
          !!prev.underline === !!r.underline &&
          !!prev.strike === !!r.strike &&
          prev.color === r.color &&
          prev.highlight === r.highlight
        ) {
          prev.text += r.text;
        } else merged.push({ ...r });
      }
      p.runs = merged;
    }
    // Drop trailing empty paragraphs beyond the first
    while (paragraphs.length > 1 && paragraphs[paragraphs.length - 1].runs.length === 0 && !paragraphs[paragraphs.length - 1].list) {
      paragraphs.pop();
    }
    return paragraphs;
  }

  private runStyleFor(node: Node, block: HTMLElement, baseColor: string | undefined, blockBold: boolean): RichTextRun {
    const run: RichTextRun = { text: "" };
    let bold: boolean | undefined;
    let italic: boolean | undefined;
    let color: string | undefined;
    let highlight: string | undefined;
    let n: Node | null = node.parentNode;
    while (n && n !== block && n instanceof HTMLElement) {
      const tag = n.tagName;
      const st = n.style;
      if (bold === undefined) {
        if (tag === "B" || tag === "STRONG") bold = true;
        else if (st.fontWeight) bold = st.fontWeight === "bold" || st.fontWeight === "bolder" || parseInt(st.fontWeight, 10) >= 600;
      }
      if (italic === undefined) {
        if (tag === "I" || tag === "EM") italic = true;
        else if (st.fontStyle) italic = st.fontStyle === "italic" || st.fontStyle === "oblique";
      }
      const deco = `${st.textDecoration} ${st.textDecorationLine}`;
      if (tag === "U" || deco.includes("underline")) run.underline = true;
      if (tag === "S" || tag === "STRIKE" || tag === "DEL" || deco.includes("line-through")) run.strike = true;
      if (color === undefined) {
        const c = st.color || (tag === "FONT" ? n.getAttribute("color") ?? "" : "");
        if (c) color = rgbToHex(c);
      }
      if (highlight === undefined) {
        if (st.backgroundColor) {
          const h = rgbToHex(st.backgroundColor);
          highlight = h ?? "";
        } else if (tag === "MARK") highlight = TEXT_HIGHLIGHT_COLORS[0].color;
      }
      n = n.parentNode;
    }
    // Bold coming only from a heading style is a paragraph property, not a run property
    if (bold && !blockBold) run.bold = true;
    if (bold === true && blockBold) run.bold = undefined;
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
    this.opts.onChange();
  }
}
