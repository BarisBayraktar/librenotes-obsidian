/*
 * LibreNotes for Obsidian — Interactive Scientific Calculator Panel
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  calculatorToLatex,
  evaluateExpression,
  formatCalcResult,
  type AngleUnit,
} from "../tools/ScientificCalculator";
import { appendIcon } from "./Icons";

type CalcTab = "Basic" | "Trig" | "Calculus" | "Bases" | "Memory";

interface CalcHistoryEntry {
  expr: string;
  result: string;
  value: number;
}

export interface CalculatorPanelCallbacks {
  onInsertEquation: (latexOrExpr: string, answer: string) => void;
  onInsertAnswer: (answer: string) => void;
  onClose: () => void;
}

/** A result reused in the next expression: "-3" squared is 9 and "2/3" squared is 4/9. */
function asOperand(text: string): string {
  return /^-|\//.test(text) ? `(${text})` : text;
}

/**
 * Sleek slide-over Scientific Calculator panel inspired by modern tablet note apps.
 * 100% offline, powered by our safe recursive-descent math parser.
 */
export class CalculatorPanel {
  private expr = "";
  private angleUnit: AngleUnit = "DEG";
  private asFraction = false;
  private activeTab: CalcTab = "Basic";
  private showHistory = false;
  private ans = 0;
  private memory = 0;
  private history: CalcHistoryEntry[] = [];
  private containerEl: HTMLElement | null = null;

  constructor(private readonly callbacks: CalculatorPanelCallbacks) {}

  mount(parent: HTMLElement): HTMLElement {
    const el = parent.createDiv({ cls: "ln-calc-panel" });
    this.containerEl = el;
    this.render();
    return el;
  }

  private evaluateCurrent(): { ok: boolean; value: number; text: string } {
    if (!this.expr.trim()) return { ok: true, value: 0, text: "0" };
    try {
      const val = evaluateExpression(this.expr, {
        angleUnit: this.angleUnit,
        ans: this.ans,
      });
      return { ok: true, value: val, text: formatCalcResult(val, this.asFraction) };
    } catch {
      return { ok: false, value: NaN, text: "…" };
    }
  }

  private commitEquals(): void {
    const res = this.evaluateCurrent();
    if (!res.ok || !this.expr.trim()) return;
    this.ans = res.value;
    this.history.unshift({ expr: this.expr, result: res.text, value: res.value });
    if (this.history.length > 30) this.history.pop();
    this.expr = asOperand(res.text);
    this.render();
  }

  private appendToken(tok: string): void {
    this.expr += tok;
    this.render();
  }

