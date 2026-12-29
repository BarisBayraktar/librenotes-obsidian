/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Markdown (CommonMark + common Obsidian/GFM extensions) → document flow blocks. */

import type { RichParagraphStyle, RichTextParagraph, RichTextRun } from "../types/elements";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import type { FlowBlock } from "./DocumentFlow";

type RunStyle = Omit<RichTextRun, "text">;

/**
 * An inline HTML tag: a real tag name with well-formed attributes, so "x<y and z>w" stays text.
 */
const HTML_TAG =
  /^<\/?(?:a|abbr|article|aside|audio|b|bdi|bdo|big|blockquote|br|button|caption|center|cite|code|col|colgroup|dd|del|details|dfn|div|dl|dt|em|embed|figcaption|figure|font|footer|h[1-6]|header|hr|i|iframe|img|input|ins|kbd|label|li|main|mark|nav|object|ol|p|picture|pre|q|rp|rt|ruby|s|samp|script|section|small|source|span|strike|strong|style|sub|summary|sup|svg|table|tbody|td|tfoot|th|thead|time|tr|tt|u|ul|var|video|wbr)(?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)|\s+(?:hidden|controls|open|checked|disabled|autoplay|loop|muted|allowfullscreen|async|defer|reversed))*\s*\/?>/i;

/**
 * The longest stretch one inline construct is looked for in. Without a bound every opener that is
 * never closed scans the rest of the paragraph, which hangs on large machine-made files.
 */
const MAX_SPAN = 4000;

/** Inline Markdown → styled runs: **bold**, *italic*, ~~strike~~, `code`, [links](…), $math$. */
export function markdownInline(src: string, base: RunStyle = {}): RichTextRun[] {
  const runs: RichTextRun[] = [];
  const push = (text: string, style: RunStyle) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...style, text: "" })) last.text += text;
    else runs.push({ text, ...style });
  };
  const walk = (s: string, style: RunStyle) => {
    let i = 0;
    let plain = "";
    let paren = -1;
    /** The next ")" at or after `from`; only ever searches forward */
    const nextParen = (from: number): number => {
      if (paren < from) paren = s.indexOf(")", from);
      if (paren < 0) paren = s.length;
      return paren < s.length ? paren : -1;
    };
    const flushPlain = () => {
      push(plain, style);
      plain = "";
    };
    while (i < s.length) {
      const rest = s.slice(i, i + MAX_SPAN);
      let m: RegExpExecArray | null;
      if (rest[0] === "\\" && rest.length > 1 && /[\\`*_{}[\]()#+\-.!|~$>]/.test(rest[1])) {
        plain += rest[1];
        i += 2;
      } else if ((m = /^`([^`]+)`/.exec(rest))) {
        flushPlain();
        push(m[1], { ...style, color: style.color ?? "#be185d" });
        i += m[0].length;
      } else if ((m = /^\$([^$\n]+?)\$/.exec(rest)) && !/^\d/.test(rest.slice(m[0].length))) {
        flushPlain();
        push(formatLatexForCanvas(m[1]), { ...style, italic: true });
        i += m[0].length;
      } else if ((m = /^(\*\*|__)(\S(?:[\s\S]*?\S)?)\1/.exec(rest))) {
        flushPlain();
        walk(m[2], { ...style, bold: true });
        i += m[0].length;
      } else if ((m = /^~~(\S(?:[\s\S]*?\S)?)~~/.exec(rest))) {
        flushPlain();
        walk(m[1], { ...style, strike: true });
        i += m[0].length;
      } else if ((m = /^==(\S(?:[\s\S]*?\S)?)==/.exec(rest))) {
        flushPlain();
        walk(m[1], { ...style, highlight: "#fef08a" });
        i += m[0].length;
      } else if ((m = /^(\*|_)(\S(?:[\s\S]*?\S)?)\1(?![\w])/.exec(rest)) && !(m[1] === "_" && /\w$/.test(plain))) {
        flushPlain();
        walk(m[2], { ...style, italic: true });
        i += m[0].length;
      } else if ((m = /^!\[\[([^\]]+)\]\]/.exec(rest))) {
        flushPlain();
        push(`[image: ${m[1].split("|")[0]}]`, { ...style, italic: true, color: "#6b7280" });
        i += m[0].length;
      } else if ((m = /^!\[([^\]]*)\]\(/.exec(rest)) && nextParen(i + m[0].length) >= 0) {
        // Found by position, not by the bounded window: a data: URL can be very long
        const end = nextParen(i + m[0].length);
        flushPlain();
        push(`[image: ${(m[1] || s.slice(i + m[0].length, end)).split("|")[0]}]`, { ...style, italic: true, color: "#6b7280" });
        i = end + 1;
      } else if ((m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(rest))) {
        flushPlain();
        push(m[2] ?? m[1], { ...style, underline: true, color: "#2563eb" });
        i += m[0].length;
      } else if ((m = /^\[([^\]]+)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/.exec(rest))) {
        flushPlain();
        walk(m[1], { ...style, underline: true, color: "#2563eb" });
        i += m[0].length;
      } else if ((m = /^<(https?:\/\/[^>\s]+)>/.exec(rest))) {
        flushPlain();
        push(m[1], { ...style, underline: true, color: "#2563eb" });
        i += m[0].length;
      } else if ((m = HTML_TAG.exec(rest))) {
        i += m[0].length; // inline HTML tags are dropped, their text kept
      } else {
        plain += s[i];
        i++;
      }
    }
    flushPlain();
  };
  walk(src, base);
  return runs;
}

