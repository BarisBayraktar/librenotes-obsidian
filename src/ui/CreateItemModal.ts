/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * One dialog for creating a Notebook, a Planner or a Folder (tabs at the top). All chrome uses
 * Obsidian's theme variables, so it follows the user's light/dark theme and accent colour; only
 * the user's own content colours (covers, folders) are fixed hex values.
 */

import { App, Modal, Notice } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type {
  CoverStyle,
  LectureInfo,
  LectureMode,
  NotebookCover,
  SlideLayout,
  PageMode,
  PageOrientation,
  PageSizePreset,
  PaperTint,
  TemplateKind,
} from "../types/notebook";
import type { FolderIconId, FolderPattern } from "../types/settings";
import { PAPER_PALETTES, renderPageTemplate, TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
import { COVER_CATALOG, generateCoverSvg, getCoverCatalogItem, shadeHex, type CoverCategory } from "./CoverArt";
import { clipTitle } from "./SciFiCoverArt";
import { appendFolderIcon, appendIcon, FOLDER_ICON_OPTIONS } from "./Icons";
import { ArchiveImporter } from "../import/ArchiveImporter";
import { PdfImporter } from "../pdf/PdfImporter";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";
import { createPlannerNotebook, PLANNER_LANGUAGES, type PlannerLanguage } from "../planner/PlannerGenerator";
import {
  COURSE_COLORS,
  defaultCourseFolder,
  findCourse,
  LECTURE_MODES,
  lectureTags,
  lectureTitle,
  listCourses,
  type CourseSummary,
} from "../lecture/LectureModel";
import { applySlideLayout } from "../lecture/SlideLayouts";
import type { TextElement } from "../types/elements";
import { STANDARD_PAGE_SIZES } from "../types/notebook";
import { generateId } from "../utils/id";
import type { IconName } from "./Icons";

/**
 * Two-step click for destructive actions: the first click only changes the label, a second click
 * within a few seconds runs the action. Clicks while it runs are ignored.
 */
export function twoStepClick(
  setLabel: (text: string, armed: boolean) => void,
  labels: { idle: string; confirm: string },
  run: () => unknown,
  resetAfterMs = 4000,
): () => void {
  let timer: number | null = null;
  let busy = false;
  const disarm = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    setLabel(labels.idle, false);
  };
  const click = async (): Promise<void> => {
    if (busy) return;
    if (timer === null) {
      setLabel(labels.confirm, true);
      timer = window.setTimeout(disarm, resetAfterMs);
      return;
    }
    disarm();
    busy = true;
    try {
      await run();
    } finally {
      busy = false;
    }
  };
  return () => void click();
}

export type CreateTab = "notebook" | "lecture" | "planner" | "folder";

export interface CreateItemOptions {
  tab: CreateTab;
  /** Folder preselected for new notebooks/planners, and parent for new folders */
  folder?: string;
  onNotebook?: (loaded: LoadedNotebook) => void;
  onFolder?: (folderPath: string) => void;
}

/** Content colours offered for covers and folders (the user's choice, not UI chrome). */
export const CREATE_COLOR_PALETTE: { label: string; hex: string }[] = [
  { label: "Red", hex: "#ef4444" },
  { label: "Blue", hex: "#3b82f6" },
  { label: "Purple", hex: "#8b5cf6" },
  { label: "Teal", hex: "#14b8a6" },
  { label: "Amber", hex: "#f59e0b" },
  { label: "Pink", hex: "#ec4899" },
  { label: "Indigo", hex: "#6366f1" },
  { label: "Green", hex: "#22c55e" },
];

const PATTERN_STYLES = COVER_CATALOG.filter((c) => c.category === "Patterns").map((c) => c.style);

/** Paper choices shown up front, with short labels; the rest are behind "More". */
const FEATURED_TEMPLATES: { kind: TemplateKind; label: string }[] = [
  { kind: "blank", label: "Blank" },
  { kind: "ruled-college", label: "Ruled" },
  { kind: "grid-5mm", label: "Grid" },
  { kind: "dot-grid", label: "Dotted" },
  { kind: "millimetre", label: "Millimetre" },
  { kind: "cornell", label: "Cornell" },
  { kind: "music-staff", label: "Music staff" },
  { kind: "isometric", label: "Isometric" },
  { kind: "hexagonal", label: "Hexagonal" },
  { kind: "calligraphy", label: "Calligraphy" },
  { kind: "daily-planner", label: "Daily planner" },
  { kind: "weekly-planner", label: "Weekly planner" },
];

const FEATURED_FOLDER_ICONS: FolderIconId[] = ["none", "grad-cap", "heart", "flask", "math", "brain", "atom"];

const MONTHS = Array.from({ length: 12 }, (_, m) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, m, 1)),
);

const COVER_CATEGORIES: CoverCategory[] = [
  "Patterns",
  "Sci-Fi",
  "Astro & Cosmos",
  "Programming",
  "Math",
  "Physics",
  "Chemistry",
  "Biology",
  "Marble",
  "Composition",
  "Band",
  "Horizon",
  "Grids & Gradients",
  "Classic Leather",
  "Botanical & Art",
  "Custom",
];

const PAPER_TINTS: { id: Exclude<PaperTint, "custom">; label: string }[] = [
  { id: "white", label: "White" },
  { id: "cream", label: "Cream" },
  { id: "vintage", label: "Vintage" },
  { id: "dark", label: "Dark" },
  { id: "blueprint", label: "Blueprint" },
];

const PAGE_SIZES: { id: PageSizePreset; label: string }[] = [
  { id: "a4", label: "A4" },
  { id: "a5", label: "A5" },
  { id: "b5", label: "B5" },
  { id: "letter", label: "Letter" },
  { id: "legal", label: "Legal" },
  { id: "presentation-16-9", label: "16:9" },
];

const CANVAS_MODES: { id: PageMode; label: string; hint: string }[] = [
  { id: "paginated", label: "Pages", hint: "Separate pages, like a real notebook" },
  { id: "vertical", label: "Scroll", hint: "Pages joined into one continuous scroll" },
  { id: "infinite", label: "Infinite", hint: "One endless canvas in every direction" },
];

type CoverSource = "patterns" | "gallery" | "custom";

const COVER_SOURCES: { id: CoverSource; label: string }[] = [
  { id: "patterns", label: "Patterns" },
  { id: "gallery", label: "Gallery" },
  { id: "custom", label: "Custom" },
];

const GALLERY_CATEGORIES: CoverCategory[] = COVER_CATEGORIES.filter((c) => c !== "Patterns" && c !== "Custom");

function mountSvg(container: HTMLElement, svgMarkup: string): void {
  container.empty();
  const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
  const node = doc.documentElement;
  if (node && node.nodeName.toLowerCase() === "svg") container.appendChild(activeDocument.importNode(node, true));
}

