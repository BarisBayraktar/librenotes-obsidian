/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type { EraserMode, PenPreset, Point2D, Stroke, StrokeStyle } from "../types/ink";
import type { PageData, PaperTint, PdfLinkAction, PdfOutlineNode, TemplateKind } from "../types/notebook";
import type { BoundingBox } from "../types/ink";
import { StrokeEngine } from "../ink/StrokeEngine";
import { BrushEngine, INK_EFFECTS, getInkEffectDef } from "../ink/BrushEngine";
import { EraserEngine } from "../ink/EraserEngine";
import { StylusInputManager, type NormalizedPointerInput } from "../ink/StylusInputManager";
import { Viewport } from "../canvas/Viewport";
import { GestureEngine } from "../canvas/GestureEngine";
import { PageRenderer } from "../canvas/PageRenderer";
import { TileRenderer } from "../canvas/TileRenderer";
import { ShapeRecognizer } from "../tools/ShapeRecognizer";
import { RulerTool } from "../tools/RulerTool";
import { LassoTool } from "../tools/LassoTool";
import { BUILTIN_STICKERS } from "../tools/StickerLibrary";
import { UndoManager } from "../history/UndoManager";
import { AudioSyncEngine } from "../audio/AudioSyncEngine";
import { SpeechTranscriber } from "../audio/SpeechTranscriber";
import { MarkdownConverter, type ConversionTarget } from "../recognition/MarkdownConverter";
import { PdfImporter } from "../pdf/PdfImporter";
import { PdfAnnotator } from "../pdf/PdfAnnotator";
import {
  extractPdfMacrosFromBytes,
  hitTestPdfLinks,
  resolvePdfLinkTargetPageIndex,
} from "../pdf/PdfMacroParser";
import { TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
import {
  ExportNotebookModal,
  HandwritingTrainerModal,
  InsertWikilinkModal,
  VersionHistoryModal,
} from "./Modals";
import { generateId } from "../utils/id";
import { joinVaultPath, sanitizeLinkUri } from "../utils/sanitize";

export const VIEW_TYPE_LIBRENOTES_CANVAS = "librenotes-canvas";

export type ActiveTool =
  | "pen"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "shape"
  | "laser"
  | "add-space"
  | "text"
  | "sticky"
  | "tape"
  | "sticker"
  | "wikilink"
  | "audio-seek"
  | "pan";

/**
 * Full LibreNotes Studio Canvas View — Noteshelf + Notability + OneNote UX inside Obsidian.
 */
export class CanvasView extends ItemView {
  private notebook: LoadedNotebook | null = null;
  private currentPageIndex = 0;

  // Core engines
  private readonly strokeEngine = new StrokeEngine();
  private readonly brushEngine = new BrushEngine(this.strokeEngine);
  private readonly eraserEngine = new EraserEngine();
  private readonly stylusManager: StylusInputManager;
  private readonly viewport = new Viewport();
  private readonly gestureEngine: GestureEngine;
  private readonly pageRenderer = new PageRenderer(this.brushEngine);
  private readonly tileRenderer = new TileRenderer(this.pageRenderer);
  private readonly shapeRecognizer = new ShapeRecognizer();
  private readonly rulerTool = new RulerTool();
  private readonly lassoTool = new LassoTool();
  private readonly undoManager: UndoManager;
  private readonly audioEngine = new AudioSyncEngine();
  private readonly speechTranscriber = new SpeechTranscriber();
  private readonly mdConverter: MarkdownConverter;
  private readonly pdfImporter = new PdfImporter();
  private readonly pdfAnnotator = new PdfAnnotator();

  // Active tool & UI state
  private activeTool: ActiveTool = "pen";
  private activeStyle: StrokeStyle;
  private eraserMode: EraserMode;
  private eraserRadius: number;
  private activeStickerId = BUILTIN_STICKERS[0].id;
  private showPageSidebar = false;
  private sidebarTab: "pages" | "outline" = "pages";
  private showSearchBar = false;
  private showPenPopover = false;
  private showStickerDrawer = false;
  private showPdfLinkOverlays = false;
  private hoveredPdfLinkId: string | null = null;
  private searchHighlights: BoundingBox[] = [];

  // PDF / Link jump history stack (supports Back/Forward buttons & PDF /Named /GoBack /GoForward)
  private navBackStack: number[] = [];
  private navForwardStack: number[] = [];

  // Runtime caches (bounded LRU for huge 700+ page PDFs)
  private pdfCanvasCache = new Map<string, HTMLCanvasElement>();
  private readonly maxCachedPdfCanvases = 18;
  private imageCache = new Map<string, HTMLImageElement>();
  private backfilledPdfPaths = new Set<string>();

  // Pointer interaction state
  private canvasEl: HTMLCanvasElement | null = null;
  private stageEl: HTMLElement | null = null;
  private activePointerId: number | null = null;
  private tempOverrideTool: "eraser" | "lasso" | null = null;
  private lastWorldPoint: Point2D | null = null;
  private pointerDownClientPos: Point2D | null = null;
  private pointerMovedDistance = 0;
  private hoverWorldPos: Point2D | null = null;
  private draggingRuler = false;
  private draggingSelection = false;
  private panningWithMouse = false;
  private holdSnapTimer: number | null = null;
  private autosaveTimer: number | null = null;
  private rafId: number | null = null;
  private playbackRafId: number | null = null;
  private pendingEraseRemoved: Stroke[] = [];
  private pendingEraseAdded: Stroke[] = [];
  /** Fading glowing Laser Pointer trail (never modifies page strokes!) */
  private laserTrail: { x: number; y: number; time: number }[] = [];
  /** Vertical space insertion anchor Y */
  private addSpaceOriginY: number | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: LibreNotesPlugin) {
    super(leaf);
    const activePreset =
      plugin.settings.penPresets.find((p) => p.id === plugin.settings.activePresetId) ??
      plugin.settings.penPresets[0];
    this.activeStyle = { ...activePreset.style };
    this.eraserMode = plugin.settings.defaultEraserMode;
    this.eraserRadius = plugin.settings.eraserRadiusPt;
    this.showPageSidebar = plugin.settings.showPageThumbnailsSidebar;

    this.strokeEngine.getPressureCurve().setGamma(plugin.settings.stylus.pressureGamma);
    this.stylusManager = new StylusInputManager(plugin.settings.stylus);
    this.undoManager = new UndoManager(plugin.settings.maxUndoSteps);
    this.mdConverter = new MarkdownConverter(plugin.recognizer);

    this.gestureEngine = new GestureEngine(this.viewport, this.stylusManager, {
      onViewportChanged: () => this.scheduleRender(),
      onTwoFingerUndo: () => this.performUndo(),
      onThreeFingerRedo: () => this.performRedo(),
      onSingleTap: (clientX, clientY) => this.handleInteractiveTap(clientX, clientY),
      onDoubleTapZoom: (sx, sy) => {
        if (Math.abs(this.viewport.zoom - 1.0) < 0.25) {
          this.viewport.zoomAt(2.0, sx, sy);
        } else {
          this.fitPageToWidth();
        }
        this.scheduleRender();
      },
    });
    this.gestureEngine.touchUndoRedoEnabled = plugin.settings.stylus.touchUndoRedoGestures;
    this.gestureEngine.doubleTapZoomEnabled = plugin.settings.stylus.doubleTapZoom;
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRENOTES_CANVAS;
  }

  getDisplayText(): string {
    return this.notebook ? `LibreNotes: ${this.notebook.handle.metadata.title}` : "LibreNotes";
  }

  getIcon(): string {
    return "pencil";
  }

  async openNotebook(dirPath: string, initialPageNumber?: number): Promise<void> {
    this.notebook = await this.plugin.store.loadNotebook(dirPath);
    if (this.notebook.warnings.length > 0) {
      new Notice(`LibreNotes: ${this.notebook.warnings[0]}`, 5000);
    }

    const targetPageIdx = initialPageNumber
      ? Math.max(0, Math.min(this.notebook.pages.length - 1, initialPageNumber - 1))
      : this.notebook.handle.metadata.lastPageId
        ? Math.max(
            0,
            this.notebook.pages.findIndex((p) => p.id === this.notebook!.handle.metadata.lastPageId),
          )
        : 0;
    this.currentPageIndex = targetPageIdx;

    this.undoManager.clear();
    this.lassoTool.clearSelection();
    this.searchHighlights = [];
    this.pdfCanvasCache.clear();
    this.pdfImporter.clearCache();
    this.navBackStack = [];
    this.navForwardStack = [];
    this.hoveredPdfLinkId = null;
    this.backfilledPdfPaths.clear();

    this.buildWorkspaceDom();
    await this.preloadCurrentPageAssets();
    this.fitPageToWidth();
    this.tileRenderer.markDirty();
    this.scheduleRender();

    // Lazily extract PDF links/macros/outlines if opening an older PDF notebook imported before macro extraction
    void this.backfillMissingPdfMacros();
  }

  private getCurrentPage(): PageData | null {
    if (!this.notebook) return null;
    return this.notebook.pages[this.currentPageIndex] ?? null;
  }

  async onOpen(): Promise<void> {
    this.registerDomEvent(window, "keydown", (ev: KeyboardEvent) => this.handleKeyDown(ev));
    this.registerDomEvent(window, "resize", () => this.resizeCanvas());
    if (!this.notebook) {
      this.contentEl.empty();
      const empty = this.contentEl.createDiv({ cls: "ln-empty-state" });
      empty.createEl("p", { text: "Open a notebook from the LibreNotes Library to start writing." });
      const btn = empty.createEl("button", { cls: "ln-btn ln-btn-primary", text: "Open Library" });
      btn.addEventListener("click", () => void this.plugin.openLibraryView());
    }
  }

  async onClose(): Promise<void> {
    await this.flushAutosave();
    this.audioEngine.destroy();
    this.pdfImporter.clearCache();
    this.pdfCanvasCache.clear();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.playbackRafId !== null) cancelAnimationFrame(this.playbackRafId);
  }

  // ─── Workspace UI Construction ─────────────────────────────────────────────

  private buildWorkspaceDom(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("ln-canvas-root");
    if (this.plugin.settings.leftHandedMode) root.addClass("is-left-handed");

    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    // 1. Top Header Bar (Navigation + Title + Audio + Search + Export)
    const header = root.createDiv({ cls: "ln-topbar" });

    const leftGroup = header.createDiv({ cls: "ln-toolbar-group" });
    const backBtn = leftGroup.createEl("button", { cls: "ln-btn-sm", text: "← Library" });
    backBtn.addEventListener("click", () => {
      void this.flushAutosave().then(() => this.plugin.openLibraryView());
    });

    const pagesToggle = leftGroup.createEl("button", {
      cls: `ln-btn-sm ${this.showPageSidebar ? "is-active" : ""}`,
      text: `📑 ${this.currentPageIndex + 1}/${this.notebook.pages.length}`,
      attr: { title: "Toggle Page Navigator" },
    });
    pagesToggle.addEventListener("click", () => {
      this.showPageSidebar = !this.showPageSidebar;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    leftGroup.createSpan({ cls: "ln-doc-title", text: this.notebook.handle.metadata.title });

    if (this.navBackStack.length > 0 || this.navForwardStack.length > 0) {
      const navBackBtn = leftGroup.createEl("button", {
        cls: "ln-icon-btn",
        text: "⬅",
        attr: { title: "Jump Back (Alt+←)", disabled: this.navBackStack.length === 0 ? "true" : null },
      });
      if (this.navBackStack.length === 0) navBackBtn.disabled = true;
      navBackBtn.addEventListener("click", () => void this.navigateHistoryBack());

      const navFwdBtn = leftGroup.createEl("button", {
        cls: "ln-icon-btn",
        text: "➡",
        attr: { title: "Jump Forward (Alt+→)" },
      });
      if (this.navForwardStack.length === 0) navFwdBtn.disabled = true;
      navFwdBtn.addEventListener("click", () => void this.navigateHistoryForward());
    }

    const bmBtn = leftGroup.createEl("button", {
      cls: `ln-icon-btn ${page.bookmark ? "is-active" : ""}`,
      text: page.bookmark ? "🔖" : "🏷️",
      attr: { title: "Bookmark this page" },
    });
    bmBtn.addEventListener("click", () => {
      this.pdfAnnotator.toggleBookmark(page);
      this.queueAutosave();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const rightGroup = header.createDiv({ cls: "ln-toolbar-group" });

    const undoBtn = rightGroup.createEl("button", {
      cls: "ln-icon-btn",
      text: "↩️",
      attr: { title: "Undo (Ctrl+Z / 2-finger tap)" },
    });
    undoBtn.addEventListener("click", () => this.performUndo());

    const redoBtn = rightGroup.createEl("button", {
      cls: "ln-icon-btn",
      text: "↪️",
      attr: { title: "Redo (Ctrl+Shift+Z / 3-finger tap)" },
    });
    redoBtn.addEventListener("click", () => this.performRedo());

    // Synchronized Audio Record / Play button
    const isRec = this.audioEngine.isRecording();
    const recBtn = rightGroup.createEl("button", {
      cls: `ln-btn-sm ${isRec ? "is-recording" : ""}`,
      text: isRec ? "⏹ Stop Rec" : "🎙️ Record",
      attr: { title: "Notability-style synchronized lecture audio recording" },
    });
    recBtn.addEventListener("click", () => void this.toggleAudioRecording());

    if (this.notebook.handle.metadata.audioRecordings.length > 0) {
      const seekBtn = rightGroup.createEl("button", {
        cls: `ln-btn-sm ${this.activeTool === "audio-seek" ? "is-active" : ""}`,
        text: "🎧 Tap Ink",
        attr: { title: "Tap any handwritten stroke to jump to that audio timestamp" },
      });
      seekBtn.addEventListener("click", () => {
        this.activeTool = this.activeTool === "audio-seek" ? "pen" : "audio-seek";
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    const searchBtn = rightGroup.createEl("button", {
      cls: `ln-icon-btn ${this.showSearchBar ? "is-active" : ""}`,
      text: "🔍",
      attr: { title: "Search handwriting, LaTeX, text & audio (Ctrl+F)" },
    });
    searchBtn.addEventListener("click", () => {
      this.showSearchBar = !this.showSearchBar;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const histBtn = rightGroup.createEl("button", {
      cls: "ln-icon-btn",
      text: "🕰️",
      attr: { title: "Page Version History" },
    });
    histBtn.addEventListener("click", () => {
      new VersionHistoryModal(
        this.app,
        this.plugin,
        this.notebook!.handle.dirPath,
        page,
        (restored) => {
          this.notebook!.pages[this.currentPageIndex] = restored;
          this.tileRenderer.markDirty();
          this.queueAutosave();
          this.scheduleRender();
        },
      ).open();
    });

    const trainBtn = rightGroup.createEl("button", {
      cls: "ln-icon-btn",
      text: "✍️+",
      attr: { title: "Train Offline Handwriting Recognizer" },
    });
    trainBtn.addEventListener("click", () => new HandwritingTrainerModal(this.app, this.plugin).open());

    const exportBtn = rightGroup.createEl("button", {
      cls: "ln-btn-sm",
      text: "📤 Export",
    });
    exportBtn.addEventListener("click", () => {
      new ExportNotebookModal(this.app, this.plugin, this.notebook!, page).open();
    });

    // 2. Noteshelf-Style Pen & Tools Toolbar
    const toolBar = root.createDiv({ cls: "ln-tool-ribbon" });

    // Saved Pen & Highlighter Presets
    const presetRow = toolBar.createDiv({ cls: "ln-preset-slots" });
    for (const preset of this.plugin.settings.penPresets) {
      const isHl = preset.style.brush.startsWith("highlighter");
      const active =
        (this.activeTool === "pen" || this.activeTool === "highlighter") &&
        this.plugin.settings.activePresetId === preset.id;
      const slot = presetRow.createEl("button", {
        cls: `ln-pen-slot ${active ? "is-active" : ""}`,
        attr: { title: `${preset.name} (${preset.style.brush}, ${preset.style.width}pt)` },
      });
      const dot = slot.createSpan({ cls: "ln-pen-dot" });
      const eff = getInkEffectDef(preset.style.effect);
      if (eff) dot.style.background = eff.cssGradient;
      else dot.style.backgroundColor = preset.style.color;
      slot.createSpan({ text: isHl ? "🖍️" : preset.style.brush === "pencil" ? "✏️" : "🖋️" });
      slot.addEventListener("click", () => {
        if (active) {
          this.showPenPopover = !this.showPenPopover;
        } else {
          this.selectPreset(preset);
          this.showPenPopover = false;
        }
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    // Core tools
    const toolGroup = toolBar.createDiv({ cls: "ln-toolbar-group" });
    const addToolBtn = (tool: ActiveTool, icon: string, label: string) => {
      const btn = toolGroup.createEl("button", {
        cls: `ln-tool-btn ${this.activeTool === tool ? "is-active" : ""}`,
        attr: { title: label, "aria-label": label },
      });
      btn.setText(icon);
      btn.addEventListener("click", () => {
        this.activeTool = tool;
        this.showPenPopover = false;
        this.showStickerDrawer = tool === "sticker";
        if (tool !== "lasso") this.lassoTool.clearSelection();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    };

    addToolBtn("eraser", "🧽", "Eraser (E) — Wacom tail & S Pen button supported");
    addToolBtn("lasso", "🪢", "Lasso Select / Transform / Convert (L)");
    addToolBtn("shape", "📐", "Auto-Shape Tool");
    addToolBtn("laser", "🔴", "Laser Pointer (Presentation / Study Mode)");
    addToolBtn("add-space", "↕️", "Add Vertical Space to Page (Drag down to shift ink below)");

    const rulerBtn = toolGroup.createEl("button", {
      cls: `ln-tool-btn ${this.rulerTool.getState().visible ? "is-active" : ""}`,
      text: "📏",
      attr: { title: "Toggle Straight-Edge Ruler (R)" },
    });
    rulerBtn.addEventListener("click", () => {
      this.rulerTool.toggle(page.width * 0.5, page.height * 0.45);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    addToolBtn("text", "T", "Insert Text Box (T)");
    addToolBtn("sticky", "🗒️", "Insert Sticky Note");
    addToolBtn("tape", "🩹", "Insert Study Tape (Tap to Hide/Reveal)");
    addToolBtn("sticker", "⭐", "Insert Vector Sticker");
    addToolBtn("wikilink", "🔗", "Insert Obsidian [[Wikilink]]");
    addToolBtn("pan", "✋", "Pan / Hand Tool");

    // Paper template quick switcher
    const tplSelect = toolBar.createEl("select", {
      cls: "ln-compact-select",
      attr: { title: "Change current page template" },
    });
    for (const t of TEMPLATE_CATALOG) {
      const opt = tplSelect.createEl("option", { value: t.kind, text: t.name });
      if (page.template.kind === t.kind) opt.selected = true;
    }
    tplSelect.addEventListener("change", () => {
      page.template.kind = tplSelect.value as TemplateKind;
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    });

    const tintSelect = toolBar.createEl("select", {
      cls: "ln-compact-select",
      attr: { title: "Paper tint" },
    });
    const tints: [PaperTint, string][] = [
      ["cream", "Cream"],
      ["white", "White"],
      ["vintage", "Vintage"],
      ["dark", "Dark"],
      ["blueprint", "Blueprint"],
    ];
    for (const [val, label] of tints) {
      const opt = tintSelect.createEl("option", { value: val, text: label });
      if (page.template.paperTint === val) opt.selected = true;
    }
    tintSelect.addEventListener("change", () => {
      page.template.paperTint = tintSelect.value as PaperTint;
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    });

    // Palm rejection quick indicator/toggle
    const palmBtn = toolBar.createEl("button", {
      cls: `ln-btn-sm ${this.plugin.settings.stylus.palmRejection ? "is-active" : ""}`,
      text: this.plugin.settings.stylus.palmRejection ? "🖐️ Palm Reject ON" : "🖐️ Touch Draw",
      attr: { title: "Toggle Palm Rejection (S Pen / Wacom pen-only drawing)" },
    });
    palmBtn.addEventListener("click", async () => {
      this.plugin.settings.stylus.palmRejection = !this.plugin.settings.stylus.palmRejection;
      this.stylusManager.updateSettings(this.plugin.settings.stylus);
      await this.plugin.saveSettings();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    // PDF Interactive Links / Macros overlay toggle (shown when notebook contains PDF pages or links)
    const hasAnyPdf =
      Boolean(page.pdfBackground) ||
      this.notebook.pages.some((p) => Boolean(p.pdfBackground) || (p.pdfLinks && p.pdfLinks.length > 0));
    if (hasAnyPdf) {
      const linkCount = page.pdfLinks?.length ?? 0;
      const pdfLinksBtn = toolBar.createEl("button", {
        cls: `ln-btn-sm ${this.showPdfLinkOverlays ? "is-active" : ""}`,
        text: linkCount > 0 ? `🧭 PDF Links (${linkCount})` : "🧭 PDF Links",
        attr: {
          title:
            "Highlight interactive PDF links/tabs/macros. Tap with finger (Palm Reject ON), click in Pan mode, or Ctrl+Click from any tool!",
        },
      });
      pdfLinksBtn.addEventListener("click", () => {
        this.showPdfLinkOverlays = !this.showPdfLinkOverlays;
        this.tileRenderer.markDirty();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    // 3. Contextual Sub-bars (Pen Customizer, Eraser Mode, Lasso Actions, Ruler, Stickers, Audio, Search)
    if (this.showPenPopover) {
      this.renderPenCustomizerBar(root);
    }
    if (this.activeTool === "eraser") {
      this.renderEraserOptionsBar(root);
    }
    if (this.activeTool === "lasso" && this.lassoTool.hasSelection()) {
      this.renderLassoActionBar(root, page);
    }
    if (this.rulerTool.getState().visible) {
      this.renderRulerBar(root);
    }
    if (this.showStickerDrawer) {
      this.renderStickerBar(root);
    }
    if (this.notebook.handle.metadata.audioRecordings.length > 0 || this.audioEngine.isRecording()) {
      this.renderAudioPlaybackBar(root);
    }
    if (this.showSearchBar) {
      this.renderInNotebookSearchBar(root);
    }

    // 4. Main Body (Optional Page Navigator Sidebar + Interactive Canvas Stage)
    const body = root.createDiv({ cls: "ln-workspace-body" });

    if (this.showPageSidebar) {
      this.renderPageNavigatorSidebar(body);
    }

    this.stageEl = body.createDiv({ cls: "ln-canvas-stage" });

    // Noteshelf-style floating vertical Favorite Pens dock on left (or right in left-handed mode)
    const favDock = this.stageEl.createDiv({ cls: "ln-fav-pens-dock" });
    for (const preset of this.plugin.settings.penPresets) {
      const active =
        (this.activeTool === "pen" || this.activeTool === "highlighter") &&
        this.plugin.settings.activePresetId === preset.id;
      const favBtn = favDock.createEl("button", {
        cls: `ln-fav-nib-btn ${active ? "is-active" : ""}`,
        attr: {
          type: "button",
          title: `${preset.name} (${preset.style.brush})`,
          "aria-label": preset.name,
        },
      });
      const tip = favBtn.createSpan({ cls: "ln-fav-nib-tip" });
      const eff = getInkEffectDef(preset.style.effect);
      if (eff) tip.style.background = eff.cssGradient;
      else tip.style.backgroundColor = preset.style.color;
      favBtn.addEventListener("click", () => {
        if (active) {
          this.showPenPopover = !this.showPenPopover;
        } else {
          this.selectPreset(preset);
          this.showPenPopover = false;
        }
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }
    const addFavBtn = favDock.createEl("button", {
      cls: "ln-fav-nib-btn ln-fav-add-btn",
      text: "+",
      attr: { type: "button", title: "Save current pen style as a new Favorite Preset" },
    });
    addFavBtn.addEventListener("click", async () => {
      const newPreset: PenPreset = {
        id: generateId("preset"),
        name: `Favorite ${this.plugin.settings.penPresets.length + 1}`,
        isFavorite: true,
        style: { ...this.activeStyle },
      };
      this.plugin.settings.penPresets.push(newPreset);
      this.plugin.settings.activePresetId = newPreset.id;
      await this.plugin.saveSettings();
      new Notice(`Saved "${newPreset.name}" to Favorite Pens dock.`);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    this.canvasEl = this.stageEl.createEl("canvas", { cls: "ln-canvas" });
    this.canvasEl.style.touchAction = "none"; // Crucial for S Pen / Wacom / multi-touch!
    this.bindCanvasEvents(this.canvasEl);

    // 5. Floating Bottom Page & Zoom Pill
    const bottomBar = this.stageEl.createDiv({ cls: "ln-bottom-pill" });
    const prevBtn = bottomBar.createEl("button", { cls: "ln-btn-sm", text: "◀" });
    prevBtn.addEventListener("click", () => void this.goToPage(this.currentPageIndex - 1));

    bottomBar.createSpan({
      cls: "ln-page-counter",
      text: `Page ${this.currentPageIndex + 1} / ${this.notebook.pages.length}`,
    });

    const nextBtn = bottomBar.createEl("button", { cls: "ln-btn-sm", text: "▶" });
    nextBtn.addEventListener("click", () => void this.goToPage(this.currentPageIndex + 1));

    const addPageBtn = bottomBar.createEl("button", {
      cls: "ln-btn-sm",
      text: "+ Page",
      attr: { title: "Add new page after current" },
    });
    addPageBtn.addEventListener("click", async () => {
      await this.plugin.store.addPage(this.notebook!.handle, this.notebook!.pages, {
        insertIndex: this.currentPageIndex + 1,
      });
      await this.goToPage(this.currentPageIndex + 1);
    });

    const zoomOutBtn = bottomBar.createEl("button", { cls: "ln-btn-sm", text: "−" });
    zoomOutBtn.addEventListener("click", () => {
      if (!this.stageEl) return;
      this.viewport.zoomByFactor(0.85, this.stageEl.clientWidth * 0.5, this.stageEl.clientHeight * 0.5);
      this.scheduleRender();
    });

    const fitBtn = bottomBar.createEl("button", { cls: "ln-btn-sm", text: "Fit" });
    fitBtn.addEventListener("click", () => {
      this.fitPageToWidth();
      this.scheduleRender();
    });

    const zoomInBtn = bottomBar.createEl("button", { cls: "ln-btn-sm", text: "+" });
    zoomInBtn.addEventListener("click", () => {
      if (!this.stageEl) return;
      this.viewport.zoomByFactor(1.18, this.stageEl.clientWidth * 0.5, this.stageEl.clientHeight * 0.5);
      this.scheduleRender();
    });

    this.resizeCanvas();
  }

  private renderPenCustomizerBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    bar.createSpan({ cls: "ln-subbar-label", text: "Brush:" });

    const brushes: StrokeStyle["brush"][] = [
      "fountain",
      "ballpoint",
      "felt",
      "brush",
      "pencil",
      "highlighter-chisel",
      "highlighter-round",
      "highlighter-straight",
    ];
    const bSel = bar.createEl("select", { cls: "ln-compact-select" });
    for (const b of brushes) {
      const opt = bSel.createEl("option", { value: b, text: b });
      if (this.activeStyle.brush === b) opt.selected = true;
    }
    bSel.addEventListener("change", () => {
      this.activeStyle.brush = bSel.value as StrokeStyle["brush"];
      this.syncActivePreset();
    });

    bar.createSpan({ cls: "ln-subbar-label", text: `Size ${this.activeStyle.width.toFixed(1)}pt` });
    const sizeSlider = bar.createEl("input", {
      attr: { type: "range", min: "0.8", max: "32", step: "0.4", value: String(this.activeStyle.width) },
    });
    sizeSlider.addEventListener("input", () => {
      this.activeStyle.width = parseFloat(sizeSlider.value);
      this.syncActivePreset();
    });

    // Favorite color swatches + arbitrary color picker
    const colors = bar.createDiv({ cls: "ln-color-row" });
    for (const hex of this.plugin.settings.favoriteColors) {
      const sw = colors.createEl("button", {
        cls: `ln-color-dot ${!this.activeStyle.effect && this.activeStyle.color.toLowerCase() === hex.toLowerCase() ? "is-selected" : ""}`,
        attr: { type: "button", title: hex },
      });
      sw.style.backgroundColor = hex;
      sw.addEventListener("click", () => {
        this.activeStyle.color = hex;
        this.activeStyle.effect = undefined;
        this.syncActivePreset();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }
    const picker = colors.createEl("input", {
      attr: { type: "color", value: this.activeStyle.color, title: "Arbitrary color" },
    });
    picker.addEventListener("input", () => {
      this.activeStyle.color = picker.value;
      this.activeStyle.effect = undefined;
      this.syncActivePreset();
    });

    // OneNote-style Special Effect Inks (Rainbow, Galaxy, Lava, Ocean, Gold, Silver, Bronze)
    bar.createSpan({ cls: "ln-subbar-label", text: "Effects:" });
    const effectsRow = bar.createDiv({ cls: "ln-color-row" });
    for (const ef of INK_EFFECTS) {
      const btn = effectsRow.createEl("button", {
        cls: `ln-color-dot ln-effect-dot ${this.activeStyle.effect === ef.id ? "is-selected" : ""}`,
        attr: { type: "button", title: `${ef.label} Ink`, "aria-label": `${ef.label} Ink` },
      });
      btn.style.background = ef.cssGradient;
      btn.addEventListener("click", () => {
        this.activeStyle.effect = ef.id;
        this.activeStyle.color = ef.stops[1] ?? ef.stops[0];
        this.syncActivePreset();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }
  }

  private renderEraserOptionsBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    bar.createSpan({ cls: "ln-subbar-label", text: "Eraser Mode:" });
    const modes: [EraserMode, string][] = [
      ["precision", "Precision Vector"],
      ["stroke", "Whole Stroke"],
      ["highlighter-only", "Highlighter Only"],
    ];
    for (const [m, label] of modes) {
      const btn = bar.createEl("button", {
        cls: `ln-btn-sm ${this.eraserMode === m ? "is-active" : ""}`,
        text: label,
      });
      btn.addEventListener("click", () => {
        this.eraserMode = m;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }
    bar.createSpan({ cls: "ln-subbar-label", text: `Radius ${this.eraserRadius}pt` });
    const slider = bar.createEl("input", {
      attr: { type: "range", min: "4", max: "48", step: "2", value: String(this.eraserRadius) },
    });
    slider.addEventListener("input", () => {
      this.eraserRadius = parseInt(slider.value, 10);
    });
  }

  private renderLassoActionBar(root: HTMLElement, page: PageData): void {
    const bar = root.createDiv({ cls: "ln-subbar ln-lasso-bar" });
    bar.createSpan({ cls: "ln-subbar-label", text: "Selection:" });

    const act = (label: string, fn: () => void) => {
      const btn = bar.createEl("button", { cls: "ln-btn-sm", text: label });
      btn.addEventListener("click", () => {
        fn();
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      });
    };

    const sel = this.lassoTool.getSelectionState(page);
    const pivotX = sel.bbox ? (sel.bbox.minX + sel.bbox.maxX) * 0.5 : 0;
    const pivotY = sel.bbox ? (sel.bbox.minY + sel.bbox.maxY) * 0.5 : 0;

    act("↻ +15°", () =>
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: (15 * Math.PI) / 180,
        pivotX,
        pivotY,
      }),
    );
    act("🔍+", () =>
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: 1.15,
        scaleY: 1.15,
        rotation: 0,
        pivotX,
        pivotY,
      }),
    );
    act("🔍−", () =>
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: 0.87,
        scaleY: 0.87,
        rotation: 0,
        pivotX,
        pivotY,
      }),
    );
    act("Duplicate", () => this.lassoTool.duplicateSelection(page));
    act("Group", () => this.lassoTool.groupSelection(page));

    const recolor = bar.createEl("input", {
      attr: { type: "color", value: this.activeStyle.color, title: "Recolor selection" },
    });
    recolor.addEventListener("input", () => {
      this.lassoTool.recolorSelection(page, recolor.value);
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    });

    // Killer Obsidian conversion actions: Handwriting -> Markdown / LaTeX / [[Wikilink]] / #Tag / Heading!
    const convertTargets: [ConversionTarget, string][] = [
      ["markdown", "→ Markdown"],
      ["latex", "→ LaTeX"],
      ["wikilink", "→ [[Link]]"],
      ["heading", "→ Heading"],
      ["tag", "→ #Tag"],
    ];
    for (const [target, label] of convertTargets) {
      act(label, () => this.convertLassoSelection(page, target));
    }

    act("🗑️ Delete", () => {
      const removed = this.lassoTool.deleteSelection(page);
      this.undoManager.pushExecuted({
        label: "Delete selection",
        timestamp: Date.now(),
        execute: () => {
          const rIds = new Set(removed.removedStrokes.map((s) => s.id));
          const eIds = new Set(removed.removedElements.map((e) => e.id));
          page.strokes = page.strokes.filter((s) => !rIds.has(s.id));
          page.elements = page.elements.filter((e) => !eIds.has(e.id));
        },
        undo: () => {
          page.strokes.push(...removed.removedStrokes);
          page.elements.push(...removed.removedElements);
        },
      });
      this.buildWorkspaceDom();
      this.resizeCanvas();
    });
  }

  private renderRulerBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    bar.createSpan({ cls: "ln-subbar-label", text: `Ruler (${this.rulerTool.getAngleDegrees()}°):` });
    const rotate = (delta: number) => {
      this.rulerTool.setAngleDegrees(this.rulerTool.getAngleDegrees() + delta, true);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    };
    bar.createEl("button", { cls: "ln-btn-sm", text: "↺ -15°" }).addEventListener("click", () => rotate(-15));
    bar.createEl("button", { cls: "ln-btn-sm", text: "0°" }).addEventListener("click", () => {
      this.rulerTool.setAngleDegrees(0, true);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });
    bar.createEl("button", { cls: "ln-btn-sm", text: "90°" }).addEventListener("click", () => {
      this.rulerTool.setAngleDegrees(90, true);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });
    bar.createEl("button", { cls: "ln-btn-sm", text: "↻ +15°" }).addEventListener("click", () => rotate(15));
  }

  private renderStickerBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    bar.createSpan({ cls: "ln-subbar-label", text: "Stickers (tap page to place):" });
    for (const st of BUILTIN_STICKERS) {
      const btn = bar.createEl("button", {
        cls: `ln-btn-sm ${this.activeStickerId === st.id ? "is-active" : ""}`,
        text: st.name,
      });
      btn.addEventListener("click", () => {
        this.activeStickerId = st.id;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }
  }

  private renderAudioPlaybackBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar ln-audio-bar" });
    if (this.audioEngine.isRecording()) {
      bar.createSpan({
        cls: "ln-rec-indicator",
        text: "● Recording synchronized lecture audio — strokes written now are timestamp-linked!",
      });
      return;
    }

    const recordings = this.notebook!.handle.metadata.audioRecordings;
    const sel = bar.createEl("select", { cls: "ln-compact-select" });
    for (const r of recordings) {
      sel.createEl("option", { value: r.id, text: `${r.title} (${Math.round(r.durationMs / 1000)}s)` });
    }

    const playBtn = bar.createEl("button", { cls: "ln-btn-sm", text: "▶ Play" });
    playBtn.addEventListener("click", async () => {
      const rec = recordings.find((r) => r.id === sel.value) ?? recordings[0];
      if (!rec) return;
      const state = this.audioEngine.getPlaybackState();
      if (state?.isPlaying && state.audioId === rec.id) {
        this.audioEngine.pause();
        playBtn.setText("▶ Play");
      } else {
        await this.ensureAudioLoaded(rec.id);
        this.audioEngine.play();
        playBtn.setText("⏸ Pause");
        this.startPlaybackRenderLoop();
      }
    });

    const speedSel = bar.createEl("select", { cls: "ln-compact-select" });
    for (const spd of [0.75, 1, 1.25, 1.5, 2]) {
      const opt = speedSel.createEl("option", { value: String(spd), text: `${spd}x` });
      if (spd === 1) opt.selected = true;
    }
    speedSel.addEventListener("change", () => {
      this.audioEngine.setPlaybackRate(parseFloat(speedSel.value));
    });

    if (this.plugin.settings.speechToText.enabled) {
      const sttBtn = bar.createEl("button", { cls: "ln-btn-sm", text: "📝 Transcribe (Local Whisper)" });
      sttBtn.addEventListener("click", async () => {
        const rec = recordings.find((r) => r.id === sel.value) ?? recordings[0];
        if (!rec) return;
        try {
          const bytes = await this.plugin.fsAdapter.readBinary(
            joinVaultPath(this.notebook!.handle.dirPath, rec.filePath),
          );
          const segs = await this.speechTranscriber.transcribeAudio(
            bytes,
            rec.mimeType,
            this.plugin.settings.speechToText,
          );
          rec.transcript = segs;
          await this.plugin.store.saveMetadata(this.notebook!.handle.dirPath, this.notebook!.handle.metadata);
          await this.plugin.store.syncMarkdownBridge(
            this.notebook!.handle,
            this.notebook!.pages,
            this.notebook!.index,
          );
          new Notice(`Transcribed ${segs.length} audio segment(s) locally.`);
        } catch (err) {
          new Notice(`Transcription failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
  }

  private renderInNotebookSearchBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    const input = bar.createEl("input", {
      cls: "ln-search-input",
      attr: { type: "search", placeholder: "Search this notebook (handwriting, LaTeX, text, audio)…" },
    });
    const resultsInfo = bar.createSpan({ cls: "ln-subbar-label" });

    input.addEventListener("input", () => {
      const hits = this.plugin.searchEngine.search(input.value, {
        notebookId: this.notebook!.handle.metadata.id,
      });
      resultsInfo.setText(`${hits.length} match(es)`);
      const page = this.getCurrentPage();
      if (hits.length > 0 && hits[0].pageNumber && hits[0].pageNumber - 1 !== this.currentPageIndex) {
        void this.goToPage(hits[0].pageNumber - 1);
      }
      this.searchHighlights = hits
        .filter((h) => h.pageId === page?.id && h.bbox)
        .map((h) => h.bbox!);
      this.tileRenderer.markDirty();
      this.scheduleRender();
    });
    input.focus();
  }

  private renderPageNavigatorSidebar(body: HTMLElement): void {
    const nb = this.notebook!;
    const currentPage = this.getCurrentPage();
    const side = body.createDiv({ cls: "ln-page-sidebar" });
    const head = side.createDiv({ cls: "ln-page-sidebar-head" });
    head.createSpan({ text: `Pages (${nb.pages.length})` });
    const addBtn = head.createEl("button", { cls: "ln-btn-sm", text: "+" });
    addBtn.addEventListener("click", async () => {
      await this.plugin.store.addPage(nb.handle, nb.pages);
      await this.goToPage(nb.pages.length - 1);
    });

    // Quick page-number jump bar (essential for 500-800+ page PDFs!)
    const jumpRow = side.createDiv({ cls: "ln-page-jump-row" });
    const jumpInput = jumpRow.createEl("input", {
      cls: "ln-page-jump-input",
      attr: {
        type: "number",
        min: "1",
        max: String(nb.pages.length),
        value: String(this.currentPageIndex + 1),
        placeholder: `1–${nb.pages.length}`,
        "aria-label": "Jump to page number",
      },
    });
    const jumpBtn = jumpRow.createEl("button", { cls: "ln-btn-sm", text: "Go" });
    const doJump = () => {
      const n = parseInt(jumpInput.value, 10);
      if (Number.isFinite(n) && n >= 1 && n <= nb.pages.length) {
        void this.goToPage(n - 1, { recordHistory: true });
      }
    };
    jumpBtn.addEventListener("click", doJump);
    jumpInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        doJump();
      }
    });

    // Sidebar tabs: Pages | Outline & Links (when PDF outline, PDF links, or bookmarks exist)
    const hasOutlineOrLinks =
      Boolean(nb.handle.metadata.pdfOutline?.length) ||
      Boolean(currentPage?.pdfLinks?.length) ||
      nb.pages.some((p) => Boolean(p.bookmark) || Boolean(p.pdfLinks?.length));

    if (hasOutlineOrLinks) {
      const tabRow = side.createDiv({ cls: "ln-sidebar-tabs" });
      const pagesTab = tabRow.createEl("button", {
        cls: `ln-btn-sm ${this.sidebarTab === "pages" ? "is-active" : ""}`,
        text: "Pages",
      });
      pagesTab.addEventListener("click", () => {
        this.sidebarTab = "pages";
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });

      const outlineTab = tabRow.createEl("button", {
        cls: `ln-btn-sm ${this.sidebarTab === "outline" ? "is-active" : ""}`,
        text: "Outline & Links",
      });
      outlineTab.addEventListener("click", () => {
        this.sidebarTab = "outline";
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    if (this.sidebarTab === "outline" && hasOutlineOrLinks) {
      this.renderOutlineAndLinksSidebar(side, nb, currentPage);
      return;
    }

    const list = side.createDiv({ cls: "ln-page-thumb-list" });
    // Windowed rendering for huge notebooks (e.g. 791-page coursepacks) to stay 60fps
    const windowRadius = 40;
    const isLarge = nb.pages.length > 120;
    const startIdx = isLarge ? Math.max(0, this.currentPageIndex - windowRadius) : 0;
    const endIdx = isLarge
      ? Math.min(nb.pages.length, this.currentPageIndex + windowRadius + 1)
      : nb.pages.length;

    if (startIdx > 0) {
      const jumpStart = list.createEl("button", {
        cls: "ln-btn-sm ln-page-window-btn",
        text: `↑ Page 1 (showing ${startIdx + 1}–${endIdx})`,
      });
      jumpStart.addEventListener("click", () => void this.goToPage(0, { recordHistory: true }));
    }

    for (let idx = startIdx; idx < endIdx; idx++) {
      const p = nb.pages[idx];
      const card = list.createDiv({
        cls: `ln-page-thumb ${idx === this.currentPageIndex ? "is-active" : ""}`,
      });
      const linkBadge = p.pdfLinks && p.pdfLinks.length > 0 ? ` 🧭${p.pdfLinks.length}` : "";
      card.createDiv({
        cls: "ln-page-thumb-title",
        text: `Page ${p.pageNumber}${p.bookmark ? " 🔖" : ""}${linkBadge}`,
      });
      card.createDiv({
        cls: "ln-page-thumb-meta",
        text: `${p.strokes.length} strokes · ${p.template.kind}`,
      });
      card.addEventListener("click", () => void this.goToPage(idx));

      const ops = card.createDiv({ cls: "ln-page-thumb-ops" });
      const dup = ops.createEl("button", { cls: "ln-icon-btn", text: "⧉", attr: { title: "Duplicate page" } });
      dup.addEventListener("click", async (e) => {
        e.stopPropagation();
        await this.plugin.store.duplicatePage(nb.handle, nb.pages, p.id);
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
      const rot = ops.createEl("button", { cls: "ln-icon-btn", text: "↻", attr: { title: "Rotate page 90°" } });
      rot.addEventListener("click", async (e) => {
        e.stopPropagation();
        await this.plugin.store.rotatePage(nb.handle, nb.pages, p.id, 90);
        this.tileRenderer.markDirty();
        this.scheduleRender();
      });
      if (nb.pages.length > 1) {
        const del = ops.createEl("button", { cls: "ln-icon-btn", text: "🗑️", attr: { title: "Move page to Trash" } });
        del.addEventListener("click", async (e) => {
          e.stopPropagation();
          await this.plugin.store.trashPage(nb.handle, nb.pages, p.id);
          this.currentPageIndex = Math.min(this.currentPageIndex, nb.pages.length - 1);
          this.buildWorkspaceDom();
          this.resizeCanvas();
          this.scheduleRender();
        });
      }
    }

    if (endIdx < nb.pages.length) {
      const jumpEnd = list.createEl("button", {
        cls: "ln-btn-sm ln-page-window-btn",
        text: `↓ Page ${nb.pages.length}`,
      });
      jumpEnd.addEventListener("click", () =>
        void this.goToPage(nb.pages.length - 1, { recordHistory: true }),
      );
    }
  }

  private renderOutlineAndLinksSidebar(
    side: HTMLElement,
    nb: LoadedNotebook,
    currentPage: PageData | null,
  ): void {
    const list = side.createDiv({ cls: "ln-page-thumb-list" });

    // 1. Hierarchical PDF Outlines (/Outlines TOC)
    const outline = nb.handle.metadata.pdfOutline;
    if (outline && outline.length > 0) {
      list.createDiv({ cls: "ln-sidebar-section-label", text: "PDF Table of Contents" });
      const renderNodes = (nodes: readonly PdfOutlineNode[], depth: number) => {
        for (const node of nodes) {
          const row = list.createEl("button", {
            cls: "ln-outline-item",
            attr: { type: "button" },
          });
          row.style.paddingLeft = `${8 + depth * 12}px`;
          row.createSpan({ cls: "ln-outline-title", text: node.title });
          if (node.pdfPageNumber) {
            row.createSpan({ cls: "ln-outline-page", text: `p.${node.pdfPageNumber}` });
          }
          row.addEventListener("click", () => {
            if (node.action) {
              void this.executePdfLinkAction(node.action);
            } else if (node.pdfPageNumber) {
              void this.executePdfLinkAction({ kind: "goto", pdfPageNumber: node.pdfPageNumber });
            }
          });
          if (node.children.length > 0) {
            renderNodes(node.children, depth + 1);
          }
        }
      };
      renderNodes(outline, 0);
    }

    // 2. Interactive PDF Links / Tabs on the current page (e.g. planner divider tabs & TOC links)
    if (currentPage?.pdfLinks && currentPage.pdfLinks.length > 0) {
      list.createDiv({
        cls: "ln-sidebar-section-label",
        text: `Links on Page ${currentPage.pageNumber} (${currentPage.pdfLinks.length})`,
      });
      for (const link of currentPage.pdfLinks) {
        const row = list.createEl("button", {
          cls: "ln-outline-item",
          attr: { type: "button", title: link.label || "PDF Link" },
        });
        const icon = link.action.kind === "uri" ? "↗" : "↪";
        row.createSpan({
          cls: "ln-outline-title",
          text: `${icon} ${link.label || "PDF Link"}`,
        });
        if (link.action.kind === "goto") {
          row.createSpan({ cls: "ln-outline-page", text: `p.${link.action.pdfPageNumber}` });
        }
        row.addEventListener("click", () => void this.executePdfLinkAction(link.action));
      }
    }

    // 3. Bookmarked pages
    const bookmarked = nb.pages
      .map((p, idx) => ({ page: p, idx }))
      .filter((item) => Boolean(item.page.bookmark));
    if (bookmarked.length > 0) {
      list.createDiv({ cls: "ln-sidebar-section-label", text: `Bookmarks (${bookmarked.length})` });
      for (const { page: p, idx } of bookmarked) {
        const row = list.createEl("button", { cls: "ln-outline-item", attr: { type: "button" } });
        row.createSpan({ cls: "ln-outline-title", text: `🔖 ${p.bookmark!.title}` });
        row.createSpan({ cls: "ln-outline-page", text: `p.${p.pageNumber}` });
        row.addEventListener("click", () => void this.goToPage(idx, { recordHistory: true }));
      }
    }
  }

  // ─── Pointer, S Pen, Wacom & Multi-Touch Handling ──────────────────────────

  private bindCanvasEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("pointerdown", (ev) => this.onPointerDown(ev));
    canvas.addEventListener("pointermove", (ev) => this.onPointerMove(ev));
    canvas.addEventListener("pointerup", (ev) => this.onPointerUp(ev));
    canvas.addEventListener("pointercancel", (ev) => this.onPointerUp(ev));
    canvas.addEventListener("pointerleave", (ev) => {
      const sample = this.stylusManager.extractSamples(ev)[0];
      this.stylusManager.onPointerLeave(sample);
      this.hoverWorldPos = null;
      this.scheduleRender();
    });
    canvas.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        if (ev.ctrlKey || ev.metaKey) {
          const factor = ev.deltaY < 0 ? 1.1 : 0.9;
          this.viewport.zoomByFactor(factor, sx, sy);
        } else {
          this.viewport.panBy(-ev.deltaX, -ev.deltaY);
        }
        this.scheduleRender();
      },
      { passive: false },
    );
    // Suppress right-click menu on canvas so Wacom/S Pen barrel button works cleanly without popup clutter
    canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());
  }

  private clientToWorld(clientX: number, clientY: number): Point2D {
    if (!this.canvasEl) return { x: 0, y: 0 };
    const rect = this.canvasEl.getBoundingClientRect();
    return this.viewport.screenToWorld(clientX - rect.left, clientY - rect.top);
  }

  private onPointerDown(ev: PointerEvent): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl) return;

    const sample = this.stylusManager.extractSamples(ev)[0];
    this.pointerDownClientPos = { x: sample.clientX, y: sample.clientY };
    this.pointerMovedDistance = 0;

    // Ctrl+Click / Cmd+Click triggers PDF links/tabs/macros immediately from ANY tool!
    if ((ev.ctrlKey || ev.metaKey) && sample.button === 0) {
      const worldClick = this.clientToWorld(sample.clientX, sample.clientY);
      const hitPdf = hitTestPdfLinks(page.pdfLinks, worldClick, 3);
      if (hitPdf) {
        ev.preventDefault();
        void this.executePdfLinkAction(hitPdf.action);
        return;
      }
    }

    const decision = this.stylusManager.evaluatePointerDown(sample);

    if (decision.kind === "rejected-palm") {
      return; // Clean palm rejection!
    }
    if (decision.kind === "trigger-undo") {
      this.performUndo();
      return;
    }
    if (decision.kind === "trigger-palette") {
      this.showPenPopover = !this.showPenPopover;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      return;
    }

    if (decision.kind === "gesture-only") {
      if (sample.pointerType === "touch") {
        this.gestureEngine.onTouchDown(sample);
      } else if (sample.pointerType === "mouse") {
        this.panningWithMouse = true;
        this.activePointerId = sample.pointerId;
        this.lastWorldPoint = { x: sample.clientX, y: sample.clientY };
        this.canvasEl.setPointerCapture(sample.pointerId);
      }
      return;
    }

    // Track multi-touch pinch even if touch drawing is enabled
    if (sample.pointerType === "touch" && this.gestureEngine.activeTouchCount() >= 1) {
      this.strokeEngine.cancelStroke();
      this.gestureEngine.onTouchDown(sample);
      return;
    }

    const world = this.clientToWorld(sample.clientX, sample.clientY);
    this.activePointerId = sample.pointerId;
    this.canvasEl.setPointerCapture(sample.pointerId);
    this.lastWorldPoint = world;

    // Hardware S Pen / Wacom overrides (tail eraser or barrel button)
    this.tempOverrideTool =
      decision.kind === "erase-override"
        ? "eraser"
        : decision.kind === "lasso-override"
          ? "lasso"
          : null;

    const effectiveTool: ActiveTool = this.tempOverrideTool ?? this.activeTool;

    // Check ruler drag first
    if (this.rulerTool.hitTestBody(world)) {
      this.draggingRuler = true;
      return;
    }

    // Check interactive canvas elements (Study Tape reveal/hide, Obsidian [[Wikilink]], PDF Links!)
    if (effectiveTool === "pan") {
      // Defer click-trigger to pointerUp if not dragged, so dragging over a tab/link still pans smoothly!
      this.panningWithMouse = true;
      this.lastWorldPoint = { x: sample.clientX, y: sample.clientY };
      return;
    }

    if (effectiveTool === "audio-seek") {
      const match = this.audioEngine.findSeekTargetForPoint(page, world);
      if (match) {
        void this.ensureAudioLoaded(match.audioId).then(() => {
          this.audioEngine.seekToMs(match.timeMs);
          this.audioEngine.play();
          this.startPlaybackRenderLoop();
          new Notice(`Jumped to ${(match.timeMs / 1000).toFixed(1)}s in recording.`);
        });
      } else {
        new Notice("No audio-linked stroke at that spot.");
      }
      return;
    }

    if (effectiveTool === "laser") {
      this.laserTrail.push({ x: world.x, y: world.y, time: Date.now() });
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "add-space") {
      this.addSpaceOriginY = world.y;
      return;
    }

    if (effectiveTool === "eraser") {
      this.pendingEraseRemoved = [];
      this.pendingEraseAdded = [];
      this.applyEraserSegment(page, world, world);
      return;
    }

    if (effectiveTool === "lasso") {
      if (this.lassoTool.hitTestSelection(page, world)) {
        this.draggingSelection = true;
      } else {
        this.lassoTool.clearSelection();
        this.lassoTool.beginLasso(world);
      }
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "text") {
      this.placeTextBox(page, world);
      return;
    }
    if (effectiveTool === "sticky") {
      this.placeStickyNote(page, world);
      return;
    }
    if (effectiveTool === "tape") {
      this.placeStudyTape(page, world);
      return;
    }
    if (effectiveTool === "sticker") {
      this.placeSticker(page, world);
      return;
    }
    if (effectiveTool === "wikilink") {
      new InsertWikilinkModal(this.app, this.plugin, (target, alias) => {
        page.elements.push({
          id: generateId("lnk"),
          type: "wikilink",
          target,
          alias,
          color: "#7c3aed",
          x: world.x,
          y: world.y,
          width: Math.max(110, (alias || target).length * 8.5 + 32),
          height: 30,
          rotation: 0,
          zIndex: page.elements.length,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      }).open();
      return;
    }

    // Pen / Highlighter / Shape drawing
    const constrained = this.rulerTool.beginStrokeNearRuler(world);
    this.strokeEngine.beginStroke(
      constrained.x,
      constrained.y,
      sample.pressure,
      sample.tiltX,
      sample.tiltY,
      this.activeStyle,
      decision.inputKind,
      {
        twist: sample.twist,
        audio: this.audioEngine.getLiveStrokeBinding(),
      },
    );
    this.scheduleRender();
  }

  private onPointerMove(ev: PointerEvent): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl) return;

    const samples = this.stylusManager.extractSamples(ev);
    const latest = samples[samples.length - 1];

    // Hover tracking: S Pen / Wacom hover ring + PDF link/tab hotspot cursor & preview badge
    if (this.activePointerId === null && latest.buttons === 0) {
      const hoverWorld = this.clientToWorld(latest.clientX, latest.clientY);
      if (latest.pointerType === "pen") {
        this.stylusManager.onPointerHover(latest);
        this.hoverWorldPos = hoverWorld;
      }
      const inspectLinks =
        this.activeTool === "pan" ||
        this.showPdfLinkOverlays ||
        ev.ctrlKey ||
        ev.metaKey;
      const hitPdf = inspectLinks ? hitTestPdfLinks(page.pdfLinks, hoverWorld, 2) : null;
      const nextHoverId = hitPdf ? hitPdf.id : null;
      if (this.canvasEl) {
        this.canvasEl.style.cursor = hitPdf ? "pointer" : "";
      }
      if (nextHoverId !== this.hoveredPdfLinkId || latest.pointerType === "pen") {
        if (nextHoverId !== this.hoveredPdfLinkId) {
          this.hoveredPdfLinkId = nextHoverId;
          this.tileRenderer.markDirty();
        }
        this.scheduleRender();
      }
      return;
    }

    // Multi-touch gesture path
    if (latest.pointerType === "touch" && this.activePointerId !== latest.pointerId) {
      this.gestureEngine.onTouchMove(latest, this.plugin.settings.stylus.palmRejection);
      return;
    }

    if (this.activePointerId !== latest.pointerId) return;

    if (this.panningWithMouse && this.lastWorldPoint) {
      const dx = latest.clientX - this.lastWorldPoint.x;
      const dy = latest.clientY - this.lastWorldPoint.y;
      this.pointerMovedDistance += Math.hypot(dx, dy);
      this.viewport.panBy(dx, dy);
      this.lastWorldPoint = { x: latest.clientX, y: latest.clientY };
      this.scheduleRender();
      return;
    }

    const world = this.clientToWorld(latest.clientX, latest.clientY);

    if (this.draggingRuler && this.lastWorldPoint) {
      this.rulerTool.moveBy(world.x - this.lastWorldPoint.x, world.y - this.lastWorldPoint.y);
      this.lastWorldPoint = world;
      this.scheduleRender();
      return;
    }

    const effectiveTool: ActiveTool = this.tempOverrideTool ?? this.activeTool;

    if (effectiveTool === "laser") {
      this.laserTrail.push({ x: world.x, y: world.y, time: Date.now() });
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "add-space" && this.addSpaceOriginY !== null && this.lastWorldPoint) {
      const dy = world.y - this.lastWorldPoint.y;
      if (Math.abs(dy) > 0.5) {
        const thresholdY = this.addSpaceOriginY;
        for (const s of page.strokes) {
          if (s.bbox.minY >= thresholdY) {
            for (const pt of s.points) pt.y += dy;
            s.bbox.minY += dy;
            s.bbox.maxY += dy;
          }
        }
        for (const el of page.elements) {
          if (el.y >= thresholdY) el.y += dy;
        }
        this.addSpaceOriginY += dy;
        this.lastWorldPoint = world;
        this.tileRenderer.markDirty();
        this.scheduleRender();
      }
      return;
    }

    if (effectiveTool === "eraser" && this.lastWorldPoint) {
      this.applyEraserSegment(page, this.lastWorldPoint, world);
      this.lastWorldPoint = world;
      return;
    }

    if (effectiveTool === "lasso") {
      if (this.draggingSelection && this.lastWorldPoint) {
        const dx = world.x - this.lastWorldPoint.x;
        const dy = world.y - this.lastWorldPoint.y;
        this.lassoTool.applyTransform(page, {
          dx,
          dy,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          pivotX: 0,
          pivotY: 0,
        });
        this.lastWorldPoint = world;
        this.tileRenderer.markDirty();
      } else {
        this.lassoTool.updateLasso(world);
      }
      this.scheduleRender();
      return;
    }

    // Feed all coalesced high-Hz S Pen / Wacom samples into StrokeEngine
    if (this.strokeEngine.getActiveStroke()) {
      for (const s of samples) {
        const pt = this.rulerTool.constrainStrokePoint(this.clientToWorld(s.clientX, s.clientY));
        this.strokeEngine.appendPoint(pt.x, pt.y, s.pressure, s.tiltX, s.tiltY, {
          twist: s.twist,
          audio: this.audioEngine.getLiveStrokeBinding(),
        });
      }
      this.resetHoldToSnapTimer(page);
      this.scheduleRender();
    }
  }

  private onPointerUp(ev: PointerEvent): void {
    const page = this.getCurrentPage();
    const sample = this.stylusManager.extractSamples(ev)[0];
    this.stylusManager.onPointerUp(sample);

    if (sample.pointerType === "touch" && this.activePointerId !== sample.pointerId) {
      this.gestureEngine.onTouchUp(sample);
      return;
    }

    if (this.activePointerId !== sample.pointerId) return;
    this.activePointerId = null;
    this.clearHoldToSnapTimer();

    if (this.panningWithMouse) {
      const wasClick = this.pointerMovedDistance < 8 && this.pointerDownClientPos !== null;
      const clickPos = this.pointerDownClientPos;
      this.panningWithMouse = false;
      this.lastWorldPoint = null;
      this.pointerDownClientPos = null;
      if (wasClick && clickPos) {
        this.handleInteractiveTap(clickPos.x, clickPos.y);
      }
      return;
    }

    if (this.draggingRuler) {
      this.draggingRuler = false;
      return;
    }

    const effectiveTool: ActiveTool = this.tempOverrideTool ?? this.activeTool;
    this.tempOverrideTool = null;

    if (!page) return;

    if (effectiveTool === "laser") {
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "add-space") {
      this.addSpaceOriginY = null;
      this.queueAutosave();
      return;
    }

    if (effectiveTool === "eraser") {
      if (this.pendingEraseRemoved.length > 0) {
        const removed = this.pendingEraseRemoved.slice();
        const added = this.pendingEraseAdded.slice();
        this.undoManager.pushExecuted({
          label: "Erase ink",
          timestamp: Date.now(),
          execute: () => {
            const remSet = new Set(removed.map((s) => s.id));
            page.strokes = page.strokes.filter((s) => !remSet.has(s.id));
            page.strokes.push(...added);
          },
          undo: () => {
            const addSet = new Set(added.map((s) => s.id));
            page.strokes = page.strokes.filter((s) => !addSet.has(s.id));
            page.strokes.push(...removed);
          },
        });
        this.queueAutosave();
      }
      this.pendingEraseRemoved = [];
      this.pendingEraseAdded = [];
      return;
    }

    if (effectiveTool === "lasso") {
      if (this.draggingSelection) {
        this.draggingSelection = false;
        this.queueAutosave();
      } else {
        this.lassoTool.completeLasso(page);
        this.buildWorkspaceDom();
        this.resizeCanvas();
      }
      this.scheduleRender();
      return;
    }

    const finished = this.strokeEngine.endStroke();
    this.rulerTool.endStroke();
    if (!finished) return;

    // Auto-recognize geometric shape when using Shape tool
    if (effectiveTool === "shape") {
      const recognized = this.shapeRecognizer.recognize(finished);
      if (recognized) {
        const el = recognized.element;
        el.zIndex = page.elements.length;
        this.undoManager.execute({
          label: `Draw ${recognized.kind}`,
          timestamp: Date.now(),
          execute: () => page.elements.push(el),
          undo: () => {
            page.elements = page.elements.filter((e) => e.id !== el.id);
          },
        });
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
        return;
      }
    }

    this.undoManager.execute({
      label: "Ink stroke",
      timestamp: Date.now(),
      execute: () => page.strokes.push(finished),
      undo: () => {
        page.strokes = page.strokes.filter((s) => s.id !== finished.id);
      },
    });
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  // ─── Tool & Action Helpers ─────────────────────────────────────────────────

  private applyEraserSegment(page: PageData, from: Point2D, to: Point2D): void {
    const res = this.eraserEngine.eraseAlongSegment(
      page.strokes,
      from,
      to,
      this.eraserRadius,
      this.eraserMode,
    );
    if (res.removedStrokeIds.length === 0) return;

    const remSet = new Set(res.removedStrokeIds);
    for (const s of page.strokes) {
      if (remSet.has(s.id)) this.pendingEraseRemoved.push(s);
    }
    this.pendingEraseAdded.push(...res.addedStrokes);

    page.strokes = page.strokes.filter((s) => !remSet.has(s.id));
    page.strokes.push(...res.addedStrokes);
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private resetHoldToSnapTimer(page: PageData): void {
    this.clearHoldToSnapTimer();
    if (
      !this.plugin.settings.stylus.holdToSnapShapes ||
      (this.activeTool !== "pen" && this.activeTool !== "shape")
    ) {
      return;
    }
    this.holdSnapTimer = window.setTimeout(() => {
      const active = this.strokeEngine.getActiveStroke();
      if (!active || active.points.length < 8) return;
      const snapped = this.shapeRecognizer.recognize(active);
      if (snapped && snapped.confidence >= 0.84) {
        this.strokeEngine.cancelStroke();
        const el = snapped.element;
        el.zIndex = page.elements.length;
        this.undoManager.execute({
          label: `Snap ${snapped.kind}`,
          timestamp: Date.now(),
          execute: () => page.elements.push(el),
          undo: () => {
            page.elements = page.elements.filter((e) => e.id !== el.id);
          },
        });
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      }
    }, this.plugin.settings.stylus.holdToSnapDelayMs);
  }

  private clearHoldToSnapTimer(): void {
    if (this.holdSnapTimer !== null) {
      window.clearTimeout(this.holdSnapTimer);
      this.holdSnapTimer = null;
    }
  }

  private convertLassoSelection(page: PageData, target: ConversionTarget): void {
    const strokes = this.lassoTool.getSelectedStrokes(page);
    if (strokes.length === 0) {
      new Notice("Select handwritten strokes with the Lasso first.");
      return;
    }
    const sel = this.lassoTool.getSelectionState(page);
    const res = this.mdConverter.convertSelection(strokes, target);
    if (!res.output) {
      new Notice("Could not recognize selected handwriting.");
      return;
    }

    const x = sel.bbox?.minX ?? 80;
    const y = sel.bbox?.minY ?? 80;
    const w = Math.max(140, (sel.bbox?.maxX ?? 240) - x + 24);
    const h = Math.max(34, (sel.bbox?.maxY ?? 120) - y + 12);

    if (target === "wikilink") {
      const clean = res.output.replace(/^\[\[|\]\]$/g, "");
      page.elements.push({
        id: generateId("lnk"),
        type: "wikilink",
        target: clean,
        color: "#7c3aed",
        x,
        y,
        width: w,
        height: 30,
        rotation: 0,
        zIndex: page.elements.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    } else {
      page.elements.push({
        id: generateId("txt"),
        type: "text",
        content: res.output,
        latex: target === "latex" ? res.output.replace(/^\$\$|\$\$$/g, "") : undefined,
        fontFamily: "sans-serif",
        fontSize: target === "heading" ? 18 : 13,
        bold: target === "heading",
        color: this.activeStyle.color,
        backgroundColor: "transparent",
        align: "left",
        isMarkdown: true,
        x,
        y,
        width: w,
        height: h,
        rotation: 0,
        zIndex: page.elements.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    // Copy converted Markdown/LaTeX to clipboard for effortless Obsidian pasting too!
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(res.output);
    }
    new Notice(`Converted to ${target}: ${res.output}`);
  }

  private placeTextBox(page: PageData, world: Point2D): void {
    const content = window.prompt("Enter text (supports Markdown & LaTeX):", "");
    if (!content || !content.trim()) return;
    page.elements.push({
      id: generateId("txt"),
      type: "text",
      content: content.trim(),
      fontFamily: "sans-serif",
      fontSize: 14,
      color: this.activeStyle.color,
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: true,
      x: world.x,
      y: world.y,
      width: 240,
      height: 60,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private placeStickyNote(page: PageData, world: Point2D): void {
    const content = window.prompt("Sticky Note content:", "");
    if (content === null) return;
    page.elements.push({
      id: generateId("stk"),
      type: "sticky-note",
      title: "Note",
      content: content || "Tap to edit note",
      color: "#fef08a",
      collapsed: false,
      x: world.x,
      y: world.y,
      width: 170,
      height: 130,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private placeStudyTape(page: PageData, world: Point2D): void {
    page.elements.push({
      id: generateId("tap"),
      type: "tape",
      color: "#8b5cf6",
      pattern: "striped",
      revealed: false,
      label: "Tap to reveal",
      x: world.x,
      y: world.y,
      width: 140,
      height: 28,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private placeSticker(page: PageData, world: Point2D): void {
    const def = BUILTIN_STICKERS.find((s) => s.id === this.activeStickerId) ?? BUILTIN_STICKERS[0];
    const elId = generateId("stc");
    page.elements.push({
      id: elId,
      type: "sticker",
      stickerId: def.id,
      svgData: def.svg,
      x: world.x - def.defaultWidth * 0.5,
      y: world.y - def.defaultHeight * 0.5,
      width: def.defaultWidth,
      height: def.defaultHeight,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    this.cacheStickerSvg(elId, def.svg);
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  // ─── Audio Recording & Sync ────────────────────────────────────────────────

  private async toggleAudioRecording(): Promise<void> {
    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    if (this.audioEngine.isRecording()) {
      const done = await this.audioEngine.stopRecording();
      if (done) {
        await this.plugin.store.saveAudioRecording(
          this.notebook.handle,
          done.meta,
          done.bytes,
          done.extension,
        );
        await this.plugin.store.syncMarkdownBridge(
          this.notebook.handle,
          this.notebook.pages,
          this.notebook.index,
        );
        new Notice(`Saved synchronized audio "${done.meta.title}".`);
      }
    } else {
      try {
        const count = this.notebook.handle.metadata.audioRecordings.length + 1;
        await this.audioEngine.startRecording(`Lecture ${String(count).padStart(2, "0")}`, page.id);
        new Notice("Recording synchronized audio — ink strokes are now linked to timestamps!");
      } catch (err) {
        new Notice(`Audio recording error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private async ensureAudioLoaded(audioId: string): Promise<void> {
    if (!this.notebook) return;
    const state = this.audioEngine.getPlaybackState();
    if (state && state.audioId === audioId) return;
    const rec = this.notebook.handle.metadata.audioRecordings.find((r) => r.id === audioId);
    if (!rec) return;
    const fullPath = joinVaultPath(this.notebook.handle.dirPath, rec.filePath);
    const bytes = await this.plugin.fsAdapter.readBinary(fullPath);
    this.audioEngine.loadForPlayback(rec.id, bytes, rec.mimeType);
  }

  private startPlaybackRenderLoop(): void {
    const tick = () => {
      const st = this.audioEngine.getPlaybackState();
      if (!st || !st.isPlaying) {
        this.playbackRafId = null;
        this.tileRenderer.markDirty();
        this.scheduleRender();
        return;
      }
      this.tileRenderer.markDirty();
      this.scheduleRender();
      this.playbackRafId = requestAnimationFrame(tick);
    };
    if (this.playbackRafId === null) {
      this.playbackRafId = requestAnimationFrame(tick);
    }
  }

  // ─── Interactive PDF Macros, Links, Tap Targets & Navigation History ───────

  /**
   * Handles a clean tap/click (from finger tap when Palm Rejection is ON, or Pan/Hand click).
   * Priority: Study Tape -> Obsidian [[Wikilink]] -> PDF interactive link/tab/macro!
   * Returns true if an interactive target was activated.
   */
  private handleInteractiveTap(clientX: number, clientY: number): boolean {
    const page = this.getCurrentPage();
    if (!page || !this.notebook) return false;
    const world = this.clientToWorld(clientX, clientY);

    // 1. Study Tape reveal/hide
    const hitTape = page.elements.find(
      (e) =>
        e.type === "tape" &&
        world.x >= e.x &&
        world.x <= e.x + e.width &&
        world.y >= e.y &&
        world.y <= e.y + e.height,
    );
    if (hitTape && hitTape.type === "tape") {
      hitTape.revealed = !hitTape.revealed;
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
      return true;
    }

    // 2. Obsidian [[Wikilink]] chip
    const hitWiki = page.elements.find(
      (e) =>
        e.type === "wikilink" &&
        world.x >= e.x &&
        world.x <= e.x + e.width &&
        world.y >= e.y &&
        world.y <= e.y + e.height,
    );
    if (hitWiki && hitWiki.type === "wikilink") {
      void this.plugin.obsidianIntegration.openWikilink(
        hitWiki.target,
        this.notebook.handle.markdownPath,
        hitWiki.targetPage,
      );
      return true;
    }

    // 3. Interactive PDF Link / Tab / Navigation Macro (/Link, /Widget, /GoTo, /Named, /URI)
    const hitPdf = hitTestPdfLinks(page.pdfLinks, world, 4);
    if (hitPdf) {
      void this.executePdfLinkAction(hitPdf.action);
      return true;
    }

    return false;
  }

  /**
   * Executes a PDF navigation macro or link action (GoTo, Named, URI, Remote GoTo).
   */
  private async executePdfLinkAction(action: PdfLinkAction): Promise<void> {
    if (!this.notebook) return;
    const page = this.getCurrentPage();

    if (action.kind === "goto") {
      const targetIdx = resolvePdfLinkTargetPageIndex(
        this.notebook.pages,
        action.pdfPageNumber,
        page?.pdfBackground?.pdfPath,
      );
      if (targetIdx === null) {
        new Notice(`Target PDF page ${action.pdfPageNumber} is not in this notebook.`);
        return;
      }
      await this.goToPage(targetIdx, {
        recordHistory: true,
        scrollToX: action.destX,
        scrollToY: action.destY,
      });
      return;
    }

    if (action.kind === "named") {
      switch (action.action) {
        case "NextPage":
          await this.goToPage(this.currentPageIndex + 1, { recordHistory: true });
          break;
        case "PrevPage":
          await this.goToPage(this.currentPageIndex - 1, { recordHistory: true });
          break;
        case "FirstPage":
          await this.goToPage(0, { recordHistory: true });
          break;
        case "LastPage":
          await this.goToPage(this.notebook.pages.length - 1, { recordHistory: true });
          break;
        case "GoBack":
          await this.navigateHistoryBack();
          break;
        case "GoForward":
          await this.navigateHistoryForward();
          break;
      }
      return;
    }

    if (action.kind === "uri") {
      const safe = sanitizeLinkUri(action.uri);
      if (!safe) {
        new Notice("Blocked unsafe PDF URI scheme.");
        return;
      }
      window.open(safe, "_blank", "noopener,noreferrer");
      return;
    }

    if (action.kind === "remote-goto") {
      const targetName = action.file.replace(/\.pdf$/i, "");
      await this.plugin.obsidianIntegration.openWikilink(
        targetName,
        this.notebook.handle.markdownPath,
        action.pdfPageNumber,
      );
    }
  }

  private async navigateHistoryBack(): Promise<void> {
    if (this.navBackStack.length === 0) return;
    const prevIdx = this.navBackStack.pop()!;
    this.navForwardStack.push(this.currentPageIndex);
    await this.goToPage(prevIdx, { recordHistory: false });
  }

  private async navigateHistoryForward(): Promise<void> {
    if (this.navForwardStack.length === 0) return;
    const nextIdx = this.navForwardStack.pop()!;
    this.navBackStack.push(this.currentPageIndex);
    await this.goToPage(nextIdx, { recordHistory: false });
  }

  /**
   * Lazily extracts PDF links, widgets & outlines for PDF notebooks that were imported
   * before PDF macro extraction was enabled (zero extra cost for freshly imported PDFs).
   */
  private async backfillMissingPdfMacros(): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    const pdfPaths = new Set<string>();
    for (const p of nb.pages) {
      if (p.pdfBackground?.pdfPath) {
        pdfPaths.add(p.pdfBackground.pdfPath);
      }
    }
    if (pdfPaths.size === 0) return;

    const alreadyHasLinks = nb.pages.some((p) => p.pdfLinks && p.pdfLinks.length > 0);
    const alreadyHasOutline = Boolean(nb.handle.metadata.pdfOutline?.length);
    if (alreadyHasLinks || alreadyHasOutline) return;

    let updatedAny = false;
    for (const relPath of pdfPaths) {
      if (this.backfilledPdfPaths.has(relPath)) continue;
      this.backfilledPdfPaths.add(relPath);
      const fullPath = joinVaultPath(nb.handle.dirPath, relPath);
      if (!(await this.plugin.fsAdapter.exists(fullPath))) continue;
      try {
        const bytes = await this.plugin.fsAdapter.readBinary(fullPath);
        const extracted = await extractPdfMacrosFromBytes(bytes);
        if (extracted.stats.totalLinks > 0) {
          for (const p of nb.pages) {
            if (p.pdfBackground?.pdfPath === relPath) {
              const links = extracted.linksByPage.get(p.pdfBackground.pdfPageNumber);
              if (links && links.length > 0) {
                p.pdfLinks = links;
                updatedAny = true;
              }
            }
          }
        }
        if (extracted.outline.length > 0) {
          nb.handle.metadata.pdfOutline = extracted.outline;
          updatedAny = true;
        }
      } catch {
        // ignore unreadable PDFs
      }
    }

    if (updatedAny && this.notebook === nb) {
      this.tileRenderer.markDirty();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    }
  }

  // ─── Undo/Redo, Page Switching, Autosave, Rendering ────────────────────────

  private performUndo(): void {
    if (this.undoManager.undo()) {
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    }
  }

  private performRedo(): void {
    if (this.undoManager.redo()) {
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    }
  }

  private selectPreset(preset: PenPreset): void {
    this.plugin.settings.activePresetId = preset.id;
    this.activeStyle = { ...preset.style };
    this.activeTool = preset.style.brush.startsWith("highlighter") ? "highlighter" : "pen";
    void this.plugin.saveSettings();
  }

  private syncActivePreset(): void {
    const preset = this.plugin.settings.penPresets.find(
      (p) => p.id === this.plugin.settings.activePresetId,
    );
    if (preset) {
      preset.style = { ...this.activeStyle };
      void this.plugin.saveSettings();
    }
  }

  private async goToPage(
    index: number,
    options?: { recordHistory?: boolean; scrollToX?: number; scrollToY?: number },
  ): Promise<void> {
    if (!this.notebook) return;
    const clamped = Math.max(0, Math.min(this.notebook.pages.length - 1, index));
    if (clamped === this.currentPageIndex) {
      if (options?.scrollToY !== undefined && this.stageEl) {
        this.viewport.offsetY = Math.min(24, -(options.scrollToY * this.viewport.zoom) + 36);
        this.scheduleRender();
      }
      return;
    }

    if (options?.recordHistory) {
      this.navBackStack.push(this.currentPageIndex);
      if (this.navBackStack.length > 50) this.navBackStack.shift();
      this.navForwardStack = [];
    }

    await this.flushAutosave();
    this.currentPageIndex = clamped;
    this.hoveredPdfLinkId = null;
    this.notebook.handle.metadata.lastPageId = this.notebook.pages[clamped].id;
    this.lassoTool.clearSelection();
    this.undoManager.clear();
    await this.preloadCurrentPageAssets();
    this.buildWorkspaceDom();
    this.fitPageToWidth();
    if (options?.scrollToY !== undefined) {
      this.viewport.offsetY = Math.min(24, -(options.scrollToY * this.viewport.zoom) + 36);
    }
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private async preloadCurrentPageAssets(): Promise<void> {
    const nb = this.notebook;
    const page = this.getCurrentPage();
    if (!nb || !page) return;

    // Cache sticker SVGs
    for (const el of page.elements) {
      if (el.type === "sticker" && el.svgData) {
        this.cacheStickerSvg(el.id, el.svgData);
      } else if (el.type === "image" && !this.imageCache.has(el.src)) {
        try {
          const full = joinVaultPath(nb.handle.dirPath, el.src);
          if (await this.plugin.fsAdapter.exists(full)) {
            const bytes = await this.plugin.fsAdapter.readBinary(full);
            const url = URL.createObjectURL(new Blob([bytes.slice().buffer]));
            const img = new Image();
            img.onload = () => {
              this.tileRenderer.markDirty();
              this.scheduleRender();
            };
            img.src = url;
            this.imageCache.set(el.src, img);
          }
        } catch {
          // ignore unreadable attachment
        }
      }
    }

    // Pre-render PDF background via Obsidian's offline PDF.js (cached document + bounded LRU canvases)
    if (page.pdfBackground) {
      const key = `${page.pdfBackground.pdfPath}#${page.pdfBackground.pdfPageNumber}`;
      if (!this.pdfCanvasCache.has(key)) {
        try {
          const full = joinVaultPath(nb.handle.dirPath, page.pdfBackground.pdfPath);
          const bytes = await this.plugin.fsAdapter.readBinary(full);
          const canvas = await this.pdfImporter.renderPdfPageToCanvas(
            bytes,
            page.pdfBackground.pdfPageNumber,
            2.0,
            full,
          );
          if (canvas) {
            if (this.pdfCanvasCache.size >= this.maxCachedPdfCanvases) {
              const oldestKey = this.pdfCanvasCache.keys().next().value;
              if (oldestKey) this.pdfCanvasCache.delete(oldestKey);
            }
            this.pdfCanvasCache.set(key, canvas);
            this.tileRenderer.markDirty();
            this.scheduleRender();
          }
        } catch {
          // ignore if PDFjs unavailable
        }
      }
    }
  }

  private cacheStickerSvg(elementId: string, svgMarkup: string): void {
    const key = `sticker:${elementId}`;
    if (this.imageCache.has(key) || typeof Image === "undefined") return;
    const img = new Image();
    img.onload = () => {
      this.tileRenderer.markDirty();
      this.scheduleRender();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    this.imageCache.set(key, img);
  }

  private queueAutosave(): void {
    if (this.autosaveTimer !== null) window.clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => {
      this.autosaveTimer = null;
      void this.flushAutosave();
    }, this.plugin.settings.autosaveDelayMs);
  }

  private async flushAutosave(): Promise<void> {
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    // Offline handwriting indexing
    if (this.plugin.settings.autoIndexHandwriting) {
      this.notebook.index.pages[page.id] = this.plugin.recognizer.recognizePageStrokes(
        page.id,
        page.strokes,
      );
      await this.plugin.store.saveHandwritingIndex(this.notebook.handle.dirPath, this.notebook.index);
    }

    await this.plugin.store.savePage(
      this.notebook.handle,
      page,
      this.notebook.pages,
      this.notebook.index,
      {
        syncMarkdown: this.plugin.settings.autoSyncMarkdown,
        createSnapshot: page.strokes.length > 0 && page.strokes.length % 20 === 0,
      },
    );

    this.plugin.searchEngine.indexNotebook(
      this.notebook.handle.dirPath,
      this.notebook.handle.metadata,
      this.notebook.pages,
      this.notebook.index,
    );
  }

  private fitPageToWidth(): void {
    const page = this.getCurrentPage();
    if (!page || !this.stageEl) return;
    this.viewport.fitToWidth(page.width, Math.max(320, this.stageEl.clientWidth), 24);
  }

  private resizeCanvas(): void {
    if (!this.canvasEl || !this.stageEl) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(100, this.stageEl.clientWidth);
    const h = Math.max(100, this.stageEl.clientHeight);
    this.canvasEl.width = Math.round(w * dpr);
    this.canvasEl.height = Math.round(h * dpr);
    this.canvasEl.style.width = `${w}px`;
    this.canvasEl.style.height = `${h}px`;
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private scheduleRender(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  private renderNow(): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl || !this.stageEl) return;
    const ctx = this.canvasEl.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const pdfKey = page.pdfBackground
      ? `${page.pdfBackground.pdfPath}#${page.pdfBackground.pdfPageNumber}`
      : "";

    this.tileRenderer.renderFrame(
      ctx,
      this.stageEl.clientWidth,
      this.stageEl.clientHeight,
      dpr,
      page,
      this.viewport,
      {
        activeStroke: this.strokeEngine.getActiveStroke(),
        lassoPath: this.lassoTool.getLassoPath(),
        selection: this.lassoTool.hasSelection() ? this.lassoTool.getSelectionState(page) : null,
        ruler: this.rulerTool,
        searchHighlights: this.searchHighlights,
        audioPlayback: this.audioEngine.getPlaybackState(),
        stylusHover: this.stylusManager.getHoverState(),
        hoverWorldPos: this.hoverWorldPos,
        activeToolBrushRadius:
          this.activeTool === "eraser" ? this.eraserRadius : this.activeStyle.width * 0.5,
        pdfBackgroundImage: pdfKey ? this.pdfCanvasCache.get(pdfKey) ?? null : null,
        imageCache: this.imageCache,
        showPdfLinkOverlays: this.showPdfLinkOverlays,
        hoveredPdfLinkId: this.hoveredPdfLinkId,
      },
    );

    // Paint fading glowing Laser Pointer trail if active
    const now = Date.now();
    this.laserTrail = this.laserTrail.filter((pt) => now - pt.time < 900);
    if (this.laserTrail.length > 0) {
      ctx.save();
      ctx.setTransform(
        this.viewport.zoom * dpr,
        0,
        0,
        this.viewport.zoom * dpr,
        this.viewport.offsetX * dpr,
        this.viewport.offsetY * dpr,
      );
      for (let i = 1; i < this.laserTrail.length; i++) {
        const a = this.laserTrail[i - 1];
        const b = this.laserTrail[i];
        const alpha = Math.max(0, 1 - (now - b.time) / 900);
        ctx.strokeStyle = `rgba(239, 68, 68, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 4.5 * alpha + 1.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const head = this.laserTrail[this.laserTrail.length - 1];
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "#ef4444";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      this.scheduleRender();
    }
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    // Only handle shortcuts when this canvas view is active and not typing in an input
    if (this.app.workspace.activeLeaf !== this.leaf) return;
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
      return;
    }

    const mod = ev.ctrlKey || ev.metaKey;
    const page = this.getCurrentPage();
    if (!page) return;

    if (mod && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (ev.shiftKey) this.performRedo();
      else this.performUndo();
    } else if (mod && ev.key.toLowerCase() === "y") {
      ev.preventDefault();
      this.performRedo();
    } else if (mod && ev.key.toLowerCase() === "f") {
      ev.preventDefault();
      this.showSearchBar = true;
      this.buildWorkspaceDom();
      this.resizeCanvas();
    } else if (mod && ev.key.toLowerCase() === "c" && this.lassoTool.hasSelection()) {
      ev.preventDefault();
      this.lassoTool.copySelection(page);
      new Notice("Copied selection.");
    } else if (mod && ev.key.toLowerCase() === "v") {
      if (this.lassoTool.pasteClipboard(page)) {
        ev.preventDefault();
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      }
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      if (this.lassoTool.hasSelection()) {
        ev.preventDefault();
        this.lassoTool.deleteSelection(page);
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      }
    } else if (!mod) {
      switch (ev.key.toLowerCase()) {
        case "p":
          this.activeTool = "pen";
          break;
        case "e":
          this.activeTool = "eraser";
          break;
        case "l":
          this.activeTool = "lasso";
          break;
        case "r":
          this.rulerTool.toggle(page.width * 0.5, page.height * 0.45);
          break;
        case "t":
          this.activeTool = "text";
          break;
        case "arrowleft":
          if (ev.altKey) void this.navigateHistoryBack();
          else void this.goToPage(this.currentPageIndex - 1);
          return;
        case "arrowright":
          if (ev.altKey) void this.navigateHistoryForward();
          else void this.goToPage(this.currentPageIndex + 1);
          return;
        default:
          return;
      }
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    }
  }
}
