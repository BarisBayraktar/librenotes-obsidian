/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Single source of truth for planner page geometry. The paper renderer (canvas), the PDF
 * exporter and the planner generator (typed dates + link hotspots) all read these rectangles,
 * so rules, text and tap targets always line up.
 */

export type PlannerKind = "planner-year" | "planner-month" | "planner-week" | "planner-day";

export interface PlannerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlannerSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Visual weight: "rule" = faint writing line, "frame" = box / divider */
  weight: "rule" | "frame";
}

export interface PlannerPaperLabel {
  x: number;
  y: number;
  text: string;
  size: number;
}

/** What the paper itself draws (language-neutral: rules, frames, hour numerals). */
export interface PlannerPaper {
  boxes: PlannerRect[];
  segments: PlannerSegment[];
  labels: PlannerPaperLabel[];
}

export interface PlannerRegions {
  /** Title band at the top of every planner page */
  header: PlannerRect;
  /** Year: 12 month boxes (3 × 4) */
  monthBoxes: PlannerRect[];
  /** Month: 7 weekday heading cells */
  weekdayHeads: PlannerRect[];
  /** Month: 6 × 7 day cells, row-major */
  dayCells: PlannerRect[];
  /** Month: 6 week-number cells at the left of each row */
  weekCells: PlannerRect[];
  /** Week: 7 day rows; Day: unused */
  dayRows: PlannerRect[];
  /** Day: schedule column, tasks column and notes block */
  schedule: PlannerRect | null;
  tasks: PlannerRect | null;
  notes: PlannerRect | null;
}

export const PLANNER_MARGIN = 36;
const HEADER_TOP = 26;
const HEADER_H = 60;
const BODY_TOP = HEADER_TOP + HEADER_H + 18;
const WEEK_COL_W = 30;
const WEEKDAY_HEAD_H = 22;
const ROW_LABEL_H = 20;
const RULE_GAP = 22;
const DAY_FIRST_HOUR = 7;
const DAY_HOURS = 16; // 07:00 – 22:00

export function isPlannerKind(kind: string): kind is PlannerKind {
  return kind === "planner-year" || kind === "planner-month" || kind === "planner-week" || kind === "planner-day";
}

function emptyRegions(w: number): PlannerRegions {
  return {
    header: { x: PLANNER_MARGIN, y: HEADER_TOP, w: w - PLANNER_MARGIN * 2, h: HEADER_H },
    monthBoxes: [],
    weekdayHeads: [],
    dayCells: [],
    weekCells: [],
    dayRows: [],
    schedule: null,
    tasks: null,
    notes: null,
  };
}

export function plannerRegions(kind: PlannerKind, w: number, h: number): PlannerRegions {
  const r = emptyRegions(w);
  const left = PLANNER_MARGIN;
  const right = w - PLANNER_MARGIN;
  const bottom = h - PLANNER_MARGIN;
  const innerW = right - left;

  switch (kind) {
    case "planner-year": {
      const cols = 3;
      const rows = 4;
      const gap = 12;
      const boxW = (innerW - gap * (cols - 1)) / cols;
      const boxH = (bottom - BODY_TOP - gap * (rows - 1)) / rows;
      for (let i = 0; i < 12; i++) {
        const c = i % cols;
        const row = Math.floor(i / cols);
        r.monthBoxes.push({ x: left + c * (boxW + gap), y: BODY_TOP + row * (boxH + gap), w: boxW, h: boxH });
      }
      break;
    }
    case "planner-month": {
      const gridLeft = left + WEEK_COL_W;
      const cellW = (right - gridLeft) / 7;
      const notesH = 120;
      const gridTop = BODY_TOP + WEEKDAY_HEAD_H;
      const gridBottom = bottom - notesH - 14;
      const cellH = (gridBottom - gridTop) / 6;
      for (let c = 0; c < 7; c++) {
        r.weekdayHeads.push({ x: gridLeft + c * cellW, y: BODY_TOP, w: cellW, h: WEEKDAY_HEAD_H });
      }
      for (let row = 0; row < 6; row++) {
        r.weekCells.push({ x: left, y: gridTop + row * cellH, w: WEEK_COL_W, h: cellH });
        for (let c = 0; c < 7; c++) {
          r.dayCells.push({ x: gridLeft + c * cellW, y: gridTop + row * cellH, w: cellW, h: cellH });
        }
      }
      r.notes = { x: left, y: gridBottom + 14, w: innerW, h: notesH };
      break;
    }
    case "planner-week": {
      const rowH = (bottom - BODY_TOP) / 7;
      for (let i = 0; i < 7; i++) {
        r.dayRows.push({ x: left, y: BODY_TOP + i * rowH, w: innerW, h: rowH });
      }
      break;
    }
    case "planner-day": {
      const midX = left + innerW * 0.5;
      const notesTop = BODY_TOP + (bottom - BODY_TOP) * 0.58;
      r.schedule = { x: left, y: BODY_TOP, w: midX - left - 10, h: bottom - BODY_TOP };
      r.tasks = { x: midX + 10, y: BODY_TOP, w: right - midX - 10, h: notesTop - BODY_TOP - 12 };
      r.notes = { x: midX + 10, y: notesTop, w: right - midX - 10, h: bottom - notesTop };
      break;
    }
  }
  return r;
}

function rulesIn(rect: PlannerRect, top: number, out: PlannerSegment[], inset = 8): void {
  for (let y = top; y < rect.y + rect.h - 4; y += RULE_GAP) {
    out.push({ x1: rect.x + inset, y1: y, x2: rect.x + rect.w - inset, y2: y, weight: "rule" });
  }
}

