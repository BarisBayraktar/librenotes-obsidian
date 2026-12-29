/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * LaTeX source (.tex) → document flow blocks. Not a TeX engine: it reads the common document
 * structure (title, sections, paragraphs, lists, display/inline math, tables, verbatim) so a
 * paper or problem set arrives as editable text and equations. Macros it does not know keep
 * their argument text.
 */

import type { RichParagraphStyle, RichTextParagraph, RichTextRun } from "../types/elements";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import type { FlowBlock } from "./DocumentFlow";

type RunStyle = Omit<RichTextRun, "text">;

const MATH_ENVS = new Set([
  "equation", "equation*", "align", "align*", "alignat", "alignat*", "gather", "gather*", "multline", "multline*",
  "flalign", "flalign*", "eqnarray", "eqnarray*", "displaymath", "math",
]);
const LIST_ENVS = new Set(["itemize", "enumerate", "description", "compactitem", "compactenum"]);
const VERBATIM_ENVS = new Set(["verbatim", "verbatim*", "lstlisting", "minted", "Verbatim"]);
const THEOREM_ENVS = new Set([
  "theorem", "lemma", "proposition", "corollary", "definition", "example", "remark", "proof", "exercise", "problem", "solution", "claim", "note",
]);
const SECTION_STYLE: Record<string, RichParagraphStyle> = {
  part: "title", chapter: "title", section: "h1", subsection: "h2", subsubsection: "h3", paragraph: "h3", subparagraph: "h3",
};
const SYMBOLS: Record<string, string> = {
  LaTeX: "LaTeX", TeX: "TeX", ldots: "…", dots: "…", textendash: "–", textemdash: "—", S: "§", P: "¶", copyright: "©",
  textbackslash: "\\", textasciitilde: "~", textdegree: "°", degree: "°", ss: "ß", ae: "æ", oe: "œ", o: "ø", aa: "å", i: "ı",
  quad: " ", qquad: "  ", newline: "\n", linebreak: "\n", par: "\n\n", noindent: "", centering: "", today: new Date().toLocaleDateString(),
};

/** \verb|…| and \lstinline|…| at `at`: the text between the delimiters and the index after it. */
function readVerb(s: string, at: number): { body: string; end: number } | null {
  const head = /\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?)(?![a-zA-Z*[])/y;
  head.lastIndex = at;
  if (!head.test(s)) return null;
  const open = head.lastIndex;
  const delimiter = s[open];
  if (delimiter === undefined || /\s/.test(delimiter)) return null;
  const close = s.indexOf(delimiter === "{" ? "}" : delimiter, open + 1);
  return close < 0 ? null : { body: s.slice(open + 1, close), end: close + 1 };
}

/** Strips comments (unescaped %) while keeping line structure; in verbatim text "%" is just a character. */
function stripComments(src: string): string {
  const literal = /\\begin\{(verbatim\*?|Verbatim|lstlisting|minted)\}|\\(?:url|href)\{[^}]*\}/y;
  let until = ""; // the \end that closes the verbatim environment we are inside
  return src
    .split("\n")
    .map((line) => {
      let i = 0;
      if (until) {
        const at = line.indexOf(until);
        if (at < 0) return line;
        i = at + until.length;
        until = "";
      }
      for (; i < line.length; i++) {
        if (line[i] === "%") return line.slice(0, i);
        if (line[i] !== "\\") continue;
        literal.lastIndex = i;
        const env = literal.exec(line);
        const verb = env ? null : readVerb(line, i);
        if (verb) i = verb.end - 1;
        else if (!env) i++;
        else if (!env[1]) i = literal.lastIndex - 1;
        else {
          until = `\\end{${env[1]}}`;
          const at = line.indexOf(until, literal.lastIndex);
          if (at < 0) return line;
          i = at + until.length - 1;
          until = "";
        }
      }
      return line;
    })
    .join("\n");
}

/** Splits a table row on unescaped "&" (no lookbehind: older iOS cannot run it). */
function splitCells(row: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && i + 1 < row.length) {
      cur += row[i] + row[i + 1];
      i++;
    } else if (row[i] === "&") {
      out.push(cur);
      cur = "";
    } else cur += row[i];
  }
  out.push(cur);
  return out;
}

/** Reads a balanced {…} group starting at s[i] === "{"; returns content and the index after it. */
function readGroup(s: string, i: number): { body: string; end: number } | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "\\") {
      j++;
      continue;
    }
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
  }
  return { body: s.slice(i + 1), end: s.length };
}

function skipSpaces(s: string, i: number): number {
  while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
  return i;
}

