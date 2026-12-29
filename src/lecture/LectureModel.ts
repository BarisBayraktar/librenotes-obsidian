/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Lecture workspace model: courses, lecture numbering, quick markers and the semantic regions of
 * the Lecture page template. Pure functions only (no Obsidian imports), so it is unit-tested.
 */

import type {
  LectureInfo,
  LectureMarker,
  LectureMarkerKind,
  LectureMode,
  NotebookMetadata,
  RecognizedRegion,
} from "../types/notebook";

export interface MarkerKindInfo {
  kind: LectureMarkerKind;
  symbol: string;
  label: string;
  /** Heading used for the group in the dashboard and the Markdown note */
  heading: string;
  color: string;
}

/** Quick markers, in the order they are offered while listening. */
export const MARKER_KINDS: readonly MarkerKindInfo[] = [
  { kind: "important", symbol: "★", label: "Important", heading: "Important", color: "#f59e0b" },
  { kind: "question", symbol: "?", label: "Question", heading: "Questions", color: "#3b82f6" },
  { kind: "exam", symbol: "!", label: "Exam", heading: "Exam", color: "#ef4444" },
  { kind: "understand", symbol: "✓", label: "Understand", heading: "Understood", color: "#22c55e" },
  { kind: "review", symbol: "↺", label: "Review", heading: "To review", color: "#8b5cf6" },
  { kind: "example", symbol: "e.g.", label: "Example", heading: "Examples", color: "#14b8a6" },
];

export function markerKindInfo(kind: LectureMarkerKind): MarkerKindInfo {
  return MARKER_KINDS.find((k) => k.kind === kind) ?? MARKER_KINDS[0];
}

export interface LectureModeInfo {
  mode: LectureMode;
  title: string;
  blurb: string;
}

export const LECTURE_MODES: readonly LectureModeInfo[] = [
  { mode: "live", title: "Live lecture", blurb: "Write while listening, with synchronized audio and markers" },
  { mode: "slides", title: "Slides + notes", blurb: "Annotate slides, or take notes beside or between them" },
  { mode: "study", title: "Study lecture", blurb: "Review a recording; your notes are timestamped to it" },
  { mode: "instructor", title: "Instructor", blurb: "Teach and present: laser, reveal, private notes, timer" },
];

/** Course colours offered for a new course (the user's content colour, not UI chrome). */
export const COURSE_COLORS = ["#7f1d1d", "#1e3a8a", "#065f46", "#6b21a8", "#9a3412", "#0f766e", "#be185d", "#334155"];

export interface CourseSummary {
  name: string;
  color?: string;
  folder: string;
  lectureCount: number;
  lastNumber: number;
  /** Latest lecture (highest number, then latest date) */
  last?: { title: string; number?: number; topic: string; date: string; dirPath: string };
}

export interface LectureEntry {
  dirPath: string;
  metadata: NotebookMetadata;
}

