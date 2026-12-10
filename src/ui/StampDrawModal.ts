/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** A blank square to draw a personal stamp on with pen, mouse or finger. */

import { App, Modal, Notice } from "obsidian";
import type { Stroke } from "../types/ink";
import { computeBBox, simplifyStrokePoints } from "../utils/math";
import { generateId } from "../utils/id";
import { stampFromStrokes, type MyStamp } from "../tools/Stamps";

const SIZE = 320;
/** Drawing pad pixels per stamp point: a full pad becomes a 120 pt stamp. */
const PX_PER_PT = SIZE / 120;

export class StampDrawModal extends Modal {
  private strokes: Stroke[] = [];
  private name = "";

  constructor(
    app: App,
    private color: string,
    private readonly widthPt: number,
    private readonly onSave: (stamp: MyStamp) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal", "ln-stamp-draw");
    contentEl.createEl("h2", { text: "Draw a stamp" });

    const nameInput = contentEl.createEl("input", { cls: "ln-stamp-draw-name", attr: { type: "text", placeholder: "Stamp name" } });
    nameInput.addEventListener("input", () => (this.name = nameInput.value));

    const pad = contentEl.createEl("canvas", { cls: "ln-stamp-draw-pad ln-touch-none" });
    const dpr = window.devicePixelRatio || 1;
    pad.width = SIZE * dpr;
    pad.height = SIZE * dpr;
    const ctx = pad.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const redraw = () => {
      ctx.clearRect(0, 0, SIZE, SIZE);
      for (const s of this.strokes) {
        ctx.strokeStyle = s.style.color;
        ctx.lineWidth = s.style.width * PX_PER_PT;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        s.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * PX_PER_PT, p.y * PX_PER_PT) : ctx.lineTo(p.x * PX_PER_PT, p.y * PX_PER_PT)));
        ctx.stroke();
      }
    };

    let current: Stroke | null = null;
    const pointAt = (ev: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) * (SIZE / r.width)) / PX_PER_PT,
        y: ((ev.clientY - r.top) * (SIZE / r.height)) / PX_PER_PT,
        pressure: 0.5,
        tiltX: 0,
        tiltY: 0,
        timestamp: Date.now(),
      };
    };
    pad.addEventListener("pointerdown", (ev) => {
      pad.setPointerCapture(ev.pointerId);
      const p = pointAt(ev);
      current = {
        id: generateId("str"),
        points: [p],
        style: { brush: "ballpoint", width: this.widthPt, color: this.color, opacity: 1, smoothing: 0, pressureSensitivity: 0, tiltSensitivity: 0 },
        bbox: computeBBox([p], this.widthPt),
        createdAt: Date.now(),
        layer: "ink",
      };
      this.strokes.push(current);
    });
    pad.addEventListener("pointermove", (ev) => {
      if (!current) return;
      current.points.push(pointAt(ev));
      redraw();
    });
    const finish = () => {
      if (!current) return;
      if (current.points.length === 1) current.points.push({ ...current.points[0], x: current.points[0].x + 0.01 });
      current.points = simplifyStrokePoints(current.points, 0.15);
      current.bbox = computeBBox(current.points, this.widthPt);
      current = null;
      redraw();
    };
    pad.addEventListener("pointerup", finish);
    pad.addEventListener("pointercancel", finish);

    const tools = contentEl.createDiv({ cls: "ln-stamp-draw-tools" });
    const colorInput = tools.createEl("input", { attr: { type: "color", value: this.color, title: "Ink colour" } });
    colorInput.addEventListener("input", () => (this.color = colorInput.value));
    const undo = tools.createEl("button", { text: "Undo", attr: { type: "button" } });
    undo.addEventListener("click", () => {
      this.strokes.pop();
      redraw();
    });
    const clear = tools.createEl("button", { text: "Clear", attr: { type: "button" } });
    clear.addEventListener("click", () => {
      this.strokes = [];
      redraw();
    });

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    footer.createEl("button", { cls: "mod-cta", text: "Save stamp", attr: { type: "button" } }).addEventListener("click", () => {
      const stamp = stampFromStrokes(this.strokes, this.name || "My stamp");
      if (!stamp) {
        new Notice("Draw something first.");
        return;
      }
      this.close();
      this.onSave(stamp);
    });
    window.setTimeout(() => nameInput.focus(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
