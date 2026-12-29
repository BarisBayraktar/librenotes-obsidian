/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Markdown ⇄ rich text boxes: pasted Markdown becomes formatted paragraphs, Markdown shortcuts
 * typed in a box are applied as you type, and boxes are written back as Markdown for the
 * notebook's companion note. Pure functions (no DOM), unit-tested.
 */

import type { RichParagraphStyle, RichTextParagraph, RichTextRun } from "../types/elements";

const MARK_HIGHLIGHT = "#fde047";
const CODE_HIGHLIGHT = "#e2e8f0";
const LINK_COLOR = "#2563eb";

const CALLOUT_COLORS: Record<string, string> = {
  note: "#2563eb",
  info: "#2563eb",
  todo: "#2563eb",
  abstract: "#0891b2",
  summary: "#0891b2",
  tldr: "#0891b2",
  tip: "#0d9488",
  hint: "#0d9488",
  important: "#0d9488",
  success: "#16a34a",
  check: "#16a34a",
  done: "#16a34a",
  question: "#d97706",
  help: "#d97706",
  faq: "#d97706",
  warning: "#ea580c",
  caution: "#ea580c",
  attention: "#ea580c",
  failure: "#dc2626",
  fail: "#dc2626",
  missing: "#dc2626",
  danger: "#dc2626",
  error: "#dc2626",
  bug: "#dc2626",
  example: "#7c3aed",
  quote: "#64748b",
  cite: "#64748b",
};

// ─── Inline ─────────────────────────────────────────────────────────────────

