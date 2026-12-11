/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { linePaper, plannerPaper } from "./PlannerLayout";
import type { PageTemplateConfig, PaperTint, TemplateKind } from "../types/notebook";
import { lectureTemplateRegions } from "../lecture/LectureModel";

export interface PaperPalette {
  background: string;
  line: string;
  accentLine: string;
  subtleText: string;
}

export const PAPER_PALETTES: Record<Exclude<PaperTint, "custom">, PaperPalette> = {
  white: {
    background: "#ffffff",
    line: "#cbd5e1",
    accentLine: "#f87171",
    subtleText: "#94a3b8",
  },
  cream: {
    background: "#fdfbf3",
    line: "#d6cfc2",
    accentLine: "#e07a5f",
    subtleText: "#9c9484",
  },
  vintage: {
    background: "#f7efda",
    line: "#cbbba0",
    accentLine: "#c85a53",
    subtleText: "#8c7b65",
  },
  dark: {
    background: "#161922",
    line: "#2a3142",
    accentLine: "#60a5fa",
    subtleText: "#64748b",
  },
  blueprint: {
    background: "#0f2c59",
    line: "#274c82",
    accentLine: "#60a5fa",
    subtleText: "#93c5fd",
  },
};

export interface TemplateMetadata {
  kind: TemplateKind;
  name: string;
  category: "Basic" | "Academic / STEM" | "Planning" | "Creative";
  description: string;
}

export const TEMPLATE_CATALOG: TemplateMetadata[] = [
  { kind: "blank", name: "Blank Paper", category: "Basic", description: "Clean distraction-free page" },
  { kind: "ruled-narrow", name: "Narrow Ruled", category: "Basic", description: "Compact 18pt lined paper" },
  { kind: "ruled-college", name: "College Ruled", category: "Basic", description: "Classic 24pt lined paper with margin" },
  { kind: "ruled-wide", name: "Wide Ruled", category: "Basic", description: "Spacious 32pt lined paper" },
  { kind: "lecture", name: "Lecture", category: "Academic / STEM", description: "Header, notes, Key ideas | Questions boxes and a summary; boxes feed the lecture's Markdown note" },
  { kind: "cornell", name: "Cornell Notes", category: "Academic / STEM", description: "Cue column, main notes, and summary footer" },
  { kind: "grid-5mm", name: "5mm Graph Grid", category: "Academic / STEM", description: "Standard scientific graph grid" },
  { kind: "grid-10mm", name: "10mm Grid", category: "Academic / STEM", description: "Larger squares for equations and sketches" },
  { kind: "checkered", name: "Checkered", category: "Basic", description: "Classic crisp squared notebook paper" },
  { kind: "grid-engineering", name: "Engineering Pad", category: "Academic / STEM", description: "Major/minor divisions with title frame" },
  { kind: "dot-grid", name: "Dot Grid", category: "Basic", description: "Subtle 5mm bullet-journal dots" },
  { kind: "isometric", name: "Isometric Grid", category: "Academic / STEM", description: "30° 3D geometry and physics diagrams" },
  { kind: "polar-astronomy", name: "Polar / Sky Chart", category: "Academic / STEM", description: "Concentric rings & RA/azimuth radials" },
  { kind: "log-graph", name: "Semi-Log Graph", category: "Academic / STEM", description: "Logarithmic vertical decades with linear X" },
  { kind: "music-staff", name: "Music Staff", category: "Creative", description: "5-line staves for notation" },
  { kind: "weekly-planner", name: "Weekly Planner", category: "Planning", description: "7-day columns + priorities box" },
  { kind: "daily-planner", name: "Daily Schedule", category: "Planning", description: "Hourly timeline + tasks + notes" },
  { kind: "storyboard", name: "Two-Column / Storyboard", category: "Creative", description: "Balanced dual-column layout" },
  { kind: "millimetre", name: "Millimetre", category: "Academic / STEM", description: "1 mm graph paper with 5 mm and 10 mm divisions" },
  { kind: "hexagonal", name: "Hexagonal", category: "Academic / STEM", description: "Hex grid for chemistry structures and game maps" },
  { kind: "calligraphy", name: "Calligraphy", category: "Creative", description: "Ascender, x-height, baseline and descender guides with slant lines" },
  { kind: "cover", name: "Notebook Cover Page", category: "Creative", description: "Displays the notebook's front cover art" },
];