/** Reads an optional [..] argument. */
function readOptional(s: string, i: number): { body: string; end: number } | null {
  const k = skipSpaces(s, i);
  if (s[k] !== "[") return null;
  let depth = 0;
  for (let j = k; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}") depth--;
    else if (s[j] === "]" && depth === 0) return { body: s.slice(k + 1, j), end: j + 1 };
  }
  return null;
}

/** Inline LaTeX → styled runs (text-mode macros, inline math, quotes, dashes, escapes). */
export function latexInline(src: string, base: RunStyle = {}): RichTextRun[] {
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
    const flush = () => {
      push(plain, style);
      plain = "";
    };
    while (i < s.length) {
      const c = s[i];
      const verb = c === "\\" ? readVerb(s, i) : null;
      if (verb) {
        plain += verb.body;
        i = verb.end;
        continue;
      }
      if (c === "$" || (c === "\\" && s[i + 1] === "(")) {
        const close = c === "$" ? "$" : "\\)";
        const start = c === "$" ? i + 1 : i + 2;
        const end = s.indexOf(close, start);
        if (end < 0) {
          plain += s.slice(i);
          break;
        }
        flush();
        push(formatLatexForCanvas(s.slice(start, end).trim()), { ...style, italic: true });
        i = end + close.length;
        continue;
      }
      if (c === "\\") {
        const m = /^\\([a-zA-Z@]+\*?|.)/.exec(s.slice(i));
        if (!m) {
          i++;
          continue;
        }
        const name = m[1];
        let j = i + m[0].length;
        if (name.length === 1 && !/[a-zA-Z]/.test(name)) {
          // Escapes: \% \& \$ \# \_ \{ \} \\ and accent/spacing commands
          if (name === "\\") {
            flush();
            push("\n", style);
            const opt = readOptional(s, j);
            i = opt ? opt.end : j;
            continue;
          }
          if (",;:! ".includes(name)) plain += " ";
          else if ("'`^\"~=.".includes(name)) {
            const g = readGroup(s, skipSpaces(s, j));
            if (g) {
              plain += g.body;
              j = g.end;
            }
          } else plain += name;
          i = j;
          continue;
        }
        const k = skipSpaces(s, j);
        const g = readGroup(s, k);
        const arg = (style2: RunStyle) => {
          if (!g) return;
          flush();
          walk(g.body, style2);
          j = g.end;
        };
        switch (name) {
          case "textbf": case "bf": case "mathbf": case "bfseries":
            if (g) arg({ ...style, bold: true });
            else style = { ...style, bold: true };
            break;
          case "emph": case "textit": case "textsl": case "it": case "itshape": case "em":
            if (g) arg({ ...style, italic: true });
            else style = { ...style, italic: true };
            break;
          case "underline": case "uline":
            arg({ ...style, underline: true });
            break;
          case "sout": case "st":
            arg({ ...style, strike: true });
            break;
          case "texttt": case "textsc": case "textrm": case "textsf": case "textnormal": case "mbox": case "text": case "textup": case "hbox": case "makebox":
            arg(style);
            break;
          case "url":
            arg({ ...style, underline: true, color: "#2563eb" });
            break;
          case "href": {
            if (g) {
              const g2 = readGroup(s, skipSpaces(s, g.end));
              flush();
              walk(g2 ? g2.body : g.body, { ...style, underline: true, color: "#2563eb" });
              j = g2 ? g2.end : g.end;
            }
            break;
          }
          case "footnote":
            if (g) {
              flush();
              push(" (", style);
              walk(g.body, style);
              push(")", style);
              j = g.end;
            }
            break;
          case "cite": case "citep": case "citet": case "ref": case "eqref": case "autoref": case "cref": case "Cref": case "pageref": {
            const opt = readOptional(s, j);
            const gg = readGroup(s, skipSpaces(s, opt ? opt.end : j));
            if (gg) {
              plain += name === "eqref" ? `(${gg.body})` : `[${gg.body}]`;
              j = gg.end;
            }
            break;
          }
          case "label": case "index": case "vspace": case "hspace": case "vspace*": case "hspace*": case "includegraphics": case "setlength": case "addtocounter": case "setcounter":
            {
              const opt = readOptional(s, j);
              const gg = readGroup(s, skipSpaces(s, opt ? opt.end : j));
              j = gg ? gg.end : j;
              if (name === "includegraphics" && gg) {
                flush();
                push(`[figure: ${gg.body}]`, { ...style, italic: true, color: "#6b7280" });
              }
              // \setlength{\x}{y}: drop the second argument too
              if (name === "setlength" || name === "addtocounter" || name === "setcounter") {
                const g3 = readGroup(s, skipSpaces(s, j));
                if (g3) j = g3.end;
              }
            }
            break;
          case "textcolor": case "color": {
            const g2 = g ? readGroup(s, skipSpaces(s, g.end)) : null;
            if (name === "textcolor" && g && g2) {
              flush();
              walk(g2.body, style);
              j = g2.end;
            } else if (g) j = g.end;
            break;
          }
          default:
            if (name in SYMBOLS) plain += SYMBOLS[name];
            else if (g) arg(style); // unknown macro: keep its argument text
        }
        i = j;
        continue;
      }
      if (c === "{" || c === "}") {
        i++;
        continue;
      }
      if (c === "~") {
        plain += " ";
        i++;
        continue;
      }
      if (s.startsWith("---", i)) {
        plain += "—";
        i += 3;
        continue;
      }
      if (s.startsWith("--", i)) {
        plain += "–";
        i += 2;
        continue;
      }
      if (s.startsWith("``", i)) {
        plain += "“";
        i += 2;
        continue;
      }
      if (s.startsWith("''", i)) {
        plain += "”";
        i += 2;
        continue;
      }
      plain += c === "\n" ? " " : c;
      i++;
    }
    flush();
  };
  walk(src, base);
  // Collapse runs of whitespace (TeX treats them as one space)
  for (const r of runs) if (r.text !== "\n") r.text = r.text.replace(/[ \t]+/g, " ");
  return runs;
}