/** Paper geometry for a planner template (everything that is drawn, never typed). */
export function plannerPaper(kind: PlannerKind, w: number, h: number): PlannerPaper {
  const r = plannerRegions(kind, w, h);
  const paper: PlannerPaper = { boxes: [], segments: [], labels: [] };
  // Header underline
  paper.segments.push({
    x1: r.header.x,
    y1: r.header.y + r.header.h,
    x2: r.header.x + r.header.w,
    y2: r.header.y + r.header.h,
    weight: "frame",
  });

  switch (kind) {
    case "planner-year":
      for (const box of r.monthBoxes) paper.boxes.push(box);
      break;
    case "planner-month": {
      for (const cell of r.dayCells) paper.boxes.push(cell);
      for (const cell of r.weekCells) paper.boxes.push(cell);
      if (r.notes) {
        paper.boxes.push(r.notes);
        rulesIn(r.notes, r.notes.y + ROW_LABEL_H + 6, paper.segments);
      }
      break;
    }
    case "planner-week":
      for (const row of r.dayRows) {
        paper.boxes.push(row);
        rulesIn(row, row.y + ROW_LABEL_H + RULE_GAP * 0.6, paper.segments);
      }
      break;
    case "planner-day": {
      if (r.schedule) {
        const s = r.schedule;
        const rowH = (s.h - ROW_LABEL_H) / DAY_HOURS;
        for (let i = 0; i <= DAY_HOURS; i++) {
          const y = s.y + ROW_LABEL_H + i * rowH;
          paper.segments.push({ x1: s.x, y1: y, x2: s.x + s.w, y2: y, weight: i === 0 ? "frame" : "rule" });
          if (i < DAY_HOURS) {
            paper.labels.push({
              x: s.x + 2,
              y: y + 11,
              text: `${String(DAY_FIRST_HOUR + i).padStart(2, "0")}:00`,
              size: 8,
            });
          }
        }
      }
      for (const block of [r.tasks, r.notes]) {
        if (!block) continue;
        paper.segments.push({ x1: block.x, y1: block.y + ROW_LABEL_H, x2: block.x + block.w, y2: block.y + ROW_LABEL_H, weight: "frame" });
        rulesIn(block, block.y + ROW_LABEL_H + RULE_GAP, paper.segments, 0);
      }
      break;
    }
  }
  return paper;
}

/** A paper line with its own weight, used by templates that are pure line art. */
export interface PaperLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  alpha: number;
}

/**
 * Line geometry for the millimetre, hexagonal and calligraphy papers. Shared by the canvas
 * renderer and the PDF exporter so both draw exactly the same page.
 */
export function linePaper(kind: "millimetre" | "hexagonal" | "calligraphy", w: number, h: number): PaperLine[] {
  const out: PaperLine[] = [];
  if (kind === "millimetre") {
    const mm = 2.8346;
    for (let i = 1; i * mm < Math.max(w, h); i++) {
      const width = i % 10 === 0 ? 0.8 : i % 5 === 0 ? 0.45 : 0.25;
      const alpha = i % 10 === 0 ? 0.85 : i % 5 === 0 ? 0.6 : 0.35;
      const v = i * mm;
      if (v < w) out.push({ x1: v, y1: 0, x2: v, y2: h, width, alpha });
      if (v < h) out.push({ x1: 0, y1: v, x2: w, y2: v, width, alpha });
    }
  } else if (kind === "hexagonal") {
    const r = 12; // circumradius (pt)
    const hexW = Math.sqrt(3) * r;
    for (let row = 0, cy = -r * 0.5; cy < h + r; row++, cy += r * 1.5) {
      const offset = row % 2 === 0 ? 0 : hexW / 2;
      for (let cx = offset; cx < w + hexW; cx += hexW) {
        // Draw 3 of the 6 edges per cell; neighbours supply the rest (no doubled lines)
        for (const k of [0, 1, 2]) {
          const a1 = Math.PI / 6 + (k * Math.PI) / 3;
          const a2 = Math.PI / 6 + ((k + 1) * Math.PI) / 3;
          out.push({
            x1: cx + r * Math.cos(a1),
            y1: cy + r * Math.sin(a1),
            x2: cx + r * Math.cos(a2),
            y2: cy + r * Math.sin(a2),
            width: 0.6,
            alpha: 0.7,
          });
        }
      }
    }
  } else {
    const xHeight = 14;
    const asc = xHeight * 0.85;
    const desc = xHeight * 0.85;
    const groupH = asc + xHeight + desc + 14;
    const slant = Math.tan((35 * Math.PI) / 180); // 55° letter slant
    for (let top = 60; top + groupH < h - 24; top += groupH) {
      const waistY = top + asc;
      const baseY = waistY + xHeight;
      const descY = baseY + desc;
      out.push({ x1: 24, y1: top, x2: w - 24, y2: top, width: 0.5, alpha: 0.45 });
      out.push({ x1: 24, y1: descY, x2: w - 24, y2: descY, width: 0.5, alpha: 0.45 });
      out.push({ x1: 24, y1: waistY, x2: w - 24, y2: waistY, width: 0.8, alpha: 0.85 });
      out.push({ x1: 24, y1: baseY, x2: w - 24, y2: baseY, width: 0.8, alpha: 0.85 });
      const span = descY - top;
      for (let x = 24 + span * slant; x < w - 24; x += 28) {
        out.push({ x1: x, y1: top, x2: x - span * slant, y2: descY, width: 0.45, alpha: 0.3 });
      }
    }
  }
  return out;
}
