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
    const flushPlain = () => {
      push(plain, style);
      plain = "";
    };
    while (i < s.length) {
      const rest = s.slice(i);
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
      } else if ((m = /^!\[\[([^\]]+)\]\]/.exec(rest)) || (m = /^!\[([^\]]*)\]\(([^)]*)\)/.exec(rest))) {
        flushPlain();
        push(`[image: ${(m[1] || m[2] || "").split("|")[0]}]`, { ...style, italic: true, color: "#6b7280" });
        i += m[0].length;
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
    const t = /^title:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]);
    if (t) title = t[1];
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
    // Display math: $$ … $$ (one or several lines) and \[ … \]
    if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const close = trimmed.startsWith("$$") ? "$$" : "\\]";
      let body = trimmed.slice(2);
      if (body.trimEnd().endsWith(close) && body.length >= 2) {
        body = body.trimEnd().slice(0, -2);
      } else {
        const parts = [body];
        for (i++; i < lines.length; i++) {
          const l = lines[i];
          const at = l.indexOf(close);
          if (at >= 0) {
            parts.push(l.slice(0, at));
            break;
          }
          parts.push(l);
        }
        body = parts.join("\n");
      }
      flushParas();
      if (body.trim()) blocks.push({ kind: "math", latex: body.trim() });
      continue;
    }
    // Headings (ATX and setext)
    if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(trimmed))) {
      flushPending();
      paras.push({ style: HEADING_STYLE[m[1].length], runs: markdownInline(m[2]) });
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
    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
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
