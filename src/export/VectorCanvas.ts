/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** One step of a path; curves are always cubic. */
export type PathStep =
  | { op: "M" | "L"; x: number; y: number }
  | { op: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: "Z" };

/** What `createLinearGradient` returns here. */
export class VectorGradient {
  readonly stops: { offset: number; color: string }[] = [];

  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly x1: number,
    readonly y1: number,
  ) {}

  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset, color });
  }
}

export interface PaintState {
  font: string;
  fillStyle: string | VectorGradient;
  strokeStyle: string | VectorGradient;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  textAlign: string;
  textBaseline: string;
  dash: readonly number[];
}

/** A piece of text on one line, placed by the left end of its baseline. */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  /** Width it takes on screen */
  width: number;
  state: PaintState;
}

const INITIAL: PaintState = {
  font: "10px sans-serif",
  fillStyle: "#000000",
  strokeStyle: "#000000",
  lineWidth: 1,
  lineCap: "butt",
  lineJoin: "miter",
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  textAlign: "left",
  textBaseline: "alphabetic",
  dash: [],
};

/** Control point distance for a quarter circle drawn as a cubic curve. */
const QUARTER = 0.5522847498;

export function fontSizeOf(font: string): number {
  return Number(/([\d.]+)px/.exec(font)?.[1] ?? 10);
}

/**
 * The part of the canvas API that LibreNotes draws pages with. A subclass writes the result to a
 * PDF or SVG, so an export is drawn by the same code as the page on screen. Shadows are left out.
 */
export abstract class VectorCanvas {
  font = INITIAL.font;
  fillStyle: string | VectorGradient = INITIAL.fillStyle;
  strokeStyle: string | VectorGradient = INITIAL.strokeStyle;
  lineWidth = INITIAL.lineWidth;
  lineCap = INITIAL.lineCap;
  lineJoin = INITIAL.lineJoin;
  globalAlpha = INITIAL.globalAlpha;
  globalCompositeOperation = INITIAL.globalCompositeOperation;
  textAlign = INITIAL.textAlign;
  textBaseline = INITIAL.textBaseline;
  protected dash: readonly number[] = [];
  private readonly stack: PaintState[] = [];
  private path: PathStep[] = [];
  /** Words of one line that follow each other are written as one piece of text */
  private pending: TextRun | null = null;
  private readonly ruler: CanvasRenderingContext2D | null;

  constructor() {
    // Measuring with the screen's own fonts gives the same line breaks as on the canvas
    this.ruler = typeof document === "undefined" ? null : createEl("canvas").getContext("2d");
  }

  protected abstract writePath(steps: readonly PathStep[], kind: "fill" | "stroke"): void;
  protected abstract writeClip(steps: readonly PathStep[]): void;
  protected abstract writeText(run: TextRun): void;
  protected abstract writeImage(image: unknown, x: number, y: number, width: number, height: number): void;
  protected abstract writeTransform(kind: "translate" | "rotate", a: number, b: number): void;
  protected abstract writeSave(): void;
  protected abstract writeRestore(): void;
  /** Text width when there is no canvas to measure with (tests). */
  protected abstract estimateWidth(text: string): number;

  protected get state(): PaintState {
    const { font, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, globalAlpha, globalCompositeOperation } = this;
    const { textAlign, textBaseline, dash } = this;
    return {
      font, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, globalAlpha, globalCompositeOperation, textAlign, textBaseline, dash,
    };
  }

  save(): void {
    this.flush();
    this.stack.push(this.state);
    this.writeSave();
  }

  restore(): void {
    this.flush();
    const state = this.stack.pop();
    if (!state) return;
    Object.assign(this, state);
    this.writeRestore();
  }

  translate(x: number, y: number): void {
    if (!finite(x, y)) return;
    this.flush();
    this.writeTransform("translate", x, y);
  }

  rotate(angle: number): void {
    if (!finite(angle)) return;
    this.flush();
    this.writeTransform("rotate", angle, 0);
  }

  setLineDash(dash: readonly number[]): void {
    const clean = dash.map(Number);
    const usable = clean.every((n) => Number.isFinite(n) && n >= 0) && clean.some((n) => n > 0);
    this.dash = usable ? (clean.length % 2 ? [...clean, ...clean] : clean) : [];
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): VectorGradient {
    return new VectorGradient(x0, y0, x1, y1);
  }

  beginPath(): void {
    this.path = [];
  }

  moveTo(x: number, y: number): void {
    if (!finite(x, y)) return;
    this.path.push({ op: "M", x, y });
  }

  lineTo(x: number, y: number): void {
    if (!finite(x, y)) return;
    this.path.push({ op: this.path.length ? "L" : "M", x, y });
  }

  closePath(): void {
    if (this.path.length) this.path.push({ op: "Z" });
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    if (!finite(cx, cy, x, y)) return;
    const from = this.lastPoint() ?? { x: cx, y: cy };
    if (!this.path.length) this.moveTo(cx, cy);
    this.path.push({
      op: "C",
      x1: from.x + ((cx - from.x) * 2) / 3,
      y1: from.y + ((cy - from.y) * 2) / 3,
      x2: x + ((cx - x) * 2) / 3,
      y2: y + ((cy - y) * 2) / 3,
      x,
      y,
    });
  }