  private render(): void {
    const root = this.containerEl;
    if (!root) return;
    root.empty();

    // Header
    const head = root.createDiv({ cls: "ln-calc-header" });
    const titleWrap = head.createDiv({ cls: "ln-calc-title" });
    appendIcon(titleWrap, "calculator", 16);
    titleWrap.createSpan({ text: "Calculator" });

    const closeBtn = head.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      text: "×",
      attr: { type: "button", title: "Close Calculator", "aria-label": "Close Calculator" },
    });
    closeBtn.addEventListener("click", () => this.callbacks.onClose());

    // Display Box
    const display = root.createDiv({ cls: "ln-calc-display" });
    const dispTop = display.createDiv({ cls: "ln-calc-display-top" });

    const modeLeft = dispTop.createDiv({ cls: "ln-calc-mode-pills" });
    const degBtn = modeLeft.createEl("button", {
      cls: "ln-calc-pill-btn is-active",
      text: this.angleUnit,
      attr: { type: "button", title: "Toggle Degrees / Radians" },
    });
    degBtn.addEventListener("click", () => {
      this.angleUnit = this.angleUnit === "DEG" ? "RAD" : "DEG";
      this.render();
    });

    const fracBtn = modeLeft.createEl("button", {
      cls: `ln-calc-pill-btn ${this.asFraction ? "is-active" : ""}`,
      text: "a/b",
      attr: { type: "button", title: "Toggle Fraction Display" },
    });
    fracBtn.addEventListener("click", () => {
      this.asFraction = !this.asFraction;
      this.render();
    });

    const histBtn = dispTop.createEl("button", {
      cls: `ln-ghost-icon-btn ln-ghost-icon-sm ${this.showHistory ? "is-active" : ""}`,
      attr: { type: "button", title: "Calculation History", "aria-label": "History" },
    });
    appendIcon(histBtn, "history", 15);
    histBtn.addEventListener("click", () => {
      this.showHistory = !this.showHistory;
      this.render();
    });

    const input = display.createEl("input", {
      cls: "ln-calc-expr-input",
      attr: {
        type: "text",
        value: this.expr,
        placeholder: "Type or tap expression…",
        spellcheck: "false",
      },
    });
    const evalState = this.evaluateCurrent();
    const resLine = display.createDiv({ cls: "ln-calc-result-line", text: evalState.text });

    input.addEventListener("input", () => {
      this.expr = input.value;
      const next = this.evaluateCurrent();
      resLine.setText(next.text);
    });
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        ev.preventDefault();
        this.commitEquals();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        this.callbacks.onClose();
      }
    });

    // Optional History drawer
    if (this.showHistory) {
      const histBox = root.createDiv({ cls: "ln-calc-history" });
      if (this.history.length === 0) {
        histBox.createDiv({ cls: "ln-lib-empty-hint", text: "No history yet." });
      } else {
        for (const h of this.history.slice(0, 8)) {
          const row = histBox.createEl("button", {
            cls: "ln-calc-hist-item",
            attr: { type: "button" },
          });
          row.createSpan({ text: h.expr });
          row.createSpan({ cls: "ln-calc-hist-res", text: `= ${h.result}` });
          row.addEventListener("click", () => {
            this.expr = h.expr;
            this.showHistory = false;
            this.render();
          });
        }
      }
    }

    // Insert & Insert answer pills
    const insertRow = root.createDiv({ cls: "ln-calc-insert-row" });
    const insertExprBtn = insertRow.createEl("button", {
      cls: "ln-calc-insert-btn",
      text: "Insert",
      attr: { type: "button", title: "Insert full equation onto current page" },
    });
    insertExprBtn.addEventListener("click", () => {
      const cur = this.evaluateCurrent();
      const text = this.expr.trim() || "0";
      const ans = cur.ok ? cur.text : "";
      if (cur.ok) this.ans = cur.value;
      this.callbacks.onInsertEquation(calculatorToLatex(text), ans);
    });

    const insertAnsBtn = insertRow.createEl("button", {
      cls: "ln-calc-insert-btn",
      text: "Insert answer",
      attr: { type: "button", title: "Insert calculated answer onto current page" },
    });
    insertAnsBtn.addEventListener("click", () => {
      const cur = this.evaluateCurrent();
      if (!cur.ok) return;
      this.ans = cur.value;
      this.callbacks.onInsertAnswer(cur.text);
    });

    // Mode tabs: Basic | Trig | Calculus | Bases | Memory
    const tabBar = root.createDiv({ cls: "ln-calc-tabs" });
    const tabs: CalcTab[] = ["Basic", "Trig", "Calculus", "Bases", "Memory"];
    for (const tab of tabs) {
      const b = tabBar.createEl("button", {
        cls: `ln-calc-tab ${this.activeTab === tab ? "is-active" : ""}`,
        text: tab,
        attr: { type: "button" },
      });
      b.addEventListener("click", () => {
        this.activeTab = tab;
        this.render();
      });
    }

    // Scientific Function Grid for active tab
    if (this.activeTab === "Bases") {
      const basesBox = root.createDiv({ cls: "ln-calc-bases" });
      const intVal = evalState.ok && Number.isFinite(evalState.value) ? Math.trunc(evalState.value) : 0;
      const rows: [string, string][] = [
        ["DEC", String(intVal)],
        ["HEX", "0x" + (intVal >>> 0).toString(16).toUpperCase()],
        ["BIN", "0b" + (intVal >>> 0).toString(2)],
        ["OCT", "0o" + (intVal >>> 0).toString(8)],
      ];
      for (const [label, val] of rows) {
        const r = basesBox.createDiv({ cls: "ln-calc-base-row" });
        r.createSpan({ cls: "ln-calc-base-lbl", text: label });
        r.createSpan({ cls: "ln-calc-base-val", text: val });
      }
    } else {
      const fnGrid = root.createDiv({ cls: "ln-calc-fn-grid" });
      const addFn = (label: string, action: () => void) => {
        const btn = fnGrid.createEl("button", {
          cls: "ln-calc-key ln-calc-key-fn",
          text: label,
          attr: { type: "button" },
        });
        btn.addEventListener("click", action);
      };

      if (this.activeTab === "Basic") {
        addFn("x²", () => this.appendToken("^2"));
        addFn("xʸ", () => this.appendToken("^"));
        addFn("√", () => this.appendToken("sqrt("));
        addFn("ⁿ√", () => this.appendToken("nroot("));
        addFn("x⁻¹", () => this.appendToken("^(-1)"));
        addFn("π", () => this.appendToken("π"));
        addFn("ln", () => this.appendToken("ln("));
        addFn("log", () => this.appendToken("log("));
        addFn("eˣ", () => this.appendToken("exp("));
        addFn("10ˣ", () => this.appendToken("10^("));
        addFn("e", () => this.appendToken("e"));
        addFn("x", () => this.appendToken("x"));
        addFn("mod", () => this.appendToken(" mod "));
        addFn("|x|", () => this.appendToken("abs("));
        addFn("%", () => this.appendToken("/100"));
        addFn("n!", () => this.appendToken("!"));
        // "2e3" is one number, but after ")" an "e" would be Euler's number
        addFn("EXP", () => this.appendToken(/[0-9.]$/.test(this.expr) ? "e" : "×10^"));
        addFn("logₐ", () => this.appendToken("log("));
      } else if (this.activeTab === "Trig") {
        addFn("sin", () => this.appendToken("sin("));
        addFn("cos", () => this.appendToken("cos("));
        addFn("tan", () => this.appendToken("tan("));
        addFn("asin", () => this.appendToken("asin("));
        addFn("acos", () => this.appendToken("acos("));
        addFn("atan", () => this.appendToken("atan("));
        addFn("sinh", () => this.appendToken("sinh("));
        addFn("cosh", () => this.appendToken("cosh("));
        addFn("tanh", () => this.appendToken("tanh("));
        addFn("π", () => this.appendToken("π"));
        addFn("π/2", () => this.appendToken("(π/2)"));
        addFn("2π", () => this.appendToken("(2π)"));
      } else if (this.activeTab === "Calculus") {
        addFn("d/dx", () => this.appendToken("deriv(x^2, 3)"));
        addFn("∫ₐᵇ", () => this.appendToken("integ(x^2, 0, 1)"));
        addFn("x", () => this.appendToken("x"));
        addFn("x²", () => this.appendToken("x^2"));
        addFn("x³", () => this.appendToken("x^3"));
        addFn(",", () => this.appendToken(", "));
      } else if (this.activeTab === "Memory") {
        addFn("MC", () => { this.memory = 0; this.render(); });
        addFn("MR", () => this.appendToken(asOperand(String(this.memory))));
        addFn("M+", () => { if (evalState.ok) this.memory += evalState.value; this.render(); });
        addFn("M−", () => { if (evalState.ok) this.memory -= evalState.value; this.render(); });
        addFn("MS", () => { if (evalState.ok) this.memory = evalState.value; this.render(); });
        addFn(`M=${formatCalcResult(this.memory)}`, () => this.appendToken(asOperand(String(this.memory))));
      }
    }

    // Core Numeric & Operator Keypad
    const pad = root.createDiv({ cls: "ln-calc-keypad" });
    const addKey = (label: string, cls: string, onClick: () => void) => {
      const b = pad.createEl("button", {
        cls: `ln-calc-key ${cls}`,
        text: label,
        attr: { type: "button" },
      });
      b.addEventListener("click", onClick);
    };

    addKey("AC", "ln-calc-key-util", () => { this.expr = ""; this.render(); });
    addKey("⌫", "ln-calc-key-util", () => { this.expr = this.expr.slice(0, -1); this.render(); });
    addKey("(", "ln-calc-key-util", () => this.appendToken("("));
    addKey(")", "ln-calc-key-util", () => this.appendToken(")"));
    addKey("÷", "ln-calc-key-op", () => this.appendToken("÷"));

    addKey("7", "ln-calc-key-num", () => this.appendToken("7"));
    addKey("8", "ln-calc-key-num", () => this.appendToken("8"));
    addKey("9", "ln-calc-key-num", () => this.appendToken("9"));
    addKey("Ans", "ln-calc-key-util", () => this.appendToken("Ans"));
    addKey("×", "ln-calc-key-op", () => this.appendToken("×"));

    addKey("4", "ln-calc-key-num", () => this.appendToken("4"));
    addKey("5", "ln-calc-key-num", () => this.appendToken("5"));
    addKey("6", "ln-calc-key-num", () => this.appendToken("6"));
    addKey(",", "ln-calc-key-util", () => this.appendToken(", "));
    addKey("−", "ln-calc-key-op", () => this.appendToken("-"));

    addKey("1", "ln-calc-key-num", () => this.appendToken("1"));
    addKey("2", "ln-calc-key-num", () => this.appendToken("2"));
    addKey("3", "ln-calc-key-num", () => this.appendToken("3"));
    addKey(".", "ln-calc-key-num", () => this.appendToken("."));
    addKey("+", "ln-calc-key-op", () => this.appendToken("+"));

    addKey("0", "ln-calc-key-num ln-calc-key-zero", () => this.appendToken("0"));
    addKey("=", "ln-calc-key-eq", () => this.commitEquals());
  }
}