/** The calendar day where the user is; `toISOString` gives the UTC one. */
function localDate(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function templateLabel(kind: TemplateKind): string {
  return FEATURED_TEMPLATES.find((t) => t.kind === kind)?.label ?? TEMPLATE_CATALOG.find((t) => t.kind === kind)?.name ?? kind;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export class CreateItemModal extends Modal {
  private tab: CreateTab;
  private folders: string[] = [];

  // Shared by notebook and planner
  private name = "";
  private description = "";
  private folder: string;
  private coverStyle: CoverStyle = "pattern-graph";
  private coverColor = "#22c55e";
  private spineColor: string | null = null;
  private coverImageDataUrl?: string;
  private coverImageBytes?: Uint8Array;
  private coverImageName?: string;
  /** Notebook tab: which cover source is open, and which side of the specimen is in front */
  private coverSource: CoverSource = "patterns";
  private specimenFront: "cover" | "paper" = "cover";
  /** The name field takes focus once per tab, not on every re-render */
  private nameFocusedForTab: CreateTab | null = null;
  private coverCategory: CoverCategory = "Patterns";

  // Notebook
  private templateKind: TemplateKind;
  private showAllTemplates = false;
  private pageMode: PageMode;
  private pageSize: PageSizePreset;
  private orientation: PageOrientation;
  private paperTint: PaperTint;
  private tagsInput = "";

  // Planner
  private year = new Date().getFullYear();
  private span: "calendar" | "academic" = "calendar";
  private startMonth = 0;
  private language: PlannerLanguage = "en";
  private weekStart: "monday" | "sunday" = "monday";

  // Lecture
  private course = "";
  private topic = "";
  private lectureDate = localDate();
  private lectureNumber: number | undefined;
  private numberTouched = false;
  private folderTouched: boolean;
  private colorTouched = false;
  /** The lecture form focuses its first field only once, not on every re-render */
  private lectureFocused = false;
  private lectureMode: LectureMode = "live";
  private slideLayout: SlideLayout = "side";
  private lecturePaper: TemplateKind = "lecture";
  private autoRecord = false;
  private courseColor = COURSE_COLORS[0];
  private courses: CourseSummary[] = [];
  /** Read as soon as it is picked: a File read later can fail once the original moves or access lapses */
  private lectureFile?: { name: string; bytes: Uint8Array };
  /** Study lecture: the recording to review (audio, or a video whose sound is played) */
  private studyMedia?: { name: string; bytes: Uint8Array; type: string };

  // Folder
  private folderName = "";
  private folderDescription = "";
  private parentFolder: string;
  private folderIcon: FolderIconId = "none";
  private folderColor = CREATE_COLOR_PALETTE[0].hex;
  private folderPattern: FolderPattern = "solid";
  private showAllIcons = false;

  private busy = false;
  /** Pictures in <notebooks root>/_covers, offered as covers for every notebook ("My covers") */
  private myCovers: { name: string; path: string; url: string }[] = [];

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly options: CreateItemOptions,
  ) {
    super(app);
    this.tab = options.tab;
    this.folder = options.folder ?? "";
    this.parentFolder = options.folder ?? "";
    this.folderTouched = Boolean(options.folder);
    const s = plugin.settings;
    this.templateKind = s.defaultTemplate.kind === "cover" ? "blank" : s.defaultTemplate.kind;
    this.pageMode = s.defaultPageMode;
    this.pageSize = s.defaultPageSize === "infinite" ? "a4" : s.defaultPageSize;
    this.orientation = s.defaultOrientation;
    this.paperTint = s.defaultTemplate.paperTint;
  }

  onOpen(): void {
    this.modalEl.addClass("ln-create-modal");
    void this.loadMyCovers();
    void this.loadCourses();
    void this.plugin.store
      .listFolders()
      .then((f) => {
        this.folders = f;
        this.rerenderAfterLoad();
      })
      .catch(() => this.rerenderAfterLoad());
    this.render();
  }

  onClose(): void {
    for (const c of this.myCovers) URL.revokeObjectURL(c.url);
    this.myCovers = [];
    this.contentEl.empty();
  }

  private async loadCourses(): Promise<void> {
    try {
      const all = await this.plugin.store.listNotebooks();
      this.courses = listCourses(all.map((h) => ({ dirPath: h.dirPath, metadata: h.metadata })));
    } catch {
      this.courses = [];
    }
    if (this.tab === "lecture") this.rerenderAfterLoad();
  }

  private get coversDir(): string {
    return joinVaultPath(this.plugin.settings.notebooksRoot || "Notebooks", "_covers");
  }

  /**
   * A cover picture from a file: pictures as they are, PDFs as their first page rendered to PNG.
   * Returns null (after telling the user) when the file cannot be used.
   */
  private async coverPicture(f: File): Promise<{ name: string; bytes: Uint8Array } | null> {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await f.arrayBuffer());
    } catch {
      new Notice(`Could not read "${f.name}"; choose it again.`);
      return null;
    }
    if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
      const png = await new PdfImporter().renderPdfToPng(bytes, 900);
      if (!png) {
        new Notice(`Could not draw the first page of "${f.name}".`);
        return null;
      }
      return { name: f.name.replace(/\.pdf$/i, ".png"), bytes: png };
    }
    if (!/\.(png|jpe?g|webp|gif)$/i.test(f.name)) {
      new Notice(`"${f.name}" is not a picture or PDF.`);
      return null;
    }
    return { name: f.name, bytes };
  }

  private async loadMyCovers(): Promise<void> {
    const fs = this.plugin.fsAdapter;
    for (const c of this.myCovers) URL.revokeObjectURL(c.url);
    this.myCovers = [];
    try {
      if (!(await fs.exists(this.coversDir))) return;
      const listed = await fs.list(this.coversDir);
      for (const path of listed.files.sort((a, b) => a.localeCompare(b))) {
        const m = /\.(png|jpe?g|webp|gif)$/i.exec(path);
        if (!m) continue;
        const bytes = await fs.readBinary(path);
        const type = m[1].toLowerCase() === "jpg" ? "image/jpeg" : `image/${m[1].toLowerCase()}`;
        this.myCovers.push({ name: path.split("/").pop() ?? path, path, url: URL.createObjectURL(new Blob([bytes.slice().buffer], { type })) });
      }
    } catch {
      // No library yet, or unreadable: the section just stays empty
    }
    if (this.tab !== "folder") this.rerenderAfterLoad();
  }

  private async addMyCovers(files: File[]): Promise<void> {
    const fs = this.plugin.fsAdapter;
    await fs.mkdir(this.coversDir);
    const taken = new Set(this.myCovers.map((c) => c.name.toLowerCase()));
    for (const f of files) {
      if (f.size > 60 * 1024 * 1024) continue;
      const pic = await this.coverPicture(f);
      if (!pic) continue;
      const ext = pic.name.slice(pic.name.lastIndexOf("."));
      const stem = sanitizeFilename(pic.name.slice(0, -ext.length), "cover");
      let name = `${stem}${ext}`;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem} ${n}${ext}`;
      taken.add(name.toLowerCase());
      await fs.writeBinary(joinVaultPath(this.coversDir, name), pic.bytes);
    }
    await this.loadMyCovers();
  }

  private async useMyCover(cover: { name: string; path: string }): Promise<void> {
    const bytes = await this.plugin.fsAdapter.readBinary(cover.path);
    const blob = new Blob([bytes.slice().buffer], { type: /\.png$/i.test(cover.name) ? "image/png" : /\.webp$/i.test(cover.name) ? "image/webp" : /\.gif$/i.test(cover.name) ? "image/gif" : "image/jpeg" });
    this.coverImageDataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
    this.coverImageBytes = bytes;
    this.coverImageName = cover.name;
    this.coverStyle = "custom";
    this.render();
  }

  // ─── Layout ──────────────────────────────────────────────────────────────

  /**
   * Renders again when something has loaded, without taking the field someone is typing in (which
   * closes a tablet's keyboard). With no field in use, the usual one gets the focus.
   */
  private rerenderAfterLoad(): void {
    const fields = () => Array.from(this.contentEl.querySelectorAll<HTMLInputElement>("input, textarea"));
    const active = this.contentEl.ownerDocument?.activeElement as HTMLInputElement | null;
    const at = active ? fields().indexOf(active) : -1;
    if (!active || at < 0) {
      this.nameFocusedForTab = null;
      this.lectureFocused = false;
      this.render();
      return;
    }
    const { selectionStart, selectionEnd } = active;
    this.render();
    const next = fields()[at];
    next?.focus();
    // Number and date fields have no selection to put back
    if (next && selectionStart !== null) next.setSelectionRange(selectionStart, selectionEnd);
  }

  private render(): void {
    const { contentEl } = this;
    const scrollTop = contentEl.querySelector(".ln-create-body")?.scrollTop ?? 0;
    contentEl.empty();
    contentEl.addClass("ln-create");

    const header = contentEl.createDiv({ cls: "ln-create-header" });
    const tabs = header.createDiv({ cls: "ln-create-tabs", attr: { role: "tablist" } });
    for (const [id, label] of [
      ["notebook", "Notebook"],
      ["lecture", "Lecture"],
      ["planner", "Planner"],
      ["folder", "Folder"],
    ] as [CreateTab, string][]) {
      const b = tabs.createEl("button", {
        cls: `ln-create-tab ${this.tab === id ? "is-active" : ""}`,
        text: label,
        attr: { type: "button", role: "tab", "aria-selected": String(this.tab === id) },
      });
      b.addEventListener("click", () => {
        if (this.tab === id) return;
        if (id === "planner" && (!this.name || this.name === "Untitled")) this.name = `Planner ${this.year}`;
        if (id === "notebook" && this.name === `Planner ${this.year}`) this.name = "";
        this.tab = id;
        this.render();
      });
    }

    const body = contentEl.createDiv({ cls: "ln-create-body" });
    if (this.tab === "folder") this.renderFolder(body);
    else if (this.tab === "lecture") this.renderLecture(body);
    else this.renderNotebook(body, this.tab === "planner");

    const footer = contentEl.createDiv({ cls: "ln-create-footer" });
    footer.createEl("button", { cls: "ln-create-btn", text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    const label =
      this.tab === "folder"
        ? "Create folder"
        : this.tab === "planner"
          ? "Create planner"
          : this.tab === "lecture"
            ? "Create lecture"
            : "Create notebook";
    const createBtn = footer.createEl("button", { cls: "ln-create-btn mod-cta", text: label, attr: { type: "button" } });
    createBtn.addEventListener("click", () => void this.submit(createBtn));

    body.scrollTop = scrollTop;
  }

  private field(parent: HTMLElement, label: string): HTMLElement {
    const wrap = parent.createDiv({ cls: "ln-create-field" });
    wrap.createDiv({ cls: "ln-create-label", text: label });
    return wrap;
  }

  private textInput(parent: HTMLElement, value: string, placeholder: string, onInput: (v: string) => void, focus = false): HTMLInputElement {
    const input = parent.createEl("input", { cls: "ln-create-input", attr: { type: "text", placeholder, spellcheck: "false" } });
    input.value = value;
    input.addEventListener("input", () => onInput(input.value));
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        const btn = this.contentEl.querySelector<HTMLButtonElement>(".ln-create-footer .mod-cta");
        if (btn) void this.submit(btn);
      }
    });
    if (focus) window.setTimeout(() => input.focus(), 0);
    return input;
  }

  private textArea(parent: HTMLElement, value: string, onInput: (v: string) => void): HTMLTextAreaElement {
    const ta = parent.createEl("textarea", { cls: "ln-create-input ln-create-textarea", attr: { placeholder: "What is it for?", rows: "3" } });
    ta.value = value;
    ta.addEventListener("input", () => onInput(ta.value));
    return ta;
  }

  private folderSelect(parent: HTMLElement, value: string, onChange: (v: string) => void): void {
    const wrap = parent.createDiv({ cls: "ln-create-select-wrap" });
    appendIcon(wrap, "folder", 18);
    const select = wrap.createEl("select", { cls: "ln-create-select dropdown" });
    const rootName = this.plugin.settings.notebooksRoot.split("/").pop() || "Notebooks";
    select.createEl("option", { text: rootName, value: "" });
    const all = new Set(this.folders);
    if (value) all.add(value);
    for (const f of [...all].sort((a, b) => a.localeCompare(b))) {
      const depth = f.split("/").length - 1;
      select.createEl("option", { text: `${" ".repeat(depth)}${f.split("/").pop() ?? f}`, value: f });
    }
    select.value = value;
    select.addEventListener("change", () => onChange(select.value));
  }

  private chips<T extends string>(parent: HTMLElement, items: readonly { id: T; label: string }[], current: T, onPick: (v: T) => void): void {
    const row = parent.createDiv({ cls: "ln-create-chips" });
    for (const it of items) {
      const b = row.createEl("button", {
        cls: `ln-create-chip ${current === it.id ? "is-selected" : ""}`,
        text: it.label,
        attr: { type: "button", "aria-pressed": String(current === it.id) },
      });
      b.addEventListener("click", () => {
        onPick(it.id);
        this.render();
      });
    }
  }

  private colorRow(parent: HTMLElement, current: string, onPick: (hex: string) => void): void {
    const row = parent.createDiv({ cls: "ln-create-colors" });
    for (const c of CREATE_COLOR_PALETTE) {
      const dot = row.createEl("button", {
        cls: `ln-create-color ${current.toLowerCase() === c.hex ? "is-selected" : ""}`,
        attr: { type: "button", title: c.label, "aria-label": c.label },
      });
      dot.style.setProperty("--ln-swatch", c.hex);
      dot.addEventListener("click", () => {
        onPick(c.hex);
        this.render();
      });
    }
    const isCustom = !CREATE_COLOR_PALETTE.some((c) => c.hex === current.toLowerCase());
    const custom = row.createEl("label", {
      cls: `ln-create-color ln-create-color-custom ${isCustom ? "is-selected" : ""}`,
      attr: { title: "Custom colour", "aria-label": "Custom colour" },
    });
    if (isCustom) custom.style.setProperty("--ln-swatch", current);
    else appendIcon(custom, "plus", 16);
    const input = custom.createEl("input", { attr: { type: "color", value: current } });
    input.addEventListener("change", () => {
      onPick(input.value);
      this.render();
    });
  }

  // ─── Notebook ────────────────────────────────────────────────────────────

  /** Notebook and planner share one layout; the planner swaps the Paper step for its Schedule. */
  private renderNotebook(body: HTMLElement, isPlanner = false): void {
    const split = body.createDiv({ cls: "ln-create-split ln-nb" });
    const left = split.createDiv({ cls: "ln-create-left ln-nb-left" });
    const right = split.createDiv({ cls: "ln-create-right ln-nb-right" });
    const titleOf = (v: string) => v.trim() || (isPlanner ? `Planner ${this.year}` : "Untitled notebook");

    // ── Specimen: the cover resting on a sheet of the chosen paper (or the first month) ──
    const size = isPlanner || this.pageSize === "custom" ? STANDARD_PAGE_SIZES.a4 : STANDARD_PAGE_SIZES[this.pageSize];
    const landscape = !isPlanner && (this.orientation === "landscape" || this.pageSize === "presentation-16-9");
    let spec: string;
    if (isPlanner) {
      const lang = PLANNER_LANGUAGES.find((l) => l.id === this.language)?.label ?? this.language;
      spec = [this.plannerRange(true), lang, `Weeks start ${this.weekStart === "monday" ? "Monday" : "Sunday"}`].join(" · ");
    } else {
      const sizeLabel = PAGE_SIZES.find((o) => o.id === this.pageSize)?.label ?? this.pageSize;
      const tintLabel = PAPER_TINTS.find((o) => o.id === this.paperTint)?.label ?? "Custom";
      const modeLabel = CANVAS_MODES.find((o) => o.id === this.pageMode)?.label ?? this.pageMode;
      spec = [templateLabel(this.templateKind), `${sizeLabel} ${landscape ? "landscape" : "portrait"}`, `${tintLabel} paper`, modeLabel].join(" · ");
    }
    const accent = this.coverAccent(this.currentCover());
    const { cover, capName } = this.renderSpecimen(left, {
      cover: this.currentCover(),
      coverTitle: titleOf(this.name),
      name: titleOf(this.name),
      namePlaceholder: !this.name.trim(),
      spec,
      size,
      landscape,
      sheetLabel: isPlanner ? "Show the first month" : "Show the paper",
      drawSheet: (ctx, w, h) => {
        if (isPlanner) this.drawPlannerMonth(ctx, w, h, accent);
        else renderPageTemplate(ctx, w, h, { kind: this.templateKind, paperTint: this.paperTint });
      },
    });

    // ── 1 · Name ──
    const s1 = this.nbSection(right, 1, "Name");
    const nameInput = this.textInput(s1, this.name, isPlanner ? `Planner ${this.year}` : "e.g. Anatomy – lectures", (v) => {
      this.name = v;
      capName.textContent = titleOf(v);
      capName.toggleClass("is-placeholder", !v.trim());
      const t = cover.querySelector("text, .ln-create-cover-title");
      if (t) t.textContent = titleOf(v).slice(0, 20);
    }, this.nameFocusedForTab !== this.tab);
    nameInput.addClass("ln-nb-name");
    this.nameFocusedForTab = this.tab;
    if (isPlanner) {
      this.folderSelect(this.field(s1, "Folder"), this.folder, (v) => (this.folder = v));
    } else {
      const pair = s1.createDiv({ cls: "ln-nb-pair" });
      this.folderSelect(this.field(pair, "Folder"), this.folder, (v) => (this.folder = v));
      const tags = this.field(pair, "Tags").createEl("input", {
        cls: "ln-create-input",
        attr: { type: "text", placeholder: "physics, lecture", spellcheck: "false" },
      });
      tags.value = this.tagsInput;
      tags.addEventListener("input", () => (this.tagsInput = tags.value));
    }
    this.textArea(this.field(s1, "Description (optional)"), this.description, (v) => (this.description = v)).rows = 2;

    // ── 2 · Paper (notebook) or Schedule (planner) ──
    if (isPlanner) this.renderScheduleStep(right);
    else this.renderPaperStep(right);
    this.renderCoverStep(right, 3);
  }

  private renderPaperStep(right: HTMLElement): void {
    const s2 = this.nbSection(right, 2, "Paper");
    this.renderTemplateGrid(s2);
    const paperRow = s2.createDiv({ cls: "ln-nb-options" });

    const tintField = this.field(paperRow, "Colour");
    const tints = tintField.createDiv({ cls: "ln-nb-tints" });
    for (const t of PAPER_TINTS) {
      const pal = PAPER_PALETTES[t.id];
      const b = tints.createEl("button", {
        cls: `ln-nb-tint ${this.paperTint === t.id ? "is-selected" : ""}`,
        attr: { type: "button", title: t.label, "aria-label": `${t.label} paper`, "aria-pressed": String(this.paperTint === t.id) },
      });
      b.style.setProperty("--ln-tint-bg", pal.background);
      b.style.setProperty("--ln-tint-line", pal.line);
      b.addEventListener("click", () => {
        this.paperTint = t.id;
        this.specimenFront = "paper";
        this.render();
      });
    }

    this.segmented(this.field(paperRow, "Size"), PAGE_SIZES, this.pageSize, (v) => {
      this.pageSize = v;
      this.specimenFront = "paper";
    });
    this.segmented(
      this.field(paperRow, "Orientation"),
      [
        { id: "portrait", label: "Portrait" },
        { id: "landscape", label: "Landscape" },
      ] as { id: PageOrientation; label: string }[],
      this.orientation,
      (v) => {
        this.orientation = v;
        this.specimenFront = "paper";
      },
      this.pageSize === "presentation-16-9",
    );
    const modeField = this.field(paperRow, "Canvas");
    this.segmented(modeField, CANVAS_MODES, this.pageMode, (v) => (this.pageMode = v));
    modeField.createDiv({ cls: "ln-create-hint", text: CANVAS_MODES.find((m) => m.id === this.pageMode)?.hint ?? "" });

  }

  /** Cover step; for a lecture, pattern covers are tinted with the course colour. */
  private renderCoverStep(right: HTMLElement, step: number): void {
    const forLecture = this.tab === "lecture";
    const tint = forLecture ? this.courseColor : this.coverColor;
    const s3 = this.nbSection(right, step, "Cover");
    this.segmented(s3, COVER_SOURCES, this.coverSource, (v) => {
      this.coverSource = v;
      this.specimenFront = "cover";
    });
    const pane = s3.createDiv({ cls: "ln-nb-cover-pane" });
    if (this.coverSource === "patterns") {
      const grid = pane.createDiv({ cls: "ln-create-patterns ln-nb-covers" });
      for (const style of PATTERN_STYLES) {
        const item = getCoverCatalogItem(style);
        const b = grid.createEl("button", {
          cls: `ln-create-pattern ${this.coverStyle === style ? "is-selected" : ""}`,
          attr: { type: "button", title: item.label, "aria-label": item.label },
        });
        mountSvg(b, generateCoverSvg({ style, accentColor: "#ffffff", customColor: tint }));
        b.addEventListener("click", () => this.pickCover(style));
      }
      if (forLecture) {
        const f = this.field(pane, "Course colour");
        this.colorRowFrom(f, COURSE_COLORS, this.courseColor, (hex) => {
          this.courseColor = hex;
          this.colorTouched = true;
          if (!this.coverStyle.startsWith("pattern-")) this.coverStyle = "pattern-graph";
          this.specimenFront = "cover";
        });
        const existing = findCourse(this.courses, this.course);
        f.createDiv({
          cls: "ln-create-hint",
          text: existing
            ? `Every lecture of ${existing.name} shares this colour. ${existing.lectureCount} lecture${existing.lectureCount === 1 ? "" : "s"} so far.`
            : "Lectures of the same course share one colour, so they read as a set on the shelf.",
        });
      } else {
        this.colorRow(this.field(pane, "Colour"), this.coverColor, (hex) => {
          this.coverColor = hex;
          if (!this.coverStyle.startsWith("pattern-")) this.coverStyle = "pattern-graph";
          this.specimenFront = "cover";
        });
      }
    } else if (this.coverSource === "gallery") {
      if (!GALLERY_CATEGORIES.includes(this.coverCategory)) this.coverCategory = GALLERY_CATEGORIES[0];
      this.chips(pane, GALLERY_CATEGORIES.map((c) => ({ id: c, label: c })), this.coverCategory, (c) => (this.coverCategory = c));
      pane.lastElementChild?.addClass("ln-create-chips-sm");
      const grid = pane.createDiv({ cls: "ln-create-patterns ln-nb-covers" });
      for (const opt of COVER_CATALOG.filter((c) => c.category === this.coverCategory)) {
        const b = grid.createEl("button", {
          cls: `ln-create-pattern ${this.coverStyle === opt.style ? "is-selected" : ""}`,
          attr: { type: "button", title: opt.label, "aria-label": opt.label },
        });
        mountSvg(b, generateCoverSvg({ style: opt.style, accentColor: opt.accent }));
        b.addEventListener("click", () => this.pickCover(opt.style));
      }
    } else {
      // Custom: a plain cover in any colour (with its own spine), or your own picture
      const plainPick = () => {
        this.coverStyle = "custom";
        this.coverImageDataUrl = undefined;
        this.coverImageBytes = undefined;
        this.coverImageName = undefined;
        this.specimenFront = "cover";
      };
      this.colorRow(this.field(pane, "Colour"), this.coverColor, (hex) => {
        this.coverColor = hex;
        plainPick();
      });
      const spineRow = pane.createDiv({ cls: "ln-create-spine-row" });
      spineRow.createSpan({ cls: "ln-create-label", text: "Spine" });
      const spineInput = spineRow.createEl("input", {
        attr: { type: "color", value: this.spineColor ?? shadeHex(this.coverColor, -0.28), title: "Spine colour" },
      });
      spineInput.addEventListener("change", () => {
        this.spineColor = spineInput.value;
        plainPick();
        this.render();
      });
      if (this.spineColor) {
        const reset = spineRow.createEl("button", { cls: "ln-create-chip ln-create-chip-xs", text: "Match cover", attr: { type: "button" } });
        reset.addEventListener("click", () => {
          this.spineColor = null;
          this.render();
        });
      }
      if (this.coverStyle !== "custom" || this.coverImageDataUrl) {
        const use = pane.createEl("button", { cls: "ln-create-btn", text: "Use a plain cover", attr: { type: "button" } });
        use.addEventListener("click", () => {
          plainPick();
          this.render();
        });
      }
      this.renderCustomPictures(pane);
    }
  }

  private coverAccent(cover: NotebookCover): string {
    return cover.style.startsWith("pattern-") || cover.style === "custom"
      ? (cover.customColor ?? this.coverColor)
      : getCoverCatalogItem(cover.style).bg;
  }

  /**
   * The live specimen: a cover resting on a sheet of its paper, the name and a one-line spec, and
   * "Surprise me". Whichever side was last edited is in front; clicking the other brings it forward.
   */
  private renderSpecimen(
    left: HTMLElement,
    o: {
      cover: NotebookCover;
      coverTitle: string;
      name: string;
      namePlaceholder: boolean;
      spec: string;
      size: { width: number; height: number };
      landscape: boolean;
      sheetLabel: string;
      drawSheet: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
    },
  ): { cover: HTMLElement; capName: HTMLElement } {
    const stage = left.createDiv({ cls: `ln-nb-stage is-${this.specimenFront}-front` });
    stage.style.setProperty("--ln-nb-accent", this.coverAccent(o.cover));

    const pw = o.landscape ? Math.max(o.size.width, o.size.height) : Math.min(o.size.width, o.size.height);
    const ph = o.landscape ? Math.min(o.size.width, o.size.height) : Math.max(o.size.width, o.size.height);
    const sheet = stage.createEl("button", { cls: "ln-nb-sheet", attr: { type: "button", title: o.sheetLabel, "aria-label": o.sheetLabel } });
    sheet.style.setProperty("--ln-nb-ratio", `${pw} / ${ph}`);
    sheet.toggleClass("is-landscape", o.landscape);
    const canvas = sheet.createEl("canvas");
    const cw = 360;
    canvas.width = cw;
    canvas.height = Math.round((cw * ph) / pw);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Draw at the page's own scale (pt), so rule spacing reads true to size
      ctx.scale(cw / pw, cw / pw);
      o.drawSheet(ctx, pw, ph);
    }
    sheet.addEventListener("click", () => this.setSpecimenFront("paper"));

    const cover = stage.createEl("button", { cls: "ln-nb-cover", attr: { type: "button", title: "Show the cover", "aria-label": "Show the cover" } });
    if (o.cover.style === "custom" && o.cover.customImageDataUrl) {
      cover.createEl("img", { cls: "ln-create-cover-img", attr: { src: o.cover.customImageDataUrl, alt: "" } });
      cover.createDiv({ cls: "ln-create-cover-title", text: clipTitle(o.coverTitle, 20) });
    } else {
      mountSvg(cover, generateCoverSvg(o.cover, o.coverTitle));
    }
    cover.addEventListener("click", () => this.setSpecimenFront("cover"));

    const caption = left.createDiv({ cls: "ln-nb-caption" });
    const capName = caption.createDiv({ cls: "ln-nb-caption-name", text: o.name });
    capName.toggleClass("is-placeholder", o.namePlaceholder);
    caption.createDiv({ cls: "ln-nb-caption-spec", text: o.spec });

    const shuffle = left.createEl("button", { cls: "ln-create-btn", attr: { type: "button", title: "Random cover pattern and colour" } });
    appendIcon(shuffle, "shuffle", 16);
    shuffle.createSpan({ text: "Surprise me" });
    shuffle.addEventListener("click", () => {
      this.coverStyle = pick(PATTERN_STYLES);
      if (this.tab === "lecture") {
        this.courseColor = pick(COURSE_COLORS);
        this.colorTouched = true;
      } else {
        this.coverColor = pick(CREATE_COLOR_PALETTE).hex;
      }
      this.coverSource = "patterns";
      this.specimenFront = "cover";
      this.render();
    });
    return { cover, capName };
  }

  private renderScheduleStep(right: HTMLElement): void {
    const s2 = this.nbSection(right, 2, "Schedule");
    const row = s2.createDiv({ cls: "ln-nb-options" });

    // Year stepper
    const yearWrap = this.field(row, "Year").createDiv({ cls: "ln-nb-stepper" });
    const setYear = (y: number) => {
      if (!Number.isFinite(y) || y < 1900 || y > 2200) return false;
      const oldDefault = `Planner ${this.year}`;
      this.year = y;
      if (!this.name || this.name === oldDefault) this.name = `Planner ${y}`;
      this.specimenFront = "paper";
      this.render();
      return true;
    };
    const minus = yearWrap.createEl("button", { cls: "ln-nb-stepper-btn", attr: { type: "button", "aria-label": "Previous year" } });
    appendIcon(minus, "minus", 16);
    minus.addEventListener("click", () => setYear(this.year - 1));
    const yearInput = yearWrap.createEl("input", {
      cls: "ln-nb-stepper-input",
      attr: { type: "number", min: "1900", max: "2200", step: "1", "aria-label": "Year" },
    });
    yearInput.value = String(this.year);
    yearInput.addEventListener("change", () => {
      if (!setYear(Math.round(Number(yearInput.value)))) yearInput.value = String(this.year);
    });
    const plus = yearWrap.createEl("button", { cls: "ln-nb-stepper-btn", attr: { type: "button", "aria-label": "Next year" } });
    appendIcon(plus, "plus", 16);
    plus.addEventListener("click", () => setYear(this.year + 1));

    this.segmented(this.field(row, "Covers"), [
      { id: "calendar", label: "Calendar year" },
      { id: "academic", label: "Academic year" },
    ] as const, this.span, (v) => {
      this.span = v;
      this.startMonth = v === "academic" ? 8 : 0;
      this.specimenFront = "paper";
    });

    const monthSel = this.field(row, "Starts in").createEl("select", { cls: "ln-create-select dropdown" });
    MONTHS.forEach((m, i) => monthSel.createEl("option", { text: m, value: String(i) }));
    monthSel.value = String(this.startMonth);
    monthSel.addEventListener("change", () => {
      this.startMonth = Number(monthSel.value);
      this.specimenFront = "paper";
      this.render();
    });

    this.segmented(this.field(row, "Week starts on"), [
      { id: "monday", label: "Monday" },
      { id: "sunday", label: "Sunday" },
    ] as const, this.weekStart, (v) => {
      this.weekStart = v;
      this.specimenFront = "paper";
    });

    this.segmented(this.field(s2, "Language"), PLANNER_LANGUAGES.map((l) => ({ id: l.id, label: l.label })), this.language, (v) => {
      this.language = v;
      this.specimenFront = "paper";
    });

    s2.createDiv({
      cls: "ln-create-hint",
      text: `${this.plannerRange(false)}. A year of linked pages (year, months, weeks and days) with dates printed as text and rules as paper, so you write straight on them.`,
    });
  }

  /** "Jan 2027 – Dec 2027" (short) or "Covers January 2027 – December 2027". */
  private plannerRange(short: boolean): string {
    const endMonth = (this.startMonth + 11) % 12;
    const endYear = this.year + (this.startMonth + 11 >= 12 ? 1 : 0);
    const m = (i: number) => (short ? MONTHS[i].slice(0, 3) : MONTHS[i]);
    return `${short ? "" : "Covers "}${m(this.startMonth)} ${this.year} – ${m(endMonth)} ${endYear}`;
  }

  /** The planner's first month page in miniature, in its language and week start. */
  private drawPlannerMonth(ctx: CanvasRenderingContext2D, w: number, h: number, accent: string): void {
    const locale = PLANNER_LANGUAGES.find((l) => l.id === this.language)?.locale ?? "en-GB";
    const pal = PAPER_PALETTES.white;
    ctx.fillStyle = pal.background;
    ctx.fillRect(0, 0, w, h);
    const pad = w * 0.08;
    const month = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(Date.UTC(this.year, this.startMonth, 1));
    ctx.fillStyle = accent;
    ctx.fillRect(pad, pad, w * 0.12, 6);
    ctx.fillStyle = "#1f2937";
    ctx.font = `700 ${w * 0.075}px sans-serif`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(month.charAt(0).toLocaleUpperCase(locale) + month.slice(1), pad, pad + w * 0.12);
    ctx.fillStyle = pal.subtleText;
    ctx.font = `600 ${w * 0.04}px sans-serif`;
    ctx.fillText(String(this.year), pad, pad + w * 0.18);

    const top = pad + w * 0.26;
    const cols = 7;
    const cell = (w - pad * 2) / cols;
    const rows = 6;
    const rowH = (h - top - pad) / (rows + 0.6);
    const first = this.weekStart === "monday" ? 1 : 0;
    const dayFmt = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
    ctx.font = `700 ${w * 0.03}px sans-serif`;
    ctx.textAlign = "center";
    for (let c = 0; c < cols; c++) {
      // 2023-01-01 was a Sunday
      const dow = (first + c) % 7;
      ctx.fillStyle = dow === 0 || dow === 6 ? accent : pal.subtleText;
      ctx.fillText(dayFmt.format(Date.UTC(2023, 0, 1 + dow)), pad + cell * (c + 0.5), top);
    }
    const gridTop = top + rowH * 0.4;
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1;
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(pad, gridTop + r * rowH);
      ctx.lineTo(w - pad, gridTop + r * rowH);
      ctx.stroke();
    }
    const startDow = new Date(Date.UTC(this.year, this.startMonth, 1)).getUTCDay();
    const offset = (startDow - first + 7) % 7;
    const days = new Date(Date.UTC(this.year, this.startMonth + 1, 0)).getUTCDate();
    ctx.font = `500 ${w * 0.032}px sans-serif`;
    ctx.fillStyle = "#374151";
    for (let d = 1; d <= days; d++) {
      const i = offset + d - 1;
      const r = Math.floor(i / cols);
      const c = i % cols;
      ctx.fillText(String(d), pad + cell * (c + 0.5), gridTop + r * rowH + rowH * 0.42);
    }
    ctx.textAlign = "start";
  }

  private nbSection(parent: HTMLElement, n: number, title: string): HTMLElement {
    const sec = parent.createDiv({ cls: "ln-nb-section" });
    const head = sec.createDiv({ cls: "ln-nb-section-head" });
    head.createSpan({ cls: "ln-nb-step", text: String(n) });
    head.createSpan({ cls: "ln-nb-section-title", text: title });
    return sec.createDiv({ cls: "ln-nb-section-body" });
  }

  private setSpecimenFront(side: "cover" | "paper"): void {
    if (this.specimenFront === side) return;
    this.specimenFront = side;
    this.render();
  }

  private pickCover(style: CoverStyle): void {
    this.coverStyle = style;
    this.specimenFront = "cover";
    this.render();
  }

  /** A row of joined buttons for picking one of a few values. */
  private segmented<T extends string>(
    parent: HTMLElement,
    items: readonly { id: T; label: string }[],
    current: T,
    onPick: (v: T) => void,
    disabled = false,
  ): void {
    const row = parent.createDiv({ cls: "ln-nb-seg", attr: { role: "radiogroup" } });
    for (const it of items) {
      const b = row.createEl("button", {
        cls: `ln-nb-seg-btn ${current === it.id ? "is-selected" : ""}`,
        text: it.label,
        attr: { type: "button", role: "radio", "aria-checked": String(current === it.id) },
      });
      b.disabled = disabled;
      b.addEventListener("click", () => {
        if (current === it.id) return;
        onPick(it.id);
        this.render();
      });
    }
  }

  /** Paper template cards; the rest of the catalogue is behind "More". */
  private renderTemplateGrid(parent: HTMLElement): void {
    const tplGrid = parent.createDiv({ cls: "ln-create-templates ln-nb-templates" });
    const featured = new Set(FEATURED_TEMPLATES.map((t) => t.kind));
    const kinds: TemplateKind[] = FEATURED_TEMPLATES.map((t) => t.kind);
    if (this.showAllTemplates || !featured.has(this.templateKind)) {
      for (const t of TEMPLATE_CATALOG) if (!featured.has(t.kind) && t.kind !== "cover") kinds.push(t.kind);
    }
    for (const kind of kinds) {
      const card = tplGrid.createEl("button", {
        cls: `ln-create-template ${this.templateKind === kind ? "is-selected" : ""}`,
        attr: { type: "button", title: TEMPLATE_CATALOG.find((t) => t.kind === kind)?.description ?? "" },
      });
      const thumb = card.createDiv({ cls: "ln-create-template-thumb" });
      const canvas = thumb.createEl("canvas");
      const tw = 64 * 2;
      const th = 84 * 2;
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const zoom = tw / 300;
        ctx.scale(zoom, zoom);
        renderPageTemplate(ctx, 300, th / zoom, { kind, paperTint: this.paperTint });
      }
      card.createDiv({ cls: "ln-create-template-name", text: templateLabel(kind) });
      card.addEventListener("click", () => {
        this.templateKind = kind;
        this.specimenFront = "paper";
        this.render();
      });
    }
    if (!this.showAllTemplates) {
      const more = tplGrid.createEl("button", { cls: "ln-create-template ln-create-template-more", attr: { type: "button" } });
      more.createDiv({ cls: "ln-create-template-thumb", text: "…" });
      more.createDiv({ cls: "ln-create-template-name", text: "More" });
      more.addEventListener("click", () => {
        this.showAllTemplates = true;
        this.render();
      });
    }
  }

  // ─── Notebook & planner ──────────────────────────────────────────────────

  private currentCover(): NotebookCover {
    if (this.coverStyle === "custom") {
      return {
        style: "custom",
        accentColor: "#ffffff",
        customColor: this.coverColor,
        customSpineColor: this.spineColor ?? shadeHex(this.coverColor, -0.28),
        customImageDataUrl: this.coverImageDataUrl,
      };
    }
    if (this.coverStyle.startsWith("pattern-")) {
      return { style: this.coverStyle, accentColor: "#ffffff", customColor: this.coverColor };
    }
    return { style: this.coverStyle, accentColor: getCoverCatalogItem(this.coverStyle).accent };
  }

  /** Own picture (Image…) and the My covers library. */
  private renderCustomPictures(panel: HTMLElement): void {
    const imgBtn = panel.createEl("label", { cls: "ln-create-btn ln-create-image-btn" });
    appendIcon(imgBtn, "image", 17);
    imgBtn.createSpan({ text: this.coverImageDataUrl ? "Replace image or PDF…" : "Image or PDF…" });
    const file = imgBtn.createEl("input", { attr: { type: "file", accept: "image/png,image/jpeg,image/webp,.pdf,application/pdf" } });
    file.addEventListener("change", () => void (async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > 60 * 1024 * 1024) {
        new Notice("That file is over 60 MB; please pick a smaller one.");
        return;
      }
      const pic = await this.coverPicture(f);
      if (!pic) return;
      this.coverImageBytes = pic.bytes;
      this.coverImageName = pic.name;
      const blob = new Blob([pic.bytes.slice().buffer], { type: /\.png$/i.test(pic.name) ? "image/png" : /\.webp$/i.test(pic.name) ? "image/webp" : "image/jpeg" });
      this.coverImageDataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
      });
      this.coverStyle = this.coverImageDataUrl ? "custom" : this.coverStyle;
      this.render();
    })());

    panel.createDiv({ cls: "ln-create-label", text: "My covers" });
    const mine = panel.createDiv({ cls: "ln-create-patterns" });
    for (const c of this.myCovers) {
      const b = mine.createEl("button", {
        cls: `ln-create-pattern ln-create-mycover ${this.coverStyle === "custom" && this.coverImageName === c.name ? "is-selected" : ""}`,
        attr: { type: "button", title: c.name, "aria-label": c.name },
      });
      b.createEl("img", { attr: { src: c.url, alt: c.name, draggable: "false" } });
      b.addEventListener("click", () => void this.useMyCover(c));
      const del = b.createSpan({ cls: "ln-create-mycover-del", attr: { role: "button", title: `Remove "${c.name}" from My covers`, "aria-label": `Remove ${c.name}` } });
      del.setText("✕");
      const remove = twoStepClick(
        (text, armed) => {
          del.setText(text);
          del.toggleClass("is-confirming", armed);
        },
        { idle: "✕", confirm: "Delete?" },
        async () => {
          try {
            await this.plugin.fsAdapter.remove(c.path);
          } catch (err) {
            new Notice(`Could not delete the cover: ${err instanceof Error ? err.message : String(err)}`);
          }
          await this.loadMyCovers();
        },
      );
      del.addEventListener("click", (ev) => {
        ev.stopPropagation();
        remove();
      });
    }
    const add = mine.createEl("label", { cls: "ln-create-pattern ln-create-mycover-add", attr: { title: "Add pictures or PDFs to My covers (kept in your vault, used as they are)" } });
    appendIcon(add, "plus", 18);
    add.createSpan({ text: "Add…" });
    const addInput = add.createEl("input", { attr: { type: "file", multiple: "true", accept: "image/png,image/jpeg,image/webp,image/gif,.pdf,application/pdf" } });
    addInput.addEventListener("change", () => {
      const files = Array.from(addInput.files ?? []);
      if (files.length) void this.addMyCovers(files);
    });
    if (this.myCovers.length === 0) {
      panel.createDiv({ cls: "ln-create-hint", text: "Add your own cover pictures or PDFs once (a PDF uses its first page) and pick them for any notebook. They stay in your vault (Notebooks/_covers)." });
    }
  }

  private lectureInfo(): LectureInfo {
    return {
      course: this.course.trim(),
      ...(this.lectureNumber ? { number: this.lectureNumber } : {}),
      date: this.lectureDate,
      topic: this.topic.trim(),
      mode: this.lectureMode,
      ...(this.lectureMode === "slides" && this.lectureFile ? { slideLayout: this.slideLayout } : {}),
      color: this.courseColor,
      markers: [],
    };
  }

  /** The chosen cover; pattern covers take the course colour so a course's lectures match. */
  private lectureCover(): NotebookCover {
    const cover = this.currentCover();
    if (cover.style.startsWith("pattern-")) cover.customColor = this.courseColor;
    return { ...cover, ...(this.lectureNumber ? { subtitle: `Lecture ${this.lectureNumber}` } : {}) };
  }

  /** Course picked or typed: inherit its colour, folder and next lecture number. */
  private applyCourse(): void {
    const existing = findCourse(this.courses, this.course);
    if (existing) {
      if (!this.colorTouched && existing.color) this.courseColor = existing.color;
      if (!this.folderTouched) this.folder = existing.folder;
      if (!this.numberTouched) this.lectureNumber = existing.lastNumber + 1;
    } else {
      if (!this.folderTouched) this.folder = this.course.trim() ? defaultCourseFolder(this.course) : "";
      if (!this.numberTouched) this.lectureNumber = this.course.trim() ? 1 : undefined;
    }
  }

  private renderLecture(body: HTMLElement): void {
    const grid = body.createDiv({ cls: "ln-create-split ln-nb ln-lecture-create" });
    const left = grid.createDiv({ cls: "ln-create-left ln-nb-left" });
    const right = grid.createDiv({ cls: "ln-create-right ln-nb-right" });
    const s1 = this.nbSection(right, 1, "Course");
    const s2 = this.nbSection(right, 2, "How you'll use it");
    const firstRender = !this.lectureFocused;
    this.lectureFocused = true;

    // Specimen: the lecture's cover on its paper (redrawn in place while typing the course)
    const drawIdentity = (): void => {
      left.empty();
      const info = this.lectureInfo();
      const instructor = this.lectureMode === "instructor";
      const modeTitle = LECTURE_MODES.find((m) => m.mode === this.lectureMode)?.title ?? "";
      const annotatesSlides = Boolean(this.lectureFile) && (instructor || (this.lectureMode === "slides" && this.slideLayout === "annotate"));
      const paperKind: TemplateKind = annotatesSlides ? "blank" : this.lecturePaper;
      this.renderSpecimen(left, {
        cover: this.lectureCover(),
        coverTitle: this.course.trim() || "Course",
        name: lectureTitle(info),
        namePlaceholder: !this.course.trim() && !this.topic.trim(),
        spec: [modeTitle, annotatesSlides ? "On the slides" : `${templateLabel(paperKind)} paper`, this.lectureNumber ? `Lecture ${this.lectureNumber}` : ""].filter(Boolean).join(" · "),
        size: instructor ? STANDARD_PAGE_SIZES["presentation-16-9"] : STANDARD_PAGE_SIZES.a4,
        landscape: instructor,
        sheetLabel: "Show the paper",
        drawSheet: (ctx, w, h) =>
          renderPageTemplate(ctx, w, h, {
            kind: paperKind,
            paperTint: this.paperTint === "dark" || this.paperTint === "blueprint" ? this.paperTint : "white",
          }),
      });
    };
    drawIdentity();

    // Course (with existing courses offered) + number + date
    const courseField = this.field(s1, "Course");
    const listId = "ln-course-list";
    // Typing (or picking from the list) updates number, colour, folder and "Previous" in place, so
    // a tap on another control right after typing is never lost to a re-render.
    const courseInput = this.textInput(courseField, this.course, "e.g. PHY 310", (v) => {
      this.course = v;
      this.applyCourse();
      numInput.value = this.lectureNumber ? String(this.lectureNumber) : "";
      titleHint.setText(lectureTitle(this.lectureInfo()));
      drawIdentity();
      drawPrevious();
      chipsEl?.toggleClass("is-hidden", Boolean(v.trim()));
    }, firstRender && !this.course);
    courseInput.setAttr("list", listId);
    const dl = courseField.createEl("datalist", { attr: { id: listId } });
    for (const c of this.courses) dl.createEl("option", { attr: { value: c.name } });
    let chipsEl: HTMLElement | null = null;
    if (this.courses.length > 0 && !this.course.trim()) {
      const chips = courseField.createDiv({ cls: "ln-create-chips ln-create-chips-sm" });
      chipsEl = chips;
      for (const c of this.courses.slice(0, 8)) {
        const b = chips.createEl("button", { cls: "ln-create-chip", attr: { type: "button" } });
        const dot = b.createSpan({ cls: "ln-course-dot" });
        if (c.color) dot.style.setProperty("--ln-swatch", c.color);
        b.createSpan({ text: c.name });
        b.addEventListener("click", () => {
          this.course = c.name;
          this.applyCourse();
          this.render();
        });
      }
    }

    const row = s1.createDiv({ cls: "ln-create-row" });
    const numInput = this.field(row, "Lecture").createEl("input", {
      cls: "ln-create-input ln-create-input-short",
      attr: { type: "number", min: "1", max: "999", step: "1", placeholder: "—" },
    });
    numInput.value = this.lectureNumber ? String(this.lectureNumber) : "";
    numInput.addEventListener("change", () => {
      const n = Math.round(Number(numInput.value));
      this.lectureNumber = Number.isFinite(n) && n > 0 ? n : undefined;
      this.numberTouched = true;
      titleHint.setText(lectureTitle(this.lectureInfo()));
      drawIdentity();
    });
    const dateInput = this.field(row, "Date").createEl("input", {
      cls: "ln-create-input ln-create-input-short",
      attr: { type: "date" },
    });
    dateInput.value = this.lectureDate;
    dateInput.addEventListener("change", () => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) this.lectureDate = dateInput.value;
      titleHint.setText(lectureTitle(this.lectureInfo()));
    });

    const prevEl = s1.createDiv({ cls: "ln-lecture-prev" });
    const drawPrevious = (): void => {
      prevEl.empty();
      const last = findCourse(this.courses, this.course)?.last;
      prevEl.toggleClass("is-hidden", !last);
      if (!last) return;
      prevEl.createSpan({ cls: "ln-lecture-prev-label", text: "Previous" });
      prevEl.createSpan({ text: `${last.number ? `Lecture ${last.number}` : last.date}${last.topic ? ` — ${last.topic}` : ""}` });
    };
    drawPrevious();

    this.textInput(this.field(s1, "Topic"), this.topic, "e.g. Central forces", (v) => {
      this.topic = v;
      titleHint.setText(lectureTitle(this.lectureInfo()));
      drawIdentity();
    }, firstRender && Boolean(this.course));
    const titleHint = s1.createDiv({ cls: "ln-create-hint", text: lectureTitle(this.lectureInfo()) });

    // How will you use it?
    const modeField = s2.createDiv({ cls: "ln-create-field" });
    const modes = modeField.createDiv({ cls: "ln-lecture-modes" });
    const modeIcons: Record<LectureMode, IconName> = { live: "pen", slides: "pages", study: "headphones", instructor: "presentation" };
    for (const m of LECTURE_MODES) {
      const card = modes.createEl("button", {
        cls: `ln-lecture-mode ${this.lectureMode === m.mode ? "is-selected" : ""}`,
        attr: { type: "button", "aria-pressed": String(this.lectureMode === m.mode) },
      });
      const head = card.createDiv({ cls: "ln-lecture-mode-head" });
      appendIcon(head, modeIcons[m.mode], 18);
      head.createSpan({ text: m.title });
      card.createDiv({ cls: "ln-lecture-mode-blurb", text: m.blurb });
      card.addEventListener("click", () => {
        this.lectureMode = m.mode;
        if (m.mode === "instructor" && this.lecturePaper === "lecture") this.lecturePaper = "blank";
        this.render();
      });
    }

    if (this.lectureMode === "slides" || this.lectureMode === "instructor") this.renderSlidesPicker(s2);
    if (this.lectureMode === "study") this.renderStudyMediaPicker(s2);

    if (this.lectureMode === "live" || this.lectureMode === "study") {
      const rec = this.field(s2, "Recording");
      if (this.lectureMode === "live") {
        this.checkbox(rec, "Start recording audio when the lecture opens", this.autoRecord, (v) => (this.autoRecord = v));
      }
      rec.createDiv({
        cls: "ln-create-hint",
        text:
          this.lectureMode === "live"
            ? "While recording, your strokes are timestamped and the ★ ? ! ✓ ↺ markers land on the timeline. Tap your writing later to hear that moment."
            : "Notes you write while the recording plays are tied to that moment in it.",
      });
    }

    // Paper (not needed when annotating slides directly)
    const usesPaper = !(this.lectureFile && (this.lectureMode === "instructor" || (this.lectureMode === "slides" && this.slideLayout === "annotate")));
    if (usesPaper) {
      const papers: { id: TemplateKind; label: string }[] =
        this.lectureMode === "instructor"
          ? [
              { id: "blank", label: "Blank" },
              { id: "grid-5mm", label: "Grid" },
              { id: "dot-grid", label: "Dotted" },
              { id: "ruled-college", label: "Ruled" },
            ]
          : this.lectureMode === "slides"
            ? [
                { id: "ruled-college", label: "Ruled" },
                { id: "grid-5mm", label: "Grid" },
                { id: "dot-grid", label: "Dotted" },
                { id: "blank", label: "Blank" },
              ]
            : [
                { id: "lecture", label: "Lecture" },
                { id: "cornell", label: "Cornell" },
                { id: "ruled-college", label: "Ruled" },
                { id: "grid-5mm", label: "Grid" },
                { id: "blank", label: "Blank" },
              ];
      if (!papers.some((p) => p.id === this.lecturePaper)) this.lecturePaper = papers[0].id;
      const paperField = this.field(s2, this.lectureMode === "slides" ? "Notes paper" : this.lectureMode === "instructor" ? "Board" : "Paper");
      this.chips(paperField, papers, this.lecturePaper, (v) => {
        this.lecturePaper = v;
        this.specimenFront = "paper";
      });
      if (this.lecturePaper === "lecture") {
        paperField.createDiv({
          cls: "ln-create-hint",
          text: "Header, notes, Key ideas | Questions boxes and a summary. What you write in the boxes shows up under those headings in the lecture's Markdown note.",
        });
      }
    }

    const details = s1.createEl("details", { cls: "ln-create-more" });
    details.createEl("summary", { text: "Folder and description" });
    this.folderSelect(this.field(details, "Folder"), this.folder, (v) => {
      this.folder = v;
      this.folderTouched = true;
    });
    this.textArea(this.field(details, "Description (optional)"), this.description, (v) => (this.description = v));
  
    this.renderCoverStep(right, 3);
  }

  private renderSlidesPicker(right: HTMLElement): void {
    const isSlides = this.lectureMode === "slides";
    const fileField = this.field(right, isSlides ? "Slides or handout" : "Slides to present (optional)");
    const pickBtn = fileField.createEl("label", { cls: "ln-create-btn ln-create-image-btn" });
    appendIcon(pickBtn, "file", 17);
    pickBtn.createSpan({ text: this.lectureFile ? this.lectureFile.name : "Choose slides, handout or notes…" });
    const input = pickBtn.createEl("input", {
      attr: { type: "file", accept: ".pdf,application/pdf,image/png,image/jpeg,image/webp,.odp,.odt,.docx,.md,.markdown,.tex,.epub" },
    });
    input.addEventListener("change", () => void (async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        this.lectureFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      } catch {
        new Notice(`Could not read "${f.name}". It may have been moved, or LibreNotes was not allowed to open it; choose it again.`);
        return;
      }
      if (!this.topic.trim()) this.topic = f.name.replace(/\.[^.]+$/, "");
      this.render();
    })());
    if (this.lectureFile) {
      const clear = fileField.createEl("button", { cls: "ln-create-chip ln-create-chip-xs", text: "Remove", attr: { type: "button" } });
      clear.addEventListener("click", () => {
        this.lectureFile = undefined;
        this.render();
      });
    }
    fileField.createDiv({
      cls: "ln-create-hint",
      text: isSlides
        ? "PDF, LibreOffice slides (.odp), documents (.odt, .docx), Markdown, LaTeX or a picture. PowerPoint or Keynote? Save as PDF or .odp first."
        : "Presented page by page; blank board pages can be added between slides at any time. Without slides you start on a blank 16:9 board.",
    });
    if (isSlides) {
      this.chips(this.field(right, "Layout"), [
        { id: "annotate", label: "Annotate" },
        { id: "side", label: "Side notes" },
        { id: "interleaved", label: "Interleaved" },
      ] as const, this.slideLayout, (v) => (this.slideLayout = v));
      right.createDiv({
        cls: "ln-create-hint",
        text:
          this.slideLayout === "annotate"
            ? "Write directly over the slides."
            : this.slideLayout === "side"
              ? "Each slide on the left, a notes page beside it on the right."
              : "Slide 1, a notes page, slide 2, a notes page…",
      });
    }
  }

  private renderStudyMediaPicker(right: HTMLElement): void {
    const field = this.field(right, "Recording to review (optional)");
    const pickBtn = field.createEl("label", { cls: "ln-create-btn ln-create-image-btn" });
    appendIcon(pickBtn, "headphones", 17);
    pickBtn.createSpan({ text: this.studyMedia ? this.studyMedia.name : "Choose an audio or video file…" });
    const input = pickBtn.createEl("input", { attr: { type: "file", accept: "audio/*,video/*,.m4a,.mp3,.ogg,.opus,.wav,.webm,.mp4" } });
    input.addEventListener("change", () => void (async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 500 * 1024 * 1024) {
        new Notice("That recording is over 500 MB; please pick a smaller one.");
        return;
      }
      try {
        this.studyMedia = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type || "audio/webm" };
      } catch {
        new Notice(`Could not read "${f.name}"; choose it again.`);
        return;
      }
      if (!this.topic.trim()) this.topic = f.name.replace(/\.[^.]+$/, "");
      this.render();
    })());
    field.createDiv({
      cls: "ln-create-hint",
      text: "It is copied into the lecture's audio folder and starts playing when the lecture opens. You can also review a lecture recorded earlier: open it and press play.",
    });
  }

  private checkbox(parent: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void): void {
    const row = parent.createEl("label", { cls: "ln-create-check" });
    const cb = row.createEl("input", { attr: { type: "checkbox" } });
    cb.checked = value;
    cb.addEventListener("change", () => onChange(cb.checked));
    row.createSpan({ text: label });
  }

  private colorRowFrom(parent: HTMLElement, palette: readonly string[], current: string, onPick: (hex: string) => void): void {
    const row = parent.createDiv({ cls: "ln-create-colors" });
    for (const hex of palette) {
      const dot = row.createEl("button", {
        cls: `ln-create-color ${current.toLowerCase() === hex ? "is-selected" : ""}`,
        attr: { type: "button", "aria-label": hex },
      });
      dot.style.setProperty("--ln-swatch", hex);
      dot.addEventListener("click", () => {
        onPick(hex);
        this.render();
      });
    }
    const isCustom = !palette.includes(current.toLowerCase());
    const custom = row.createEl("label", {
      cls: `ln-create-color ln-create-color-custom ${isCustom ? "is-selected" : ""}`,
      attr: { title: "Custom colour", "aria-label": "Custom colour" },
    });
    if (isCustom) custom.style.setProperty("--ln-swatch", current);
    else appendIcon(custom, "plus", 16);
    const input = custom.createEl("input", { attr: { type: "color", value: current } });
    input.addEventListener("change", () => {
      onPick(input.value);
      this.render();
    });
  }

  // ─── Folder ──────────────────────────────────────────────────────────────

  private renderFolder(body: HTMLElement): void {
    const split = body.createDiv({ cls: "ln-create-split ln-create-folder-split" });
    const left = split.createDiv({ cls: "ln-create-left" });
    const right = split.createDiv({ cls: "ln-create-right" });

    // Live preview: the folder as it will appear in the library.
    const card = left.createDiv({ cls: "ln-create-folder-card" });
    card.style.setProperty("--ln-folder-color", this.folderColor);
    const visual = card.createDiv({ cls: `ln-folder-visual ln-create-folder-visual ln-folder-pat-${this.folderPattern}` });
    visual.style.setProperty("--ln-folder-color", this.folderColor);
    visual.createDiv({ cls: "ln-folder-tab" });
    visual.createDiv({ cls: "ln-folder-paper-peek" });
    const vbody = visual.createDiv({ cls: "ln-folder-body" });
    if (this.folderIcon !== "none") appendFolderIcon(vbody.createDiv({ cls: "ln-folder-emblem-center" }), this.folderIcon, 22);
    const info = card.createDiv({ cls: "ln-create-folder-info" });
    const displayName = (v: string) => v.trim().split("/").pop() || "New folder";
    const nameEl = info.createDiv({ cls: "ln-create-folder-name", text: displayName(this.folderName) });
    nameEl.toggleClass("is-placeholder", !this.folderName.trim());
    const descEl = info.createDiv({ cls: "ln-create-folder-desc", text: this.folderDescription.trim() });
    const meta = info.createDiv({ cls: "ln-create-folder-count" });
    const rootName = this.plugin.settings.notebooksRoot.split("/").pop() || "Notebooks";
    const pathText = (parent: string) => [rootName, ...(parent ? parent.split("/") : [])].join(" › ");
    meta.createSpan({ text: "0 notebooks · " });
    const pathEl = meta.createSpan({ cls: "ln-create-folder-path", text: pathText(this.parentFolder) });

    const shuffle = left.createEl("button", {
      cls: "ln-create-btn",
      attr: { type: "button", title: "Random colour and icon", "aria-label": "Random colour and icon" },
    });
    appendIcon(shuffle, "shuffle", 16);
    shuffle.createSpan({ text: "Surprise me" });
    shuffle.addEventListener("click", () => {
      this.folderColor = pick(CREATE_COLOR_PALETTE).hex;
      this.folderIcon = pick(FOLDER_ICON_OPTIONS.map((o) => o.id));
      this.render();
    });

    // Details
    this.textInput(this.field(right, "Name"), this.folderName, "e.g. Physiology", (v) => {
      this.folderName = v;
      nameEl.textContent = displayName(v);
      nameEl.toggleClass("is-placeholder", !v.trim());
    }, true);
    this.folderSelect(this.field(right, "Inside"), this.parentFolder, (v) => {
      this.parentFolder = v;
      pathEl.textContent = pathText(v);
    });
    this.textArea(this.field(right, "Description (optional)"), this.folderDescription, (v) => {
      this.folderDescription = v;
      descEl.textContent = v.trim();
    });

    // Appearance
    const look = right.createDiv({ cls: "ln-create-panel ln-create-folder-look" });
    this.colorRow(this.field(look, "Colour"), this.folderColor, (hex) => (this.folderColor = hex));
    const iconRow = this.field(look, "Icon").createDiv({ cls: "ln-create-icons" });
    const ids = this.showAllIcons ? FOLDER_ICON_OPTIONS.map((o) => o.id) : [...FEATURED_FOLDER_ICONS];
    if (!ids.includes(this.folderIcon)) ids.push(this.folderIcon);
    for (const id of ids) {
      const label = id === "none" ? "Plain folder" : (FOLDER_ICON_OPTIONS.find((o) => o.id === id)?.label ?? id);
      const b = iconRow.createEl("button", {
        cls: `ln-create-icon ${this.folderIcon === id ? "is-selected" : ""}`,
        attr: { type: "button", title: label, "aria-label": label, "aria-pressed": String(this.folderIcon === id) },
      });
      if (id === "none") appendIcon(b, "folder", 18);
      else appendFolderIcon(b, id, 18);
      b.addEventListener("click", () => {
        this.folderIcon = id;
        this.render();
      });
    }
    if (!this.showAllIcons) {
      const more = iconRow.createEl("button", {
        cls: "ln-create-icon ln-create-icon-more",
        text: "More",
        attr: { type: "button", title: "More icons", "aria-label": "More icons" },
      });
      more.addEventListener("click", () => {
        this.showAllIcons = true;
        this.render();
      });
    }
  }

  // ─── Create ──────────────────────────────────────────────────────────────

  private async submit(btn: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    if (this.tab === "lecture" && this.lectureMode === "slides" && !this.lectureFile) {
      new Notice("Choose the slides or handout, or pick another way to use the lecture.");
      return;
    }
    if (this.tab === "lecture" && !this.course.trim() && !this.topic.trim()) {
      new Notice("Enter the course (or at least a topic).");
      this.contentEl.querySelector<HTMLInputElement>(".ln-create-input")?.focus();
      return;
    }
    if (this.tab === "folder" && !this.folderName.trim()) {
      new Notice("Please enter a folder name.");
      this.contentEl.querySelector<HTMLInputElement>(".ln-create-input")?.focus();
      return;
    }
    this.busy = true;
    btn.disabled = true;
    btn.addClass("is-busy");
    try {
      if (this.tab === "folder") await this.createFolder();
      else if (this.tab === "lecture") await this.createLecture();
      else await this.createNotebook(this.tab === "planner");
    } catch (err) {
      new Notice(`Could not create: ${err instanceof Error ? err.message : String(err)}`);
      this.busy = false;
      btn.disabled = false;
      btn.removeClass("is-busy");
    }
  }

  private async createFolder(): Promise<void> {
    const raw = this.folderName.trim();
    const combined = this.parentFolder ? `${this.parentFolder}/${raw}` : raw;
    const created = await this.plugin.store.createFolder(combined);
    const settings = this.plugin.settings;
    settings.folderColors ??= {};
    settings.folderStyles ??= {};
    settings.folderColors[created] = this.folderColor;
    settings.folderStyles[created] = {
      color: this.folderColor,
      icon: this.folderIcon,
      pattern: this.folderPattern,
      ...(this.folderDescription.trim() ? { description: this.folderDescription.trim().slice(0, 2000) } : {}),
    };
    await this.plugin.saveSettings();
    new Notice(`Created folder "${created}".`);
    this.close();
    this.options.onFolder?.(created);
  }

  /** A Lecture: course identity cover, lecture metadata, mode-specific start. */
  private async createLecture(): Promise<void> {
    const store = this.plugin.store;
    const info = this.lectureInfo();
    const title = lectureTitle(info);
    const tags = lectureTags(info.course);
    const paper = { kind: this.lecturePaper, paperTint: this.paperTint === "dark" || this.paperTint === "blueprint" ? this.paperTint : ("white" as const) };
    let loaded: LoadedNotebook;

    if (this.lectureFile && (this.lectureMode === "slides" || this.lectureMode === "instructor")) {
      const file = this.lectureFile;
      const report = await new ArchiveImporter().importFile(store, this.plugin.fsAdapter, file.name, file.bytes, this.folder);
      loaded = report.notebook;
      if (this.lectureMode === "slides" && this.slideLayout !== "annotate") {
        await applySlideLayout(this.slideLayout, store, this.plugin.fsAdapter, loaded, paper, new PdfImporter());
      }
    } else {
      const instructor = this.lectureMode === "instructor";
      loaded = await store.createNotebook({
        title,
        folder: this.folder,
        pageMode: "paginated",
        pageSize: instructor ? "presentation-16-9" : "a4",
        orientation: instructor ? "landscape" : "portrait",
        template: paper,
        includeCoverPage: false,
      });
      if (!instructor) {
        const p1 = loaded.pages[0];
        p1.elements.push(this.lectureHeaderText(info, p1.width, this.lecturePaper === "cornell" ? 110 : 30));
        await store.savePage(loaded.handle, p1, loaded.pages, loaded.index, { syncMarkdown: false });
      }
    }

    // An imported deck is named after its file. Renaming moves its companion note along; changing
    // only the title would leave that note behind and start a second one.
    if (this.lectureFile && (this.lectureMode === "slides" || this.lectureMode === "instructor")) {
      loaded.handle = await store.renameNotebook(loaded.handle, title);
    }
    const meta = loaded.handle.metadata;
    // A name that was taken got a number, which its companion note carries too
    if (sanitizeFilename(meta.title) === sanitizeFilename(title)) meta.title = title;
    meta.tags = [...new Set([...(meta.tags ?? []), ...tags])];
    if (this.description.trim()) meta.description = this.description.trim().slice(0, 2000);
    const lectureCover = this.lectureCover();
    meta.cover = { ...meta.cover, ...lectureCover };
    if (lectureCover.style === "custom" && this.coverImageBytes && this.coverImageName) {
      meta.cover.customImagePath = await store.saveAttachment(loaded.handle.dirPath, `cover-${this.coverImageName}`, this.coverImageBytes);
    }
    meta.lecture = info;

    if (this.lectureMode === "study" && this.studyMedia) {
      const media = this.studyMedia;
      const ext = (/\.([a-z0-9]+)$/i.exec(media.name)?.[1] ?? "webm").toLowerCase();
      await store.saveAudioRecording(
        loaded.handle,
        {
          id: generateId("aud"),
          title: media.name.replace(/\.[^.]+$/, "") || "Recording",
          mimeType: media.type,
          createdAt: Date.now(),
          durationMs: await mediaDurationMs(media.bytes, media.type),
          startPageId: loaded.pages[0]?.id ?? "",
        },
        media.bytes,
        ext,
      );
    }

    await store.saveMetadata(loaded.handle.dirPath, meta);
    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    this.plugin.searchEngine.indexNotebook(loaded.handle.dirPath, meta, loaded.pages, loaded.index);
    this.plugin.pendingLectureStart = {
      dirPath: loaded.handle.dirPath,
      instructor: this.lectureMode === "instructor",
      record: this.lectureMode === "live" && this.autoRecord,
      play: this.lectureMode === "study" && Boolean(this.studyMedia),
    };
    this.close();
    this.options.onNotebook?.(loaded);
  }

  /** "PHY 310 · Lecture 14" / topic / date, typed into the header of page 1. */
  private lectureHeaderText(info: LectureInfo, pageWidth: number, left: number): TextElement {
    const head = [info.course, info.number ? `Lecture ${info.number}` : ""].filter(Boolean).join(" · ");
    const date = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${info.date}T00:00:00Z`),
    );
    const content = [head ? `${head}  ·  ${date}` : date, info.topic].filter(Boolean).join("\n");
    const now = Date.now();
    return {
      id: generateId("txt"),
      type: "text",
      content,
      paragraphs: [
        { runs: [{ text: head ? `${head}  ·  ${date}` : date, color: this.courseColor, bold: true }] },
        ...(info.topic ? [{ runs: [{ text: info.topic }], style: "h2" as const }] : []),
      ],
      fontFamily: "sans-serif",
      fontSize: 12,
      color: "#1f2937",
      backgroundColor: "transparent",
      align: "left",
      x: left,
      y: 22,
      width: pageWidth - left - 30,
      height: info.topic ? 46 : 22,
      rotation: 0,
      zIndex: 1,
      createdAt: now,
      updatedAt: now,
    };
  }

  private async createNotebook(isPlanner: boolean): Promise<void> {
    const store = this.plugin.store;
    const cover = this.currentCover();
    let loaded: LoadedNotebook;
    if (isPlanner) {
      loaded = await createPlannerNotebook(store, {
        title: this.name.trim() || `Planner ${this.year}`,
        description: this.description,
        folder: this.folder,
        year: this.year,
        span: this.span,
        startMonth: this.startMonth,
        language: this.language,
        weekStart: this.weekStart,
        cover,
      });
    } else {
      const tags = this.tagsInput.split(",").map((s) => s.trim()).filter(Boolean);
      loaded = await store.createNotebook({
        title: this.name.trim() || "Untitled Notebook",
        description: this.description,
        folder: this.folder,
        cover,
        pageMode: this.pageMode,
        pageSize: this.pageMode === "infinite" ? "infinite" : this.pageSize,
        orientation: this.orientation,
        template: { kind: this.templateKind, paperTint: this.paperTint },
        tags,
        includeCoverPage: this.pageMode !== "infinite",
      });
    }

    if (cover.style === "custom" && this.coverImageBytes && this.coverImageName) {
      const relPath = await store.saveAttachment(loaded.handle.dirPath, `cover-${this.coverImageName}`, this.coverImageBytes);
      loaded.handle.metadata.cover.customImagePath = relPath;
      await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
    }

    this.plugin.searchEngine.indexNotebook(loaded.handle.dirPath, loaded.handle.metadata, loaded.pages, loaded.index);
    this.close();
    this.options.onNotebook?.(loaded);
  }
}

/** Length of an audio/video file, read from its metadata (0 when it cannot be read in time). */
async function mediaDurationMs(bytes: Uint8Array, type: string): Promise<number> {
  if (typeof Audio === "undefined") return 0;
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
  try {
    return await new Promise<number>((resolve) => {
      const el = new Audio();
      const timer = window.setTimeout(() => resolve(0), 5000);
      el.preload = "metadata";
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve(Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : 0);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        resolve(0);
      };
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
