/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Lecture dashboard (what a lecture holds: recording, pages, markers, open questions), the
 * after-class review prompt, and a course-wide marker browser ("everything marked Exam in PHY 310").
 */

import { App, Modal } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type { LectureMarker, LectureMarkerKind } from "../types/notebook";
import {
  formatClock,
  formatDurationWords,
  lectureTitle,
  lecturesOfCourse,
  listCourses,
  markerCounts,
  markerKindInfo,
  markersOfKind,
  MARKER_KINDS,
  type LectureEntry,
} from "../lecture/LectureModel";
import { appendIcon } from "./Icons";

export interface LectureDashboardHost {
  notebook: LoadedNotebook;
  neighbours: { prev?: LectureEntry; next?: LectureEntry };
  /** Set when shown right after a recording stopped */
  afterClass?: { durationMs: number };
  onContinue(): void;
  onPlay(audioId?: string, timeMs?: number): void;
  onJumpToMarker(marker: LectureMarker): void;
  /** Markers were edited (note, done, removed): persist metadata + Markdown */
  onMarkersChanged(): void;
  onCreateReviewPage(): void;
  onOpenLecture(dirPath: string): void;
  onOpenMarkdown(): void;
}

export class LectureDashboardModal extends Modal {
  constructor(app: App, private readonly host: LectureDashboardHost) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ln-lecture-dash-modal");
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    const nb = this.host.notebook;
    const meta = nb.handle.metadata;
    const info = meta.lecture;
    if (!info) return;
    const root = contentEl.createDiv({ cls: "ln-lecture-dash" });
    if (info.color) root.style.setProperty("--ln-course-color", info.color);