  arc(cx: number, cy: number, r: number, start: number, end: number): void {
    this.arcSteps(cx, cy, r, r, start, end);
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, _turn: number, start: number, end: number): void {
    this.arcSteps(cx, cy, rx, ry, start, end);
  }

  rect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    this.path.push(...rectSteps(x, y, w, h));
  }

  roundRect(x: number, y: number, w: number, h: number, radius: number): void {
    if (!finite(x, y, w, h)) return;
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    if (!(r > 0)) return this.rect(x, y, w, h);
    const k = r * (1 - QUARTER);
    const [right, bottom] = [x + w, y + h];
    this.path.push(
      { op: "M", x: x + r, y },
      { op: "L", x: right - r, y },
      { op: "C", x1: right - k, y1: y, x2: right, y2: y + k, x: right, y: y + r },
      { op: "L", x: right, y: bottom - r },
      { op: "C", x1: right, y1: bottom - k, x2: right - k, y2: bottom, x: right - r, y: bottom },
      { op: "L", x: x + r, y: bottom },
      { op: "C", x1: x + k, y1: bottom, x2: x, y2: bottom - k, x, y: bottom - r },
      { op: "L", x, y: y + r },
      { op: "C", x1: x, y1: y + k, x2: x + k, y2: y, x: x + r, y },
      { op: "Z" },
    );
  }

  fill(): void {
    this.flush();
    if (this.path.length) this.writePath(this.path, "fill");
  }

  stroke(): void {
    this.flush();
    if (this.path.length && this.lineWidth > 0) this.writePath(this.path, "stroke");
  }

  clip(): void {
    this.flush();
    if (this.path.length) this.writeClip(this.path);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    this.flush();
    this.writePath(rectSteps(x, y, w, h), "fill");
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    this.flush();
    if (this.lineWidth > 0) this.writePath(rectSteps(x, y, w, h), "stroke");
  }

  drawImage(image: unknown, x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    this.flush();
    this.writeImage(image, x, y, w, h);
  }

  measureText(text: string): { width: number } {
    if (this.ruler) {
      this.ruler.font = this.font;
      return { width: this.ruler.measureText(text).width };
    }
    return { width: this.estimateWidth(text) };
  }

  fillText(text: string, x: number, y: number, maxWidth = Infinity): void {
    if (!finite(x, y)) return;
    const width = Math.min(maxWidth, this.measureText(text).width);
    const left = this.textAlign === "center" ? x - width / 2 : this.textAlign === "right" ? x - width : x;
    const size = fontSizeOf(this.font);
    const baseline = this.textBaseline === "top" ? y + size * 0.85 : this.textBaseline === "middle" ? y + size * 0.35 : y;
    const prev = this.pending;
    if (
      prev &&
      prev.y === baseline &&
      Math.abs(prev.x + prev.width - left) < 0.01 &&
      prev.state.font === this.font &&
      prev.state.fillStyle === this.fillStyle &&
      prev.state.globalAlpha === this.globalAlpha
    ) {
      prev.text += text;
      prev.width += width;
      return;
    }
    this.flush();
    this.pending = { text, x: left, y: baseline, width, state: this.state };
  }

  /** Writes the text collected so far; call once more when done. */
  flush(): void {
    const run = this.pending;
    this.pending = null;
    if (run && run.text.trim()) this.writeText(run);
  }

  protected get measures(): boolean {
    return this.ruler !== null;
  }

  private lastPoint(): { x: number; y: number } | null {
    for (let i = this.path.length - 1; i >= 0; i--) {
      const step = this.path[i];
      if (step.op !== "Z") return step;
    }
    return null;
  }

  private arcSteps(cx: number, cy: number, rx: number, ry: number, start: number, end: number): void {
    if (!finite(cx, cy, rx, ry, start, end)) return;
    const sweep = Math.min(Math.PI * 2, end - start);
    const parts = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
    const step = sweep / parts;
    const k = (4 / 3) * Math.tan(step / 4);
    this.lineTo(cx + Math.cos(start) * rx, cy + Math.sin(start) * ry);
    for (let i = 0; i < parts; i++) {
      const [a, b] = [start + i * step, start + (i + 1) * step];
      const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      this.path.push({
        op: "C",
        x1: cx + (ca - k * sa) * rx,
        y1: cy + (sa + k * ca) * ry,
        x2: cx + (cb + k * sb) * rx,
        y2: cy + (sb - k * cb) * ry,
        x: cx + cb * rx,
        y: cy + sb * ry,
      });
    }
  }
}

/** A real canvas ignores calls with NaN or infinity; written into a file they would break the page. */
function finite(...values: number[]): boolean {
  return values.every(Number.isFinite);
}

/** Opacity as a canvas would accept it. */
export function alphaOf(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

function rectSteps(x: number, y: number, w: number, h: number): PathStep[] {
  return [
    { op: "M", x, y },
    { op: "L", x: x + w, y },
    { op: "L", x: x + w, y: y + h },
    { op: "L", x, y: y + h },
    { op: "Z" },
  ];
}