/** **bold**, *italic*, _italic_, ~~strike~~, ==highlight==, `code`, [text](url), [[link]], \escapes. */
export function parseInlineMarkdown(text: string, base: Partial<RichTextRun> = {}): RichTextRun[] {
  const runs: RichTextRun[] = [];
  const push = (t: string, extra: Partial<RichTextRun> = {}): void => {
    if (!t) return;
    const run: RichTextRun = { ...base, ...extra, text: t };
    const prev = runs[runs.length - 1];
    if (prev && sameStyle(prev, run)) prev.text += t;
    else runs.push(run);
  };
  const patterns: { re: RegExp; apply: (m: RegExpExecArray) => void }[] = [
    { re: /^\\([\\`*_{}[\]()#+\-.!~=<>|$])/, apply: (m) => push(m[1]) },
    // Longer backtick runs hold code that has backticks itself
    { re: /^(`{2,}) ?([^\n]*?[^`\n]) ?\1(?!`)/, apply: (m) => push(m[2], { highlight: CODE_HIGHLIGHT }) },
    { re: /^`([^`\n]+)`/, apply: (m) => push(m[1], { highlight: CODE_HIGHLIGHT }) },
    { re: /^\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/, apply: (m) => runs.push(...parseInlineMarkdown(m[1], { ...base, bold: true, italic: true })) },
    { re: /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/, apply: (m) => runs.push(...parseInlineMarkdown(m[2], { ...base, bold: true })) },
    { re: /^~~(?=\S)([\s\S]*?\S)~~/, apply: (m) => runs.push(...parseInlineMarkdown(m[1], { ...base, strike: true })) },
    { re: /^==(?=\S)([\s\S]*?\S)==/, apply: (m) => runs.push(...parseInlineMarkdown(m[1], { ...base, highlight: MARK_HIGHLIGHT })) },
    { re: /^\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/, apply: (m) => runs.push(...parseInlineMarkdown(m[1], { ...base, italic: true })) },
    { re: /^_(?=\S)([\s\S]*?\S)_(?![\p{L}\p{N}])/u, apply: (m) => runs.push(...parseInlineMarkdown(m[1], { ...base, italic: true })) },
    { re: /^!?\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/, apply: (m) => push(m[1], { color: LINK_COLOR, underline: true }) },
    { re: /^\[\[([^\]\n]+)\]\]/, apply: (m) => push(`[[${m[1]}]]`, { color: LINK_COLOR }) },
  ];
  let i = 0;
  let plain = "";
  const flushPlain = (): void => {
    push(plain);
    plain = "";
  };
  while (i < text.length) {
    const rest = text.slice(i);
    // "_" only opens emphasis at a word start (snake_case stays as typed)
    const prevChar = i > 0 ? text[i - 1] : "";
    let matched = false;
    for (const p of patterns) {
      if (p.re.source.startsWith("^_") && /[\p{L}\p{N}]/u.test(prevChar)) continue;
      const m = p.re.exec(rest);
      if (!m) continue;
      flushPlain();
      p.apply(m);
      i += m[0].length;
      matched = true;
      break;
    }
    if (!matched) {
      plain += text[i];
      i++;
    }
  }
  flushPlain();
  return runs;
}

function sameStyle(a: RichTextRun, b: RichTextRun): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    a.color === b.color &&
    a.highlight === b.highlight
  );
}

// ─── Blocks ─────────────────────────────────────────────────────────────────

function indentLevel(spaces: string): number {
  const width = spaces.replace(/\t/g, "    ").length;
  return Math.min(6, Math.floor(width / 2));
}

/** Whole Markdown documents (pasted text) to rich paragraphs. */
export function markdownToParagraphs(md: string): RichTextParagraph[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: RichTextParagraph[] = [];
  let fence = ""; // the marker that opened the current code block
  let lastWasText = false; // consecutive plain lines join into one paragraph (soft wraps)

  for (const raw of lines) {
    // A backtick in what follows means an inline code span, not the start of a block
    const marker = /^\s*(`{3,}(?=[^`]*$)|~{3,})(.*)$/.exec(raw);
    // A block ends at the same marker, at least as long and alone on its line
    if (marker && (!fence || (marker[1].startsWith(fence) && !marker[2].trim()))) {
      fence = fence ? "" : marker[1];
      lastWasText = false;
      continue;
    }
    if (fence) {
      out.push({ runs: raw ? [{ text: raw }] : [], style: "code" });
      continue;
    }
    if (!raw.trim()) {
      lastWasText = false;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) {
      out.push({ runs: [{ text: "────────────" }] });
      lastWasText = false;
      continue;
    }

    // Quotes and callouts: "> [!note] Title" then "> body"
    const quote = /^\s*((?:>\s?)+)(.*)$/.exec(raw);
    if (quote) {
      const body = quote[2];
      const callout = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(body.trim());
      if (callout) {
        const kind = callout[1].toLowerCase();
        const label = callout[2].trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
        out.push({ runs: parseInlineMarkdown(label, { bold: true, color: CALLOUT_COLORS[kind] ?? CALLOUT_COLORS.note }), style: "quote" });
      } else {
        out.push({ ...blockFromLine(body), style: "quote" });
      }
      lastWasText = false;
      continue;
    }

    const para = blockFromLine(raw);
    const isPlain = !para.style && !para.list;
    const prev = out[out.length - 1];
    if (isPlain && lastWasText && prev && !prev.style && !prev.list) {
      prev.runs.push(...parseInlineMarkdown(` ${raw.trim()}`));
      prev.runs = mergeAdjacent(prev.runs);
    } else {
      out.push(para);
    }
    lastWasText = isPlain;
  }
  return out;
}

function blockFromLine(line: string): RichTextParagraph {
  const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
  if (heading) {
    const level = heading[1].length;
    const style: RichParagraphStyle = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
    return { runs: parseInlineMarkdown(heading[2]), style };
  }
  const task = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
  if (task) {
    return { runs: parseInlineMarkdown(task[3]), list: "check", ...(task[2] !== " " ? { checked: true } : {}), ...indentProp(task[1]) };
  }
  const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
  if (bullet) return { runs: parseInlineMarkdown(bullet[2]), list: "bullet", ...indentProp(bullet[1]) };
  const numbered = /^(\s*)\d{1,9}[.)]\s+(.*)$/.exec(line);
  if (numbered) return { runs: parseInlineMarkdown(numbered[2]), list: "number", ...indentProp(numbered[1]) };
  return { runs: parseInlineMarkdown(line.trim()) };
}

function indentProp(spaces: string): { indent?: number } {
  const n = indentLevel(spaces);
  return n > 0 ? { indent: n } : {};
}

function mergeAdjacent(runs: RichTextRun[]): RichTextRun[] {
  const out: RichTextRun[] = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && sameStyle(prev, r)) prev.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

/** Heuristic: does pasted text use Markdown (so it should be converted rather than kept raw)? */
export function looksLikeMarkdown(text: string): boolean {
  if (/^\s{0,3}(#{1,6}\s|>\s?|[-*+]\s+\S|\d{1,9}[.)]\s+\S|```|~~~)/m.test(text)) return true;
  return /\*\*\S[\s\S]*?\S?\*\*|~~\S[\s\S]*?~~|==\S[\s\S]*?==|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)/.test(text);
}

// ─── Typing shortcuts ───────────────────────────────────────────────────────

export interface ShortcutResult {
  paragraph: RichTextParagraph;
  /** New caret offset inside the paragraph */
  caret: number;
}

const BLOCK_SHORTCUTS: { re: RegExp; apply: (p: RichTextParagraph, m: RegExpExecArray) => void }[] = [
  { re: /^(#{1,3}) $/, apply: (p, m) => (p.style = m[1].length === 1 ? "h1" : m[1].length === 2 ? "h2" : "h3") },
  { re: /^[-*+] \[([ xX]?)\] $|^\[([ xX]?)\] $/, apply: (p, m) => {
    p.list = "check";
    if ((m[1] ?? m[2] ?? "").toLowerCase() === "x") p.checked = true;
  } },
  { re: /^[-*+] $/, apply: (p) => (p.list = "bullet") },
  { re: /^1[.)] $/, apply: (p) => (p.list = "number") },
  { re: /^> $/, apply: (p) => (p.style = "quote") },
  { re: /^```$/, apply: (p) => (p.style = "code") },
];

const INLINE_SHORTCUTS: { re: RegExp; props: Partial<RichTextRun>; open: number; close: number }[] = [
  { re: /\*\*(?=\S)([^*]*?\S)\*\*$/, props: { bold: true }, open: 2, close: 2 },
  { re: /~~(?=\S)([^~]*?\S)~~$/, props: { strike: true }, open: 2, close: 2 },
  { re: /==(?=\S)([^=]*?\S)==$/, props: { highlight: MARK_HIGHLIGHT }, open: 2, close: 2 },
  { re: /(?:^|[^*])\*(?=[^\s*])([^*]*?[^\s*])\*$/, props: { italic: true }, open: 1, close: 1 },
  { re: /`([^`]+)`$/, props: { highlight: CODE_HIGHLIGHT }, open: 1, close: 1 },
];

/**
 * Applies a Markdown shortcut that typing just completed in `para` with the caret at `caret`:
 * a block marker at the start of the paragraph ("# ", "- ", "1. ", "[ ] ", "> ", "```") or an
 * inline span closed right before the caret ("**bold**", "*italic*", "~~x~~", "==x==", "`x`").
 * Returns null when nothing applies.
 */
export function applyMarkdownShortcut(para: RichTextParagraph, caret: number): ShortcutResult | null {
  const text = para.runs.map((r) => r.text).join("");
  const before = text.slice(0, caret);

  if (!para.style && !para.list) {
    for (const s of BLOCK_SHORTCUTS) {
      const m = s.re.exec(before);
      if (!m) continue;
      const next: RichTextParagraph = { ...para, runs: deleteRange(para.runs, 0, caret) };
      s.apply(next, m);
      return { paragraph: next, caret: 0 };
    }
  }

  if (para.style === "code") return null;
  for (const s of INLINE_SHORTCUTS) {
    const m = s.re.exec(before);
    if (!m) continue;
    const inner = m[1];
    const end = caret;
    const start = end - inner.length - s.open - s.close;
    // Close marker first so earlier offsets stay valid
    let runs = deleteRange(para.runs, end - s.close, end);
    runs = deleteRange(runs, start, start + s.open);
    runs = applyRange(runs, start, start + inner.length, s.props);
    return { paragraph: { ...para, runs }, caret: start + inner.length };
  }
  return null;
}

/** Removes characters [from, to) from a run list. */
export function deleteRange(runs: readonly RichTextRun[], from: number, to: number): RichTextRun[] {
  const out: RichTextRun[] = [];
  let pos = 0;
  for (const r of runs) {
    const a = pos;
    const b = pos + r.text.length;
    pos = b;
    if (b <= from || a >= to) {
      out.push({ ...r });
      continue;
    }
    const keep = r.text.slice(0, Math.max(0, from - a)) + r.text.slice(Math.min(r.text.length, to - a));
    if (keep) out.push({ ...r, text: keep });
  }
  return mergeAdjacent(out);
}

/** Sets run properties on characters [from, to). */
export function applyRange(runs: readonly RichTextRun[], from: number, to: number, props: Partial<RichTextRun>): RichTextRun[] {
  const out: RichTextRun[] = [];
  let pos = 0;
  for (const r of runs) {
    const a = pos;
    const b = pos + r.text.length;
    pos = b;
    if (b <= from || a >= to) {
      out.push({ ...r });
      continue;
    }
    const s = Math.max(from, a) - a;
    const e = Math.min(to, b) - a;
    if (s > 0) out.push({ ...r, text: r.text.slice(0, s) });
    out.push({ ...r, ...props, text: r.text.slice(s, e) });
    if (e < r.text.length) out.push({ ...r, text: r.text.slice(e) });
  }
  return mergeAdjacent(out);
}

// ─── Back to Markdown ───────────────────────────────────────────────────────

/**
 * Makes text safe inside the companion note: Obsidian renders HTML and remote images there, so a
 * literal `<img src="https://…">` (say, from an imported document) would load from the internet.
 * Only what would start an HTML tag or a remote image is escaped; "x < y" and [[links]] stay.
 */
export function neutralizeMarkup(text: string): string {
  const escape = (_m: string, slashes: string, rest: string): string => (slashes.length % 2 ? slashes : `${slashes}\\`) + rest;
  return text
    .replace(/(\\*)(<(?:[!?]|\/?[A-Za-z][A-Za-z0-9-]*(?=[\s/>]|$)|$))/g, escape)
    .replace(/!(\\*)(\[(?!\[))/g, (m: string, slashes: string, rest: string) => `!${escape(m, slashes, rest)}`)
    .replace(/^([\s>]*(?:`{3,}|~{3,})\s*)dataviewjs\b/gim, "$1text");
}

/** LaTeX for a `$$…$$` block that nothing inside can close early. */
export function safeDisplayMath(latex: string): string {
  const body = latex
    .trim()
    .replace(/^\$\$([\s\S]*)\$\$$/, "$1")
    .replace(/\n\s*\n/g, "\n")
    .replace(/\${2,}/g, (m) => m.split("").join(" "))
    .replace(/!\[/g, "! [")
    .replace(/<(?=[A-Za-z/!?])/g, "< ")
    .replace(/\\$/, "\\ ");
  return `$$${body}$$`;
}

/** `text` between backtick runs longer than any inside it. */
function codeSpan(text: string): string {
  const t = text.replace(/\s*\n\s*/g, " ").trim();
  const ticks = longestBacktickRun(t);
  if (ticks === 0) return `\`${t}\``;
  const mark = "`".repeat(ticks + 1);
  return `${mark} ${t} ${mark}`;
}

function longestBacktickRun(text: string): number {
  return (text.match(/`+/g) ?? []).reduce((n, m) => Math.max(n, m.length), 0);
}

function runToMarkdown(r: RichTextRun): string {
  // [[links]] go out as typed: escaped, they would be no links in the note
  const escaped = r.text
    .split(/(\[\[[^[\]\n]+\]\])/)
    .map((part, i) => (i % 2 ? part : part.replace(/([\\`*~=[\]])/g, "\\$1")))
    .join("");
  let t = neutralizeMarkup(escaped);
  if (!t.trim()) return t;
  const lead = /^\s*/.exec(t)![0];
  const trail = /\s*$/.exec(t)![0];
  t = t.trim();
  if (r.highlight === CODE_HIGHLIGHT) t = codeSpan(r.text);
  else {
    if (r.highlight) t = `==${t}==`;
    if (r.strike) t = `~~${t}~~`;
    if (r.italic) t = `*${t}*`;
    if (r.bold) t = `**${t}**`;
  }
  return lead + t + trail;
}

/** Rich paragraphs as Markdown (headings, emphasis, highlights, lists, tasks, quotes, code). */
export function paragraphsToMarkdown(paragraphs: readonly RichTextParagraph[], headingOffset = 0): string {
  const h = (level: number): string => "#".repeat(Math.min(6, level + headingOffset));
  const out: string[] = [];
  let n = 0;
  let code: string[] = [];
  const flushCode = (): void => {
    if (code.length === 0) return;
    const fence = "`".repeat(Math.max(3, longestBacktickRun(code.join("\n")) + 1));
    out.push(fence, ...code, fence);
    code = [];
  };
  for (const p of paragraphs) {
    if (p.style === "code") {
      code.push(p.runs.map((r) => r.text).join(""));
      continue;
    }
    flushCode();
    const body = p.runs.map(runToMarkdown).join("");
    const pad = "  ".repeat(p.indent ?? 0);
    if (p.list === "number") n++;
    else n = 0;
    let line: string;
    if (p.list === "bullet") line = `${pad}- ${body}`;
    else if (p.list === "number") line = `${pad}${n}. ${body}`;
    else if (p.list === "check") line = `${pad}- [${p.checked ? "x" : " "}] ${body}`;
    else if (p.style === "title" || p.style === "h1") line = `${h(1)} ${body}`;
    else if (p.style === "h2") line = `${h(2)} ${body}`;
    else if (p.style === "h3") line = `${h(3)} ${body}`;
    else line = pad + body;
    if (p.style === "quote") line = `> ${line}`;
    out.push(line);
  }
  flushCode();
  return out.join("\n");
}
