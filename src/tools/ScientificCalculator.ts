/*
 * LibreNotes for Obsidian — Offline Safe Scientific Calculator Engine
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Uses a pure recursive-descent parser (zero eval / zero Function) so STEM equations,
 * trigonometry, logarithms, factorials, numerical derivatives, and definite integrals
 * evaluate safely and deterministically 100% offline.
 */

export type AngleUnit = "DEG" | "RAD";

export interface CalcContext {
  angleUnit: AngleUnit;
  ans: number;
  x?: number;
}

type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

function tokenize(raw: string): Token[] {
  const s = raw
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/π/g, "pi")
    .replace(/√/g, "sqrt");

  const tokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let end = i;
      while (end < s.length && /[0-9.]/.test(s[end])) end++;
      if (end < s.length && (s[end] === "e" || s[end] === "E")) {
        const next = s[end + 1];
        if (next && (/[0-9]/.test(next) || ((next === "+" || next === "-") && /[0-9]/.test(s[end + 2] ?? "")))) {
          end++;
          if (s[end] === "+" || s[end] === "-") end++;
          while (end < s.length && /[0-9]/.test(s[end])) end++;
        }
      }
      const num = Number(s.slice(i, end));
      if (!Number.isFinite(num)) throw new Error(`Invalid number: ${s.slice(i, end)}`);
      tokens.push({ type: "num", value: num });
      i = end;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      // "sin30" is the sine of 30: digits belong to a name only in log2( and log10(
      let end = i + (/^(?:log10|log2)(?=\s*\()/i.exec(s.slice(i))?.[0].length ?? 0);
      if (end === i) while (end < s.length && /[a-zA-Z_]/.test(s[end])) end++;
      tokens.push({ type: "id", value: s.slice(i, end).toLowerCase() });
      i = end;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    if ("+-*/^%!".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected token "${ch}"`);
  }

  // Insert implicit multiplication (e.g. 2pi, 3(4+1), (2)(3), 2sin(30))
  const out: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = out[out.length - 1];
    if (prev) {
      const prevEndsAtom =
        prev.type === "num" ||
        prev.type === "rparen" ||
        (prev.type === "op" && prev.value === "!") ||
        (prev.type === "id" && (prev.value === "pi" || prev.value === "e" || prev.value === "ans" || prev.value === "x"));
      const curStartsAtom = cur.type === "lparen" || (cur.type === "id" && cur.value !== "mod") || cur.type === "num";
      if (prevEndsAtom && curStartsAtom) {
        out.push({ type: "op", value: "*" });
      }
    }
    out.push(cur);
  }
  return out;
}

function factorial(n: number): number {
  if (n < 0 || !Number.isFinite(n)) throw new Error("Factorial domain error");
  if (Math.abs(n - Math.round(n)) > 1e-9) {
    // Lanczos approximation for Gamma(n+1)
    const z = n + 1;
    const g = 7;
    const p = [
      0.9999999999998099, 676.5203681218851, -1259.1392167224028,
      771.3234287776531, -176.6150291621406, 12.507343278686905,
      -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7,
    ];
    let x = p[0];
    for (let i = 1; i < g + 2; i++) x += p[i] / (z - 1 + i);
    const t = z - 1 + g + 0.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z - 0.5) * Math.exp(-t) * x;
  }
  const k = Math.round(n);
  if (k > 170) throw new Error("Overflow");
  let res = 1;
  for (let i = 2; i <= k; i++) res *= i;
  return res;
}

export function evaluateExpression(expr: string, ctx: CalcContext): number {
  const trimmed = expr.trim();
  if (!trimmed) return 0;

  const tokens = tokenize(trimmed);
  let pos = 0;
  let x = ctx.x;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];
  const toRad = (v: number): number => (ctx.angleUnit === "DEG" ? (v * Math.PI) / 180 : v);
  const fromRad = (v: number): number => (ctx.angleUnit === "DEG" ? (v * 180) / Math.PI : v);

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseUnary();
    while (
      (peek()?.type === "op" && ["*", "/", "%"].includes((peek() as { value: string }).value)) ||
      (peek()?.type === "id" && (peek() as { value: string }).value === "mod")
    ) {
      const tok = consume();
      const op = tok.type === "id" ? "mod" : (tok as { value: string }).value;
      const right = parseUnary();
      if (op === "*") left *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division by zero");
        left /= right;
      } else {
        left = ((left % right) + right) % right;
      }
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parsePostfix();
    if (peek()?.type === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const exp = parseUnary(); // right-associative; the exponent may have its own sign
      return Math.pow(base, exp);
    }
    return base;
  };

  /** Signs bind looser than powers: -2^2 is -(2^2). */
  const parseUnary = (operand: () => number = parsePower): number => {
    const sign = peek()?.type === "op" ? (peek() as { value: string }).value : "";
    if (sign !== "+" && sign !== "-") return operand();
    consume();
    const val = parseUnary(operand);
    return sign === "-" ? -val : val;
  };

  const parsePostfix = (): number => {
    let val = parsePrimary();
    while (peek()?.type === "op" && (peek() as { value: string }).value === "!") {
      consume();
      val = factorial(val);
    }
    return val;
  };

  const callFunction = (name: string, args: number[]): number => {
    const a = args[0] ?? 0;
    switch (name) {
      case "sin": return Math.sin(toRad(a));
      case "cos": return Math.cos(toRad(a));
      case "tan": return Math.tan(toRad(a));
      case "asin": return fromRad(Math.asin(a));
      case "acos": return fromRad(Math.acos(a));
      case "atan": return fromRad(Math.atan(a));
      case "sinh": return Math.sinh(a);
      case "cosh": return Math.cosh(a);
      case "tanh": return Math.tanh(a);
      case "sqrt": return Math.sqrt(a);
      case "cbrt": return Math.cbrt(a);
      case "abs": return Math.abs(a);
      case "ln": return Math.log(a);
      case "log": return args.length >= 2 ? Math.log(args[1]) / Math.log(a) : Math.log10(a);
      case "log2": return Math.log2(a);
      case "log10": return Math.log10(a);
      case "exp": return Math.exp(a);
      case "nroot": return args.length >= 2 ? Math.pow(args[1], 1 / a) : Math.sqrt(a);
      case "floor": return Math.floor(a);
      case "ceil": return Math.ceil(a);
      case "round": return Math.round(a);
      default:
        throw new Error(`Unknown function "${name}"`);
    }
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error("Incomplete expression");

    if (tok.type === "num") {
      consume();
      return tok.value;
    }

    if (tok.type === "lparen") {
      consume();
      const val = parseAddSub();
      if (peek()?.type === "rparen") consume();
      return val;
    }

    if (tok.type === "id") {
      consume();
      const name = tok.value;
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      if (name === "ans") return ctx.ans;
      if (name === "x") return x ?? 0;

      if ((name === "deriv" || name === "integ") && peek()?.type === "lparen") {
        consume();
        return calculus(name);
      }

      if (peek()?.type === "lparen") {
        consume();
        const args: number[] = [];
        if (peek()?.type !== "rparen") {
          args.push(parseAddSub());
          while (peek()?.type === "comma") {
            consume();
            args.push(parseAddSub());
          }
        }
        if (peek()?.type === "rparen") consume();
        return callFunction(name, args);
      }
      // Allow shorthand like sqrt9 or sin30
      const arg = parseUnary(parsePostfix);
      return callFunction(name, [arg]);
    }

    throw new Error("Syntax error");
  };

  /** deriv(f, x0) and integ(f, a, b): f is skipped over here and parsed again for every x. */
  const calculus = (name: "deriv" | "integ"): number => {
    const body = pos;
    // The comma that ends f; commas inside f's own brackets belong to it
    for (let depth = 0; ; pos++) {
      const t = peek();
      if (!t || depth < 0) throw new Error("Syntax error");
      if (t.type === "lparen") depth++;
      else if (t.type === "rparen") depth--;
      else if (t.type === "comma" && depth === 0) break;
    }
    const args: number[] = [];
    while (peek()?.type === "comma") {
      consume();
      args.push(parseAddSub());
    }
    if (args.length !== (name === "deriv" ? 1 : 2)) throw new Error("Syntax error");
    if (peek()?.type === "rparen") consume();
    const end = pos;
    const f = (at: number): number => {
      const outer = x;
      pos = body;
      x = at;
      const value = parseAddSub();
      if (peek()?.type !== "comma") throw new Error("Syntax error");
      pos = end;
      x = outer;
      return value;
    };

    const [a, b] = args;
    if (name === "deriv") {
      const h = 1e-5;
      return (f(a + h) - f(a - h)) / (2 * h);
    }
    const n = 200; // Composite Simpson's rule (even n)
    const h = (b - a) / n;
    let sum = f(a) + f(b);
    for (let i = 1; i < n; i++) sum += (i % 2 === 0 ? 2 : 4) * f(a + i * h);
    return (h / 3) * sum;
  };

  const result = parseAddSub();
  if (!Number.isFinite(result)) throw new Error("Math error");
  return Math.abs(result) < 1e-13 ? 0 : result;
}

/**
 * Formats a numeric result cleanly as either decimal or continued-fraction `a/b`.
 */
export function formatCalcResult(val: number, asFraction = false): string {
  if (!Number.isFinite(val)) return "Error";
  if (Math.abs(val) < 1e-12) return "0";

  if (asFraction) {
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    let bestNum = Math.round(abs);
    let bestDen = 1;
    let bestErr = Math.abs(abs - bestNum);
    for (let den = 2; den <= 1000 && bestErr > 1e-9; den++) {
      const num = Math.round(abs * den);
      const err = Math.abs(abs - num / den);
      if (err < bestErr) {
        bestErr = err;
        bestNum = num;
        bestDen = den;
      }
    }
    if (bestDen > 1 && bestErr < 1e-6) {
      return `${sign}${bestNum}/${bestDen}`;
    }
  }

  if (Math.abs(val) >= 1e11 || (Math.abs(val) > 0 && Math.abs(val) < 1e-7)) {
    return val.toExponential(6).replace(/\.?0+e/, "e");
  }
  return String(Number(val.toPrecision(10)));
}

/** Where the bracket opened at `at` ends (the end of the text while it is still open). */
function groupEnd(s: string, at: number): number {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i + 1;
  }
  return s.length;
}

/** Length of the exponent that starts `s`, read the way the calculator reads it. */
function exponentLength(s: string): number {
  let i = /^[\s+\-−]*/.exec(s)![0].length;
  const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
  const digits = number.exec(s.slice(i));
  const name = /^(?:log10(?=\()|log2(?=\()|[a-zA-Z]+|π|√)/.exec(s.slice(i));
  if (digits) i += digits[0].length;
  else if (name) {
    i += name[0].length;
    // "sin30" takes its number with it; a constant does not
    if (!/^(?:pi|π|e|x|ans)$/i.test(name[0])) i += number.exec(s.slice(i))?.[0].length ?? 0;
    if (s[i] === "(") i = groupEnd(s, i);
  } else if (s[i] === "(") i = groupEnd(s, i);
  else return 0;
  while (s[i] === "!") i++;
  if (s[i] === "^") i += 1 + exponentLength(s.slice(i + 1));
  return i;
}

/**
 * A calculator expression written as LaTeX: there "^" raises one character only, so every
 * exponent gets braces ("2^10" would otherwise read as 2¹0).
 */
export function calculatorToLatex(expr: string): string {
  let out = "";
  for (let i = 0; i < expr.length; ) {
    const length = expr[i] === "^" ? exponentLength(expr.slice(i + 1)) : 0;
    if (!length) {
      out += expr[i++];
      continue;
    }
    let exponent = expr.slice(i + 1, i + 1 + length).trim();
    if (exponent.startsWith("(") && exponent.endsWith(")") && groupEnd(exponent, 0) === exponent.length) {
      exponent = exponent.slice(1, -1);
    }
    out += `^{${calculatorToLatex(exponent)}}`;
    i += 1 + length;
  }
  return out;
}

/**
 * Converts a plain LaTeX string into a clean readable mathematical display string for Canvas2D.
 */
const LATEX_SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", varpi: "ϖ", rho: "ρ", varrho: "ϱ",
  sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  infty: "∞", int: "∫", iint: "∬", iiint: "∭", oint: "∮", sum: "∑", prod: "∏", coprod: "∐", partial: "∂", nabla: "∇",
  pm: "±", mp: "∓", times: "×", cdot: "·", cdots: "⋯", ldots: "…", dots: "…", vdots: "⋮", ddots: "⋱", div: "÷", ast: "∗", star: "⋆",
  circ: "∘", bullet: "•", oplus: "⊕", otimes: "⊗", odot: "⊙", wedge: "∧", land: "∧", vee: "∨", lor: "∨", neg: "¬", lnot: "¬",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", sim: "∼", simeq: "≃", cong: "≅", equiv: "≡", propto: "∝",
  ll: "≪", gg: "≫", lesssim: "≲", gtrsim: "≳", prec: "≺", succ: "≻", perp: "⊥", parallel: "∥", mid: "∣",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖",
  emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", nexists: "∄", therefore: "∴", because: "∵",
  to: "→", rightarrow: "→", leftarrow: "←", gets: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔",
  implies: "⟹", iff: "⟺", mapsto: "↦", longrightarrow: "⟶", longleftarrow: "⟵", uparrow: "↑", downarrow: "↓", rightleftharpoons: "⇌",
  ell: "ℓ", hbar: "ℏ", hslash: "ℏ", Re: "ℜ", Im: "ℑ", aleph: "ℵ", wp: "℘", angle: "∠", triangle: "△", square: "□", degree: "°",
  prime: "′", dagger: "†", ddagger: "‡", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉",
  lbrace: "{", rbrace: "}", vert: "|", Vert: "‖", backslash: "\\", colon: ":", quad: "  ", qquad: "    ",
  sin: "sin", cos: "cos", tan: "tan", cot: "cot", sec: "sec", csc: "csc", arcsin: "arcsin", arccos: "arccos", arctan: "arctan",
  sinh: "sinh", cosh: "cosh", tanh: "tanh", exp: "exp", log: "log", ln: "ln", lg: "lg", lim: "lim", max: "max", min: "min",
  sup: "sup", inf: "inf", det: "det", dim: "dim", ker: "ker", deg: "deg", gcd: "gcd", arg: "arg", Pr: "Pr", mod: "mod", bmod: "mod",
};
/** Commands that only change font/size/spacing: dropped, their argument (if any) kept. */
const LATEX_TRANSPARENT = new Set([
  "rm", "mathrm", "text", "textrm", "textnormal", "mathit", "mathsf", "mathtt", "textit", "textbf", "mathbf", "boldsymbol", "bm",
  "operatorname", "mbox", "hbox", "displaystyle", "textstyle", "scriptstyle", "left", "right", "big", "Big", "bigg", "Bigg",
  "bigl", "bigr", "Bigl", "Bigr", "limits", "nolimits", "mathrel", "mathbin", "mathop", "mathord", "it", "bf", "sf", "tt", "cal",
]);
const LATEX_ACCENTS: Record<string, string> = {
  hat: "\u0302", widehat: "\u0302", bar: "\u0304", overline: "\u0305", tilde: "\u0303", widetilde: "\u0303", vec: "\u20d7",
  dot: "\u0307", ddot: "\u0308", acute: "\u0301", grave: "\u0300", breve: "\u0306", check: "\u030c", underline: "\u0332",
};
const BLACKBOARD: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", P: "ℙ", H: "ℍ", E: "𝔼" };
const SUP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻",
  "=": "⁼", "(": "⁽", ")": "⁾", a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ",
  m: "ᵐ", n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ", T: "ᵀ", "∘": "°", "′": "′",
  " ": "",
};
const SUB: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "−": "₋",
  "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ",
  s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ", β: "ᵦ", γ: "ᵧ", ρ: "ᵨ", φ: "ᵩ", χ: "ᵪ", " ": "",
};

/** Raises/lowers text with Unicode super/subscript characters, or writes ^x / _(xy) when some have none. */
function scriptText(text: string, map: Record<string, string>, mark: string): string {
  const t = text.trim();
  if (!t) return "";
  if (t === "∘" && mark === "^") return "°";
  const chars = Array.from(t);
  if (chars.every((c) => map[c] !== undefined)) return chars.map((c) => map[c]).join("");
  return chars.length === 1 || /^[\p{L}\p{N}]+$/u.test(t) ? `${mark}${t}` : `${mark}(${t})`;
}

/**
 * Converts LaTeX math to readable Unicode text for the canvas and PDF export: Greek letters,
 * operators, fractions, roots, accents and sub/superscripts. "\\" breaks lines.
 */
export function formatLatexForCanvas(raw: string): string {
  const src = raw.trim().replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "").replace(/^\\\[|\\\]$/g, "");
  let i = 0;
  const srcRef = { s: src };
  const wrap = (t: string) => (/^[\p{L}\p{M}\p{N}.′_^\u2070-\u209f\u00b2\u00b3\u00b9\u1d00-\u1dbf]+$/u.test(t) || /^\(.*\)$/.test(t) ? t : `(${t})`);
  // Parses a sub-expression with its own cursor (arguments are parsed recursively)
  function parse(expr: string): string {
    const saveSrc = srcRef.s;
    const saveI = i;
    srcRef.s = expr;
    i = 0;
    let out = "";
    while (i < srcRef.s.length) {
      const c = srcRef.s[i];
      if (c === "\\") {
        const m = /^\\([a-zA-Z]+|.)/.exec(srcRef.s.slice(i));
        if (!m) {
          i++;
          continue;
        }
        const name = m[1];
        i += m[0].length;
        if (name === "\\") {
          out += "\n";
          optOf();
        } else if (name === "," || name === ":" || name === ";" || name === " " || name === ">") out += " ";
        else if (name === "!") out += "";
        else if ("{}%$&#_|".includes(name)) out += name === "|" ? "‖" : name;
        else if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") {
          const num = argOf();
          const den = argOf();
          out += `${wrap(num)}/${wrap(den)}`;
        } else if (name === "binom" || name === "dbinom") {
          const n = argOf();
          const k = argOf();
          out += `C(${n}, ${k})`;
        } else if (name === "sqrt") {
          const idx = optOf();
          const body = argOf();
          out += `${idx ? scriptText(idx, SUP, "^") : ""}√${wrap(body)}`;
        } else if (name === "boxed" || name === "fbox" || name === "framebox") out += `[ ${argOf()} ]`;
        else if (name === "mathbb") {
          const a = argOf();
          out += Array.from(a).map((ch) => BLACKBOARD[ch] ?? ch).join("");
        } else if (name in LATEX_ACCENTS) {
          const a = argOf();
          const chars = Array.from(a);
          out += chars.length === 1 ? a + JSON.parse(`"${LATEX_ACCENTS[name]}"`) : `${name}(${a})`;
        } else if (name === "not") {
          const a = argOf();
          out += a === "=" ? "≠" : a === "∈" ? "∉" : `${a}\u0338`;
        } else if (name === "overbrace" || name === "underbrace" || name === "phantom" || name === "hphantom" || name === "vphantom") {
          const a = argOf();
          if (!name.endsWith("phantom")) out += a;
        } else if (name === "begin" || name === "end") {
          const env = argOf();
          if (name === "begin" && /array|tabular/.test(env)) argOf();
          if (/matrix|cases/.test(env)) out += name === "begin" ? (env === "cases" ? "{ " : "[ ") : env === "cases" ? "" : " ]";
        } else if (name === "color" || name === "label" || name === "tag" || name === "hspace" || name === "vspace") {
          argOf();
        } else if (name === "textcolor") {
          argOf();
          out += argOf();
        } else if (name === "stackrel" || name === "overset") {
          const top = argOf();
          out += `${argOf()}${scriptText(top, SUP, "^")}`;
        } else if (name in LATEX_SYMBOLS) {
          out += LATEX_SYMBOLS[name];
          // Function names read better with a following space before a letter
          if (/^[a-z]{2,}$/.test(LATEX_SYMBOLS[name]) && /[A-Za-z0-9\\(]/.test(srcRef.s[i] ?? "")) out += " ";
        } else if (LATEX_TRANSPARENT.has(name)) {
          while (srcRef.s[i] === " ") i++;
          if (srcRef.s[i] === "{") out += argOf();
        } else out += name; // unknown command: show its name
      } else if (c === "^" || c === "_") {
        i++;
        const a = argOf();
        out += scriptText(a, c === "^" ? SUP : SUB, c);
      } else if (c === "{" || c === "}") {
        if (c === "{") out += argOf(true);
        else i++;
      } else if (c === "&") {
        out += " ";
        i++;
      } else if (c === "~") {
        out += " ";
        i++;
      } else if (c === "'") {
        out += "′";
        i++;
      } else if (c === "\n" || c === "\t" || c === "\r") {
        out += " ";
        i++;
      } else if (c === "-") {
        out += "−";
        i++;
      } else {
        out += c;
        i++;
      }
    }
    srcRef.s = saveSrc;
    i = saveI;
    return out;
  }
  // Argument readers bound to the current sub-expression
  function argOf(bracePeek = false): string {
    const s = srcRef.s;
    while (s[i] === " ") i++;
    if (s[i] === "{") {
      let depth = 0;
      const start = i;
      for (; i < s.length; i++) {
        if (s[i] === "\\") {
          i++;
          continue;
        }
        if (s[i] === "{") depth++;
        else if (s[i] === "}" && --depth === 0) {
          const inner = s.slice(start + 1, i);
          i++;
          return parse(inner);
        }
      }
      const inner = s.slice(start + 1);
      i = s.length;
      return parse(inner);
    }
    if (bracePeek) return "";
    if (s[i] === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
      if (m) {
        i += m[0].length;
        return parse(m[0]);
      }
    }
    return s[i] !== undefined ? s[i++] : "";
  }
  function optOf(): string | null {
    const s = srcRef.s;
    while (s[i] === " ") i++;
    if (s[i] !== "[") return null;
    const end = s.indexOf("]", i);
    if (end < 0) return null;
    const inner = s.slice(i + 1, end);
    i = end + 1;
    return parse(inner);
  }
  const text = parse(src);
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, (m) => (m.length >= 4 ? "    " : " ")).trim())
    .join("\n")
    .normalize("NFC");
}
