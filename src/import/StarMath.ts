/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * StarMath (the formula language of LibreOffice Math) → LaTeX, for the common constructs:
 * fractions, scripts, roots, sums, integrals, limits, brackets, accents, Greek and matrices.
 * Anything outside that set gives null, so the caller can keep the source text instead of
 * showing a wrong formula.
 */

const MAX_LENGTH = 20000;
const MAX_DEPTH = 40;

const words = (list: string): Set<string> => new Set(list.split(" "));

const SYMBOLS: Record<string, string> = {
  "=": "=", "<": "<", ">": ">", "<=": "\\leq", ">=": "\\geq", "<>": "\\neq", "<<": "\\ll", ">>": "\\gg",
  "+": "+", "-": "-", "+-": "\\pm", "-+": "\\mp", "*": "\\ast", "/": "/", ",": ",", ".": ".", ";": ";", ":": ":",
  "!": "!", "'": "'", "?": "?", "->": "\\to", "&": "\\land", "|": "\\lor",
  cdot: "\\cdot", times: "\\times", div: "\\div", approx: "\\approx", sim: "\\sim", simeq: "\\simeq", equiv: "\\equiv",
  neq: "\\neq", leslant: "\\leq", geslant: "\\geq", ll: "\\ll", gg: "\\gg", prop: "\\propto", toward: "\\to",
  rightarrow: "\\to", leftarrow: "\\leftarrow", drarrow: "\\Rightarrow", dlarrow: "\\Leftarrow", dlrarrow: "\\Leftrightarrow",
  infinity: "\\infty", infty: "\\infty", partial: "\\partial", nabla: "\\nabla", hbar: "\\hbar", emptyset: "\\emptyset",
  in: "\\in", notin: "\\notin", owns: "\\ni", subset: "\\subset", subseteq: "\\subseteq", supset: "\\supset",
  supseteq: "\\supseteq", union: "\\cup", intersection: "\\cap", setminus: "\\setminus", forall: "\\forall",
  exists: "\\exists", and: "\\land", or: "\\lor", neg: "\\neg", circ: "\\circ", oplus: "\\oplus", ominus: "\\ominus",
  otimes: "\\otimes", odot: "\\odot", parallel: "\\parallel", ortho: "\\perp", divides: "\\mid",
  dotsaxis: "\\cdots", dotslow: "\\ldots", dotsvert: "\\vdots", dotsdown: "\\ddots", plusminus: "\\pm",
  setN: "\\mathbb{N}", setZ: "\\mathbb{Z}", setQ: "\\mathbb{Q}", setR: "\\mathbb{R}", setC: "\\mathbb{C}",
};

const BIG: Record<string, string> = {
  sum: "\\sum", prod: "\\prod", coprod: "\\coprod", int: "\\int", iint: "\\iint", iiint: "\\iiint", lint: "\\oint",
};

const FUNCTIONS = words("sin cos tan cot sinh cosh tanh coth arcsin arccos arctan ln log exp");

const ACCENTS: Record<string, string> = {
  hat: "\\hat", widehat: "\\widehat", bar: "\\bar", vec: "\\vec", widevec: "\\overrightarrow", tilde: "\\tilde",
  widetilde: "\\widetilde", dot: "\\dot", ddot: "\\ddot", overline: "\\overline", underline: "\\underline",
  check: "\\check", breve: "\\breve", acute: "\\acute", grave: "\\grave", bold: "\\mathbf", nitalic: "\\mathrm",
};

const DELIMITERS: Record<string, string> = {
  "(": "(", ")": ")", "[": "[", "]": "]", lbrace: "\\{", rbrace: "\\}", lline: "|", rline: "|", ldline: "\\|",
  rdline: "\\|", langle: "\\langle ", rangle: "\\rangle ", lceil: "\\lceil ", rceil: "\\rceil ", lfloor: "\\lfloor ",
  rfloor: "\\rfloor ", none: ".",
};

/** StarMath keywords without a conversion here; any other word is a variable name. */
const UNSUPPORTED = words(
  "lsub lsup csub csup rsub rsup binom stack color font size phantom func oper overbrace underbrace newline boper uoper " +
    "lbrace rbrace lline rline ldline rdline langle rangle lceil rceil lfloor rfloor none right from to sans serif fixed " +
    "alignl alignc alignr wideslash widebslash widebacktick widefrown overstrike circle dddot harpoon wideharpoon hex " +
    "laplace fourier precsim succsim prec succ preccurlyeq succcurlyeq nsubset nsupset nsubseteq nsupseteq ndivides " +
    "transl transr def mline backslash bslash slash aleph wp Re Im lambdabar leftrightarrow uparrow downarrow " +
    "arsinh arcosh artanh arcoth arccot liminf limsup",
);

const GREEK_NAMES = words(
  "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega " +
    "varepsilon vartheta varpi varrho varsigma varphi",
);
const GREEK_CAPITALS = words("gamma delta theta lambda xi pi sigma upsilon phi psi omega");

class Unsupported extends Error {}

function fail(): never {
  throw new Unsupported();
}

function greek(name: string): string {
  if (name === "infinite") return "\\infty";
  // "%ialpha" is the italic form of the same letter
  const letter = name.startsWith("i") && name !== "iota" ? name.slice(1) : name;
  const lower = letter.toLowerCase();
  if (letter === lower && GREEK_NAMES.has(letter)) return `\\${letter}`;
  if (letter === letter.toUpperCase() && GREEK_CAPITALS.has(lower)) return `\\${lower[0].toUpperCase()}${lower.slice(1)}`;
  return fail();
}

