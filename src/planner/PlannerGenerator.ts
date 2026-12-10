/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { LoadedNotebook, NotebookStore } from "../notebook/NotebookStore";
import type { TextElement } from "../types/elements";
import type {
  NotebookCover,
  PageTemplateConfig,
  PaperTint,
  PdfLinkRegion,
  TemplateKind,
} from "../types/notebook";
import { STANDARD_PAGE_SIZES } from "../types/notebook";
import { plannerRegions, type PlannerKind, type PlannerRect } from "../templates/PlannerLayout";
import { resolvePaperPalette } from "../templates/TemplateRenderer";
import { generateId } from "../utils/id";

export type PlannerLanguage = "en" | "it" | "tr" | "de" | "es" | "fr";

export const PLANNER_LANGUAGES: readonly { id: PlannerLanguage; label: string; locale: string }[] = [
  { id: "en", label: "English", locale: "en-GB" },
  { id: "it", label: "Italiano", locale: "it-IT" },
  { id: "tr", label: "Türkçe", locale: "tr-TR" },
  { id: "de", label: "Deutsch", locale: "de-DE" },
  { id: "es", label: "Español", locale: "es-ES" },
  { id: "fr", label: "Français", locale: "fr-FR" },
];

const WORDS: Record<PlannerLanguage, { week: string; notes: string; tasks: string; schedule: string }> = {
  en: { week: "Week", notes: "Notes", tasks: "Tasks", schedule: "Schedule" },
  it: { week: "Settimana", notes: "Note", tasks: "Attività", schedule: "Agenda" },
  tr: { week: "Hafta", notes: "Notlar", tasks: "Görevler", schedule: "Program" },
  de: { week: "Woche", notes: "Notizen", tasks: "Aufgaben", schedule: "Zeitplan" },
  es: { week: "Semana", notes: "Notas", tasks: "Tareas", schedule: "Agenda" },
  fr: { week: "Semaine", notes: "Notes", tasks: "Tâches", schedule: "Programme" },
};

export interface PlannerOptions {
  title: string;
  description?: string;
  folder?: string;
  year: number;
  /** "calendar" covers the year from `startMonth`; "academic" is the same length, typically Sep–Aug */
  span: "calendar" | "academic";
  /** 0 = January … 11 = December */
  startMonth: number;
  language: PlannerLanguage;
  weekStart: "monday" | "sunday";
  paperTint?: PaperTint;
  cover?: Partial<NotebookCover>;
}

export interface PlannedPage {
  id: string;
  kind: PlannerKind;
  template: PageTemplateConfig;
  elements: TextElement[];
  links: PdfLinkRegion[];
}

const DAY_MS = 86_400_000;
const PAGE = STANDARD_PAGE_SIZES.a4;

function utc(y: number, m: number, d: number): number {
  return Date.UTC(y, m, d);
}

function dateParts(t: number): { y: number; m: number; d: number; dow: number } {
  const dt = new Date(t);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate(), dow: dt.getUTCDay() };
}

function capitalize(text: string, locale: string): string {
  return text ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text;
}

/** ISO-8601 week number (Monday weeks) or US week number (Sunday weeks, week 1 contains Jan 1). */
export function weekNumber(weekStartT: number, weekStart: "monday" | "sunday"): number {
  if (weekStart === "monday") {
    const thursday = weekStartT + 3 * DAY_MS;
    const { y } = dateParts(thursday);
    return Math.floor((thursday - utc(y, 0, 1)) / DAY_MS / 7) + 1;
  }
  const saturday = weekStartT + 6 * DAY_MS;
  const { y } = dateParts(saturday);
  const jan1 = utc(y, 0, 1);
  const jan1Dow = new Date(jan1).getUTCDay();
  return Math.floor(((saturday - jan1) / DAY_MS + jan1Dow) / 7) + 1;
}

