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

import { App, Modal, Notice, Setting } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type {
  CoverStyle,
  NotebookCover,
  PageMode,
  PageOrientation,
  PageSizePreset,
  PaperTint,
  TemplateKind,
} from "../types/notebook";
import type { FolderIconId, FolderPattern } from "../types/settings";
import { renderPageTemplate, TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
import { COVER_CATALOG, generateCoverSvg, getCoverCatalogItem, shadeHex, type CoverCategory } from "./CoverArt";
import { appendFolderIcon, appendIcon, FOLDER_ICON_OPTIONS } from "./Icons";
import { ArchiveImporter } from "../import/ArchiveImporter";
import { PdfImporter } from "../pdf/PdfImporter";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";
import { createPlannerNotebook, PLANNER_LANGUAGES, type PlannerLanguage } from "../planner/PlannerGenerator";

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

function mountSvg(container: HTMLElement, svgMarkup: string): void {
  container.empty();
  const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
  const node = doc.documentElement;
  if (node && node.nodeName.toLowerCase() === "svg") container.appendChild(activeDocument.importNode(node, true));
}

function templateLabel(kind: TemplateKind): string {
  return FEATURED_TEMPLATES.find((t) => t.kind === kind)?.label ?? TEMPLATE_CATALOG.find((t) => t.kind === kind)?.name ?? kind;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Topographic contour art for the folder preview card, in the folder colour. */
function folderContourSvg(color: string): string {
  const lines = [
    "M10 30 C60 10 110 60 160 35 S240 70 300 40",
    "M0 70 C50 50 100 100 150 75 S230 110 300 85",
    "M20 115 C70 90 120 140 170 112 S250 150 300 128",
    "M0 160 C55 138 105 185 158 158 S238 196 300 170",
    "M30 205 C80 182 128 228 178 202 S256 238 300 214",
    "M120 60 c25 -18 60 -6 62 18 s-30 40 -55 30 s-30 -30 -7 -48z",
    "M200 140 c20 -14 48 -4 50 14 s-24 32 -44 24 s-24 -24 -6 -38z",
  ];
  const paths = lines.map((d) => `<path d="${d}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 240" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="1.6">${paths}</g></svg>`;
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
  private showCoverCatalog = false;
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
  private lectureDate = new Date().toISOString().slice(0, 10);
  private lectureSource: "blank" | "file" = "blank";
  /** Read as soon as it is picked: a File read later can fail once the original moves or access lapses */
  private lectureFile?: { name: string; bytes: Uint8Array };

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
    void this.plugin.store
      .listFolders()
      .then((f) => {
        this.folders = f;
        this.render();
      })
      .catch(() => this.render());
    this.render();
  }

  onClose(): void {
    for (const c of this.myCovers) URL.revokeObjectURL(c.url);
    this.myCovers = [];
    this.contentEl.empty();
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
    if (this.tab !== "folder") this.render();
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
    else this.renderNotebookOrPlanner(body);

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

  private textArea(parent: HTMLElement, value: string, onInput: (v: string) => void): void {
    const ta = parent.createEl("textarea", { cls: "ln-create-input ln-create-textarea", attr: { placeholder: "What is it for?", rows: "3" } });
    ta.value = value;
    ta.addEventListener("input", () => onInput(ta.value));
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

  private renderNotebookOrPlanner(body: HTMLElement): void {
    const isPlanner = this.tab === "planner";
    const isLecture = this.tab === "lecture";
    const grid = body.createDiv({ cls: "ln-create-split" });
    const left = grid.createDiv({ cls: "ln-create-left" });
    const right = grid.createDiv({ cls: "ln-create-right" });

    // Cover preview
    const preview = left.createDiv({ cls: "ln-create-cover" });
    const coverTitle = isLecture ? this.lectureTitle() : this.name.trim() || (isPlanner ? `Planner ${this.year}` : "Notebook");
    if (this.coverStyle === "custom" && this.coverImageDataUrl) {
      preview.createEl("img", { cls: "ln-create-cover-img", attr: { src: this.coverImageDataUrl, alt: "Cover image" } });
      preview.createDiv({ cls: "ln-create-cover-title", text: coverTitle });
    } else {
      mountSvg(preview, generateCoverSvg(this.currentCover(), coverTitle));
    }
    preview.createDiv({
      cls: "ln-create-cover-badge",
      text: isPlanner ? "Planner" : isLecture ? "Lecture" : templateLabel(this.templateKind),
    });

    const actions = left.createDiv({ cls: "ln-create-cover-actions" });
    const change = actions.createEl("button", {
      cls: `ln-create-btn ${this.showCoverCatalog ? "is-active" : ""}`,
      attr: { type: "button", "aria-expanded": String(this.showCoverCatalog) },
    });
    appendIcon(change, "palette", 17);
    change.createSpan({ text: this.showCoverCatalog ? "Pattern & colour" : "Change cover" });
    change.addEventListener("click", () => {
      this.showCoverCatalog = !this.showCoverCatalog;
      this.render();
    });
    const shuffle = actions.createEl("button", {
      cls: "ln-create-btn ln-create-icon-btn",
      attr: { type: "button", title: "Surprise me", "aria-label": "Random cover" },
    });
    appendIcon(shuffle, "shuffle", 17);
    shuffle.addEventListener("click", () => {
      this.coverStyle = pick(PATTERN_STYLES);
      this.coverColor = pick(CREATE_COLOR_PALETTE).hex;
      this.showCoverCatalog = false;
      this.render();
    });

    const panel = left.createDiv({ cls: "ln-create-panel" });
    if (this.showCoverCatalog) this.renderCoverCatalog(panel);
    else this.renderPatternPanel(panel);

    if (isLecture) {
      this.renderLectureFields(right, preview);
      return;
    }

    // Fields
    this.textInput(this.field(right, "Name"), this.name, isPlanner ? `Planner ${this.year}` : "e.g. Anatomy – lectures", (v) => {
      this.name = v;
      const t = preview.querySelector("text, .ln-create-cover-title");
      if (t) t.textContent = (v.trim() || (isPlanner ? `Planner ${this.year}` : "Notebook")).slice(0, 20);
    }, true);
    this.textArea(this.field(right, "Description (optional)"), this.description, (v) => (this.description = v));
    this.folderSelect(this.field(right, "Folder"), this.folder, (v) => (this.folder = v));

    if (isPlanner) this.renderPlannerFields(right);
    else this.renderNotebookFields(right);
  }

  private renderPatternPanel(panel: HTMLElement): void {
    panel.createDiv({ cls: "ln-create-label", text: "Pattern" });
    const patterns = panel.createDiv({ cls: "ln-create-patterns" });
    for (const style of PATTERN_STYLES) {
      const item = getCoverCatalogItem(style);
      const b = patterns.createEl("button", {
        cls: `ln-create-pattern ${this.coverStyle === style ? "is-selected" : ""}`,
        attr: { type: "button", title: item.label, "aria-label": item.label },
      });
      mountSvg(b, generateCoverSvg({ style, accentColor: "#ffffff", customColor: this.coverColor }));
      b.addEventListener("click", () => {
        this.coverStyle = style;
        this.render();
      });
    }

    panel.createDiv({ cls: "ln-create-label", text: "Colour" });
    this.colorRow(panel, this.coverColor, (hex) => {
      this.coverColor = hex;
      if (!this.coverStyle.startsWith("pattern-") && this.coverStyle !== "custom") this.coverStyle = "pattern-graph";
      if (this.coverStyle === "custom" && !this.coverImageDataUrl) this.coverStyle = "pattern-graph";
    });

    this.renderCustomPictures(panel);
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
      del.addEventListener("click", (ev) => {
        ev.stopPropagation();
        void this.plugin.fsAdapter.remove(c.path).then(() => this.loadMyCovers());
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

  private renderCoverCatalog(panel: HTMLElement): void {
    const cats = panel.createDiv({ cls: "ln-create-chips ln-create-chips-sm" });
    for (const cat of COVER_CATEGORIES) {
      const b = cats.createEl("button", {
        cls: `ln-create-chip ${this.coverCategory === cat ? "is-selected" : ""}`,
        text: cat,
        attr: { type: "button" },
      });
      b.addEventListener("click", () => {
        this.coverCategory = cat;
        this.render();
      });
    }
    if (this.coverCategory === "Custom") {
      this.renderCustomCover(panel);
      return;
    }
    const gridEl = panel.createDiv({ cls: "ln-create-patterns" });
    for (const opt of COVER_CATALOG.filter((c) => c.category === this.coverCategory)) {
      const b = gridEl.createEl("button", {
        cls: `ln-create-pattern ${this.coverStyle === opt.style ? "is-selected" : ""}`,
        attr: { type: "button", title: opt.label, "aria-label": opt.label },
      });
      const isPattern = opt.style.startsWith("pattern-");
      mountSvg(b, generateCoverSvg({ style: opt.style, accentColor: opt.accent, customColor: isPattern ? this.coverColor : undefined }));
      b.addEventListener("click", () => {
        this.coverStyle = opt.style;
        this.render();
      });
    }
  }

  /** Custom: a plain cover in any colour, with its own spine colour, or your own picture. */
  private renderCustomCover(panel: HTMLElement): void {
    const plain = this.coverStyle === "custom" && !this.coverImageDataUrl;
    panel.createDiv({ cls: "ln-create-label", text: "Cover colour" });
    this.colorRow(panel, this.coverColor, (hex) => {
      this.coverColor = hex;
      this.coverStyle = "custom";
      this.coverImageDataUrl = undefined;
      this.coverImageBytes = undefined;
      this.coverImageName = undefined;
    });
    const spineRow = panel.createDiv({ cls: "ln-create-spine-row" });
    spineRow.createSpan({ cls: "ln-create-label", text: "Spine" });
    const spineInput = spineRow.createEl("input", {
      attr: { type: "color", value: this.spineColor ?? shadeHex(this.coverColor, -0.28), title: "Spine colour" },
    });
    spineInput.addEventListener("change", () => {
      this.spineColor = spineInput.value;
      this.coverStyle = "custom";
      this.coverImageDataUrl = undefined;
      this.coverImageBytes = undefined;
      this.coverImageName = undefined;
      this.render();
    });
    if (this.spineColor) {
      const reset = spineRow.createEl("button", { cls: "ln-create-chip ln-create-chip-xs", text: "Match cover", attr: { type: "button" } });
      reset.addEventListener("click", () => {
        this.spineColor = null;
        this.render();
      });
    }
    if (!plain) {
      const use = panel.createEl("button", { cls: "ln-create-btn", text: "Use a plain cover in this colour", attr: { type: "button" } });
      use.addEventListener("click", () => {
        this.coverStyle = "custom";
        this.coverImageDataUrl = undefined;
        this.coverImageBytes = undefined;
        this.coverImageName = undefined;
        this.render();
      });
    }
    this.renderCustomPictures(panel);
  }

  private renderNotebookFields(right: HTMLElement): void {
    const tplField = this.field(right, "Page template");
    const tplGrid = tplField.createDiv({ cls: "ln-create-templates" });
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
      const cw = 80;
      const ch = 108;
      const dpr = 2;
      canvas.width = cw * dpr;
      canvas.height = ch * dpr;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        // Draw the real page at a readable zoom (top-left of an A4 page), like a paper swatch
        const zoom = (cw * dpr) / 300;
        ctx.scale(zoom, zoom);
        renderPageTemplate(ctx, 300, (ch * dpr) / zoom, { kind, paperTint: this.paperTint });
      }
      card.createDiv({ cls: "ln-create-template-name", text: templateLabel(kind) });
      card.addEventListener("click", () => {
        this.templateKind = kind;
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

    // Less common options stay available, folded away
    const details = right.createEl("details", { cls: "ln-create-more" });
    details.createEl("summary", { text: "Page size, canvas and paper" });
    new Setting(details).setName("Canvas").addDropdown((dd) => {
      dd.addOption("paginated", "Pages");
      dd.addOption("vertical", "Continuous scroll");
      dd.addOption("infinite", "Infinite canvas");
      dd.setValue(this.pageMode).onChange((v) => (this.pageMode = v as PageMode));
    });
    new Setting(details)
      .setName("Page size")
      .addDropdown((dd) => {
        dd.addOption("a4", "A4");
        dd.addOption("letter", "US Letter");
        dd.addOption("legal", "US Legal");
        dd.addOption("a5", "A5");
        dd.addOption("b5", "B5");
        dd.addOption("presentation-16-9", "16:9 Presentation");
        dd.setValue(this.pageSize).onChange((v) => (this.pageSize = v as PageSizePreset));
      })
      .addDropdown((dd) => {
        dd.addOption("portrait", "Portrait");
        dd.addOption("landscape", "Landscape");
        dd.setValue(this.orientation).onChange((v) => (this.orientation = v as PageOrientation));
      });
    new Setting(details).setName("Paper colour").addDropdown((dd) => {
      dd.addOption("white", "White");
      dd.addOption("cream", "Cream");
      dd.addOption("vintage", "Vintage yellow");
      dd.addOption("dark", "Dark");
      dd.addOption("blueprint", "Blueprint");
      dd.setValue(this.paperTint === "custom" ? "white" : this.paperTint).onChange((v) => {
        this.paperTint = v as PaperTint;
        this.render();
      });
    });
    new Setting(details).setName("Tags").addText((t) =>
      t.setPlaceholder("physics, lecture").setValue(this.tagsInput).onChange((v) => (this.tagsInput = v)),
    );
  }

  /** "Course – topic" (or the date when there is no topic yet). */
  private lectureTitle(): string {
    const course = this.course.trim();
    const second = this.topic.trim() || this.lectureDate;
    return course ? `${course} – ${second}` : this.topic.trim() || `Lecture ${this.lectureDate}`;
  }

  private renderLectureFields(right: HTMLElement, preview: HTMLElement): void {
    const updateTitle = () => {
      const t = preview.querySelector("text, .ln-create-cover-title");
      if (t) t.textContent = this.lectureTitle().slice(0, 20);
      titleHint.setText(`Notebook name: ${this.lectureTitle()}`);
    };
    this.textInput(this.field(right, "Course"), this.course, "e.g. PHYS 211", (v) => {
      this.course = v;
      updateTitle();
    }, true);
    this.textInput(this.field(right, "Topic (optional)"), this.topic, "e.g. Gauss' law", (v) => {
      this.topic = v;
      updateTitle();
    });
    const dateInput = this.field(right, "Date").createEl("input", {
      cls: "ln-create-input ln-create-input-short",
      attr: { type: "date" },
    });
    dateInput.value = this.lectureDate;
    dateInput.addEventListener("change", () => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) this.lectureDate = dateInput.value;
      updateTitle();
    });
    const titleHint = right.createDiv({ cls: "ln-create-hint", text: "" });

    this.textArea(this.field(right, "Description (optional)"), this.description, (v) => (this.description = v));
    this.folderSelect(this.field(right, "Folder"), this.folder, (v) => (this.folder = v));

    this.chips(this.field(right, "Start from"), [
      { id: "blank", label: "Blank pages" },
      { id: "file", label: "A file (slides or handout)" },
    ] as const, this.lectureSource, (v) => (this.lectureSource = v));

    if (this.lectureSource === "file") {
      const fileField = this.field(right, "File");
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
      fileField.createDiv({
        cls: "ln-create-hint",
        text: "PDF, LibreOffice slides (.odp), documents (.odt, .docx), Markdown, LaTeX or a picture: it comes in as pages you can write on. PowerPoint or Keynote? Save as PDF or .odp first.",
      });
    } else {
      this.renderNotebookFields(right);
    }
    updateTitle();
  }

  private renderPlannerFields(right: HTMLElement): void {
    right.createDiv({
      cls: "ln-create-hint",
      text: "A year of pages that link to each other: year, months, weeks and days. Dates are typed text and the rules are paper, so you write straight on them.",
    });

    const yearInput = this.field(right, "Year").createEl("input", {
      cls: "ln-create-input ln-create-input-short",
      attr: { type: "number", min: "1900", max: "2200", step: "1" },
    });
    yearInput.value = String(this.year);
    yearInput.addEventListener("change", () => {
      const y = Math.round(Number(yearInput.value));
      if (Number.isFinite(y) && y >= 1900 && y <= 2200) {
        const oldDefault = `Planner ${this.year}`;
        this.year = y;
        if (!this.name || this.name === oldDefault) this.name = `Planner ${y}`;
        this.render();
      } else {
        yearInput.value = String(this.year);
      }
    });

    this.chips(this.field(right, "Covers"), [
      { id: "calendar", label: "Calendar year" },
      { id: "academic", label: "Academic year" },
    ] as const, this.span, (v) => {
      this.span = v;
      this.startMonth = v === "academic" ? 8 : 0;
    });

    const monthSel = this.field(right, "Starts in").createEl("select", { cls: "ln-create-select ln-create-input-short dropdown" });
    MONTHS.forEach((m, i) => monthSel.createEl("option", { text: m, value: String(i) }));
    monthSel.value = String(this.startMonth);
    monthSel.addEventListener("change", () => (this.startMonth = Number(monthSel.value)));

    this.chips(this.field(right, "Language"), PLANNER_LANGUAGES.map((l) => ({ id: l.id, label: l.label })), this.language, (v) => (this.language = v));
    this.chips(this.field(right, "Week starts on"), [
      { id: "monday", label: "Monday" },
      { id: "sunday", label: "Sunday" },
    ] as const, this.weekStart, (v) => (this.weekStart = v));

    const endMonth = (this.startMonth + 11) % 12;
    const endYear = this.year + (this.startMonth + 11 >= 12 ? 1 : 0);
    right.createDiv({
      cls: "ln-create-hint",
      text: `Covers ${MONTHS[this.startMonth]} ${this.year} – ${MONTHS[endMonth]} ${endYear}.`,
    });
  }

  // ─── Folder ──────────────────────────────────────────────────────────────

  private renderFolder(body: HTMLElement): void {
    const stage = body.createDiv({ cls: "ln-create-folder-stage" });
    stage.style.setProperty("--ln-folder-color", this.folderColor);
    const card = stage.createDiv({ cls: "ln-create-folder-card" });
    const art = card.createDiv({ cls: "ln-create-folder-art" });
    mountSvg(art, folderContourSvg(this.folderColor));
    const info = card.createDiv({ cls: "ln-create-folder-info" });
    const visual = info.createDiv({ cls: `ln-folder-visual ln-create-folder-visual ln-folder-pat-${this.folderPattern}` });
    visual.style.setProperty("--ln-folder-color", this.folderColor);
    visual.createDiv({ cls: "ln-folder-tab" });
    visual.createDiv({ cls: "ln-folder-paper-peek" });
    const vbody = visual.createDiv({ cls: "ln-folder-body" });
    if (this.folderIcon !== "none") appendFolderIcon(vbody.createDiv({ cls: "ln-folder-emblem-center" }), this.folderIcon, 18);
    const nameEl = info.createDiv({ cls: "ln-create-folder-name", text: this.folderName.trim().split("/").pop() || "Folder" });
    info.createDiv({ cls: "ln-create-folder-count", text: "0 notebooks" });

    const actions = body.createDiv({ cls: "ln-create-cover-actions" });
    const change = actions.createEl("label", { cls: "ln-create-btn" });
    appendIcon(change, "palette", 17);
    change.createSpan({ text: "Change colour" });
    const colorInput = change.createEl("input", { cls: "ln-create-hidden-input", attr: { type: "color", value: this.folderColor } });
    colorInput.addEventListener("change", () => {
      this.folderColor = colorInput.value;
      this.render();
    });
    const shuffle = actions.createEl("button", {
      cls: "ln-create-btn ln-create-icon-btn",
      attr: { type: "button", title: "Surprise me", "aria-label": "Random folder style" },
    });
    appendIcon(shuffle, "shuffle", 17);
    shuffle.addEventListener("click", () => {
      this.folderColor = pick(CREATE_COLOR_PALETTE).hex;
      this.folderIcon = pick(FOLDER_ICON_OPTIONS.map((o) => o.id));
      this.render();
    });

    this.textInput(this.field(body, "Name"), this.folderName, "e.g. Physiology", (v) => {
      this.folderName = v;
      nameEl.textContent = v.trim().split("/").pop() || "Folder";
    }, true);
    this.textArea(this.field(body, "Description (optional)"), this.folderDescription, (v) => (this.folderDescription = v));
    this.folderSelect(this.field(body, "Location"), this.parentFolder, (v) => (this.parentFolder = v));

    const iconRow = this.field(body, "Icon").createDiv({ cls: "ln-create-icons" });
    const ids = this.showAllIcons ? FOLDER_ICON_OPTIONS.map((o) => o.id) : FEATURED_FOLDER_ICONS;
    if (!ids.includes(this.folderIcon)) ids.push(this.folderIcon);
    for (const id of ids) {
      const label = FOLDER_ICON_OPTIONS.find((o) => o.id === id)?.label ?? id;
      const b = iconRow.createEl("button", {
        cls: `ln-create-icon ${this.folderIcon === id ? "is-selected" : ""}`,
        attr: { type: "button", title: id === "none" ? "Plain folder" : label, "aria-label": id === "none" ? "Plain folder" : label },
      });
      if (id === "none") appendIcon(b, "folder", 20);
      else appendFolderIcon(b, id, 20);
      b.addEventListener("click", () => {
        this.folderIcon = id;
        this.render();
      });
    }
    if (!this.showAllIcons) {
      const more = iconRow.createEl("button", {
        cls: "ln-create-icon",
        text: "…",
        attr: { type: "button", title: "More icons", "aria-label": "More icons" },
      });
      more.addEventListener("click", () => {
        this.showAllIcons = true;
        this.render();
      });
    }

    this.colorRow(this.field(body, "Colour"), this.folderColor, (hex) => (this.folderColor = hex));
  }

  // ─── Create ──────────────────────────────────────────────────────────────

  private async submit(btn: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    if (this.tab === "lecture" && this.lectureSource === "file" && !this.lectureFile) {
      new Notice("Choose the file to start from, or switch to blank pages.");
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
      else if (this.tab === "lecture" && this.lectureSource === "file") await this.createLectureFromFile();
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

  private lectureTags(): string[] {
    if (this.tab !== "lecture") return [];
    const course = this.course.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    return course ? ["lecture", course] : ["lecture"];
  }

  /** Lecture started from slides/handout: imported like any PDF or picture, then named and tagged. */
  private async createLectureFromFile(): Promise<void> {
    const file = this.lectureFile!;
    const report = await new ArchiveImporter().importFile(this.plugin.store, this.plugin.fsAdapter, file.name, file.bytes, this.folder);
    const loaded = report.notebook;
    const meta = loaded.handle.metadata;
    meta.title = this.lectureTitle();
    meta.tags = [...new Set([...(meta.tags ?? []), ...this.lectureTags()])];
    if (this.description.trim()) meta.description = this.description.trim().slice(0, 2000);
    const cover = this.currentCover();
    meta.cover = { ...meta.cover, ...cover };
    if (cover.style === "custom" && this.coverImageBytes && this.coverImageName) {
      meta.cover.customImagePath = await this.plugin.store.saveAttachment(loaded.handle.dirPath, `cover-${this.coverImageName}`, this.coverImageBytes);
    }
    await this.plugin.store.saveMetadata(loaded.handle.dirPath, meta);
    this.plugin.searchEngine.indexNotebook(loaded.handle.dirPath, meta, loaded.pages, loaded.index);
    this.close();
    this.options.onNotebook?.(loaded);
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
      const tags = [...this.tagsInput.split(",").map((s) => s.trim()).filter(Boolean), ...this.lectureTags()];
      loaded = await store.createNotebook({
        title: this.tab === "lecture" ? this.lectureTitle() : this.name.trim() || "Untitled Notebook",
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