/** Courses match case-insensitively and ignore extra spaces ("phy 310" = "PHY  310"). */
export function courseKey(course: string): string {
  return course.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Lectures of one course, in teaching order (number, then date, then creation). */
export function lecturesOfCourse(entries: readonly LectureEntry[], course: string): LectureEntry[] {
  const key = courseKey(course);
  if (!key) return [];
  return entries
    .filter((e) => e.metadata.lecture && courseKey(e.metadata.lecture.course) === key)
    .sort((a, b) => compareLectures(a.metadata, b.metadata));
}

function compareLectures(a: NotebookMetadata, b: NotebookMetadata): number {
  const la = a.lecture!;
  const lb = b.lecture!;
  const na = la.number ?? Number.POSITIVE_INFINITY;
  const nb = lb.number ?? Number.POSITIVE_INFINITY;
  if (na !== nb) return na - nb;
  if (la.date !== lb.date) return la.date < lb.date ? -1 : 1;
  return a.createdAt - b.createdAt;
}

export function listCourses(entries: readonly LectureEntry[]): CourseSummary[] {
  const byKey = new Map<string, LectureEntry[]>();
  for (const e of entries) {
    const l = e.metadata.lecture;
    if (!l || !courseKey(l.course)) continue;
    const k = courseKey(l.course);
    const list = byKey.get(k) ?? [];
    list.push(e);
    byKey.set(k, list);
  }
  const out: CourseSummary[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => compareLectures(a.metadata, b.metadata));
    const last = list[list.length - 1];
    const ll = last.metadata.lecture!;
    const numbers = list.map((e) => e.metadata.lecture!.number ?? 0);
    out.push({
      name: ll.course.trim(),
      color: [...list].reverse().find((e) => e.metadata.lecture!.color)?.metadata.lecture!.color,
      folder: last.metadata.folder,
      lectureCount: list.length,
      lastNumber: Math.max(0, ...numbers),
      last: { title: last.metadata.title, number: ll.number, topic: ll.topic, date: ll.date, dirPath: last.dirPath },
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function findCourse(courses: readonly CourseSummary[], name: string): CourseSummary | undefined {
  const k = courseKey(name);
  return k ? courses.find((c) => courseKey(c.name) === k) : undefined;
}

/** Previous and next lecture of the same course, for ← / → navigation. */
export function lectureNeighbours(
  entries: readonly LectureEntry[],
  dirPath: string,
): { prev?: LectureEntry; next?: LectureEntry } {
  const self = entries.find((e) => e.dirPath === dirPath);
  const course = self?.metadata.lecture?.course;
  if (!course) return {};
  const list = lecturesOfCourse(entries, course);
  const i = list.findIndex((e) => e.dirPath === dirPath);
  if (i < 0) return {};
  return { prev: list[i - 1], next: list[i + 1] };
}

/** "PHY 310 · Lecture 14 — Central Forces" */
export function lectureTitle(info: Pick<LectureInfo, "course" | "number" | "topic" | "date">): string {
  const course = info.course.trim();
  const num = info.number ? `Lecture ${String(info.number).padStart(2, "0")}` : "";
  const topic = info.topic.trim();
  const head = [course, num].filter(Boolean).join(" · ");
  if (head && topic) return `${head} — ${topic}`;
  return head || topic || `Lecture ${info.date}`;
}

export function lectureTags(course: string): string[] {
  const slug = course.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return slug ? ["lecture", slug] : ["lecture"];
}

/** Folder a course's lectures go to by default: Courses/<course>. */
export function defaultCourseFolder(course: string): string {
  const clean = course.trim().replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim();
  return clean ? `Courses/${clean}` : "Courses";
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDurationWords(ms: number): string {
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

export function markersOfKind(info: LectureInfo | undefined, kind: LectureMarkerKind): LectureMarker[] {
  return (info?.markers ?? []).filter((m) => m.kind === kind).sort(compareMarkers);
}

export function compareMarkers(a: LectureMarker, b: LectureMarker): number {
  if (a.audioId === b.audioId && a.timeMs !== undefined && b.timeMs !== undefined) return a.timeMs - b.timeMs;
  return a.createdAt - b.createdAt;
}

/** Counts shown on the dashboard: open questions and reviews exclude the ones ticked off. */
export function markerCounts(info: LectureInfo | undefined): Record<LectureMarkerKind, number> {
  const counts = { important: 0, question: 0, exam: 0, understand: 0, review: 0, example: 0 } as Record<LectureMarkerKind, number>;
  for (const m of info?.markers ?? []) {
    if ((m.kind === "question" || m.kind === "review") && m.done) continue;
    counts[m.kind]++;
  }
  return counts;
}

// ─── Lecture page template: semantic regions ────────────────────────────────

export type LectureRegionId = "header" | "notes" | "keyIdeas" | "questions" | "summary";

export interface LectureRegion {
  id: LectureRegionId;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Geometry of the "Lecture" paper: header band, main writing area, Key ideas | Questions/To-do,
 * and Summary. Shared by the template renderer and the Markdown export, so handwriting recognised
 * inside a box lands under the matching heading.
 */
export function lectureTemplateRegions(width: number, height: number): LectureRegion[] {
  const m = 24;
  const headerH = 70;
  const summaryH = Math.max(90, Math.round(height * 0.12));
  const boxesH = Math.max(120, Math.round(height * 0.17));
  const summaryY = height - m - summaryH;
  const boxesY = summaryY - boxesH;
  const innerW = width - 2 * m;
  const half = Math.round(innerW / 2);
  return [
    { id: "header", label: "", x: m, y: m, width: innerW, height: headerH - m },
    { id: "notes", label: "NOTES", x: m, y: headerH, width: innerW, height: boxesY - headerH },
    { id: "keyIdeas", label: "KEY IDEAS", x: m, y: boxesY, width: half, height: boxesH },
    { id: "questions", label: "QUESTIONS / TO DO", x: m + half, y: boxesY, width: innerW - half, height: boxesH },
    { id: "summary", label: "SUMMARY", x: m, y: summaryY, width: innerW, height: summaryH },
  ];
}

/** Which region a box's centre falls in (null outside the lecture template). */
export function regionAt(
  regions: readonly LectureRegion[],
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
): LectureRegionId | null {
  const cx = (bbox.minX + bbox.maxX) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;
  for (const r of regions) {
    if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) return r.id;
  }
  return null;
}

/** Recognised handwriting grouped by the lecture-template box it was written in. */
export function collectRegionText(
  pages: readonly { id: string; width: number; height: number; template: { kind: string } }[],
  recognised: Record<string, readonly RecognizedRegion[]> | undefined,
): Record<"keyIdeas" | "questions" | "summary", string[]> {
  const out = { keyIdeas: [] as string[], questions: [] as string[], summary: [] as string[] };
  if (!recognised) return out;
  for (const page of pages) {
    if (page.template.kind !== "lecture") continue;
    const regions = lectureTemplateRegions(page.width, page.height);
    for (const r of recognised[page.id] ?? []) {
      const text = (r.kind === "math" && r.latex ? `$${r.latex}$` : r.text).trim();
      if (!text) continue;
      const where = regionAt(regions, r.bbox);
      if (where === "keyIdeas" || where === "questions" || where === "summary") out[where].push(text);
    }
  }
  return out;
}

/** Plain-text review sheet built only from the user's own markers (no AI). */
export function buildReviewText(info: LectureInfo, pageNumberOf: (pageId: string) => number | undefined): string {
  const lines: string[] = [`Review — ${lectureTitle(info)}`, info.date, ""];
  for (const k of MARKER_KINDS) {
    const list = markersOfKind(info, k.kind).filter((m) => !(m.kind !== "exam" && m.kind !== "important" && m.done));
    if (k.kind === "understand" || list.length === 0) continue;
    lines.push(`${k.symbol} ${k.heading.toUpperCase()}`);
    for (const m of list) {
      const where = [
        m.timeMs !== undefined ? formatClock(m.timeMs) : "",
        pageNumberOf(m.pageId) ? `p. ${pageNumberOf(m.pageId)}` : "",
      ].filter(Boolean).join(", ");
      lines.push(`  • ${m.note?.trim() || "(no note yet)"}${where ? `   [${where}]` : ""}`);
    }
    lines.push("");
  }
  if (lines.length <= 3) lines.push("No markers yet. Tap ★ ? ! ↺ while listening to collect them here.");
  return lines.join("\n").trimEnd();
}

/**
 * Instructor reveal steps: strokes in writing order, a new step after a pause of more than
 * `pauseMs`. A lasso group is one step, at the point where its first stroke was written, even when
 * other ink was written between its strokes.
 */
export function groupRevealSteps(
  strokes: readonly { id: string; createdAt: number; groupId?: string }[],
  pauseMs = 1200,
): string[][] {
  const sorted = [...strokes].sort((a, b) => a.createdAt - b.createdAt);
  const steps: string[][] = [];
  const groupSteps = new Map<string, string[]>();
  /** The stroke that opened or last extended the newest step */
  let last: (typeof sorted)[number] | null = null;
  for (const st of sorted) {
    const grouped = st.groupId ? groupSteps.get(st.groupId) : undefined;
    if (grouped) {
      grouped.push(st.id);
      continue;
    }
    if (!last || st.groupId || last.groupId || st.createdAt - last.createdAt > pauseMs) {
      steps.push([]);
      if (st.groupId) groupSteps.set(st.groupId, steps[steps.length - 1]);
    }
    steps[steps.length - 1].push(st.id);
    last = st;
  }
  return steps;
}