interface Ctx {
  locale: string;
  words: (typeof WORDS)[PlannerLanguage];
  ink: string;
  faint: string;
  chipBg: string;
  template: (kind: TemplateKind) => PageTemplateConfig;
  z: number;
}

function text(
  ctx: Ctx,
  rect: PlannerRect,
  content: string,
  opts: { size: number; bold?: boolean; color?: string; align?: "left" | "center" | "right"; bg?: string; mono?: boolean },
): TextElement {
  const now = Date.now();
  return {
    id: generateId("txt"),
    type: "text",
    content,
    paragraphs: content.split("\n").map((line) => ({ runs: line ? [{ text: line }] : [] })),
    fontFamily: opts.mono ? "ui-monospace, Menlo, Consolas, monospace" : "sans-serif",
    fontSize: opts.size,
    color: opts.color ?? ctx.ink,
    backgroundColor: opts.bg ?? "transparent",
    bold: opts.bold,
    align: opts.align ?? "left",
    lineSpacing: 1.25,
    isMarkdown: false,
    x: rect.x,
    y: rect.y,
    width: rect.w,
    height: rect.h,
    rotation: 0,
    zIndex: ctx.z++,
    createdAt: now,
    updatedAt: now,
    locked: true,
  };
}

function link(rect: PlannerRect, pageId: string, label: string): PdfLinkRegion {
  return {
    id: generateId("lnk"),
    bbox: { minX: rect.x, minY: rect.y, maxX: rect.x + rect.w, maxY: rect.y + rect.h },
    action: { kind: "page", pageId },
    label,
  };
}

/** Right-aligned breadcrumb chips in the page header; returns their rects in order. */
function chipRects(header: PlannerRect, widths: number[]): PlannerRect[] {
  const h = 20;
  const gap = 6;
  let x = header.x + header.w;
  const out: PlannerRect[] = [];
  for (let i = widths.length - 1; i >= 0; i--) {
    x -= widths[i];
    out.unshift({ x, y: header.y + 2, w: widths[i], h });
    x -= gap;
  }
  return out;
}

/**
 * Builds every planner page (pure, no I/O). `firstId` lets the caller reuse an existing page
 * for the year overview.
 */