    const head = root.createDiv({ cls: "ln-lecture-dash-head" });
    const nav = head.createDiv({ cls: "ln-lecture-dash-course" });
    nav.createSpan({ cls: "ln-course-dot" });
    nav.createSpan({ text: [info.course, info.number ? `Lecture ${info.number}` : ""].filter(Boolean).join(" · ") || "Lecture" });
    head.createEl("h2", { cls: "ln-lecture-dash-topic", text: info.topic || lectureTitle(info) });
    const date = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${info.date}T00:00:00Z`),
    );
    head.createDiv({ cls: "ln-lecture-dash-date", text: date });

    const counts = markerCounts(info);
    const totalAudioMs = meta.audioRecordings.reduce((a, r) => a + (r.durationMs || 0), 0);

    if (this.host.afterClass) {
      const done = root.createDiv({ cls: "ln-lecture-after" });
      done.createDiv({ cls: "ln-lecture-after-title", text: `Lecture finished — ${formatDurationWords(this.host.afterClass.durationMs)}` });
      const open = [
        counts.question ? `${counts.question} unanswered question${counts.question === 1 ? "" : "s"}` : "",
        counts.exam ? `${counts.exam} exam marker${counts.exam === 1 ? "" : "s"}` : "",
        counts.review ? `${counts.review} to review` : "",
      ].filter(Boolean);
      done.createDiv({ text: open.length ? open.join(" · ") : "No markers this time. Tap ★ ? ! ↺ while listening to collect things to review." });
    }

    const stats = root.createDiv({ cls: "ln-lecture-stats" });
    const stat = (value: string, label: string): void => {
      const s = stats.createDiv({ cls: "ln-lecture-stat" });
      s.createDiv({ cls: "ln-lecture-stat-value", text: value });
      s.createDiv({ cls: "ln-lecture-stat-label", text: label });
    };
    if (totalAudioMs > 0) stat(formatDurationWords(totalAudioMs), meta.audioRecordings.length > 1 ? `${meta.audioRecordings.length} recordings` : "recording");
    stat(String(nb.pages.length), nb.pages.length === 1 ? "page" : "pages");
    for (const k of MARKER_KINDS) {
      if (k.kind === "understand" || k.kind === "example") continue;
      if (counts[k.kind] > 0) stat(String(counts[k.kind]), k.kind === "question" ? "open questions" : k.kind === "review" ? "to review" : k.heading.toLowerCase());
    }

    const actions = root.createDiv({ cls: "ln-lecture-dash-actions" });
    const btn = (label: string, icon: Parameters<typeof appendIcon>[1], cta: boolean, onClick: () => void): void => {
      const b = actions.createEl("button", { cls: `ln-create-btn ${cta ? "mod-cta" : ""}`, attr: { type: "button" } });
      appendIcon(b, icon, 16);
      b.createSpan({ text: label });
      b.addEventListener("click", onClick);
    };
    if (this.host.afterClass && info.markers.length > 0) {
      btn("Review now", "sparkles", true, () => {
        this.close();
        this.host.onCreateReviewPage();
      });
      btn("Continue notes", "pen", false, () => {
        this.close();
        this.host.onContinue();
      });
    } else {
      btn("Continue notes", "pen", true, () => {
        this.close();
        this.host.onContinue();
      });
      if (meta.audioRecordings.length > 0) {
        btn("Recording", "headphones", false, () => {
          this.close();
          this.host.onPlay();
        });
      }
      if (info.markers.length > 0) {
        btn("Review page", "sparkles", false, () => {
          this.close();
          this.host.onCreateReviewPage();
        });
      }
    }
    btn("Markdown note", "file", false, () => {
      this.close();
      this.host.onOpenMarkdown();
    });

    // Markers, grouped
    const groups = root.createDiv({ cls: "ln-lecture-groups" });
    if (info.markers.length === 0) {
      groups.createDiv({
        cls: "ln-create-hint",
        text: "No markers yet. While writing, tap ★ Important, ? Question, ! Exam, ✓ Understand, ↺ Review or Example in the lecture bar; they are timestamped to the recording and collected here.",
      });
    }
    for (const k of MARKER_KINDS) {
      const list = markersOfKind(info, k.kind);
      if (list.length === 0) continue;
      const g = groups.createDiv({ cls: "ln-lecture-group" });
      g.style.setProperty("--ln-marker-color", k.color);
      g.createDiv({ cls: "ln-lecture-group-title", text: `${k.symbol}  ${k.heading}` });
      for (const m of list) this.renderMarkerRow(g, m);
    }

    // Previous / next lecture
    const { prev, next } = this.host.neighbours;
    if (prev || next) {
      const pn = root.createDiv({ cls: "ln-lecture-dash-nav" });
      for (const [entry, dir] of [[prev, "prev"], [next, "next"]] as const) {
        if (!entry) {
          pn.createDiv();
          continue;
        }
        const b = pn.createEl("button", { cls: `ln-create-btn ln-lecture-nav-${dir}`, attr: { type: "button" } });
        if (dir === "prev") appendIcon(b, "chevron-left", 16);
        const l = entry.metadata.lecture;
        b.createSpan({ text: l ? `${l.number ? `Lecture ${l.number}` : l.date}${l.topic ? ` — ${l.topic}` : ""}` : entry.metadata.title });
        if (dir === "next") appendIcon(b, "chevron-right", 16);
        b.addEventListener("click", () => {
          this.close();
          this.host.onOpenLecture(entry.dirPath);
        });
      }
    }
  }

  private renderMarkerRow(parent: HTMLElement, m: LectureMarker): void {
    const nb = this.host.notebook;
    const row = parent.createDiv({ cls: `ln-lecture-marker-row ${m.done ? "is-done" : ""}` });
    if (m.kind === "question" || m.kind === "review") {
      const cb = row.createEl("input", { attr: { type: "checkbox", title: m.kind === "question" ? "Answered" : "Reviewed" } });
      cb.checked = Boolean(m.done);
      cb.addEventListener("change", () => {
        m.done = cb.checked;
        row.toggleClass("is-done", cb.checked);
        this.host.onMarkersChanged();
      });
    }
    const jump = row.createEl("button", { cls: "ln-lecture-marker-jump", attr: { type: "button", title: "Go to this moment" } });
    const pageNo = nb.pages.findIndex((p) => p.id === m.pageId) + 1;
    jump.setText([m.timeMs !== undefined ? formatClock(m.timeMs) : "", pageNo > 0 ? `p. ${pageNo}` : ""].filter(Boolean).join(" · ") || "—");
    jump.addEventListener("click", () => {
      this.close();
      this.host.onJumpToMarker(m);
    });
    const note = row.createEl("input", {
      cls: "ln-lecture-marker-note",
      attr: { type: "text", placeholder: m.kind === "question" ? "What was the question?" : "Add a note…" },
    });
    note.value = m.note ?? "";
    note.addEventListener("change", () => {
      const v = note.value.trim();
      if (v) m.note = v.slice(0, 2000);
      else delete m.note;
      this.host.onMarkersChanged();
    });
    const del = row.createEl("button", { cls: "ln-lecture-marker-del", attr: { type: "button", title: "Remove marker", "aria-label": "Remove marker" } });
    del.setText("✕");
    del.addEventListener("click", () => {
      const info = nb.handle.metadata.lecture;
      if (!info) return;
      info.markers = info.markers.filter((x) => x.id !== m.id);
      this.host.onMarkersChanged();
      this.render();
    });
  }
}

/** Every marker of one kind across all lectures of a course, newest lecture last. */
export class CourseMarkersModal extends Modal {
  private entries: LectureEntry[] = [];
  private course = "";
  private kind: LectureMarkerKind = "exam";

  constructor(app: App, private readonly plugin: LibreNotesPlugin, initialCourse?: string) {
    super(app);
    this.course = initialCourse ?? "";
  }

  onOpen(): void {
    this.modalEl.addClass("ln-lecture-dash-modal");
    this.contentEl.createDiv({ cls: "ln-create-hint", text: "Loading lectures…" });
    void this.plugin.store.listNotebooks().then((list) => {
      this.entries = list.filter((h) => h.metadata.lecture).map((h) => ({ dirPath: h.dirPath, metadata: h.metadata }));
      if (!this.course) this.course = listCourses(this.entries)[0]?.name ?? "";
      this.render();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    const root = contentEl.createDiv({ cls: "ln-lecture-dash" });
    root.createEl("h2", { cls: "ln-lecture-dash-topic", text: "Lecture markers" });
    const courses = listCourses(this.entries);
    if (courses.length === 0) {
      root.createDiv({ cls: "ln-create-hint", text: "No lectures yet. Create one from the Library: New → Lecture." });
      return;
    }
    const sel = root.createEl("select", { cls: "dropdown" });
    for (const c of courses) sel.createEl("option", { text: `${c.name} (${c.lectureCount})`, value: c.name });
    sel.value = this.course;
    sel.addEventListener("change", () => {
      this.course = sel.value;
      this.render();
    });

    const chips = root.createDiv({ cls: "ln-create-chips" });
    for (const k of MARKER_KINDS) {
      const b = chips.createEl("button", { cls: `ln-create-chip ${this.kind === k.kind ? "is-selected" : ""}`, text: `${k.symbol} ${k.label}`, attr: { type: "button" } });
      b.addEventListener("click", () => {
        this.kind = k.kind;
        this.render();
      });
    }

    const list = root.createDiv({ cls: "ln-lecture-groups" });
    let total = 0;
    for (const e of lecturesOfCourse(this.entries, this.course)) {
      const markers = markersOfKind(e.metadata.lecture, this.kind);
      if (markers.length === 0) continue;
      total += markers.length;
      const g = list.createDiv({ cls: "ln-lecture-group" });
      g.style.setProperty("--ln-marker-color", markerKindInfo(this.kind).color);
      const l = e.metadata.lecture!;
      g.createDiv({ cls: "ln-lecture-group-title", text: `${l.number ? `Lecture ${l.number}` : l.date}${l.topic ? ` — ${l.topic}` : ""}` });
      for (const m of markers) {
        const row = g.createEl("button", { cls: `ln-lecture-marker-row ln-lecture-marker-link ${m.done ? "is-done" : ""}`, attr: { type: "button" } });
        const pageNo = e.metadata.pageOrder.indexOf(m.pageId) + 1;
        row.createSpan({
          cls: "ln-lecture-marker-jump",
          text: [m.timeMs !== undefined ? formatClock(m.timeMs) : "", pageNo > 0 ? `p. ${pageNo}` : ""].filter(Boolean).join(" · ") || "—",
        });
        row.createSpan({ cls: "ln-lecture-marker-text", text: m.note?.trim() || "(no note)" });
        row.addEventListener("click", () => {
          this.close();
          this.plugin.pendingLectureJump = { dirPath: e.dirPath, markerId: m.id };
          void this.plugin.openNotebook(e.dirPath, pageNo > 0 ? pageNo : undefined);
        });
      }
    }
    if (total === 0) {
      list.createDiv({ cls: "ln-create-hint", text: `Nothing marked ${markerKindInfo(this.kind).label} in ${this.course} yet.` });
    }
  }
}