const escapeText = (s: string): string => s.replace(/\\/g, "\\backslash ").replace(/[{}%&#_$]/g, "\\$&").replace(/\^/g, "\\hat{}");

export function starMathToLatex(source: string): string | null {
  if (source.length > MAX_LENGTH) return null;
  const tokens = (source.match(/"[^"]*"|%[A-Za-z]+|\d+(?:[.,]\d+)?|\p{L}+|<=|>=|<>|<<|>>|\+-|-\+|->|##|\\[{}]|\S/gu) ?? []).filter(
    // "~" and "`" are only extra space
    (t) => t !== "~" && t !== "`",
  );
  let at = 0;
  let depth = 0;
  const peek = (): string | undefined => tokens[at];
  const next = (): string => tokens[at++] ?? fail();
  const expect = (t: string): void => {
    if (next() !== t) fail();
  };

  /** Items up to one of the closing tokens (which is left for the caller). */
  const sequence = (stop: ReadonlySet<string>): string => {
    const out: string[] = [];
    while (peek() !== undefined && !stop.has(peek()!)) out.push(item());
    return out.join(" ");
  };

  /** A scripted term and any "over" chain: fractions bind like multiplication. */
  const item = (): string => {
    if (++depth > MAX_DEPTH) fail();
    let left = scripted();
    while (peek() === "over") {
      at++;
      left = { latex: `\\frac{${left.bare}}{${signed(scripted).bare}}`, bare: "" };
      left.bare = left.latex;
    }
    depth--;
    return left.latex;
  };

  /** `bare` is the term without the braces or parentheses that only grouped it. */
  const scripted = (): { latex: string; bare: string } => {
    let term = primary();
    while (peek() === "^" || peek() === "_" || peek() === "sup" || peek() === "sub") {
      const mark = next();
      const script = signed(primary);
      const latex = `${term.latex}${mark === "^" || mark === "sup" ? "^" : "_"}{${script.bare}}`;
      term = { latex, bare: latex };
    }
    return term;
  };

  const plain = (latex: string) => ({ latex, bare: latex });
  /** A sign belongs to the operand where one is required: e^-x, a over -b. */
  const signed = (read: () => { latex: string; bare: string }): { latex: string; bare: string } => {
    const sign = peek();
    if (sign !== "-" && sign !== "+" && sign !== "+-" && sign !== "-+") return read();
    at++;
    if (++depth > MAX_DEPTH) fail();
    const latex = `${SYMBOLS[sign]}${signed(read).bare}`;
    depth--;
    return plain(latex);
  };
  const operand = (): string => {
    if (++depth > MAX_DEPTH) fail();
    const r = signed(scripted).bare;
    depth--;
    return r;
  };

  const primary = (): { latex: string; bare: string } => {
    if (++depth > MAX_DEPTH) fail();
    const result = term(next());
    depth--;
    return result;
  };

  const term = (t: string): { latex: string; bare: string } => {
    if (t === "{") {
      const inner = sequence(new Set(["}"]));
      expect("}");
      return { latex: `{${inner}}`, bare: inner };
    }
    if (t === "(" || t === "[") {
      const close = t === "(" ? ")" : "]";
      const inner = sequence(new Set([close]));
      expect(close);
      return plain(`${t}${inner}${close}`);
    }
    if (t === "left") {
      const open = DELIMITERS[next()] ?? fail();
      const inner = sequence(new Set(["right"]));
      expect("right");
      const close = DELIMITERS[next()] ?? fail();
      return plain(`\\left${open}${inner}\\right${close}`);
    }
    if (t === "\\{" || t === "\\}") return plain(t);
    if (t.startsWith('"')) return t.length > 1 && t.endsWith('"') ? plain(`\\text{${escapeText(t.slice(1, -1))}}`) : fail();
    if (t.startsWith("%")) return plain(greek(t.slice(1)));
    if (/^\d/.test(t)) return plain(t);
    if (t === "sqrt") return plain(`\\sqrt{${operand()}}`);
    if (t === "nroot") {
      const degree = operand();
      return plain(`\\sqrt[${degree}]{${operand()}}`);
    }
    if (t === "abs") return plain(`\\left|${operand()}\\right|`);
    if (t === "fact") return plain(`${operand()}!`);
    if (Object.prototype.hasOwnProperty.call(BIG, t) || t === "lim") {
      let latex = t === "lim" ? "\\lim" : BIG[t];
      let from = "";
      let to = "";
      while (peek() === "from" || peek() === "to") {
        if (next() === "from") from = operand();
        else to = operand();
      }
      if (from) latex += `_{${from}}`;
      if (to) latex += `^{${to}}`;
      return plain(latex);
    }
    if (FUNCTIONS.has(t)) return plain(`\\${t}`);
    if (Object.prototype.hasOwnProperty.call(ACCENTS, t)) return plain(`${ACCENTS[t]}{${operand()}}`);
    if (t === "ital") return plain(operand());
    if (t === "matrix") {
      expect("{");
      const rows: string[][] = [[]];
      for (;;) {
        rows[rows.length - 1].push(sequence(new Set(["#", "##", "}"])));
        const sep = next();
        if (sep === "}") break;
        if (sep === "##") rows.push([]);
      }
      return plain(`\\begin{matrix}${rows.map((r) => r.join(" & ")).join(" \\\\ ")}\\end{matrix}`);
    }
    if (Object.prototype.hasOwnProperty.call(SYMBOLS, t)) return plain(SYMBOLS[t]);
    if (/^\p{L}+$/u.test(t) && !UNSUPPORTED.has(t) && t !== "over" && t !== "sup" && t !== "sub") return plain(t);
    return fail();
  };

  try {
    const latex = sequence(new Set());
    return latex || null;
  } catch (err) {
    if (err instanceof Unsupported) return null;
    throw err;
  }
}