export function resolvePaperPalette(config: PageTemplateConfig): PaperPalette {
  const base =
    config.paperTint === "custom"
      ? {
          background: config.customPaperColor ?? "#ffffff",
          line: "#cbd5e1",
          accentLine: "#f87171",
          subtleText: "#94a3b8",
        }
      : PAPER_PALETTES[config.paperTint] ?? PAPER_PALETTES.cream;

  return {
    background: config.paperTint === "custom" ? config.customPaperColor ?? base.background : base.background,
    line: config.lineColor ?? base.line,
    accentLine: base.accentLine,
    subtleText: base.subtleText,
  };
}

/**
 * Pure vector Canvas2D template renderer — razor sharp at any zoom level (25% to 500%+).
 */
export function renderPageTemplate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: PageTemplateConfig,
): void {
  const palette = resolvePaperPalette(config);

  ctx.save();
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = palette.line;
  ctx.fillStyle = palette.line;
  ctx.lineWidth = 0.7;

  const spacing = config.lineSpacingPt ?? defaultSpacing(config.kind);
  const marginX = config.marginLeftPt ?? 64;

  switch (config.kind) {
    case "blank":
    case "pdf":
    case "custom-image":
      break;

    case "ruled-narrow":
    case "ruled-college":
    case "ruled-wide": {
      const topStart = 72;
      ctx.beginPath();
      for (let y = topStart; y < height - 24; y += spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      // Vertical margin rule
      if (marginX > 0) {
        ctx.strokeStyle = palette.accentLine;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.moveTo(marginX, 0);
        ctx.lineTo(marginX, height);
        ctx.stroke();
      }
      break;
    }

    case "lecture": {
      const regions = lectureTemplateRegions(width, height);
      const notes = regions.find((r) => r.id === "notes")!;
      // Ruled writing lines in the notes area and the three boxes
      ctx.beginPath();
      for (const r of regions) {
        if (r.id === "header") continue;
        const top = r.id === "notes" ? r.y + spacing : r.y + 22 + spacing * 0.6;
        for (let y = top; y < r.y + r.height - 6; y += spacing) {
          ctx.moveTo(r.x + 8, y);
          ctx.lineTo(r.x + r.width - 8, y);
        }
      }
      ctx.stroke();

      ctx.strokeStyle = palette.accentLine;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(notes.x, notes.y);
      ctx.lineTo(notes.x + notes.width, notes.y);
      ctx.stroke();
      for (const r of regions) {
        if (r.id === "header" || r.id === "notes") continue;
        ctx.strokeRect(r.x, r.y, r.width, r.height);
      }

      ctx.fillStyle = palette.subtleText;
      ctx.font = "600 9px sans-serif";
      for (const r of regions) {
        if (r.label && r.id !== "notes") ctx.fillText(r.label, r.x + 8, r.y + 14);
      }
      break;
    }

    case "cornell": {
      const headerY = 82;
      const cueX = Math.min(180, width * 0.28);
      const footerY = height - 130;

      // Ruled lines inside main note area
      ctx.beginPath();
      for (let y = headerY + spacing; y < footerY; y += spacing) {
        ctx.moveTo(cueX, y);
        ctx.lineTo(width - 24, y);
      }
      for (let y = footerY + spacing; y < height - 20; y += spacing) {
        ctx.moveTo(24, y);
        ctx.lineTo(width - 24, y);
      }
      ctx.stroke();

      // Structural Cornell dividers
      ctx.strokeStyle = palette.accentLine;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(24, headerY);
      ctx.lineTo(width - 24, headerY);
      ctx.moveTo(cueX, headerY);
      ctx.lineTo(cueX, footerY);
      ctx.moveTo(24, footerY);
      ctx.lineTo(width - 24, footerY);
      ctx.stroke();

      ctx.fillStyle = palette.subtleText;
      ctx.font = "600 9px sans-serif";
      ctx.fillText("TOPIC / DATE", 28, 30);
      ctx.fillText("CUES & QUESTIONS", 28, headerY + 14);
      ctx.fillText("NOTES", cueX + 10, headerY + 14);
      ctx.fillText("SUMMARY", 28, footerY + 14);
      break;
    }

    case "grid-5mm":
    case "grid-10mm": {
      const step = config.kind === "grid-5mm" ? 14.17 : 28.35;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      break;
    }

    case "checkered": {
      const step = config.lineSpacingPt ?? 24;
      ctx.strokeStyle = palette.line;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      break;
    }

    case "grid-engineering": {
      const pad = 32;
      const minor = 14.17;
      // Minor lines
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      for (let x = pad; x <= width - pad; x += minor) {
        ctx.moveTo(x, pad);
        ctx.lineTo(x, height - pad);
      }
      for (let y = pad; y <= height - pad; y += minor) {
        ctx.moveTo(pad, y);
        ctx.lineTo(width - pad, y);
      }
      ctx.stroke();

      // Major 5x lines + outer border
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      const major = minor * 5;
      for (let x = pad; x <= width - pad; x += major) {
        ctx.moveTo(x, pad);
        ctx.lineTo(x, height - pad);
      }
      for (let y = pad; y <= height - pad; y += major) {
        ctx.moveTo(pad, y);
        ctx.lineTo(width - pad, y);
      }
      ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
      ctx.stroke();
      break;
    }

    case "dot-grid": {
      const step = config.lineSpacingPt ?? 18;
      for (let y = step; y < height - step * 0.5; y += step) {
        for (let x = step; x < width - step * 0.5; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 0.95, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case "isometric": {
      const step = 24;
      const dy = step * Math.tan(Math.PI / 6); // tan(30°)
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      // Vertical lines
      for (let x = 0; x <= width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      // +30 deg and -30 deg diagonals
      const diagCount = Math.ceil(height / dy) + Math.ceil(width / step) + 4;
      for (let i = -diagCount; i <= diagCount; i++) {
        const y0 = i * dy * 2;
        ctx.moveTo(0, y0);
        ctx.lineTo(width, y0 + width * Math.tan(Math.PI / 6));
        ctx.moveTo(0, y0);
        ctx.lineTo(width, y0 - width * Math.tan(Math.PI / 6));
      }
      ctx.stroke();
      break;
    }

    case "polar-astronomy": {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(width, height) * 0.44;
      const rings = 9;
      ctx.beginPath();
      for (let i = 1; i <= rings; i++) {
        const r = (maxR * i) / rings;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
      // 24 radial lines (15° / 1h RA intervals)
      for (let h = 0; h < 24; h++) {
        const a = (h * Math.PI) / 12;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      }
      ctx.stroke();

      // Cardinal axes & degree ticks
      ctx.strokeStyle = palette.accentLine;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(cx - maxR - 12, cy);
      ctx.lineTo(cx + maxR + 12, cy);
      ctx.moveTo(cx, cy - maxR - 12);
      ctx.lineTo(cx, cy + maxR + 12);
      ctx.stroke();

      ctx.fillStyle = palette.subtleText;
      ctx.font = "600 9px sans-serif";
      ctx.fillText("0° / N", cx - 12, cy - maxR - 16);
      ctx.fillText("90° / E", cx + maxR + 16, cy + 3);
      ctx.fillText("180° / S", cx - 14, cy + maxR + 22);
      ctx.fillText("270° / W", cx - maxR - 46, cy + 3);
      break;
    }

    case "log-graph": {
      const pad = 44;
      const plotW = width - pad * 2;
      const plotH = height - pad * 2;
      const decades = 4;
      const decadeH = plotH / decades;

      ctx.beginPath();
      // Linear X grid
      const xSteps = 20;
      for (let i = 0; i <= xSteps; i++) {
        const x = pad + (plotW * i) / xSteps;
        ctx.moveTo(x, pad);
        ctx.lineTo(x, height - pad);
      }
      // Logarithmic Y lines per decade (1..9)
      for (let d = 0; d < decades; d++) {
        const baseY = height - pad - d * decadeH;
        for (let k = 1; k <= 9; k++) {
          const y = baseY - Math.log10(k) * decadeH;
          ctx.moveTo(pad, y);
          ctx.lineTo(width - pad, y);
        }
      }
      ctx.moveTo(pad, pad);
      ctx.lineTo(width - pad, pad);
      ctx.stroke();

      // Emphasize decade borders
      ctx.strokeStyle = palette.accentLine;
      ctx.lineWidth = 1.0;
      ctx.strokeRect(pad, pad, plotW, plotH);
      break;
    }

    case "music-staff": {
      const staffCount = Math.floor((height - 100) / 76);
      const lineGap = 6.5;
      for (let s = 0; s < staffCount; s++) {
        const top = 72 + s * 76;
        ctx.beginPath();
        for (let l = 0; l < 5; l++) {
          const y = top + l * lineGap;
          ctx.moveTo(40, y);
          ctx.lineTo(width - 40, y);
        }
        ctx.stroke();
      }
      break;
    }

    case "weekly-planner": {
      const pad = 28;
      const top = 68;
      const cols = 2;
      const rows = 4;
      const cellW = (width - pad * 2) / cols;
      const cellH = (height - top - pad) / rows;
      const labels = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY", "NOTES / GOALS"];
      ctx.lineWidth = 1.0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = pad + c * cellW;
          const y = top + r * cellH;
          ctx.strokeRect(x, y, cellW, cellH);
          ctx.fillStyle = palette.subtleText;
          ctx.font = "600 9px sans-serif";
          ctx.fillText(labels[r * cols + c] ?? "", x + 8, y + 15);
        }
      }
      break;
    }

    case "daily-planner": {
      const pad = 32;
      const top = 72;
      const midX = width * 0.52;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(midX, top);
      ctx.lineTo(midX, height - pad);
      ctx.stroke();

      const hours = 16; // 07:00 to 22:00
      const rowH = (height - top - pad) / hours;
      ctx.font = "600 8.5px sans-serif";
      for (let i = 0; i < hours; i++) {
        const y = top + i * rowH;
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(midX - 10, y);
        ctx.stroke();
        ctx.fillStyle = palette.subtleText;
        ctx.fillText(`${String(7 + i).padStart(2, "0")}:00`, pad, y + 11);
      }
      ctx.fillStyle = palette.subtleText;
      ctx.fillText("PRIORITIES & TASKS", midX + 12, top + 10);
      for (let y = top + 28; y < height - pad; y += 24) {
        ctx.beginPath();
        ctx.moveTo(midX + 12, y);
        ctx.lineTo(width - pad, y);
        ctx.stroke();
      }
      break;
    }

    case "millimetre":
    case "hexagonal":
    case "calligraphy": {
      ctx.strokeStyle = palette.line;
      for (const ln of linePaper(config.kind, width, height)) {
        ctx.lineWidth = ln.width;
        ctx.globalAlpha = ln.alpha;
        ctx.beginPath();
        ctx.moveTo(ln.x1, ln.y1);
        ctx.lineTo(ln.x2, ln.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }

    case "planner-year":
    case "planner-month":
    case "planner-week":
    case "planner-day": {
      const paper = plannerPaper(config.kind, width, height);
      ctx.strokeStyle = palette.line;
      ctx.lineWidth = 0.9;
      for (const b of paper.boxes) ctx.strokeRect(b.x, b.y, b.w, b.h);
      for (const seg of paper.segments) {
        ctx.lineWidth = seg.weight === "frame" ? 0.9 : 0.5;
        ctx.globalAlpha = seg.weight === "frame" ? 1 : 0.75;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.subtleText;
      for (const label of paper.labels) {
        ctx.font = `600 ${label.size}px sans-serif`;
        ctx.fillText(label.text, label.x, label.y);
      }
      break;
    }

    case "storyboard": {
      const pad = 32;
      const midX = width * 0.5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(midX, pad);
      ctx.lineTo(midX, height - pad);
      ctx.stroke();
      for (let y = 72; y < height - pad; y += 24) {
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(midX - 14, y);
        ctx.moveTo(midX + 14, y);
        ctx.lineTo(width - pad, y);
        ctx.stroke();
      }
      break;
    }
  }

  ctx.restore();
}

function defaultSpacing(kind: TemplateKind): number {
  switch (kind) {
    case "ruled-narrow":
      return 18;
    case "ruled-wide":
      return 32;
    case "ruled-college":
    case "cornell":
    case "lecture":
    default:
      return 24;
  }
}
