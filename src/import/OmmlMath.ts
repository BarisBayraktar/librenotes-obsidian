/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Word equations (OMML, `m:oMath`) → LaTeX: fractions, scripts, roots, sums, brackets, matrices… */

import { childElements, firstChild, textContent, type XmlNode } from "./XmlLite";

export interface OmmlResult {
  latex: string;
  /** True when some structure had no LaTeX equivalent here and only its text was kept */
  flattened: boolean;
}

const NARY: Record<string, string> = {
  "∑": "\\sum", "∏": "\\prod", "∐": "\\coprod", "∫": "\\int", "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint",
  "⋃": "\\bigcup", "⋂": "\\bigcap", "⋁": "\\bigvee", "⋀": "\\bigwedge",
};
const ACCENT: Record<string, string> = {
  "\u0302": "\\hat", "^": "\\hat", "\u0303": "\\tilde", "~": "\\tilde", "\u0304": "\\bar", "\u0305": "\\bar", "¯": "\\bar",
  "\u0307": "\\dot", "\u0308": "\\ddot", "\u20d7": "\\vec", "→": "\\vec", "\u030c": "\\check", "\u0306": "\\breve",
};
const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
  "ln", "log", "exp", "lim", "max", "min", "sup", "inf", "det", "dim", "ker", "gcd", "arg",
]);
const DELIMITER: Record<string, string> = { "{": "\\{", "}": "\\}", "‖": "\\|", "⟨": "\\langle ", "⟩": "\\rangle ", "": "." };
/** Containers without a meaning of their own: their content is converted in place */
const TRANSPARENT = new Set([
  "m:oMath", "m:oMathPara", "m:e", "m:num", "m:den", "m:sup", "m:sub", "m:deg", "m:lim", "m:fName", "m:box", "m:r",
  "w:ins", "w:moveTo", "w:smartTag", "w:customXml", "w:sdt", "w:sdtContent", "w:hyperlink",
]);
const IGNORED = new Set(["w:del", "w:moveFrom", "w:bookmarkStart", "w:bookmarkEnd", "w:proofErr"]);

function escapeText(s: string): string {
  return s.replace(/\\/g, "\\backslash ").replace(/[{}%&#_$]/g, "\\$&").replace(/\^/g, "\\hat{}");
}

export function ommlToLatex(root: XmlNode): OmmlResult {
  let flattened = false;

  const inside = (n: XmlNode): string => childElements(n).map(convert).join("");
  const arg = (n: XmlNode, name: string): string => {
    const c = firstChild(n, name);
    return c ? inside(c).trim() : "";
  };
  const group = (s: string): string => `{${s}}`;
  /** A base that needs no braces is written bare: x^{2}, \alpha_{i} */
  const base = (s: string): string => (Array.from(s).length === 1 || /^\\[a-zA-Z]+$/.test(s) ? s : group(s));
  const property = (n: XmlNode, props: string, name: string): string | undefined => {
    const p = firstChild(n, props);
    const v = p ? firstChild(p, name) : undefined;
    return v ? v.attrs["m:val"] ?? "" : undefined;
  };
  const isOn = (v: string | undefined): boolean => v !== undefined && v !== "0" && v !== "off" && v !== "false";

  const convert = (n: XmlNode): string => {
    if (n.name === "m:t" || n.name === "w:t") return escapeText(textContent(n));
    if (IGNORED.has(n.name) || /Pr$/.test(n.name)) return "";
    if (TRANSPARENT.has(n.name)) return inside(n);
    switch (n.name) {
      case "m:f": {
        const num = arg(n, "m:num");
        const den = arg(n, "m:den");
        const type = property(n, "m:fPr", "m:type");
        if (type === "noBar") return `\\binom${group(num)}${group(den)}`;
        if (type === "lin") return `${group(num)}/${group(den)}`;
        return `\\frac${group(num)}${group(den)}`;
      }
      case "m:sSup":
        return `${base(arg(n, "m:e"))}^${group(arg(n, "m:sup"))}`;
      case "m:sSub":
        return `${base(arg(n, "m:e"))}_${group(arg(n, "m:sub"))}`;
      case "m:sSubSup":
        return `${base(arg(n, "m:e"))}_${group(arg(n, "m:sub"))}^${group(arg(n, "m:sup"))}`;
      case "m:sPre":
        return `{}_${group(arg(n, "m:sub"))}^${group(arg(n, "m:sup"))}${base(arg(n, "m:e"))}`;
      case "m:rad": {
        const deg = isOn(property(n, "m:radPr", "m:degHide")) ? "" : arg(n, "m:deg");
        return `\\sqrt${deg ? `[${deg}]` : ""}${group(arg(n, "m:e"))}`;
      }
      case "m:nary": {
        const chr = property(n, "m:naryPr", "m:chr") ?? "∫";
        const sub = arg(n, "m:sub");
        const sup = arg(n, "m:sup");
        return `${NARY[chr] ?? escapeText(chr)}${sub ? `_${group(sub)}` : ""}${sup ? `^${group(sup)}` : ""} ${arg(n, "m:e")}`;
      }
      case "m:d": {
        const open = property(n, "m:dPr", "m:begChr") ?? "(";
        const close = property(n, "m:dPr", "m:endChr") ?? ")";
        const sep = property(n, "m:dPr", "m:sepChr") ?? "|";
        const body = childElements(n, "m:e").map((e) => inside(e).trim()).join(escapeText(sep));
        if (/^[([|]?$/.test(open) && /^[)\]|]?$/.test(close) && !body.includes("\\")) return `${open}${body}${close}`;
        return `\\left${DELIMITER[open] ?? open}${body}\\right${DELIMITER[close] ?? close}`;
      }
      case "m:func": {
        const name = arg(n, "m:fName");
        return `${FUNCTIONS.has(name) ? `\\${name}` : name} ${arg(n, "m:e")}`;
      }
      case "m:limLow":
      case "m:limUpp": {
        const e = arg(n, "m:e");
        return `${FUNCTIONS.has(e) ? `\\${e}` : base(e)}${n.name === "m:limLow" ? "_" : "^"}${group(arg(n, "m:lim"))}`;
      }
      case "m:acc": {
        const cmd = ACCENT[property(n, "m:accPr", "m:chr") ?? "\u0302"];
        if (cmd) return `${cmd}${group(arg(n, "m:e"))}`;
        break;
      }
      case "m:bar":
        return `${property(n, "m:barPr", "m:pos") === "top" ? "\\overline" : "\\underline"}${group(arg(n, "m:e"))}`;
      case "m:borderBox":
        return `\\boxed${group(arg(n, "m:e"))}`;
      case "m:m":
        return `\\begin{matrix}${childElements(n, "m:mr")
          .map((r) => childElements(r, "m:e").map((e) => inside(e).trim()).join(" & "))
          .join(" \\\\ ")}\\end{matrix}`;
      case "m:eqArr":
        return `\\begin{matrix}${childElements(n, "m:e").map((e) => inside(e).trim()).join(" \\\\ ")}\\end{matrix}`;
    }
    const text = inside(n);
    if (text) flattened = true;
    return text;
  };

  const latex = inside(root).trim();
  return { latex, flattened };
}