/** Splits runs on explicit line breaks into paragraphs that share a template. */
function toParagraphs(runs: RichTextRun[], template: Partial<RichTextParagraph>): RichTextParagraph[] {
  const out: RichTextParagraph[] = [];
  let cur: RichTextParagraph = { ...template, runs: [] };
  for (const r of runs) {
    const pieces = r.text.split("\n");
    pieces.forEach((piece, k) => {
      if (k > 0) {
        out.push(cur);
        cur = { ...template, runs: [], list: undefined };
      }
      if (piece) cur.runs.push({ ...r, text: piece });
    });
  }
  out.push(cur);
  // Trim leading/trailing spaces of each paragraph
  for (const p of out) {
    if (p.runs.length) {
      p.runs[0].text = p.runs[0].text.replace(/^\s+/, "");
      const last = p.runs[p.runs.length - 1];
      last.text = last.text.replace(/\s+$/, "");
      p.runs = p.runs.filter((r) => r.text.length > 0);
    }
  }
  return out.filter((p, i) => p.runs.length > 0 || (i > 0 && i < out.length - 1));
}

interface Meta {
  title?: string;
  author?: string;
  date?: string;
}

/** Converts a LaTeX document to flow blocks. */
export function latexToBlocks(source: string): { blocks: FlowBlock[]; title: string | null } {
  const src = stripComments(source.replace(/\r\n?/g, "\n"));
  const meta: Meta = {};
  for (const key of ["title", "author", "date"] as const) {
    const at = src.search(new RegExp(`\\\\${key}\\s*(\\[[^\\]]*\\])?\\s*\\{`));
    if (at >= 0) {
      const g = readGroup(src, src.indexOf("{", at));
      if (g) meta[key] = g.body;
    }
  }
  const beginDoc = src.indexOf("\\begin{document}");
  const endDoc = src.indexOf("\\end{document}");
  const body = beginDoc >= 0 ? src.slice(beginDoc + "\\begin{document}".length, endDoc > beginDoc ? endDoc : undefined) : src;

  const blocks: FlowBlock[] = [];
  let paras: RichTextParagraph[] = [];
  let text = "";
  let textTemplate: Partial<RichTextParagraph> = {};
  const flushText = () => {
    if (text.trim()) paras.push(...toParagraphs(latexInline(text), textTemplate));
    text = "";
    textTemplate = {};
  };
  const flushParas = () => {
    flushText();
    if (paras.length) blocks.push({ kind: "text", paras, fontSize: 11.5 });
    paras = [];
  };
  const listStack: { kind: "bullet" | "number"; description: boolean }[] = [];
  const titleBlock = () => {
    flushText();
    if (meta.title) paras.push(...toParagraphs(latexInline(meta.title), { style: "title", align: "center" }));
    if (meta.author) paras.push(...toParagraphs(latexInline(meta.author.replace(/\\and/g, ", ")), { align: "center" }));
    const date = meta.date === undefined ? new Date().toLocaleDateString() : meta.date;
    if (date.trim()) paras.push(...toParagraphs(latexInline(date), { align: "center" }));
    paras.push({ runs: [] });
  };

  let i = 0;
  while (i < body.length) {
    const rest = body.slice(i);
    let m: RegExpExecArray | null;

    // Paragraph break
    if ((m = /^\n[ \t]*\n\s*/.exec(rest))) {
      flushText();
      i += m[0].length;
      continue;
    }
    // Display math: \[ … \], $$ … $$
    if (rest.startsWith("\\[") || rest.startsWith("$$")) {
      const close = rest.startsWith("\\[") ? "\\]" : "$$";
      const end = body.indexOf(close, i + 2);
      const latex = body.slice(i + 2, end < 0 ? body.length : end).trim();
      flushParas();
      if (latex) blocks.push({ kind: "math", latex });
      i = end < 0 ? body.length : end + 2;
      continue;
    }
    if ((m = /^\\begin\{([^}]+)\}/.exec(rest))) {
      const env = m[1];
      const endTag = `\\end{${env}}`;
      const contentStart = i + m[0].length;
      if (MATH_ENVS.has(env)) {
        const end = body.indexOf(endTag, contentStart);
        let latex = body.slice(contentStart, end < 0 ? body.length : end);
        latex = latex.replace(/\\label\{[^}]*\}/g, "").replace(/\\(no)?nonumber|\\notag/g, "").trim();
        flushParas();
        if (latex) blocks.push({ kind: "math", latex });
        i = end < 0 ? body.length : end + endTag.length;
        continue;
      }
      if (VERBATIM_ENVS.has(env)) {
        const end = body.indexOf(endTag, contentStart);
        let code = body.slice(contentStart, end < 0 ? body.length : end);
        code = code.replace(/^\[[^\]]*\]/, "").replace(/^\{[^}]*\}/, "").replace(/^\n/, "");
        const tail = code.indexOf("\n", code.trimEnd().length);
        if (tail >= 0) code = code.slice(0, tail);
        flushText();
        for (const line of code.split("\n")) paras.push({ style: "code", runs: line ? [{ text: line }] : [] });
        i = end < 0 ? body.length : end + endTag.length;
        continue;
      }
      if (env === "tabular" || env === "tabular*" || env === "tabularx" || env === "longtable" || env === "array") {
        const end = body.indexOf(endTag, contentStart);
        let table = body.slice(contentStart, end < 0 ? body.length : end);
        // Drop the column spec ({lcr}, {|c|c|}; tabular* and tabularx also take a width)
        for (let n = 0; n < (env === "tabular" || env === "longtable" || env === "array" ? 1 : 2); n++) {
          const g = readGroup(table, skipSpaces(table, 0));
          if (g) table = table.slice(g.end);
        }
        flushText();
        const rows = table.replace(/\\(hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, "").split(/\\\\(?:\[[^\]]*\])?/);
        for (const row of rows) {
          const cells = splitCells(row).map((c) => c.trim());
          if (cells.every((c) => !c)) continue;
          const runs: RichTextRun[] = [];
          cells.forEach((c, k) => {
            if (k > 0) runs.push({ text: "\t" });
            runs.push(...latexInline(c));
          });
          paras.push({ runs: runs.filter((r) => r.text) });
        }
        i = end < 0 ? body.length : end + endTag.length;
        continue;
      }
      if (LIST_ENVS.has(env)) {
        flushText();
        listStack.push({ kind: env.includes("enum") ? "number" : "bullet", description: env === "description" });
        i = contentStart;
        const opt = readOptional(body, i);
        if (opt) i = opt.end;
        continue;
      }
      if (env === "abstract") {
        flushText();
        paras.push({ style: "h3", align: "center", runs: [{ text: "Abstract" }] });
        i = contentStart;
        continue;
      }
      if (THEOREM_ENVS.has(env)) {
        flushText();
        const opt = readOptional(body, contentStart);
        const label = env.charAt(0).toUpperCase() + env.slice(1);
        text = "";
        textTemplate = {};
        paras.push({ runs: [{ text: `${label}${opt ? ` (${opt.body})` : ""}.`, bold: true, italic: env === "proof" }] });
        i = opt ? opt.end : contentStart;
        continue;
      }
      if (env === "quote" || env === "quotation" || env === "verse") {
        flushText();
        textTemplate = { style: "quote" };
        i = contentStart;
        continue;
      }
      if (env === "figure" || env === "figure*" || env === "table" || env === "table*" || env === "center" || env === "minipage" || env === "flushleft" || env === "flushright") {
        flushText();
        i = contentStart;
        const opt = readOptional(body, i);
        if (opt) i = opt.end;
        if (env === "minipage") {
          const g = readGroup(body, skipSpaces(body, i));
          if (g) i = g.end;
        }
        continue;
      }
      // Unknown environment: keep its contents
      i = contentStart;
      continue;
    }
    if ((m = /^\\end\{([^}]+)\}/.exec(rest))) {
      const env = m[1];
      if (LIST_ENVS.has(env)) {
        flushText();
        listStack.pop();
      } else if (env === "quote" || env === "quotation" || env === "verse" || THEOREM_ENVS.has(env) || env === "abstract") {
        flushText();
        if (env === "proof") paras.push({ align: "right", runs: [{ text: "∎" }] });
      }
      i += m[0].length;
      continue;
    }
    if ((m = /^\\item\b\s*/.exec(rest))) {
      flushText();
      const top = listStack[listStack.length - 1];
      i += m[0].length;
      const opt = readOptional(body, i - m[0].length + 5);
      textTemplate = {
        list: top?.description ? undefined : top?.kind ?? "bullet",
        ...(listStack.length > 1 ? { indent: listStack.length - 1 } : {}),
      };
      if (opt) {
        i = opt.end;
        text = `\\textbf{${opt.body}} `;
      }
      continue;
    }
    if ((m = /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*/.exec(rest))) {
      const opt = readOptional(body, i + m[0].length);
      const g = readGroup(body, skipSpaces(body, opt ? opt.end : i + m[0].length));
      if (g) {
        flushText();
        if (m[1] === "chapter" || m[1] === "part") {
          flushParas();
          blocks.push({ kind: "pagebreak" });
        }
        paras.push(...toParagraphs(latexInline(g.body), { style: SECTION_STYLE[m[1]] }));
        i = g.end;
        continue;
      }
    }
    if ((m = /^\\maketitle\b/.exec(rest))) {
      titleBlock();
      i += m[0].length;
      continue;
    }
    if ((m = /^\\(newpage|clearpage|cleardoublepage|pagebreak)\b(\[[^\]]*\])?/.exec(rest))) {
      flushParas();
      blocks.push({ kind: "pagebreak" });
      i += m[0].length;
      continue;
    }
    if ((m = /^\\(tableofcontents|listoffigures|listoftables|bibliographystyle|bibliography|printbibliography|thispagestyle|pagestyle|label|caption\*?)\b\s*/.exec(rest))) {
      const opt = readOptional(body, i + m[0].length);
      const g = readGroup(body, skipSpaces(body, opt ? opt.end : i + m[0].length));
      if (m[1].startsWith("caption") && g) {
        flushText();
        paras.push(...toParagraphs(latexInline(g.body, { italic: true }), { align: "center" }));
      }
      i = g ? g.end : i + m[0].length;
      continue;
    }
    if ((m = /^\\includegraphics\s*/.exec(rest))) {
      const opt = readOptional(body, i + m[0].length);
      const g = readGroup(body, skipSpaces(body, opt ? opt.end : i + m[0].length));
      flushText();
      paras.push({ align: "center", runs: [{ text: `[figure: ${g?.body ?? "image"}]`, italic: true, color: "#6b7280" }] });
      i = g ? g.end : i + m[0].length;
      continue;
    }
    // Everything else is paragraph text (inline macros handled by latexInline)
    if (body[i] === "\\") {
      // \verb text goes across whole, so a "$" or "{" inside it means nothing here
      const verb = readVerb(body, i);
      if (verb) {
        text += body.slice(i, verb.end);
        i = verb.end;
        continue;
      }
      const cmd = /^\\([a-zA-Z@]+\*?|.)/.exec(rest);
      const len = cmd ? cmd[0].length : 1;
      text += body.slice(i, i + len);
      i += len;
      // Keep the macro's argument groups with it so latexInline sees them whole
      while (body[i] === "{" || (body[i] === "[" && cmd && /^[a-zA-Z]/.test(cmd[1]))) {
        if (body[i] === "{") {
          const g = readGroup(body, i);
          if (!g) break;
          text += body.slice(i, g.end);
          i = g.end;
        } else {
          const opt = readOptional(body, i);
          if (!opt) break;
          text += body.slice(i, opt.end);
          i = opt.end;
        }
      }
      continue;
    }
    if (body[i] === "$") {
      // Inline math: copy verbatim up to the closing $
      const end = body.indexOf("$", i + 1);
      text += body.slice(i, end < 0 ? body.length : end + 1);
      i = end < 0 ? body.length : end + 1;
      continue;
    }
    text += body[i];
    i++;
  }
  flushParas();
  const plainTitle = meta.title ? latexInline(meta.title).map((r) => r.text).join("").replace(/\s+/g, " ").trim() : null;
  return { blocks, title: plainTitle || null };
}