const HEADING_STYLE: RichParagraphStyle[] = ["h1", "h1", "h2", "h3", "h3", "h3", "h3"];

/** Converts a Markdown document to flow blocks. */
export function markdownToBlocks(source: string): { blocks: FlowBlock[]; title: string | null } {
  let text = source.replace(/\r\n?/g, "\n");
  let title: string | null = null;
  // YAML front matter: keep a title if there is one, drop the rest
  const fm = /^---\n([\s\S]*?)\n(---|\.\.\.)\n/.exec(text);
  if (fm) {
    const t = /^title:(.*)$/m.exec(fm[1]);
    if (t) title = t[1].trim().replace(/^["']|["']$/g, "") || null;
    text = text.slice(fm[0].length);
  }
  const lines = text.split("\n");
  const blocks: FlowBlock[] = [];
  let paras: RichTextParagraph[] = [];
  let pending: string[] = [];
  let pendingStyle: Partial<RichTextParagraph> = {};
  const flushPending = () => {
    if (pending.length === 0) return;
    paras.push({ ...pendingStyle, runs: markdownInline(pending.join(" ")) });
    pending = [];
    pendingStyle = {};
  };
  const flushParas = () => {
    flushPending();
    if (paras.length) blocks.push({ kind: "text", paras });
    paras = [];
  };
  // For each line, the first one from there on that closes a formula; a heading or fence ends the search
  const closers = (close: string): Int32Array => {
    const next = new Int32Array(lines.length + 1).fill(-1);
    for (let k = lines.length - 1; k >= 0; k--) {
      next[k] = lines[k].includes(close) ? k : /^\s*(#{1,6}\s|```|~~~)/.test(lines[k]) ? -1 : next[k + 1];
    }
    return next;
  };
  const closes = { $$: closers("$$"), "\\]": closers("\\]") };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    let m: RegExpExecArray | null;

    if (trimmed === "") {
      flushPending();
      continue;
    }
    // Fenced code
    if ((m = /^(\s*)(```+|~~~+)\s*([\w+-]*)/.exec(line))) {
      flushPending();
      const fence = m[2];
      const lang = m[3].toLowerCase();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) body.push(lines[i]);
      if (lang === "math" || lang === "latex" || lang === "tex") {
        flushParas();
        blocks.push({ kind: "math", latex: body.join("\n").trim() });
      } else {
        for (const b of body) paras.push({ style: "code", runs: b ? [{ text: b }] : [] });
      }
      continue;
    }
    // Display math: $$ … $$ (one or several lines) and \[ … \]. Without a closing mark it is just text
    if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const close = trimmed.startsWith("$$") ? "$$" : "\\]";
      let body = trimmed.slice(2);
      let after = "";
      let found = false;
      const same = body.indexOf(close);
      if (same >= 0) {
        after = body.slice(same + 2).trim();
        body = body.slice(0, same);
        // "\[Draft\] agenda" is a line with escaped brackets, not a formula
        found = close === "$$" || /^[.,;:]?$/.test(after);
      } else {
        const end = closes[close][i + 1];
        if (end >= 0) {
          const at = lines[end].indexOf(close);
          after = lines[end].slice(at + 2).trim();
          body = [body, ...lines.slice(i + 1, end), lines[end].slice(0, at)].join("\n");
          i = end;
          found = true;
        }
      }
      if (found) {
        flushParas();
        if (/^[.,;:]$/.test(after)) {
          body += after;
          after = "";
        }
        if (body.trim()) blocks.push({ kind: "math", latex: body.trim() });
        if (after) pending = [after];
        continue;
      }
    }
    // Headings (ATX and setext)
    if ((m = /^(#{1,6})\s+/.exec(trimmed))) {
      flushPending();
      // Closing "#"s are cut by hand: a lazy expression is cubic on long runs of spaces
      let end = trimmed.length;
      while (end > m[0].length && trimmed[end - 1] === "#") end--;
      paras.push({ style: HEADING_STYLE[m[1].length], runs: markdownInline(trimmed.slice(m[0].length, end).trimEnd()) });
      continue;
    }
    if (pending.length > 0 && /^(=+|-+)\s*$/.test(trimmed) && !pendingStyle.list) {
      const style: RichParagraphStyle = trimmed[0] === "=" ? "h1" : "h2";
      paras.push({ style, runs: markdownInline(pending.join(" ")) });
      pending = [];
      continue;
    }
    // Horizontal rule
    if (/^([-*_])(\s*\1){2,}\s*$/.test(trimmed)) {
      flushParas();
      blocks.push({ kind: "rule" });
      continue;
    }
    // Tables: header | --- | rows → tab-separated lines
    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\s*(\|\s*)?:?-{2,}/.test(lines[i + 1])) {
      flushPending();
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      paras.push({ runs: markdownInline(cells(line).join("\t"), { bold: true }) });
      for (i += 2; i < lines.length && lines[i].trim().startsWith("|"); i++) paras.push({ runs: markdownInline(cells(lines[i]).join("\t")) });
      i--;
      continue;
    }
    // Lists (with task checkboxes)
    if ((m = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\[([ xX])\]\s+)?(.*)$/.exec(line))) {
      flushPending();
      const indent = Math.min(6, Math.floor(m[1].replace(/\t/g, "    ").length / 2));
      pending = [m[5]];
      pendingStyle = {
        list: m[4] !== undefined ? "check" : /\d/.test(m[2]) ? "number" : "bullet",
        ...(m[4] !== undefined && m[4] !== " " ? { checked: true } : {}),
        ...(indent > 0 ? { indent } : {}),
      };
      continue;
    }
    // Block quotes / Obsidian callouts
    if ((m = /^>\s?(.*)$/.exec(trimmed))) {
      if (pendingStyle.style !== "quote") flushPending();
      const callout = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(m[1]);
      if (callout) {
        flushPending();
        paras.push({ style: "quote", runs: [{ text: callout[2] || callout[1], bold: true }] });
        continue;
      }
      pendingStyle = { style: "quote" };
      pending.push(m[1]);
      continue;
    }
    // Continuation of a paragraph or list item
    if (pending.length > 0 && pendingStyle.style === "quote") flushPending();
    pending.push(trimmed);
  }
  flushParas();
  return { blocks, title };
}