export function buildPlannerPages(options: PlannerOptions, firstId?: string): PlannedPage[] {
  const lang = PLANNER_LANGUAGES.find((l) => l.id === options.language) ?? PLANNER_LANGUAGES[0];
  const locale = lang.locale;
  const tint: PaperTint = options.paperTint ?? "white";
  const palette = resolvePaperPalette({ kind: "blank", paperTint: tint });
  const darkPaper = isDark(palette.background);
  const ctx: Ctx = {
    locale,
    words: WORDS[lang.id],
    ink: darkPaper ? "#e5e7eb" : "#1f2937",
    faint: darkPaper ? "#6b7280" : "#9ca3af",
    chipBg: darkPaper ? "#374151" : "#e5e7eb",
    template: (kind) => ({ kind, paperTint: tint }),
    z: 0,
  };

  const monthFmt = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  const monthYearFmt = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const dayLongFmt = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const weekdayLongFmt = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const weekdayShortFmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const dayMonthFmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  const startMonth = Math.max(0, Math.min(11, Math.round(options.startMonth)));
  const start = utc(options.year, startMonth, 1);
  const end = utc(options.year, startMonth + 12, 1); // exclusive
  const lastDay = end - DAY_MS;
  const wsDow = options.weekStart === "monday" ? 1 : 0;
  const weekStartOf = (t: number) => t - ((new Date(t).getUTCDay() - wsDow + 7) % 7) * DAY_MS;

  // ── Page IDs ───────────────────────────────────────────────────────────────
  const yearId = firstId ?? generateId("pg");
  const monthIds: string[] = Array.from({ length: 12 }, () => generateId("pg"));
  const weekStarts: number[] = [];
  for (let t = weekStartOf(start); t <= lastDay; t += 7 * DAY_MS) weekStarts.push(t);
  const weekIds = weekStarts.map(() => generateId("pg"));
  const dayIds = new Map<number, string>();
  for (let t = start; t < end; t += DAY_MS) dayIds.set(t, generateId("pg"));
  const weekIdOf = (t: number) => weekIds[weekStarts.indexOf(weekStartOf(t))];
  const monthIndexOf = (t: number) => {
    const p = dateParts(t);
    return (p.y - options.year) * 12 + p.m - startMonth;
  };

  // Weekday labels in planner order
  const weekdayDates = Array.from({ length: 7 }, (_, i) => utc(2024, 0, 1 + ((wsDow + 6 + i) % 7))); // 2024-01-01 is a Monday
  const weekdayShort = weekdayDates.map((t) => capitalize(weekdayShortFmt.format(t).replace(/\.$/, ""), locale));
  const weekdayInitials = weekdayShort.map((w) => w.slice(0, 2));

  const endYear = dateParts(lastDay).y;
  const yearLabel = endYear === options.year ? String(options.year) : `${options.year}–${endYear}`;
  const pages: PlannedPage[] = [];

  // ── Year overview ──────────────────────────────────────────────────────────
  {
    const r = plannerRegions("planner-year", PAGE.width, PAGE.height);
    const page: PlannedPage = { id: yearId, kind: "planner-year", template: ctx.template("planner-year"), elements: [], links: [] };
    page.elements.push(text(ctx, { x: r.header.x, y: r.header.y + 8, w: r.header.w, h: 44 }, yearLabel, { size: 30, bold: true }));
    r.monthBoxes.forEach((box, i) => {
      const monthStart = utc(options.year, startMonth + i, 1);
      const p = dateParts(monthStart);
      const title = capitalize(monthFmt.format(monthStart), locale) + (p.y !== options.year ? ` ${p.y}` : "");
      page.elements.push(text(ctx, { x: box.x + 6, y: box.y + 6, w: box.w - 12, h: 20 }, title, { size: 13, bold: true }));
      const lines = [weekdayInitials.join(" ")];
      let t = weekStartOf(monthStart);
      const nextMonth = utc(p.y, p.m + 1, 1);
      while (t < nextMonth) {
        const cells: string[] = [];
        for (let d = 0; d < 7; d++, t += DAY_MS) {
          const dp = dateParts(t);
          cells.push(dp.m === p.m ? String(dp.d).padStart(2, " ") : "  ");
        }
        lines.push(cells.join(" "));
      }
      page.elements.push(
        text(ctx, { x: box.x + 6, y: box.y + 30, w: box.w - 12, h: box.h - 36 }, lines.join("\n"), {
          size: 8,
          mono: true,
          color: ctx.faint,
        }),
      );
      page.links.push(link(box, monthIds[i], title));
    });
    pages.push(page);
  }

  // ── Months ─────────────────────────────────────────────────────────────────
  for (let i = 0; i < 12; i++) {
    const r = plannerRegions("planner-month", PAGE.width, PAGE.height);
    const monthStart = utc(options.year, startMonth + i, 1);
    const p = dateParts(monthStart);
    const page: PlannedPage = { id: monthIds[i], kind: "planner-month", template: ctx.template("planner-month"), elements: [], links: [] };
    page.elements.push(
      text(ctx, { x: r.header.x, y: r.header.y + 10, w: r.header.w * 0.7, h: 40 }, capitalize(monthYearFmt.format(monthStart), locale), {
        size: 26,
        bold: true,
      }),
    );
    const [yearChip] = chipRects(r.header, [64]);
    page.elements.push(text(ctx, yearChip, yearLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
    page.links.push(link(yearChip, yearId, yearLabel));

    r.weekdayHeads.forEach((cell, c) => {
      page.elements.push(text(ctx, { x: cell.x, y: cell.y + 3, w: cell.w, h: cell.h - 3 }, weekdayShort[c], { size: 9, bold: true, align: "center", color: ctx.faint }));
    });
    const gridStart = weekStartOf(monthStart);
    for (let row = 0; row < 6; row++) {
      const rowStart = gridStart + row * 7 * DAY_MS;
      const weekId = weekIds[weekStarts.indexOf(rowStart)];
      const wc = r.weekCells[row];
      if (weekId) {
        const wn = String(weekNumber(rowStart, options.weekStart));
        page.elements.push(text(ctx, { x: wc.x, y: wc.y + 4, w: wc.w, h: 16 }, wn, { size: 8, align: "center", color: ctx.faint }));
        page.links.push(link(wc, weekId, `${ctx.words.week} ${wn}`));
      }
      for (let c = 0; c < 7; c++) {
        const t = rowStart + c * DAY_MS;
        const dp = dateParts(t);
        const cell = r.dayCells[row * 7 + c];
        const inMonth = dp.m === p.m;
        page.elements.push(
          text(ctx, { x: cell.x + 2, y: cell.y + 3, w: 30, h: 16 }, String(dp.d), {
            size: 10,
            bold: inMonth,
            color: inMonth ? ctx.ink : ctx.faint,
          }),
        );
        const dayId = dayIds.get(t);
        if (dayId) page.links.push(link(cell, dayId, dayLongFmt.format(t)));
      }
    }
    if (r.notes) {
      page.elements.push(text(ctx, { x: r.notes.x + 6, y: r.notes.y + 4, w: 200, h: 16 }, ctx.words.notes, { size: 9, bold: true, color: ctx.faint }));
    }
    pages.push(page);
  }

  // ── Weeks, each followed by its days ───────────────────────────────────────
  weekStarts.forEach((ws, wi) => {
    const r = plannerRegions("planner-week", PAGE.width, PAGE.height);
    const wn = weekNumber(ws, options.weekStart);
    const firstInRange = Math.max(ws, start);
    const monthIdx = Math.max(0, Math.min(11, monthIndexOf(firstInRange)));
    const week: PlannedPage = { id: weekIds[wi], kind: "planner-week", template: ctx.template("planner-week"), elements: [], links: [] };
    week.elements.push(text(ctx, { x: r.header.x, y: r.header.y + 4, w: r.header.w * 0.6, h: 34 }, `${ctx.words.week} ${wn}`, { size: 24, bold: true }));
    const range = `${dayMonthFmt.format(ws)} – ${dayMonthFmt.format(ws + 6 * DAY_MS)} ${dateParts(ws + 6 * DAY_MS).y}`;
    week.elements.push(text(ctx, { x: r.header.x, y: r.header.y + 38, w: r.header.w * 0.6, h: 18 }, range, { size: 11, color: ctx.faint }));
    const monthLabel = capitalize(monthFmt.format(utc(options.year, startMonth + monthIdx, 1)), locale);
    const [yChip, mChip] = chipRects(r.header, [64, 96]);
    week.elements.push(text(ctx, yChip, yearLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
    week.elements.push(text(ctx, mChip, monthLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
    week.links.push(link(yChip, yearId, yearLabel), link(mChip, monthIds[monthIdx], monthLabel));
    r.dayRows.forEach((row, d) => {
      const t = ws + d * DAY_MS;
      const label = `${capitalize(weekdayLongFmt.format(t), locale)} ${dateParts(t).d}`;
      const labelRect = { x: row.x, y: row.y, w: row.w, h: 20 };
      const dayId = dayIds.get(t);
      week.elements.push(
        text(ctx, { x: row.x + 6, y: row.y + 3, w: row.w - 12, h: 17 }, label, { size: 10, bold: true, color: dayId ? ctx.ink : ctx.faint }),
      );
      if (dayId) week.links.push(link(labelRect, dayId, dayLongFmt.format(t)));
    });
    pages.push(week);

    for (let d = 0; d < 7; d++) {
      const t = ws + d * DAY_MS;
      const dayId = dayIds.get(t);
      if (!dayId) continue;
      const dr = plannerRegions("planner-day", PAGE.width, PAGE.height);
      const day: PlannedPage = { id: dayId, kind: "planner-day", template: ctx.template("planner-day"), elements: [], links: [] };
      day.elements.push(text(ctx, { x: dr.header.x, y: dr.header.y + 26, w: dr.header.w, h: 30 }, capitalize(dayLongFmt.format(t), locale), { size: 20, bold: true }));
      const mi = Math.max(0, Math.min(11, monthIndexOf(t)));
      const mLabel = capitalize(monthFmt.format(utc(options.year, startMonth + mi, 1)), locale);
      const wLabel = `${ctx.words.week} ${wn}`;
      const prevId = dayIds.get(t - DAY_MS);
      const nextId = dayIds.get(t + DAY_MS);
      const chips = chipRects(dr.header, [24, 64, 96, 96, 24]);
      const [prevChip, yC, mC, wC, nextChip] = chips;
      if (prevId) {
        day.elements.push(text(ctx, prevChip, "‹", { size: 12, bold: true, align: "center", bg: ctx.chipBg }));
        day.links.push(link(prevChip, prevId, "Previous day"));
      }
      day.elements.push(text(ctx, yC, yearLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
      day.elements.push(text(ctx, mC, mLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
      day.elements.push(text(ctx, wC, wLabel, { size: 10, bold: true, align: "center", bg: ctx.chipBg }));
      day.links.push(link(yC, yearId, yearLabel), link(mC, monthIds[mi], mLabel), link(wC, weekIdOf(t), wLabel));
      if (nextId) {
        day.elements.push(text(ctx, nextChip, "›", { size: 12, bold: true, align: "center", bg: ctx.chipBg }));
        day.links.push(link(nextChip, nextId, "Next day"));
      }
      const labels: [PlannerRect | null, string][] = [
        [dr.schedule, ctx.words.schedule],
        [dr.tasks, ctx.words.tasks],
        [dr.notes, ctx.words.notes],
      ];
      for (const [rect, word] of labels) {
        if (!rect) continue;
        const x = rect === dr.schedule ? rect.x + 40 : rect.x;
        day.elements.push(text(ctx, { x, y: rect.y + 3, w: 200, h: 16 }, word, { size: 9, bold: true, color: ctx.faint }));
      }
      pages.push(day);
    }
  });

  return pages;
}

function isDark(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110;
}

/** Creates the planner notebook: cover, year, months, then each week followed by its days. */
export async function createPlannerNotebook(store: NotebookStore, options: PlannerOptions): Promise<LoadedNotebook> {
  const loaded = await store.createNotebook({
    title: options.title.trim() || `Planner ${options.year}`,
    description: options.description,
    folder: options.folder,
    cover: options.cover,
    pageMode: "paginated",
    pageSize: "a4",
    orientation: "portrait",
    template: { kind: "planner-day", paperTint: options.paperTint ?? "white" },
    tags: ["planner"],
    initialPageCount: 1,
    includeCoverPage: true,
  });
  const yearPage = loaded.pages[loaded.pages.length - 1];
  const planned = buildPlannerPages(options, yearPage.id);
  const [year, ...rest] = planned;
  yearPage.template = year.template;
  yearPage.elements = year.elements;
  yearPage.pdfLinks = year.links;
  await store.savePage(loaded.handle, yearPage, loaded.pages, loaded.index, { syncMarkdown: false });
  await store.addPagesBatch(
    loaded.handle,
    loaded.pages,
    rest.map((p) => ({
      id: p.id,
      template: p.template,
      sizePreset: "a4" as const,
      orientation: "portrait" as const,
      elements: p.elements,
      pdfLinks: p.links,
    })),
    undefined,
    { syncMarkdown: false },
  );
  await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
  return loaded;
}
