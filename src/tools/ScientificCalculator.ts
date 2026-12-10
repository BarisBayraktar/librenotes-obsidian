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
      let end = i;
      while (end < s.length && /[a-zA-Z0-9_]/.test(s[end])) end++;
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
      const curStartsAtom = cur.type === "lparen" || cur.type === "id" || cur.type === "num";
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

  // Support numerical calculus helpers: deriv(expr, x0) and integ(expr, a, b)
  const derivMatch = /^deriv\((.+),([^,]+)\)$/i.exec(trimmed);
  if (derivMatch) {
    const fnBody = derivMatch[1];
    const x0 = evaluateExpression(derivMatch[2], ctx);
    const h = 1e-5;
    const fPlus = evaluateExpression(fnBody, { ...ctx, x: x0 + h });
    const fMinus = evaluateExpression(fnBody, { ...ctx, x: x0 - h });
    return (fPlus - fMinus) / (2 * h);
  }

  const integMatch = /^integ\((.+),([^,]+),([^,]+)\)$/i.exec(trimmed);
  if (integMatch) {
    const fnBody = integMatch[1];
    const a = evaluateExpression(integMatch[2], ctx);
    const b = evaluateExpression(integMatch[3], ctx);
    const n = 200; // Composite Simpson's rule (even n)
    const h = (b - a) / n;
    let sum =
      evaluateExpression(fnBody, { ...ctx, x: a }) +
      evaluateExpression(fnBody, { ...ctx, x: b });
    for (let i = 1; i < n; i++) {
      const xi = a + i * h;
      sum += (i % 2 === 0 ? 2 : 4) * evaluateExpression(fnBody, { ...ctx, x: xi });
    }
    return (h / 3) * sum;
  }

  const tokens = tokenize(trimmed);
  let pos = 0;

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
    let left = parsePower();
    while (
      (peek()?.type === "op" && ["*", "/", "%"].includes((peek() as { value: string }).value)) ||
      (peek()?.type === "id" && (peek() as { value: string }).value === "mod")
    ) {
      const tok = consume();
      const op = tok.type === "id" ? "mod" : (tok as { value: string }).value;
      const right = parsePower();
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
    const base = parseUnary();
    if (peek()?.type === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const exp = parsePower(); // right-associative
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === "op" && (peek() as { value: string }).value === "+") {
      consume();
      return parseUnary();
    }
    if (peek()?.type === "op" && (peek() as { value: string }).value === "-") {
      consume();
      return -parseUnary();
    }
    return parsePostfix();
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
      if (name === "x") return ctx.x ?? 0;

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
      const arg = parseUnary();
      return callFunction(name, [arg]);
    }

    throw new Error("Syntax error");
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

/**
 * Converts a plain LaTeX string into a clean readable mathematical display string for Canvas2D.
 */
export function formatLatexForCanvas(raw: string): string {
  let out = raw.trim().replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "");
  const symbols: [RegExp, string][] = [
    [/\\alpha\b/g, "α"],
    [/\\beta\b/g, "β"],
    [/\\gamma\b/g, "γ"],
    [/\\delta\b/g, "δ"],
    [/\\Delta\b/g, "Δ"],
    [/\\epsilon\b/g, "ε"],
    [/\\theta\b/g, "θ"],
    [/\\lambda\b/g, "λ"],
    [/\\mu\b/g, "μ"],
    [/\\pi\b/g, "π"],
    [/\\sigma\b/g, "σ"],
    [/\\Sigma\b/g, "Σ"],
    [/\\omega\b/g, "ω"],
    [/\\Omega\b/g, "Ω"],
    [/\\phi\b/g, "φ"],
    [/\\psi\b/g, "ψ"],
    [/\\infty\b/g, "∞"],
    [/\\int\b/g, "∫"],
    [/\\sum\b/g, "∑"],
    [/\\prod\b/g, "∏"],
    [/\\partial\b/g, "∂"],
    [/\\nabla\b/g, "∇"],
    [/\\pm\b/g, "±"],
    [/\\times\b/g, "×"],
    [/\\cdot\b/g, "·"],
    [/\\div\b/g, "÷"],
    [/\\leq?\b/g, "≤"],
    [/\\geq?\b/g, "≥"],
    [/\\neq\b/g, "≠"],
    [/\\approx\b/g, "≈"],
    [/\\to\b|\\rightarrow\b/g, "→"],
    [/\\Leftarrow\b/g, "⇐"],
    [/\\Rightarrow\b/g, "⇒"],
    [/\\sqrt\{([^}]+)\}/g, "√($1)"],
    [/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1) / ($2)"],
  ];
  for (const [re, rep] of symbols) {
    out = out.replace(re, rep);
  }
  // Superscript & subscript digits
  const supMap: Record<string, string> = {
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
    "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", "n": "ⁿ", "i": "ⁱ",
  };
  const subMap: Record<string, string> = {
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
    "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋", "n": "ₙ", "i": "ᵢ", "x": "ₓ",
  };
  out = out.replace(/\^\{([^}]+)\}/g, (_, g: string) =>
    Array.from(g).map((c) => supMap[c] ?? c).join(""),
  );
  out = out.replace(/\^([0-9n+-])/g, (_, c: string) => supMap[c] ?? `^${c}`);
  out = out.replace(/_\{([^}]+)\}/g, (_, g: string) =>
    Array.from(g).map((c) => subMap[c] ?? c).join(""),
  );
  out = out.replace(/_([0-9nix+-])/g, (_, c: string) => subMap[c] ?? `_${c}`);
  return out.replace(/[{}]/g, "");
}
