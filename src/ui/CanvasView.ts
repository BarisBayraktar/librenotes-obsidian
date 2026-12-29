/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ItemView, Menu, Notice, Platform, WorkspaceLeaf } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { DevicePresence, LoadedNotebook, NotebookHandle } from "../notebook/NotebookStore";
import type { BrushType, EraserMode, PenPreset, Point2D, Stroke, StrokeStyle } from "../types/ink";
import type { ShapeElement, StickyNoteElement, TapeElement, TextElement } from "../types/elements";
import type { AudioRecordingMeta, PageData, PaperTint, PdfLinkAction, PdfOutlineNode, TemplateKind } from "../types/notebook";
import type { BoundingBox } from "../types/ink";
import { StrokeEngine } from "../ink/StrokeEngine";
import { BrushEngine, INK_EFFECTS, getInkEffectDef } from "../ink/BrushEngine";
import { EraserEngine } from "../ink/EraserEngine";
import { StylusInputManager, type NormalizedPointerInput } from "../ink/StylusInputManager";
import { quarterTurns, Viewport } from "../canvas/Viewport";
import { GestureEngine } from "../canvas/GestureEngine";
import { PageRenderer, type RenderOverlayState } from "../canvas/PageRenderer";
import { TileRenderer } from "../canvas/TileRenderer";
import { ShapeRecognizer } from "../tools/ShapeRecognizer";
import { adjustSnappedShape } from "../tools/ShapeGeometry";
import { boxFromCorners, renderSnip, snipFileName, snipRegion } from "../tools/Snip";
import { RulerTool } from "../tools/RulerTool";
import { LassoTool, type ClipboardPayload } from "../tools/LassoTool";
import {
  TEXT_HIGHLIGHT_COLORS,
  getParagraphs,
} from "../canvas/RichText";
import { RichTextEditor } from "./RichTextEditor";
import {
  BUILTIN_STICKERS,
  STICKER_CATEGORIES,
  STICKER_COLOR_SWATCHES,
  getStickerById,
  renderStickerSvg,
  type StickerCategory,
} from "../tools/StickerLibrary";
import type { SelectionHandle } from "../tools/LassoTool";
import type { PageElement, StickerElement } from "../types/elements";
import { CollabModal } from "./CollabModal";
import { UndoManager } from "../history/UndoManager";
import { AudioSyncEngine, type CompletedRecording } from "../audio/AudioSyncEngine";
import { CanvasVideoRecorder } from "../audio/CanvasVideoRecorder";
import { SpeechTranscriber } from "../audio/SpeechTranscriber";
import { MarkdownConverter, type ConversionTarget } from "../recognition/MarkdownConverter";
import { outlineOfFile, PdfImporter } from "../pdf/PdfImporter";
import { PdfAnnotator } from "../pdf/PdfAnnotator";
import {
  joinPieces,
  pdfRangeRects,
  pdfRangeText,
  pdfWordAt,
  selectPdfWords,
  type PdfWord,
  type PdfWordRange,
} from "../pdf/PdfTextLayer";
import {
  extractPdfMacrosFromBytes,
  hitTestPdfLinks,
  resolvePdfLinkTargetPageIndex,
} from "../pdf/PdfMacroParser";
import { renderPageTemplate, TEMPLATE_CATALOG, type TemplateMetadata } from "../templates/TemplateRenderer";
import {
  ExportNotebookModal,
  HandwritingTrainerModal,
  InsertWikilinkModal,
  RenameModal,
  TextInputModal,
  VersionHistoryModal,
} from "./Modals";
import {
  RecordingPreviewModal,
  RecordingStudioModal,
  type RecordingMode,
  type RecordingStudioConfig,
} from "./RecordingStudioModal";
import { append3dPenIcon, appendIcon, type IconName } from "./Icons";
import { generateCoverSvg } from "./CoverArt";
import { CalculatorPanel } from "./CalculatorPanel";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { fitTextBox } from "../canvas/RichText";
import { generateId } from "../utils/id";
import { imageMime } from "../utils/image";
import { bboxIntersects, mergeBBoxes } from "../utils/math";
import type { LectureMarker, LectureMarkerKind } from "../types/notebook";
import type { RichTextParagraph } from "../types/elements";
import {
  buildReviewText,
  formatClock,
  groupRevealSteps,
  lectureNeighbours,
  MARKER_KINDS,
  markerKindInfo,
  type LectureEntry,
} from "../lecture/LectureModel";
import { LectureDashboardModal } from "./LectureModals";
import { sanitizeFilename, joinVaultPath, sanitizeLinkUri } from "../utils/sanitize";
import {
  BUILTIN_STAMPS,
  builtinStampStrokes,
  myStampStrokes,
  stampFromStrokes,
  stampThumbnailSvg,
  type MyStamp,
} from "../tools/Stamps";
import { StampDrawModal } from "./StampDrawModal";

export const VIEW_TYPE_LIBRENOTES_CANVAS = "librenotes-canvas";

export type ActiveTool =
  | "pen"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "snip"
  | "shape"
  | "laser"
  | "add-space"
  | "text"
  | "pdf-text"
  | "latex"
  | "sticky"
  | "tape"
  | "sticker"
  | "wikilink"
  | "audio-seek"
  | "pan";

/** Actions the command palette (and any hotkey assigned there) can run on an open notebook. */
export type CanvasCommand =
  | { kind: "tool"; tool: ActiveTool }
  | { kind: "preset"; highlighter: boolean; slot: number }
  | {
      kind:
        | "undo"
        | "redo"
        | "copy"
        | "cut"
        | "paste"
        | "snip-selection"
        | "next-color"
        | "next-size"
        | "fit-ink"
        | "clear-ink";
    };

const HIGHLIGHTER_COLORS = ["#fde047", "#6ee7b7", "#93c5fd", "#fda4af", "#d8b4fe", "#fdba74", "#fef08a", "#a5f3fc"];
const PEN_SIZES = [1, 1.8, 2.4, 3.6, 5, 8];
const HIGHLIGHTER_SIZES = [8, 12, 16, 22, 30];

/** Undoes a removal: removed items return to their old stacking place, anything added since is kept. */
/** Edits wait at most this long for a save, however busy the pen is. */
const MAX_UNSAVED_MS = 5000;

/** Rotation (radians) that makes a new element stand upright on a page shown turned. */
function uprightAngle(page: PageData): number {
  const turns = quarterTurns(page.rotation);
  return turns === 0 ? 0 : -(turns * Math.PI) / 2;
}

function rotatePoint(p: Point2D, angle: number): Point2D {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

/** Where the element's own top-left corner is on the page. Elements turn around their centre. */
function topLeftCorner(el: PageElement): Point2D {
  if (!el.rotation) return { x: el.x, y: el.y };
  const half = rotatePoint({ x: -el.width / 2, y: -el.height / 2 }, el.rotation);
  return { x: el.x + el.width / 2 + half.x, y: el.y + el.height / 2 + half.y };
}

function moveCornerTo(el: PageElement, corner: Point2D): void {
  const now = topLeftCorner(el);
  el.x += corner.x - now.x;
  el.y += corner.y - now.y;
}

/** Turns a new element, laid out around `at` as on an unturned page, so it reads upright on screen. */
function standUpright(page: PageData, el: PageElement, at: Point2D): void {
  const angle = uprightAngle(page);
  if (angle === 0) return;
  const offset = rotatePoint({ x: el.x - at.x, y: el.y - at.y }, angle);
  el.rotation = angle;
  moveCornerTo(el, { x: at.x + offset.x, y: at.y + offset.y });
}

/** Changes an element's size without its top-left corner moving. */
function keepingCorner(el: PageElement, resize: () => void): void {
  const corner = topLeftCorner(el);
  resize();
  moveCornerTo(el, corner);
}

/** True when `p` is on the element (which may be turned), or at most `pad` away. */
function hitsElement(el: PageElement, p: Point2D, pad = 0, height = el.height): boolean {
  const d = rotatePoint({ x: p.x - topLeftCorner(el).x, y: p.y - topLeftCorner(el).y }, -(el.rotation || 0));
  return d.x >= -pad && d.x <= el.width + pad && d.y >= -pad && d.y <= height + pad;
}

function putBack<T extends { id: string }>(before: readonly T[], removed: ReadonlySet<string>, now: readonly T[]): T[] {
  const current = new Set(now.map((item) => item.id));
  const known = new Set(before.map((item) => item.id));
  return [
    ...before.filter((item) => removed.has(item.id) || current.has(item.id)),
    ...now.filter((item) => !known.has(item.id)),
  ];
}

interface SelectionSnapshot {
  strokes: Stroke[];
  elements: PageElement[];
}

/**
 * Full LibreNotes Studio Canvas View — Noteshelf + Notability + OneNote UX inside Obsidian.
 */
/** Stylus debugger history kept for Copy (the HUD itself only shows the last few lines). */
const SPEN_DEBUG_LOG_MAX = 400;
/** Android's S Pen secondary-click `contextmenu` counts as ours if the pen was active this recently. */
const PEN_CONTEXTMENU_WINDOW_MS = 1500;

/**
 * Samsung S Pen / Air Action buttons arrive on some Android builds as keys with no
 * `key`/`code` mapping ("Unidentified"); the platform key number (211 / 212) is the only
 * signal. There is no non-legacy DOM property that exposes it, so read it defensively.
 */
function legacyKeyCode(ev: KeyboardEvent): number {
  const value: unknown = Reflect.get(ev, "keyCode");
  return typeof value === "number" ? value : 0;
}

function isSpenButtonKeyCode(code: number): boolean {
  return code === 211 || code === 212;
}

const STAMP_DRAG_TYPE = "application/x-librenotes-stamp";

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
  private readonly videoRecorder = new CanvasVideoRecorder();
  private readonly speechTranscriber = new SpeechTranscriber();
  private readonly mdConverter: MarkdownConverter;
  private readonly pdfImporter = new PdfImporter();
  private readonly pdfAnnotator = new PdfAnnotator();

  // Active tool & UI state
  private activeTool: ActiveTool = "pen";
  private activeStyle: StrokeStyle;
  private lastPenStyle: StrokeStyle;
  private lastHighlighterStyle: StrokeStyle;
  private eraserMode: EraserMode;
  private eraserRadius: number;
  private activeStickerId = BUILTIN_STICKERS[0].id;
  private showPageSidebar = false;
  private sidebarTab: "pages" | "outline" = "pages";
  private showSearchBar = false;
  private showPenPopover = false;
  private showPageOptions = false;
  private showCalculator = false;
  private showInsertMenu = false;
  private editingFavDock = false;
  private draggedPresetId: string | null = null;
  private insertPosition: "after" | "before" | "end" = "after";
  private insertPaperTint: PaperTint = "cream";
  private insertCustomPaperColor = "#fff8e7";
  private insertTemplateCategory: "All" | TemplateMetadata["category"] = "All";
  private showStickerDrawer = false;
  private showStampPanel = false;
  private showPdfLinkOverlays = false;
  private showSpenDebugHud = false;
  private spenDebugEl: HTMLElement | null = null;
  private spenDebugLiveEl: HTMLElement | null = null;
  private spenDebugHistoryEl: HTMLElement | null = null;
  private spenDebugLog: string[] = [];
  private spenLastLogMs: number | null = null;
  private spenSkippedSamples = 0;
  private spenLastWinLine = "";
  /** Last time a mouse-typed event was taken as the S Pen with its side button held (Samsung). */
  private lastPenButtonMouseMs = -Infinity;
  private spenLastSignature = "";
  /** Last StylusInputManager toggle version shown to the user (S Pen button click feedback). */
  private stylusToggleSeen = 0;
  /** Pending window-level drag/resize "up" handlers; run on close so listeners never leak. */
  private readonly windowDragCleanups = new Set<() => void>();
  private readOnlyMode = false;
  /** Collaboration: marks each item with the device that added it */
  private showAuthors = false;
  private devices: DevicePresence[] = [];
  private collabBusy = false;
  private lastPresence = { ms: 0, pageId: "", name: "" };
  private readonly lastSnapshotMs = new Map<string, number>();
  /** A finger that is drawing (Touch Draw), in case a second one turns it into a pinch */
  private drawingTouch: NormalizedPointerInput | null = null;
  private instructorMode = false;
  private instructorSpotlight = false;
  private instructorTimerRunning = false;
  private instructorElapsedSec = 0;
  private instructorTimerHandle: number | null = null;
  private instructorTimerEl: HTMLElement | null = null;
  private videoRecTimerHandle: number | null = null;
  private videoRecTimeEl: HTMLElement | null = null;
  private videoRecLevelBars: HTMLElement[] = [];
  private preferredMicDeviceId = "default";
  private preferredOutputDeviceId = "default";
  private monitorMicDuringRec = false;
  private spotlightScreenPos: Point2D | null = null;
  private hoveredPdfLinkId: string | null = null;
  private searchHighlights: BoundingBox[] = [];
  private searchQuery = "";
  /** Put the cursor back into the search box when the workspace around it is rebuilt */
  private focusSearch = false;

  // Lecture workspace
  private lectureNeighbours: { prev?: LectureEntry; next?: LectureEntry } = {};
  private showPresenterNotes = false;
  /** Instructor step-by-step reveal of the current page's strokes */
  private reveal: { pageId: string; groups: string[][]; shown: number; hidden: Set<string> } | null = null;
  private timelineEls: { fill: HTMLElement; time: HTMLElement; audioId: string; durationMs: number } | null = null;
  private lectureRecTimeEl: HTMLElement | null = null;
  private lectureRecTicker: number | null = null;

  // Second screen: a pop-out audience window mirrors this presenter's board
  /** Set on the audience view: the presenter it mirrors */
  private audienceOf: CanvasView | null = null;
  /** Set on the presenter view: its open audience windows */
  private readonly audienceViews = new Set<CanvasView>();
  private audienceResizeObserver: ResizeObserver | null = null;

  // Lossless recording & ink replay
  /** Pages shown during the running recording, with when (saved with it for replay) */
  private recordingPageTimeline: { timeMs: number; pageId: string }[] = [];
  /** Ink replay switched on/off per recording (default: on for lossless recordings) */
  private readonly inkReplay = new Map<string, boolean>();
  private replayTurningPage = false;

  // Study Tape drawing options & live drag state
  private tapeColor = "#8b5cf6";
  private tapeThickness = 26;
  private tapePattern: TapeElement["pattern"] = "striped";
  private tapeDragStart: Point2D | null = null;
  private draftTape: TapeElement | null = null;

  // Interactive on-canvas editor state (Text / Sticky Note / LaTeX)
  private editingElementId: string | null = null;
  /** The box being typed in as it was before, so the whole edit is one undo step (null: just created) */
  private editSession: { page: PageData; id: string; before: PageElement | null; list: PageElement[] } | null = null;
  private overlayLayerEl: HTMLElement | null = null;
  private activeEditorEl: HTMLElement | null = null;
  private textMeasureCtx: CanvasRenderingContext2D | null = null;
  private readonly calculatorPanel: CalculatorPanel;

  // Cover page image cache
  private coverBgImage: HTMLImageElement | null = null;
  private coverBgKey = "";

  // PDF / Link jump history stack (supports Back/Forward buttons & PDF /Named /GoBack /GoForward)
  // Page ids, because page numbers change when pages are added, moved or trashed
  private navBackStack: string[] = [];
  private navForwardStack: string[] = [];

  // Runtime caches (bounded LRU for huge 700+ page PDFs)
  private pdfCanvasCache = new Map<string, HTMLCanvasElement>();
  private pdfThumbCache = new Map<string, HTMLCanvasElement>();
  private readonly maxCachedPdfCanvases = 18;
  private readonly maxCachedPdfThumbs = 60;
  private thumbObserver: IntersectionObserver | null = null;
  private imageCache = new Map<string, HTMLImageElement>();
  /** The drawing each cached sticker picture was made from; undo or another device can change it */
  private readonly stickerSvgs = new Map<string, string>();
  private backfilledPdfPaths = new Set<string>();

  // Pointer interaction state
  private canvasEl: HTMLCanvasElement | null = null;
  private stageEl: HTMLElement | null = null;
  private activePointerId: number | null = null;
  private tempOverrideTool: "eraser" | "lasso" | null = null;
  private lastWorldPoint: Point2D | null = null;
  private pointerDownClientPos: Point2D | null = null;
  private pointerMovedDistance = 0;
  /** Live pen contact bookkeeping, used to tell an S Pen side-button `contextmenu` from a long-press. */
  private penContactStartMs = 0;
  private penContactMaxDistPx = 0;
  private activePointerIsPen = false;
  /** The pen contact that just ended, so a Samsung button drag that follows it can wipe its ink blip. */
  private lastPenContact: { endMs: number; durationMs: number; path: Point2D[] } | null = null;
  /** Live Samsung button-held drag erase session (zero-pressure "hover" stream with the nib on glass). */
  private barrelEraseLast: Point2D | null = null;
  private hoverWorldPos: Point2D | null = null;
  private draggingRuler = false;
  private rotatingRuler = false;
  private draggingSelection = false;
  /** Live resize / rotate gesture on the current selection's transform handles. */
  private selectionGesture: {
    handle: SelectionHandle;
    centerX: number;
    centerY: number;
    lastAngle: number;
  } | null = null;
  /** Deep copies of the selection before a move/resize/rotate, for undo. */
  private selectionGestureBefore: SelectionSnapshot | null = null;
  /** Where a lasso gesture started (a short tap selects the element under the pen). */
  private lassoTapStart: Point2D | null = null;
  private stickerCategory: StickerCategory | "All" = "All";
  /** Tint applied to colorable stickers; null keeps each sticker's own default color. */
  private stickerTint: string | null = null;
  private stickerQuery = "";
  private panningWithMouse = false;
  private holdSnapTimer: number | null = null;
  private autosaveTimer: number | null = null;
  private rafId: number | null = null;
  private playbackRafId: number | null = null;
  private pendingEraseRemoved: Stroke[] = [];
  private pendingEraseAdded: Stroke[] = [];
  /** The ink before the current erase, to put erased strokes back in their old order */
  private eraseBefore: readonly Stroke[] = [];
  /** Takes back what a finger's touch-down already did, if a second finger turns it into a pinch */
  private undoTouchDown: (() => void) | null = null;
  /** Since when there are edits waiting for the autosave */
  private unsavedSinceMs: number | null = null;
  /** A notebook is being read: the old one is still on screen but must not take new ink */
  private openingNotebook = false;
  /** Pages arrived while the pen was down: rebuild the page list at the next look */
  private pageListChanged = false;
  private windowListeners: AbortController | null = null;
  /** The recording picked in the playback bar, while another one may still be loaded */
  private chosenRecordingId: string | null = null;
  private playbackRate = 1;
  private audioPlayBtn: HTMLElement | null = null;
  /** The pen and highlighter preset that changes to size and colour are saved in */
  private lastPenPresetId: string | undefined;
  private lastHighlighterPresetId: string | undefined;
  /** Fading glowing Laser Pointer trail (never modifies page strokes!) */
  private laserTrail: { x: number; y: number; time: number }[] = [];
  /** Vertical space insertion anchor Y */
  private addSpaceOriginY: number | null = null;
  /** What the Add Space drag moves: everything that was below the line when it started */
  private addSpaceItems: { strokes: Stroke[]; elements: PageElement[]; totalDy: number } | null = null;
  /** Shape that just snapped while the pen is still down: moving on resizes and turns it */
  private snapAdjust: { live: ShapeElement; base: ShapeElement; grab: Point2D; moved: boolean } | null = null;
  /** Snip rectangle being dragged (page coordinates) */
  private snipDrag: { from: Point2D; to: Point2D } | null = null;
  /** Words of recently used PDF pages, by notebook page id */
  private readonly pdfWords = new Map<string, Promise<PdfWord[] | null>>();
  /** PDF text being selected, or selected and waiting for Copy / Highlight */
  private pdfSelection: {
    pageId: string;
    from: Point2D;
    to: Point2D;
    dragging: boolean;
    words: PdfWord[];
    range: PdfWordRange | null;
    rects: BoundingBox[];
  } | null = null;
  private pdfTextBarEl: HTMLElement | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: LibreNotesPlugin) {
    super(leaf);
    const activePreset =
      plugin.settings.penPresets.find((p) => p.id === plugin.settings.activePresetId) ??
      plugin.settings.penPresets[0];
    this.activeStyle = { ...activePreset.style };
    const isHighlighter = (p: PenPreset) => p.style.brush.startsWith("highlighter");
    const defaultPen = isHighlighter(activePreset)
      ? plugin.settings.penPresets.find((p) => !isHighlighter(p)) ?? activePreset
      : activePreset;
    const defaultHl: { id?: string; style: StrokeStyle } =
      (isHighlighter(activePreset) ? activePreset : plugin.settings.penPresets.find(isHighlighter)) ?? {
        style: {
          brush: "highlighter-chisel",
          width: 16,
          color: "#fde047",
          opacity: 0.38,
          smoothing: 0.5,
          pressureSensitivity: 0.1,
          tiltSensitivity: 0.25,
          nibAngle: 30,
          taperEnds: false,
        },
      };
    this.lastPenStyle = { ...defaultPen.style };
    this.lastHighlighterStyle = { ...defaultHl.style };
    this.lastPenPresetId = isHighlighter(defaultPen) ? undefined : defaultPen.id;
    this.lastHighlighterPresetId = defaultHl.id;
    this.eraserMode = plugin.settings.defaultEraserMode;
    this.eraserRadius = plugin.settings.eraserRadiusPt;
    this.showPageSidebar = plugin.settings.showPageThumbnailsSidebar;

    this.calculatorPanel = new CalculatorPanel({
      onInsertEquation: (expr, answer) => {
        const latex = answer ? `${expr} = ${answer}` : expr;
        this.insertMathElementAtViewportCenter(latex);
      },
      onInsertAnswer: (answer) => {
        this.insertMathElementAtViewportCenter(answer);
      },
      onClose: () => {
        this.showCalculator = false;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      },
    });

    this.strokeEngine.getPressureCurve().setGamma(plugin.settings.stylus.pressureGamma);
    this.stylusManager = new StylusInputManager(plugin.settings.stylus, {
      // Samsung S Pen side button arrives as buttons=1 + pressure=0 in Android WebView
      zeroPressureBarrelQuirk: Platform.isAndroidApp,
    });
    this.audioEngine.onInputEnded = () => {
      new Notice("The microphone was disconnected. Saving what was recorded so far.", 8000);
      if (this.audioEngine.isRecording()) void this.toggleAudioRecording();
    };
    this.videoRecorder.onInputEnded = (stillRecording) => {
      if (stillRecording) new Notice("The microphone was disconnected. The video goes on without sound.", 8000);
      else void this.stopVideoRecordingAndSave(true);
    };
    this.undoManager = new UndoManager(plugin.settings.maxUndoSteps);
    this.mdConverter = new MarkdownConverter(plugin.recognizer);

    this.gestureEngine = new GestureEngine(this.viewport, this.stylusManager, {
      onViewportChanged: () => this.scheduleRender(),
      onTwoFingerUndo: () => this.performUndo(),
      onThreeFingerRedo: () => this.performRedo(),
      onSingleTap: (clientX, clientY) => this.handleInteractiveTap(clientX, clientY),
      canvasOrigin: () => {
        const rect = this.canvasEl?.getBoundingClientRect();
        return { x: rect?.left ?? 0, y: rect?.top ?? 0 };
      },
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

  /** Takes over pen, gesture and undo settings changed while this notebook is open. */
  applySettings(): void {
    const { stylus, maxUndoSteps } = this.plugin.settings;
    this.stylusManager.updateSettings(stylus);
    this.strokeEngine.getPressureCurve().setGamma(stylus.pressureGamma);
    this.undoManager.setMaxSteps(maxUndoSteps);
    this.gestureEngine.touchUndoRedoEnabled = stylus.touchUndoRedoGestures;
    this.gestureEngine.doubleTapZoomEnabled = stylus.doubleTapZoom;
    if (this.notebook && this.activePointerId === null && !this.editingElementId) this.rebuildWorkspace();
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRENOTES_CANVAS;
  }

  getDisplayText(): string {
    return this.notebook ? `LibreNotes: ${this.notebook.handle.metadata.title}` : "LibreNotes";
  }

  getIcon(): string {
    return "librenotes-logo";
  }

  private brushIconName(brush: StrokeStyle["brush"]): IconName {
    if (brush.startsWith("highlighter")) return "highlighter";
    if (brush === "ballpoint") return "ballpoint";
    if (brush === "felt") return "felt";
    if (brush === "brush") return "brush";
    if (brush === "pencil") return "pencil";
    return "fountain";
  }

  async openNotebook(dirPath: string, initialPageNumber?: number): Promise<void> {
    if (this.openingNotebook) return;
    this.openingNotebook = true;
    try {
      if (this.notebook && !this.audienceOf) {
        try {
          await this.settleNotebook();
        } catch (err) {
          // Switching now would drop the unsaved page
          new Notice(`Could not save the open notebook, so it stays open: ${err instanceof Error ? err.message : String(err)}`, 8000);
          return;
        }
      }
      const loaded = await this.plugin.store.loadNotebook(dirPath, { opened: true });
      // The old notebook takes no new ink meanwhile, but a menu or a dialog may still have changed it
      if (this.notebook && !this.audienceOf) await this.saveOpenPage();
      this.notebook = loaded;
    } finally {
      this.openingNotebook = false;
    }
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
    this.searchQuery = "";
    // Pictures are cached by their path inside the notebook: "attachments/photo.png" is another one here
    this.imageCache.clear();
    this.stickerSvgs.clear();
    this.coverBgImage = null;
    this.coverBgKey = "";
    // The old notebook's recording must not go on playing, or tie new ink to it
    this.stopAudioPlayback();
    this.pdfCanvasCache.clear();
    this.pdfThumbCache.clear();
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.pdfImporter.clearCache();
    this.pdfWords.clear();
    this.pdfSelection = null;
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

    this.reveal = null;
    this.lectureNeighbours = {};
    void this.afterLectureOpened(dirPath);
    void this.pullCollaborators();
  }

  // ─── Collaboration through the synced vault ────────────────────────────────

  /** Shows what other devices wrote since the last look. Reads only files the sync tool brought in. */
  private async pullCollaborators(): Promise<void> {
    const store = this.plugin.store;
    const nb = this.notebook;
    const page = this.getCurrentPage();
    if (!store.collabDevice || !nb || !page || this.audienceOf || this.collabBusy) return;
    // Not in the middle of a stroke or while typing
    if (this.activePointerId !== null || this.barrelEraseLast || this.editingElementId || this.openingNotebook) return;
    this.collabBusy = true;
    try {
      await this.announcePresence(nb, page);
      let trashed = null as number | null;
      const arrived = await store.pullPages(nb.handle, nb.pages, (insert) => {
        // The page on screen keeps its place, whatever its number is afterwards
        const shown = this.notebook === nb ? this.getCurrentPage() : null;
        if (shown) this.finishGesture();
        const before = nb.pages.slice();
        insert();
        if (before.some((p) => !nb.pages.includes(p))) this.pageListChanged = true;
        if (!shown) return;
        const at = nb.pages.indexOf(shown);
        if (at >= 0) this.currentPageIndex = at;
        else trashed = Math.min(before.indexOf(shown), nb.pages.length - 1);
      });
      if (trashed !== null && this.notebook === nb) {
        this.currentPageIndex = trashed;
        this.undoManager.clear();
        this.lassoTool.clearSelection();
        this.pdfSelection = null;
        this.updateSearchHighlights();
        this.fitPageToWidth();
        new Notice("The page you were on was moved to Trash on another device.");
        await this.preloadCurrentPageAssets();
      }
      if (arrived > 0 && this.notebook === nb) {
        new Notice(arrived === 1 ? "A new page arrived from another device." : `${arrived} new pages arrived from other devices.`);
        this.pageListChanged = true;
      }
      if (this.pageListChanged && this.notebook === nb && !this.editingElementId && this.activePointerId === null) {
        this.pageListChanged = false;
        this.rebuildWorkspace();
      }
      const changed = await store.pullChanges(nb.handle, page);
      if (this.showAuthors) this.devices = await store.listDevices(nb.handle.dirPath);
      if (changed && this.getCurrentPage() === page) {
        await this.preloadCurrentPageAssets();
        this.tileRenderer.markDirty();
      }
      if (changed || this.showAuthors) this.scheduleRender();
    } catch {
      // Files may be half-synced: the next look reads them again
    } finally {
      this.collabBusy = false;
    }
  }

  /** Tells the others where this device is, only when that changed, so it does not cause constant syncing. */
  private async announcePresence(nb: LoadedNotebook, page: PageData): Promise<void> {
    const device = this.plugin.store.collabDevice;
    if (!device) return;
    const last = this.lastPresence;
    const key = `${nb.handle.dirPath}|${device.name}|${device.color}`;
    if (last.name === key && (last.pageId === page.id || Date.now() - last.ms < 15_000)) return;
    this.lastPresence = { ms: Date.now(), pageId: page.id, name: key };
    await this.plugin.store.writePresence(nb.handle, page.id);
  }

  private openCollab(): void {
    const nb = this.notebook;
    if (!nb) return;
    new CollabModal(this.app, this.plugin, {
      devices: () => this.plugin.store.listDevices(nb.handle.dirPath),
      pages: nb.pages,
      showAuthors: this.showAuthors,
      onShowAuthors: (show) => {
        this.showAuthors = show;
        this.scheduleRender();
        void this.pullCollaborators();
      },
      onClosed: () => void this.pullCollaborators(),
    }).open();
  }

  /** A thin box in the device's color around what it added, with its name on the topmost item. */
  private drawAuthors(ctx: CanvasRenderingContext2D, page: PageData, dpr: number): void {
    const zoom = this.viewport.zoom;
    const byDevice = new Map<string, BoundingBox[]>();
    const add = (by: string | undefined, box: BoundingBox) => {
      if (!by) return;
      const boxes = byDevice.get(by);
      if (boxes) boxes.push(box);
      else byDevice.set(by, [box]);
    };
    for (const s of page.strokes) add(s.by, s.bbox);
    for (const e of page.elements) add(e.by, { minX: e.x, minY: e.y, maxX: e.x + e.width, maxY: e.y + e.height });
    ctx.save();
    ctx.setTransform(...this.viewport.canvasTransform(dpr));
    for (const [id, boxes] of byDevice) {
      const own = this.plugin.device.id === id ? this.plugin.device : undefined;
      const device = own ?? this.devices.find((d) => d.id === id);
      const color = device?.color ?? "#64748b";
      const name = device?.name ?? "Unknown device";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 / zoom;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      let top = boxes[0];
      for (const b of boxes) {
        ctx.rect(b.minX - 2, b.minY - 2, b.maxX - b.minX + 4, b.maxY - b.minY + 4);
        if (b.minY < top.minY) top = b;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      const size = 11 / zoom;
      ctx.font = `600 ${size}px sans-serif`;
      const w = ctx.measureText(name).width + size;
      const y = Math.max(0, top.minY - 3 - size * 1.5);
      ctx.fillStyle = color;
      ctx.fillRect(top.minX - 2, y, w, size * 1.5);
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(name, top.minX - 2 + size / 2, y + size * 0.78);
    }
    ctx.restore();
  }

  getNotebookDir(): string | null {
    return this.audienceOf ? null : this.notebook?.handle.dirPath ?? null;
  }

  getNotebookId(): string | null {
    return this.notebook?.handle.metadata.id ?? null;
  }

  /** Saves the open page and any running recording into this notebook, before it is left, renamed or moved. */
  async settleNotebook(): Promise<void> {
    for (const finish of [...this.windowDragCleanups]) finish();
    this.finishGesture();
    this.closeEditor();
    try {
      await this.finishRecordings();
    } finally {
      await this.saveOpenPage();
    }
  }

  /** The Library renamed or moved the open notebook: keep saving to where it is now. */
  async relocateNotebook(newDir: string): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    const fresh = await this.plugin.store.updateMetadata(newDir, () => undefined);
    nb.handle.metadata.title = fresh.title;
    nb.handle.metadata.folder = fresh.folder;
    nb.handle.dirPath = newDir;
    nb.handle.markdownPath = joinVaultPath(newDir, `${sanitizeFilename(fresh.title)}.note.md`);
    this.coverBgKey = "";
    this.rebuildWorkspace();
  }

  /** Stops running recordings and saves them in the notebook they belong to. */
  private async finishRecordings(): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    if (this.audioEngine.isRecording()) {
      const done = await this.audioEngine.stopRecording();
      if (done) await this.storeAudioRecording(nb, done).catch((err: unknown) => this.offerRetry("audio recording", err, () => this.storeAudioRecording(nb, done)));
    }
    if (this.videoRecorder.isRecording()) await this.stopVideoRecordingAndSave(false);
  }

  private async storeAudioRecording(nb: LoadedNotebook, done: CompletedRecording): Promise<AudioRecordingMeta> {
    if (!done.meta.pageTimeline) {
      // Not on a second try: by then the list may belong to the next recording
      if (this.recordingPageTimeline.length > 0) done.meta.pageTimeline = this.recordingPageTimeline;
      this.recordingPageTimeline = [];
    }
    const store = this.plugin.store;
    // A second try: the sound may already be in the vault, with only notebook.json missing it
    const known = nb.handle.metadata.audioRecordings.find((r) => r.id === done.meta.id);
    if (known) await store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
    const saved = known ?? (await store.saveAudioRecording(nb.handle, done.meta, done.bytes, done.extension));
    this.audioEngine.markSaved(done);
    await store.syncMarkdownBridge(nb.handle, nb.pages, nb.index);
    return saved;
  }

  /** A recording that could not be written stays in memory, with a notice to tap for another try. */
  private offerRetry(what: string, err: unknown, save: () => Promise<unknown>): void {
    const reason = err instanceof Error ? err.message : String(err);
    const message = createFragment();
    const text = message.createDiv({ text: `The ${what} could not be saved: ${reason}. Tap here to try again. It is lost if Obsidian closes first.` });
    new Notice(message, 0);
    // A tap anywhere closes the notice, so its edges have to try again too
    (text.closest(".notice") ?? text).addEventListener("click", () => {
      save().then(
        () => {
          new Notice(`Saved the ${what}.`);
          if (this.notebook) this.rebuildWorkspace();
        },
        (again: unknown) => this.offerRetry(what, again, save),
      );
    }, { once: true }); // A double tap must not save it twice
  }

  /**
   * Runs a change to the page list (add, duplicate, trash) and keeps showing the page the reader was
   * on, whose number may have changed.
   */
  private async changePageList(change: () => Promise<unknown>): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    await this.flushAutosave();
    const shown = this.getCurrentPage();
    await change();
    if (this.notebook !== nb) return;
    const at = shown ? nb.pages.indexOf(shown) : -1;
    if (at >= 0) {
      this.currentPageIndex = at;
      if (shown && this.plugin.store.hasUnsavedChanges(shown)) this.queueAutosave();
      return;
    }
    this.currentPageIndex = Math.max(0, Math.min(this.currentPageIndex, nb.pages.length - 1));
    this.lassoTool.clearSelection();
    this.undoManager.clear();
    this.pdfSelection = null;
    this.hoveredPdfLinkId = null;
    await this.preloadCurrentPageAssets();
    this.fitPageToWidth();
    this.tileRenderer.markDirty();
  }

  private getCurrentPage(): PageData | null {
    if (!this.notebook) return null;
    return this.notebook.pages[this.currentPageIndex] ?? null;
  }

  async onOpen(): Promise<void> {
    this.registerInterval(window.setInterval(() => void this.pullCollaborators(), 4000));
    this.listenToWindow(this.containerEl.win ?? window);
    if (typeof this.containerEl.onWindowMigrated === "function") {
      this.register(
        this.containerEl.onWindowMigrated((win) => {
          // Dragged into its own window or back: that window sends the key and resize events now
          this.rafId = null;
          this.listenToWindow(win);
          if (this.notebook) this.rebuildWorkspace();
        }),
      );
    }
    this.register(() => this.windowListeners?.abort());
    if (!this.notebook) {
      this.contentEl.empty();
      const empty = this.contentEl.createDiv({ cls: "ln-empty-state" });
      const logoBox = empty.createDiv({ cls: "ln-empty-logo" });
      appendIcon(logoBox, "logo", 56);
      empty.createEl("p", { text: "Open a notebook from the LibreNotes Library to start writing." });
      const btn = empty.createEl("button", { cls: "ln-cta-pill", attr: { type: "button" } });
      appendIcon(btn, "library", 15);
      btn.createSpan({ text: "Open Library" });
      btn.addEventListener("click", () => void this.plugin.openLibraryView());
    }
  }

  /** Listeners on the whole window this view is in. Replaces those on the window it was in before. */
  private listenToWindow(win: Window): void {
    this.windowListeners?.abort();
    this.windowListeners = new AbortController();
    const signal = this.windowListeners.signal;
    win.addEventListener("keydown", (ev) => this.handleKeyDown(ev), { signal });
    win.addEventListener("resize", () => this.resizeCanvas(), { signal });
    // Stylus debugger: record where press events land window-wide (capture phase), to spot a
    // platform redirecting S Pen contacts away from the canvas. No-op unless the debugger is on.
    // Move/up types too, so a copied log shows whether Android delivers the button-held pen as
    // mouse/touch events while its pen stream is silent (the ~1s delay before erasing starts).
    for (const type of [
      "pointerdown", "touchstart", "mousedown", "contextmenu", "selectstart",
      "pointermove", "pointerup", "pointercancel", "mousemove", "mouseup", "auxclick",
      "touchmove", "touchend", "touchcancel",
    ] as const) {
      win.addEventListener(type, (ev: Event) => this.logWindowEventForStylusDebug(ev), { signal, capture: true });
    }
    // Samsung S Pen: pressing the side button while hovering makes Android fire a mouse `contextmenu`
    // that lands on Obsidian's workspace, not the canvas. Keep it away from Obsidian.
    win.addEventListener("contextmenu", (ev) => this.swallowHoverBarrelContextMenu(ev), { signal, capture: true });
  }

  async onClose(): Promise<void> {
    if (this.audienceOf) {
      // Audience window: the notebook and caches belong to the presenter, so only detach
      const presenter = this.audienceOf;
      this.audienceOf = null;
      presenter.audienceViews.delete(this);
      this.audienceResizeObserver?.disconnect();
      this.audienceResizeObserver = null;
      if (this.rafId !== null) (this.canvasEl?.win ?? window).cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.notebook = null;
      if (presenter.instructorMode) presenter.rebuildWorkspace();
      return;
    }
    for (const v of [...this.audienceViews]) v.leaf.detach();
    this.audienceViews.clear();
    // Ends in-flight drags (removing their window listeners), saves the page and running recordings
    try {
      await this.settleNotebook();
    } catch (err) {
      new Notice(`LibreNotes could not save: ${err instanceof Error ? err.message : String(err)}`, 10000);
    }
    this.windowDragCleanups.clear();
    this.audioEngine.destroy();
    this.videoRecorder.destroy();
    if (this.videoRecTimerHandle !== null) {
      window.clearInterval(this.videoRecTimerHandle);
      this.videoRecTimerHandle = null;
    }
    this.pdfImporter.clearCache();
    this.pdfCanvasCache.clear();
    this.pdfThumbCache.clear();
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    if (this.playbackRafId !== null) window.cancelAnimationFrame(this.playbackRafId);
    if (this.instructorTimerHandle !== null) {
      window.clearInterval(this.instructorTimerHandle);
      this.instructorTimerHandle = null;
    }
    if (this.lectureRecTicker !== null) {
      window.clearInterval(this.lectureRecTicker);
      this.lectureRecTicker = null;
    }
  }

  // ─── Workspace UI Construction ─────────────────────────────────────────────

  private buildWorkspaceDom(): void {
    if (this.audienceOf) {
      this.buildAudienceDom();
      return;
    }
    const root = this.contentEl;
    const searchBox = root.querySelector<HTMLInputElement>(".ln-notebook-search");
    if (searchBox && searchBox === root.ownerDocument.activeElement) this.focusSearch = true;
    this.audioPlayBtn = null;
    root.empty();
    root.addClass("ln-canvas-root");
    if (this.plugin.settings.leftHandedMode) root.addClass("is-left-handed");
    if (this.instructorMode) root.addClass("is-instructor-mode");
    else root.removeClass("is-instructor-mode");

    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    // Instructor / Presenter Mode: distraction-free full-canvas teaching stage!
    if (this.instructorMode) {
      this.buildInstructorWorkspaceDom(root, page);
      return;
    }

    // 1. Minimalist Single-Row Pill-Grouped Header Bar
    const header = root.createDiv({ cls: "ln-topbar ln-topbar-minimal" });

    // Left Navigation Pill
    const leftPill = header.createDiv({ cls: "ln-pill-group" });
    const backBtn = leftPill.createEl("button", {
      cls: "ln-icon-btn",
      attr: { type: "button", title: "Back to Library", "aria-label": "Back to Library" },
    });
    appendIcon(backBtn, "back", 16);
    backBtn.addEventListener("click", () => {
      void this.flushAutosave().then(() => this.plugin.openLibraryView());
    });

    const pagesToggle = leftPill.createEl("button", {
      cls: `ln-icon-btn ln-icon-btn-labeled ${this.showPageSidebar ? "is-active" : ""}`,
      attr: { type: "button", title: "Pages & PDF Outline" },
    });
    appendIcon(pagesToggle, "pages", 15);
    pagesToggle.createSpan({ cls: "ln-mini-badge", text: `${this.currentPageIndex + 1}/${this.notebook.pages.length}` });
    pagesToggle.addEventListener("click", () => {
      this.showPageSidebar = !this.showPageSidebar;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const bmBtn = leftPill.createEl("button", {
      cls: `ln-icon-btn ${page.bookmark ? "is-active" : ""}`,
      attr: { type: "button", title: "Bookmark page", "aria-label": "Bookmark page" },
    });
    appendIcon(bmBtn, page.bookmark ? "bookmark-filled" : "bookmark", 15);
    bmBtn.addEventListener("click", () => {
      this.pdfAnnotator.toggleBookmark(page);
      this.queueAutosave();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const copyPageLinkBtn = leftPill.createEl("button", {
      cls: "ln-icon-btn",
      attr: {
        type: "button",
        title: "Copy Obsidian link to this page",
        "aria-label": "Copy Obsidian link to this page",
      },
    });
    appendIcon(copyPageLinkBtn, "wikilink", 15);
    copyPageLinkBtn.addEventListener("click", () => {
      this.copyPageLink(this.notebook!.handle, page);
    });

    if (this.navBackStack.length > 0 || this.navForwardStack.length > 0) {
      const navBackBtn = leftPill.createEl("button", {
        cls: "ln-icon-btn",
        attr: { type: "button", title: "Jump Back (Alt+←)", "aria-label": "Jump Back" },
      });
      appendIcon(navBackBtn, "back", 15);
      if (this.navBackStack.length === 0) navBackBtn.disabled = true;
      navBackBtn.addEventListener("click", () => void this.navigateHistoryBack());

      const navFwdBtn = leftPill.createEl("button", {
        cls: "ln-icon-btn",
        attr: { type: "button", title: "Jump Forward (Alt+→)", "aria-label": "Jump Forward" },
      });
      appendIcon(navFwdBtn, "forward", 15);
      if (this.navForwardStack.length === 0) navFwdBtn.disabled = true;
      navFwdBtn.addEventListener("click", () => void this.navigateHistoryForward());
    }

    // Center Minimalist Tools Pill: ONLY Pen Types | Visually Separate Highlighter | Core Tools
    if (!this.readOnlyMode) {
      const centerPill = header.createDiv({ cls: "ln-pill-group ln-pill-center" });

      // A) Pen Types ONLY (no duplicate color presets in top bar!)
      const penTypes: { brush: BrushType; icon: IconName; label: string }[] = [
        { brush: "fountain", icon: "fountain", label: "Fountain Pen" },
        { brush: "ballpoint", icon: "ballpoint", label: "Ballpoint Pen" },
        { brush: "pencil", icon: "pencil", label: "2B Graphite Pencil" },
        { brush: "felt", icon: "felt", label: "Felt Marker" },
        { brush: "brush", icon: "brush", label: "Calligraphy Brush" },
      ];

      const penTypeRow = centerPill.createDiv({ cls: "ln-pen-type-group" });
      for (const pt of penTypes) {
        const isActive = this.activeTool === "pen" && this.activeStyle.brush === pt.brush;
        const btn = penTypeRow.createEl("button", {
          cls: `ln-tool-btn ln-pen-type-btn ${isActive ? "is-active" : ""}`,
          attr: { type: "button", title: `${pt.label} (click again for colors & effects)`, "aria-label": pt.label },
        });
        appendIcon(btn, pt.icon, 16);
        if (isActive) {
          const swatch = btn.createSpan({ cls: "ln-pen-active-bar" });
          const eff = getInkEffectDef(this.activeStyle.effect);
          if (eff) swatch.style.background = eff.cssGradient;
          else swatch.style.backgroundColor = this.activeStyle.color;
        }
        btn.addEventListener("click", () => {
          if (isActive) {
            this.showPenPopover = !this.showPenPopover;
          } else {
            this.activeTool = "pen";
            this.activeStyle = {
              ...this.lastPenStyle,
              brush: pt.brush,
              opacity: pt.brush === "pencil" ? 0.88 : 1,
            };
            this.lastPenStyle = { ...this.activeStyle };
            this.showPenPopover = false;
            this.showStickerDrawer = false;
            this.lassoTool.clearSelection();
          }
          this.buildWorkspaceDom();
          this.resizeCanvas();
          this.scheduleRender();
        });
      }

      centerPill.createSpan({ cls: "ln-toolbar-sep" });

      // B) Visually Separated Highlighter Button (distinct chisel highlight pill)
      const isHlActive = this.activeTool === "highlighter";
      const hlBtn = centerPill.createEl("button", {
        cls: `ln-tool-btn ln-highlighter-btn ${isHlActive ? "is-active" : ""}`,
        attr: {
          type: "button",
          title: "Highlighter (click again for Chisel / Round / Straight & colors)",
          "aria-label": "Highlighter",
        },
      });
      appendIcon(hlBtn, "highlighter", 16);
      const hlBar = hlBtn.createSpan({ cls: "ln-hl-swatch-bar" });
      hlBar.style.backgroundColor = this.lastHighlighterStyle.color;
      hlBtn.addEventListener("click", () => {
        if (isHlActive) {
          this.showPenPopover = !this.showPenPopover;
        } else {
          this.activeTool = "highlighter";
          this.activeStyle = { ...this.lastHighlighterStyle };
          this.showPenPopover = false;
          this.showStickerDrawer = false;
          this.lassoTool.clearSelection();
        }
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });

      centerPill.createSpan({ cls: "ln-toolbar-sep" });

      // C) Core Creative & STEM Tools
      const addToolBtn = (tool: ActiveTool, icon: IconName, label: string) => {
        const btn = centerPill.createEl("button", {
          cls: `ln-tool-btn ${this.activeTool === tool ? "is-active" : ""}`,
          attr: { type: "button", title: label, "aria-label": label },
        });
        appendIcon(btn, icon, 16);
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

      addToolBtn("eraser", "eraser", "Eraser (E)");
      addToolBtn("lasso", "lasso", "Lasso Select / Convert (L)");
      addToolBtn("shape", "shapes", "Auto-Shape");
      if (page.pdfBackground) {
        addToolBtn("pdf-text", "text-select", "Select PDF text — copy, highlight, underline or strike it out");
      }

      const rulerBtn = centerPill.createEl("button", {
        cls: `ln-tool-btn ${this.rulerTool.getState().visible ? "is-active" : ""}`,
        attr: { type: "button", title: "Toggle Interactive Ruler (R) — drag middle to move, drag ends to rotate", "aria-label": "Ruler" },
      });
      appendIcon(rulerBtn, "ruler", 16);
      rulerBtn.addEventListener("click", () => {
        const center = this.getViewportCenterWorld(page);
        this.rulerTool.toggle(center.x, center.y);
        this.tileRenderer.markDirty();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });

      addToolBtn("tape", "tape", "Study Tape — click & drag to draw tape over answers");
      addToolBtn("text", "text", "Interactive Text Box (T)");
      addToolBtn("sticky", "sticky", "Interactive Sticky Note");
      addToolBtn("latex", "sigma", "Insert / Edit LaTeX Equation");

      const calcBtn = centerPill.createEl("button", {
        cls: `ln-tool-btn ${this.showCalculator ? "is-active" : ""}`,
        attr: { type: "button", title: "Scientific Calculator", "aria-label": "Calculator" },
      });
      appendIcon(calcBtn, "calculator", 16);
      calcBtn.addEventListener("click", () => {
        this.showCalculator = !this.showCalculator;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });

      addToolBtn("sticker", "sticker", "Stickers & Realistic Torn Paper");

      const stampBtn = centerPill.createEl("button", {
        cls: `ln-tool-btn ${this.showStampPanel ? "is-active" : ""}`,
        attr: { type: "button", title: "Stamps: checkmark, star, arrow and your own", "aria-label": "Stamps" },
      });
      appendIcon(stampBtn, "stamp", 16);
      stampBtn.addEventListener("click", () => {
        this.showStampPanel = !this.showStampPanel;
        if (this.showStampPanel) this.showStickerDrawer = false;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
      addToolBtn("wikilink", "wikilink", "Obsidian [[Wikilink]]");
      addToolBtn("pan", "hand", "Pan / Hand");
    }

    // Right Utility Pill (+ Insert Page/Image/PDF, Page Options, Read Mode, Export, Search)
    const rightPill = header.createDiv({ cls: "ln-pill-group" });

    if (!this.readOnlyMode) {
      const addBtn = rightPill.createEl("button", {
        cls: `ln-icon-btn ${this.showInsertMenu ? "is-active" : ""}`,
        attr: {
          type: "button",
          title: "Add Page (choose template), Add Image, or Import PDF",
          "aria-label": "Add Page, Image, or PDF",
        },
      });
      appendIcon(addBtn, "plus", 16);
      addBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.showInsertMenu = !this.showInsertMenu;
        if (this.showInsertMenu) {
          this.showPenPopover = false;
          this.insertPaperTint = page.template.paperTint === "custom" ? "cream" : page.template.paperTint;
        }
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });

      const optsBtn = rightPill.createEl("button", {
        cls: `ln-icon-btn ${this.showPageOptions || this.audioEngine.isRecording() ? "is-active" : ""}`,
        attr: { type: "button", title: "Page Paper, Audio, Palm Rejection, Laser & History", "aria-label": "Page & Studio Options" },
      });
      appendIcon(optsBtn, "sliders", 16);
      optsBtn.addEventListener("click", () => {
        this.showPageOptions = !this.showPageOptions;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    const readBtn = rightPill.createEl("button", {
      cls: `ln-icon-btn ${this.readOnlyMode ? "is-active" : ""}`,
      attr: {
        type: "button",
        title: this.readOnlyMode ? "Exit Read Mode" : "Minimalist Read Mode",
        "aria-label": "Read Mode",
      },
    });
    appendIcon(readBtn, "read", 16);
    readBtn.addEventListener("click", () => {
      this.readOnlyMode = !this.readOnlyMode;
      if (this.readOnlyMode) {
        this.showPenPopover = false;
        this.showStickerDrawer = false;
        this.showPageOptions = false;
        this.closeEditor();
      }
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    if (this.videoRecorder.isRecording()) {
      const activeRecBtn = rightPill.createEl("button", {
        cls: "ln-instructor-rec-btn is-recording",
        attr: {
          type: "button",
          title: "Stop Lecture Video Recording & Save .webm to Vault",
        },
      });
      activeRecBtn.createSpan({ cls: "ln-rec-dot" });
      activeRecBtn.createSpan({ text: "Stop" });
      this.videoRecTimeEl = activeRecBtn.createSpan({
        cls: "ln-rec-time",
        text: this.formatDurationMs(this.videoRecorder.getElapsedMs()),
      });
      activeRecBtn.addEventListener("click", () => void this.toggleVideoRecording());
    }

    const instructorBtn = rightPill.createEl("button", {
      cls: "ln-icon-btn",
      attr: {
        type: "button",
        title: "Instructor / Presentation Mode (Laser, Spotlight, Lecture Timer, Clean Board)",
        "aria-label": "Instructor Mode",
      },
    });
    appendIcon(instructorBtn, "presentation", 16);
    instructorBtn.addEventListener("click", () => {
      this.enterInstructorMode();
    });

    const exportBtn = rightPill.createEl("button", {
      cls: "ln-icon-btn",
      attr: { type: "button", title: "Export notebook (PDF, SVG, Markdown…)", "aria-label": "Export" },
    });
    appendIcon(exportBtn, "export", 16);
    exportBtn.addEventListener("click", () => {
      new ExportNotebookModal(this.app, this.plugin, this.notebook!, page).open();
    });

    const searchBtn = rightPill.createEl("button", {
      cls: `ln-icon-btn ${this.showSearchBar ? "is-active" : ""}`,
      attr: { type: "button", title: "Search notebook (Ctrl+F)", "aria-label": "Search" },
    });
    appendIcon(searchBtn, "search", 16);
    searchBtn.addEventListener("click", () => {
      this.showSearchBar = !this.showSearchBar;
      this.focusSearch = this.showSearchBar;
      this.updateSearchHighlights();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    // Lecture bar: course, previous/next lecture, quick markers, record, overview
    if (this.notebook.handle.metadata.lecture) {
      this.renderLectureBar(root);
    }

    // 2. Contextual Sub-bars (only shown when explicitly toggled or tool active!)
    if (!this.readOnlyMode && this.showPageOptions) {
      this.renderPageOptionsBar(root, page);
    }
    if (!this.readOnlyMode && this.activeTool === "eraser") {
      this.renderEraserOptionsBar(root);
    }
    if (!this.readOnlyMode && this.activeTool === "tape") {
      this.renderTapeOptionsBar(root);
    }
    if (!this.readOnlyMode && this.activeTool === "lasso" && this.lassoTool.hasSelection()) {
      this.renderLassoActionBar(root, page);
    }
    if (!this.readOnlyMode && this.rulerTool.getState().visible) {
      this.renderRulerBar(root);
    }
    if (this.notebook.handle.metadata.audioRecordings.length > 0 || this.audioEngine.isRecording()) {
      this.renderAudioPlaybackBar(root);
    }
    if (this.showSearchBar) {
      this.renderInNotebookSearchBar(root);
    }

    // 3. Main Body (Optional Page Navigator Sidebar + Interactive Canvas Stage + Optional Calculator)
    const body = root.createDiv({ cls: "ln-workspace-body" });

    if (this.showPageSidebar) {
      this.renderPageNavigatorSidebar(body);
    }

    this.stageEl = body.createDiv({ cls: "ln-canvas-stage" });

    // Minimalist Floating Vertical Left Dock (Undo/Redo + Separate Favorite Pens & Highlighters!)
    if (!this.readOnlyMode) {
      const favDock = this.stageEl.createDiv({ cls: "ln-fav-pens-dock" });

      const dockUndo = favDock.createEl("button", {
        cls: "ln-dock-mini-btn",
        attr: { type: "button", title: "Undo (Ctrl+Z)", "aria-label": "Undo" },
      });
      appendIcon(dockUndo, "undo", 14);
      dockUndo.addEventListener("click", () => this.performUndo());

      const dockRedo = favDock.createEl("button", {
        cls: "ln-dock-mini-btn",
        attr: { type: "button", title: "Redo (Ctrl+Shift+Z)", "aria-label": "Redo" },
      });
      appendIcon(dockRedo, "redo", 14);
      dockRedo.addEventListener("click", () => this.performRedo());

      favDock.createDiv({ cls: "ln-dock-sep" });

      const penPresets = this.plugin.settings.penPresets.filter(
        (p) => !p.style.brush.startsWith("highlighter"),
      );
      const hlPresets = this.plugin.settings.penPresets.filter((p) =>
        p.style.brush.startsWith("highlighter"),
      );

      const renderDockPresetSlot = (preset: PenPreset, isHl: boolean, groupList: PenPreset[]) => {
        const active =
          (isHl ? this.activeTool === "highlighter" : this.activeTool === "pen") &&
          this.plugin.settings.activePresetId === preset.id;

        const row = favDock.createDiv({
          cls: `ln-fav-3d-row ${this.editingFavDock ? "is-editing" : ""}`,
        });

        const btn = row.createEl("button", {
          cls: `ln-fav-3d-btn ${isHl ? "ln-fav-3d-hl" : ""} ${active ? "is-active" : ""}`,
          attr: {
            type: "button",
            draggable: "true",
            title: `${preset.name} (${preset.style.brush}, ${preset.style.width}pt) — drag to reorder`,
            "aria-label": preset.name,
          },
        });
        append3dPenIcon(btn, preset.style.brush, preset.style.color, preset.style.effect);

        // Drag-and-drop reorder across presets in the dock
        btn.addEventListener("dragstart", (ev) => {
          this.draggedPresetId = preset.id;
          btn.addClass("is-dragging");
          ev.dataTransfer?.setData("text/plain", preset.id);
        });
        btn.addEventListener("dragend", () => {
          this.draggedPresetId = null;
          btn.removeClass("is-dragging");
          favDock.querySelectorAll(".is-drag-target").forEach((el) => el.removeClass("is-drag-target"));
        });
        row.addEventListener("dragover", (ev) => {
          if (!this.draggedPresetId || this.draggedPresetId === preset.id) return;
          ev.preventDefault();
          row.addClass("is-drag-target");
        });
        row.addEventListener("dragleave", () => row.removeClass("is-drag-target"));
        row.addEventListener("drop", (ev) => void (async () => {
          ev.preventDefault();
          row.removeClass("is-drag-target");
          const srcId = this.draggedPresetId || ev.dataTransfer?.getData("text/plain");
          if (!srcId || srcId === preset.id) return;
          await this.reorderPreset(srcId, preset.id);
        })());

        // Right-click opens Dock Edit Mode quickly
        btn.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          this.editingFavDock = !this.editingFavDock;
          this.buildWorkspaceDom();
          this.resizeCanvas();
        });

        btn.addEventListener("click", () => {
          if (this.editingFavDock) return;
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

        if (this.editingFavDock) {
          const idxInGroup = groupList.findIndex((p) => p.id === preset.id);
          const ctrls = row.createDiv({ cls: "ln-dock-edit-ctrls" });

          const upBtn = ctrls.createEl("button", {
            cls: "ln-dock-ctrl-btn",
            text: "↑",
            attr: { type: "button", title: "Move up", "aria-label": "Move up" },
          });
          if (idxInGroup <= 0) upBtn.disabled = true;
          upBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (idxInGroup > 0) {
              void this.reorderPreset(preset.id, groupList[idxInGroup - 1].id);
            }
          });

          const downBtn = ctrls.createEl("button", {
            cls: "ln-dock-ctrl-btn",
            text: "↓",
            attr: { type: "button", title: "Move down", "aria-label": "Move down" },
          });
          if (idxInGroup >= groupList.length - 1) downBtn.disabled = true;
          downBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (idxInGroup < groupList.length - 1) {
              void this.reorderPreset(preset.id, groupList[idxInGroup + 1].id);
            }
          });

          const delBtn = ctrls.createEl("button", {
            cls: "ln-dock-ctrl-btn is-danger",
            text: "×",
            attr: { type: "button", title: "Delete preset", "aria-label": "Delete preset" },
          });
          if (this.plugin.settings.penPresets.length <= 1) delBtn.disabled = true;
          delBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            void this.deletePreset(preset.id);
          });
        }
      };

      for (const preset of penPresets) {
        renderDockPresetSlot(preset, false, penPresets);
      }

      if (hlPresets.length > 0) {
        favDock.createDiv({ cls: "ln-dock-sep" });
        for (const preset of hlPresets) {
          renderDockPresetSlot(preset, true, hlPresets);
        }
      }

      favDock.createDiv({ cls: "ln-dock-sep" });

      const addFavBtn = favDock.createEl("button", {
        cls: "ln-fav-nib-btn ln-fav-add-btn",
        attr: {
          type: "button",
          title: "Save current pen or highlighter style as Favorite",
          "aria-label": "Save Favorite Preset",
        },
      });
      appendIcon(addFavBtn, "plus", 14);
      addFavBtn.addEventListener("click", () => void (async () => {
        const isHl = this.activeStyle.brush.startsWith("highlighter");
        const newPreset: PenPreset = {
          id: generateId("preset"),
          name: `${isHl ? "Highlighter" : "Pen"} ${this.plugin.settings.penPresets.length + 1}`,
          isFavorite: true,
          style: { ...this.activeStyle },
        };
        this.plugin.settings.penPresets.push(newPreset);
        this.plugin.settings.activePresetId = newPreset.id;
        await this.plugin.saveSettings();
        new Notice(`Saved "${newPreset.name}" to dock.`);
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      })());

      const editDockBtn = favDock.createEl("button", {
        cls: `ln-dock-mini-btn ${this.editingFavDock ? "is-active" : ""}`,
        attr: {
          type: "button",
          title: this.editingFavDock ? "Done reordering / deleting" : "Reorder or delete favorite pens",
          "aria-label": "Reorder or delete favorite pens",
        },
      });
      appendIcon(editDockBtn, this.editingFavDock ? "check" : "edit", 14);
      editDockBtn.addEventListener("click", () => {
        this.editingFavDock = !this.editingFavDock;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
      // More than 12 favorites outgrow an ordinary laptop window
      favDock.toggleClass("is-long", favDock.childElementCount >= 19);
    }

    this.canvasEl = this.stageEl.createEl("canvas", { cls: "ln-canvas" });
    this.canvasEl.addClass("ln-touch-none");
    this.bindCanvasEvents(this.canvasEl);

    // Interactive on-canvas overlay layer for live Text / Sticky Note / LaTeX editors
    this.overlayLayerEl = this.stageEl.createDiv({ cls: "ln-canvas-overlay-layer" });
    this.renderInteractiveEditorOverlay();

    // Slide-over Scientific Calculator panel
    if (this.showCalculator) {
      this.calculatorPanel.mount(this.stageEl);
    }

    // Optional S Pen / Stylus Live Hardware Transition Recorder HUD (controlled by Troubleshooting toggle or sliders bar)
    const debugActive = this.showSpenDebugHud || Boolean(this.plugin.settings.stylus.showStylusDebugger);
    if (debugActive) {
      const hud = this.stageEl.createDiv({ cls: "ln-spen-debug-hud" });
      this.spenDebugEl = hud;
      const hudHead = hud.createDiv({ cls: "ln-spen-debug-head" });
      hudHead.createSpan({ cls: "ln-spen-debug-title", text: "STYLUS DEBUG (Offline)" });
      const hudBtns = hudHead.createDiv({ cls: "ln-spen-debug-btns" });

      const copyBtn = hudBtns.createEl("button", {
        cls: "ln-spen-debug-btn",
        text: "Copy",
        attr: { type: "button" },
      });
      copyBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      copyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const header = `librenotes-stylus-log zeroPressureBarrelQuirk=${this.stylusManager.isZeroPressureBarrelQuirkEnabled()}`;
        const text = this.spenDebugLog.length
          ? [header, ...this.spenDebugLog].join("\n")
          : "No stylus events captured yet.";
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          void navigator.clipboard.writeText(text).then(() => new Notice("Copied S Pen log!"));
        } else {
          new Notice(text, 6000);
        }
      });

      const clrBtn = hudBtns.createEl("button", {
        cls: "ln-spen-debug-btn",
        text: "Clear",
        attr: { type: "button" },
      });
      clrBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      clrBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.spenDebugLog = [];
        this.spenLastLogMs = null;
        this.spenSkippedSamples = 0;
        this.spenLastSignature = "";
        this.renderSpenDebugLog();
      });

      this.spenDebugLiveEl = hud.createDiv({
        cls: "ln-spen-debug-live",
        text: "Hover, hold S Pen button, touch, move, release…",
      });
      this.spenDebugHistoryEl = hud.createDiv({ cls: "ln-spen-debug-history" });
      this.renderSpenDebugLog();
    } else {
      this.spenDebugEl = null;
      this.spenDebugLiveEl = null;
      this.spenDebugHistoryEl = null;
    }

    // Floating Noteshelf-style sticker & heading picker with live thumbnails
    if (!this.readOnlyMode && this.showStickerDrawer) {
      this.renderStickerPanel(this.stageEl);
    }

    if (!this.readOnlyMode && this.showStampPanel) {
      this.renderStampPanel(this.stageEl);
    }

    // Floating sleek Pen / Highlighter Studio Popover Card
    if (!this.readOnlyMode && this.showPenPopover) {
      this.renderPenCustomizerBar(this.stageEl);
    }

    // Floating Add Page (all page types) + Add Image + Import PDF Popover Card
    if (!this.readOnlyMode && this.showInsertMenu) {
      this.renderInsertPagePopover(this.stageEl, page);
    }

    // 4. Floating Bottom Page & Zoom Pill
    const bottomBar = this.stageEl.createDiv({ cls: "ln-bottom-pill" });
    const prevBtn = bottomBar.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Previous page", "aria-label": "Previous page" },
    });
    appendIcon(prevBtn, "chevron-left", 15);
    prevBtn.addEventListener("click", () => void this.goToPage(this.currentPageIndex - 1));

    const pageTitleLabel =
      page.template.kind === "cover"
        ? `Cover · 1 / ${this.notebook.pages.length}`
        : `Page ${this.currentPageIndex + 1} / ${this.notebook.pages.length}`;
    bottomBar.createSpan({ cls: "ln-page-counter", text: pageTitleLabel });

    const nextBtn = bottomBar.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Next page", "aria-label": "Next page" },
    });
    appendIcon(nextBtn, "chevron-right", 15);
    nextBtn.addEventListener("click", () => void this.goToPage(this.currentPageIndex + 1));

    const addPageBtn = bottomBar.createEl("button", {
      cls: "ln-btn-sm",
      attr: { type: "button", title: "Add new page after current" },
    });
    appendIcon(addPageBtn, "plus", 13);
    addPageBtn.createSpan({ text: "Page" });
    addPageBtn.addEventListener("click", () => void (async () => {
      const nb = this.notebook!;
      const insertIndex = this.currentPageIndex + 1;
      await this.changePageList(() => this.plugin.store.addPage(nb.handle, nb.pages, { insertIndex }));
      await this.goToPage(this.currentPageIndex + 1);
    })());

    const zoomOutBtn = bottomBar.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Zoom out", "aria-label": "Zoom out" },
    });
    appendIcon(zoomOutBtn, "minus", 14);
    zoomOutBtn.addEventListener("click", () => {
      if (!this.stageEl) return;
      this.viewport.zoomByFactor(0.85, this.stageEl.clientWidth * 0.5, this.stageEl.clientHeight * 0.5);
      this.scheduleRender();
    });

    const fitBtn = bottomBar.createEl("button", {
      cls: "ln-btn-sm",
      text: "Fit",
      attr: { type: "button", title: "Fit page to width" },
    });
    fitBtn.addEventListener("click", () => {
      this.fitPageToWidth();
      this.scheduleRender();
    });

    const zoomInBtn = bottomBar.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Zoom in", "aria-label": "Zoom in" },
    });
    appendIcon(zoomInBtn, "plus", 14);
    zoomInBtn.addEventListener("click", () => {
      if (!this.stageEl) return;
      this.viewport.zoomByFactor(1.18, this.stageEl.clientWidth * 0.5, this.stageEl.clientHeight * 0.5);
      this.scheduleRender();
    });

    this.resizeCanvas();
  }

  private enterInstructorMode(): void {
    this.instructorMode = true;
    this.readOnlyMode = false;
    this.showPageSidebar = false;
    this.showPenPopover = false;
    this.showInsertMenu = false;
    this.showPageOptions = false;
    this.showStickerDrawer = false;
    this.showSearchBar = false;
    this.editingFavDock = false;
    this.closeEditor();
    this.buildWorkspaceDom();
    this.fitPageToWidth();
    this.tileRenderer.markDirty();
    this.scheduleRender();
    new Notice("Instructor Mode active — press Esc or Exit to return.");
  }

  private exitInstructorMode(): void {
    if (this.videoRecorder.isRecording()) {
      void this.stopVideoRecordingAndSave(true);
    }
    this.instructorMode = false;
    this.instructorSpotlight = false;
    this.reveal = null;
    this.showPresenterNotes = false;
    this.spotlightScreenPos = null;
    this.stopInstructorTimer();
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.fitPageToWidth();
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private formatLectureTimer(): string {
    const mins = Math.floor(this.instructorElapsedSec / 60);
    const secs = this.instructorElapsedSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  private toggleInstructorTimer(): void {
    if (this.instructorTimerRunning) {
      this.stopInstructorTimer();
    } else {
      this.instructorTimerRunning = true;
      this.instructorTimerHandle = window.setInterval(() => {
        this.instructorElapsedSec++;
        if (this.instructorTimerEl) {
          this.instructorTimerEl.setText(this.formatLectureTimer());
        }
      }, 1000);
    }
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private stopInstructorTimer(): void {
    this.instructorTimerRunning = false;
    if (this.instructorTimerHandle !== null) {
      window.clearInterval(this.instructorTimerHandle);
      this.instructorTimerHandle = null;
    }
  }

  private buildInstructorWorkspaceDom(root: HTMLElement, page: PageData): void {
    const nb = this.notebook!;
    // Revealing carries over to each new page: its ink starts hidden too
    if (this.reveal && this.reveal.pageId !== page.id) {
      this.startReveal(page, true);
      this.tileRenderer.markDirty();
    }
    const body = root.createDiv({ cls: "ln-workspace-body" });
    this.stageEl = body.createDiv({ cls: "ln-canvas-stage" });

    // Compact Floating Top Instructor Bar (Timer + Pen/Highlighter/Laser/Spotlight/Eraser + Page Nav + Exit)
    const bar = this.stageEl.createDiv({ cls: "ln-instructor-pill" });

    // Private presenter notes: a DOM panel, so never part of the canvas, exports or video recordings
    const lectureInfo = nb.handle.metadata.lecture;
    if (this.showPresenterNotes && lectureInfo) {
      const panel = this.stageEl.createDiv({ cls: "ln-presenter-notes" });
      const head = panel.createDiv({ cls: "ln-presenter-notes-head" });
      head.createSpan({ text: `Private notes · page ${this.currentPageIndex + 1}` });
      const close = head.createEl("button", { cls: "ln-icon-btn", attr: { type: "button", "aria-label": "Hide notes" } });
      appendIcon(close, "minus", 14);
      close.addEventListener("click", () => {
        this.showPresenterNotes = false;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
      const ta = panel.createEl("textarea", {
        cls: "ln-presenter-notes-text",
        attr: { placeholder: "Only you see this: what to ask, what to stress, the next example…" },
      });
      ta.value = lectureInfo.presenterNotes?.[page.id] ?? "";
      ta.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      ta.addEventListener("keydown", (ev) => ev.stopPropagation());
      ta.addEventListener("change", () => {
        lectureInfo.presenterNotes ??= {};
        if (ta.value.trim()) lectureInfo.presenterNotes[page.id] = ta.value.slice(0, 20000);
        else delete lectureInfo.presenterNotes[page.id];
        void this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
      });
      const nextNote = nb.pages[this.currentPageIndex + 1] ? lectureInfo.presenterNotes?.[nb.pages[this.currentPageIndex + 1].id] : undefined;
      if (nextNote) panel.createDiv({ cls: "ln-presenter-notes-next", text: `Next page: ${nextNote.split("\n")[0].slice(0, 140)}` });
    }

    // Live lecture timer
    const timerBtn = bar.createEl("button", {
      cls: `ln-instructor-timer ${this.instructorTimerRunning ? "is-running" : ""}`,
      attr: { type: "button", title: "Click to Start/Pause lecture timer (double-click to reset)" },
    });
    appendIcon(timerBtn, "clock", 13);
    this.instructorTimerEl = timerBtn.createSpan({ text: this.formatLectureTimer() });
    timerBtn.addEventListener("click", () => this.toggleInstructorTimer());
    timerBtn.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      this.stopInstructorTimer();
      this.instructorElapsedSec = 0;
      this.buildWorkspaceDom();
      this.resizeCanvas();
    });

    // One-tap lossless recording (vector ink replay + WAV)
    const isRec = this.audioEngine.isRecording();
    const recBtn = bar.createEl("button", {
      cls: `ln-instructor-rec ${isRec ? "is-recording" : ""}`,
      attr: {
        type: "button",
        title: isRec ? "Stop recording" : "Record losslessly: vector ink replay + uncompressed WAV audio",
      },
    });
    if (isRec) {
      recBtn.createSpan({ cls: "ln-rec-dot" });
      this.lectureRecTimeEl = recBtn.createSpan({ text: formatClock(this.audioEngine.getRecordingElapsedMs()) });
    } else {
      appendIcon(recBtn, "mic", 14);
      recBtn.createSpan({ text: "Record" });
      this.lectureRecTimeEl = null;
    }
    recBtn.addEventListener("click", () => {
      if (this.audioEngine.isRecording()) void this.toggleAudioRecording();
      else void this.startAudioRecordingWithConfig({ micDeviceId: this.preferredMicDeviceId, lossless: true });
    });
    this.syncLectureRecTicker();

    bar.createSpan({ cls: "ln-toolbar-sep" });

    const addInstTool = (
      icon: IconName,
      title: string,
      active: boolean,
      onClick: () => void,
    ) => {
      const b = bar.createEl("button", {
        cls: `ln-icon-btn ${active ? "is-active" : ""}`,
        attr: { type: "button", title, "aria-label": title },
      });
      appendIcon(b, icon, 16);
      b.addEventListener("click", onClick);
    };

    addInstTool("pen", "Write with Pen", this.activeTool === "pen", () => {
      this.activeTool = "pen";
      this.activeStyle = { ...this.lastPenStyle };
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    addInstTool("highlighter", "Highlight", this.activeTool === "highlighter", () => {
      this.activeTool = "highlighter";
      this.activeStyle = { ...this.lastHighlighterStyle };
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    addInstTool("laser", "Laser Pointer (fading red beam)", this.activeTool === "laser", () => {
      this.activeTool = "laser";
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    addInstTool(
      "spotlight",
      "Equation Spotlight (dims background & highlights pointer)",
      this.instructorSpotlight,
      () => {
        this.instructorSpotlight = !this.instructorSpotlight;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      },
    );

    addInstTool("eraser", "Eraser", this.activeTool === "eraser", () => {
      this.activeTool = "eraser";
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    addInstTool("undo", "Undo", false, () => this.performUndo());

    // Step-by-step reveal of a prepared derivation (stroke groups appear one by one)
    addInstTool("lightbulb", this.reveal ? "Stop revealing (show everything)" : "Reveal step by step: hide this page's ink, then show it one group at a time", Boolean(this.reveal), () => {
      if (this.reveal) this.reveal = null;
      else this.startReveal(page);
      this.tileRenderer.markDirty();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });
    if (this.reveal && this.reveal.pageId === page.id) {
      const left = this.reveal.groups.length - this.reveal.shown;
      const nextBtn = bar.createEl("button", {
        cls: "ln-btn-sm ln-reveal-next",
        attr: { type: "button", title: "Show the next step (Space)" },
      });
      nextBtn.setText(left > 0 ? `Next step (${left})` : "All shown");
      nextBtn.disabled = left <= 0;
      nextBtn.addEventListener("click", () => this.revealNextStep());
    }
    if (!Platform.isMobile) {
      addInstTool(
        "video",
        this.audienceViews.size > 0
          ? "Close the audience window"
          : "Audience window for a second screen or projector: shows only the board, while your notes and tools stay here",
        this.audienceViews.size > 0,
        () => void this.toggleAudienceWindow(),
      );
    }
    if (nb.handle.metadata.lecture) {
      addInstTool("sticky", "Private notes for this page (only on your screen, never on the board or in recordings)", this.showPresenterNotes, () => {
        this.showPresenterNotes = !this.showPresenterNotes;
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    bar.createSpan({ cls: "ln-toolbar-sep" });

    // Page navigation & quick blank board page
    addInstTool("chevron-left", "Previous Page", false, () => void this.goToPage(this.currentPageIndex - 1));
    bar.createSpan({
      cls: "ln-instructor-page-num",
      text: `${this.currentPageIndex + 1} / ${nb.pages.length}`,
    });
    addInstTool("chevron-right", "Next Page", false, () => void this.goToPage(this.currentPageIndex + 1));

    addInstTool("plus", "Insert Blank Whiteboard Page", false, () => {
      void this.plugin.store
        .addPage(nb.handle, nb.pages, {
          insertIndex: this.currentPageIndex + 1,
          template: { kind: "blank", paperTint: page.template.paperTint },
        })
        .then(() => this.goToPage(this.currentPageIndex + 1));
    });

    const isVideoRec = this.videoRecorder.isRecording();
    const vidRecBtn = bar.createEl("button", {
      cls: `ln-instructor-rec-btn ${isVideoRec ? "is-recording" : ""}`,
      attr: {
        type: "button",
        title: isVideoRec
          ? "Stop Lecture Video Recording & Save .webm to Vault"
          : "Record Lecture Video (Canvas + Mic → Vault .webm)",
      },
    });
    if (isVideoRec) {
      vidRecBtn.createSpan({ cls: "ln-rec-dot" });
      vidRecBtn.createSpan({ text: "Stop" });
      this.videoRecTimeEl = vidRecBtn.createSpan({
        cls: "ln-rec-time",
        text: this.formatDurationMs(this.videoRecorder.getElapsedMs()),
      });
      const eq = vidRecBtn.createSpan({ cls: "ln-live-eq" });
      this.videoRecLevelBars = [
        eq.createSpan({ cls: "ln-live-eq-bar" }),
        eq.createSpan({ cls: "ln-live-eq-bar" }),
        eq.createSpan({ cls: "ln-live-eq-bar" }),
      ];
    } else {
      this.videoRecTimeEl = null;
      this.videoRecLevelBars = [];
      appendIcon(vidRecBtn, "video", 14);
      vidRecBtn.createSpan({ text: "Rec" });
    }
    vidRecBtn.addEventListener("click", () => void this.toggleVideoRecording());

    bar.createSpan({ cls: "ln-toolbar-sep" });

    const exitBtn = bar.createEl("button", {
      cls: "ln-instructor-exit-btn",
      text: "Exit",
      attr: { type: "button", title: "Exit Instructor Mode (Esc)" },
    });
    exitBtn.addEventListener("click", () => this.exitInstructorMode());

    // Compact Left 3D Pen Dock for instant color switching mid-lecture
    const favDock = this.stageEl.createDiv({ cls: "ln-fav-pens-dock" });
    const penPresets = this.plugin.settings.penPresets.slice(0, 8);
    for (const preset of penPresets) {
      const isHl = preset.style.brush.startsWith("highlighter");
      const active =
        (isHl ? this.activeTool === "highlighter" : this.activeTool === "pen") &&
        this.plugin.settings.activePresetId === preset.id;
      const btn = favDock.createEl("button", {
        cls: `ln-fav-3d-btn ${isHl ? "ln-fav-3d-hl" : ""} ${active ? "is-active" : ""}`,
        attr: { type: "button", title: preset.name, "aria-label": preset.name },
      });
      append3dPenIcon(btn, preset.style.brush, preset.style.color, preset.style.effect);
      btn.addEventListener("click", () => {
        this.selectPreset(preset);
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    this.canvasEl = this.stageEl.createEl("canvas", { cls: "ln-canvas" });
    this.canvasEl.addClass("ln-touch-none");
    this.bindCanvasEvents(this.canvasEl);

    this.overlayLayerEl = this.stageEl.createDiv({ cls: "ln-canvas-overlay-layer" });
    this.resizeCanvas();
  }

  private getViewportCenterWorld(page: PageData): Point2D {
    if (this.stageEl && this.stageEl.clientWidth > 0 && this.stageEl.clientHeight > 0) {
      return this.viewport.screenToWorld(
        this.stageEl.clientWidth * 0.5,
        this.stageEl.clientHeight * 0.45,
      );
    }
    return { x: page.width * 0.5, y: page.height * 0.45 };
  }

  private renderPageOptionsBar(root: HTMLElement, page: PageData): void {
    const bar = root.createDiv({ cls: "ln-subbar ln-studio-options-bar" });

    // Paper template & tint
    const tplSelect = bar.createEl("select", {
      cls: "ln-compact-select",
      attr: { title: "Page template" },
    });
    for (const t of TEMPLATE_CATALOG) {
      const opt = tplSelect.createEl("option", { value: t.kind, text: t.name });
      if (page.template.kind === t.kind) opt.selected = true;
    }
    tplSelect.addEventListener("change", () => void (async () => {
      page.template.kind = tplSelect.value as TemplateKind;
      await this.preloadCurrentPageAssets();
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    })());

    const tintSelect = bar.createEl("select", {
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

    const collabBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${this.plugin.settings.collabEnabled ? "is-active" : ""}`,
      text: "Collaborate",
      attr: { type: "button", title: "Work together through the synced vault, device names, who wrote what" },
    });
    collabBtn.addEventListener("click", () => this.openCollab());

    // Palm rejection toggle
    const palmBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${this.plugin.settings.stylus.palmRejection ? "is-active" : ""}`,
      attr: { type: "button", title: "Toggle Palm Rejection" },
    });
    appendIcon(palmBtn, this.plugin.settings.stylus.palmRejection ? "palm" : "hand", 14);
    palmBtn.createSpan({
      text: this.plugin.settings.stylus.palmRejection ? "Palm Reject ON" : "Touch Draw",
    });
    palmBtn.addEventListener("click", () => void (async () => {
      this.plugin.settings.stylus.palmRejection = !this.plugin.settings.stylus.palmRejection;
      this.stylusManager.updateSettings(this.plugin.settings.stylus);
      await this.plugin.saveSettings();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    })());

    // Live S Pen / Stylus Event Inspector toggle (synced with Settings -> Troubleshooting -> Stylus input debugger)
    const debugOn = this.showSpenDebugHud || Boolean(this.plugin.settings.stylus.showStylusDebugger);
    const spenDbgBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${debugOn ? "is-active" : ""}`,
      attr: {
        type: "button",
        title: "Show live S Pen / Stylus hardware signal overlay on canvas",
      },
    });
    appendIcon(spenDbgBtn, "bug", 14);
    spenDbgBtn.createSpan({ text: "S Pen Debug" });
    spenDbgBtn.addEventListener("click", () => void (async () => {
      const next = !debugOn;
      this.showSpenDebugHud = next;
      this.plugin.settings.stylus.showStylusDebugger = next;
      await this.plugin.saveSettings();
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    })());

    // Audio Recording
    const isRec = this.audioEngine.isRecording();
    const recBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${isRec ? "is-recording" : ""}`,
      attr: { type: "button", title: "Synchronized lecture audio recording" },
    });
    appendIcon(recBtn, isRec ? "stop" : "mic", 14);
    recBtn.createSpan({ text: isRec ? "Stop Audio" : "Audio Rec" });
    recBtn.addEventListener("click", () => void this.toggleAudioRecording());

    // Lecture Video Recording (Canvas + Mic -> .webm)
    const isVidRec = this.videoRecorder.isRecording();
    const vidBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${isVidRec ? "is-recording" : ""}`,
      attr: { type: "button", title: "Record Lecture Video (Canvas + Mic → .webm)" },
    });
    appendIcon(vidBtn, isVidRec ? "stop" : "video", 14);
    if (isVidRec) {
      vidBtn.createSpan({ text: "Stop Video " });
      this.videoRecTimeEl = vidBtn.createSpan({
        text: this.formatDurationMs(this.videoRecorder.getElapsedMs()),
      });
    } else {
      vidBtn.createSpan({ text: "Video Rec" });
    }
    vidBtn.addEventListener("click", () => void this.toggleVideoRecording());

    if (this.notebook!.handle.metadata.audioRecordings.length > 0) {
      const seekBtn = bar.createEl("button", {
        cls: `ln-btn-sm ${this.activeTool === "audio-seek" ? "is-active" : ""}`,
        attr: { type: "button", title: "Tap any handwritten stroke to jump to audio timestamp" },
      });
      appendIcon(seekBtn, "headphones", 14);
      seekBtn.createSpan({ text: "Tap Ink" });
      seekBtn.addEventListener("click", () => {
        this.activeTool = this.activeTool === "audio-seek" ? "pen" : "audio-seek";
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    // Laser & Add Vertical Space
    const laserBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${this.activeTool === "laser" ? "is-active" : ""}`,
      attr: { type: "button", title: "Laser Pointer" },
    });
    appendIcon(laserBtn, "laser", 14);
    laserBtn.createSpan({ text: "Laser" });
    laserBtn.addEventListener("click", () => {
      this.activeTool = "laser";
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const spaceBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${this.activeTool === "add-space" ? "is-active" : ""}`,
      attr: { type: "button", title: "Drag vertically to insert space" },
    });
    appendIcon(spaceBtn, "add-space", 14);
    spaceBtn.createSpan({ text: "Add Space" });
    spaceBtn.addEventListener("click", () => {
      this.activeTool = "add-space";
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    const snipBtn = bar.createEl("button", {
      cls: `ln-btn-sm ${this.activeTool === "snip" ? "is-active" : ""}`,
      attr: { type: "button", title: "Drag a box around part of the page to save it as a picture and copy its link" },
    });
    appendIcon(snipBtn, "scan", 14);
    snipBtn.createSpan({ text: "Snip" });
    snipBtn.addEventListener("click", () => this.activateTool("snip"));

    const fitBtn = bar.createEl("button", {
      cls: "ln-btn-sm",
      attr: { type: "button", title: "Zoom so everything written on this page is visible" },
    });
    appendIcon(fitBtn, "search", 14);
    fitBtn.createSpan({ text: "Fit ink" });
    fitBtn.addEventListener("click", () => this.fitInk(page));

    // PDF Links toggle
    const hasAnyPdf =
      Boolean(page.pdfBackground) ||
      this.notebook!.pages.some((p) => Boolean(p.pdfBackground) || (p.pdfLinks && p.pdfLinks.length > 0));
    if (hasAnyPdf) {
      const linkCount = page.pdfLinks?.length ?? 0;
      const pdfLinksBtn = bar.createEl("button", {
        cls: `ln-btn-sm ${this.showPdfLinkOverlays ? "is-active" : ""}`,
        attr: { type: "button", title: "Highlight interactive PDF links/tabs" },
      });
      appendIcon(pdfLinksBtn, "pdf-links", 14);
      pdfLinksBtn.createSpan({ text: linkCount > 0 ? `PDF Links (${linkCount})` : "PDF Links" });
      pdfLinksBtn.addEventListener("click", () => {
        this.showPdfLinkOverlays = !this.showPdfLinkOverlays;
        this.tileRenderer.markDirty();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    // Version History & Handwriting Trainer
    const histBtn = bar.createEl("button", {
      cls: "ln-btn-sm",
      attr: { type: "button", title: "Page Version History" },
    });
    appendIcon(histBtn, "history", 14);
    histBtn.createSpan({ text: "History" });
    histBtn.addEventListener("click", () => {
      new VersionHistoryModal(
        this.app,
        this.plugin,
        this.notebook!.handle.dirPath,
        page,
        (restored) => void (async () => {
          const nb = this.notebook;
          if (!nb?.pages.includes(page)) return;
          // The page as it is now goes into the history first, so restoring can be taken back
          await this.plugin.store.versionHistory.createSnapshot(nb.handle.dirPath, page, "Before restoring");
          const { id: _id, pageNumber: _nr, ...content } = restored;
          for (const key of ["pdfBackground", "pdfLinks", "bookmark", "title"] as const) delete page[key];
          Object.assign(page, content);
          this.undoManager.clear();
          this.lassoTool.clearSelection();
          this.queueAutosave();
          if (this.getCurrentPage() === page) await this.preloadCurrentPageAssets();
          this.tileRenderer.markDirty();
          this.rebuildWorkspace();
        })(),
      ).open();
    });

    const trainBtn = bar.createEl("button", {
      cls: "ln-btn-sm",
      attr: { type: "button", title: "Train Offline Handwriting Recognizer" },
    });
    appendIcon(trainBtn, "trainer", 14);
    trainBtn.createSpan({ text: "Trainer" });
    trainBtn.addEventListener("click", () => new HandwritingTrainerModal(this.app, this.plugin).open());

    const renameNbBtn = bar.createEl("button", {
      cls: "ln-btn-sm",
      attr: { type: "button", title: "Rename this notebook" },
    });
    appendIcon(renameNbBtn, "edit", 14);
    renameNbBtn.createSpan({ text: "Rename" });
    renameNbBtn.addEventListener("click", () => {
      const nb = this.notebook;
      if (!nb) return;
      new RenameModal(
        this.app,
        `Rename "${nb.handle.metadata.title}"`,
        nb.handle.metadata.title,
        async (newTitle) => {
          try {
            const copy = { ...nb.handle, metadata: { ...nb.handle.metadata } };
            const updated = await this.plugin.movingNotebooks(nb.handle.dirPath, () =>
              this.plugin.store.renameNotebook(copy, newTitle),
            );
            new Notice(`Renamed notebook to "${updated.metadata.title}".`);
          } catch (err) {
            new Notice(`Rename failed: ${err instanceof Error ? err.message : String(err)}`);
          }
        },
      ).open();
    });
  }

  private renderTapeOptionsBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    bar.createSpan({ cls: "ln-subbar-label", text: "Study Tape (drag on page to draw, tap tape to hide/reveal):" });

    const colors = ["#8b5cf6", "#f59e0b", "#0ea5e9", "#10b981", "#ec4899", "#334155"];
    const cRow = bar.createDiv({ cls: "ln-color-row" });
    for (const hex of colors) {
      const sw = cRow.createEl("button", {
        cls: `ln-color-dot ${this.tapeColor === hex ? "is-selected" : ""}`,
        attr: { type: "button", title: hex },
      });
      sw.style.backgroundColor = hex;
      sw.addEventListener("click", () => {
        this.tapeColor = hex;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }

    const patterns: [TapeElement["pattern"], string][] = [
      ["striped", "Striped"],
      ["dots", "Dotted"],
      ["stars", "Stars"],
      ["solid", "Solid"],
    ];
    for (const [pat, label] of patterns) {
      const b = bar.createEl("button", {
        cls: `ln-btn-sm ${this.tapePattern === pat ? "is-active" : ""}`,
        text: label,
        attr: { type: "button" },
      });
      b.addEventListener("click", () => {
        this.tapePattern = pat;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }

    bar.createSpan({ cls: "ln-subbar-label", text: `${this.tapeThickness}pt` });
    const slider = bar.createEl("input", {
      attr: { type: "range", min: "14", max: "48", step: "2", value: String(this.tapeThickness) },
    });
    slider.addEventListener("input", () => {
      this.tapeThickness = parseInt(slider.value, 10);
    });
  }

  private renderInsertPagePopover(stage: HTMLElement, page: PageData): void {
    const nb = this.notebook;
    if (!nb) return;
    const card = stage.createDiv({ cls: "ln-insert-popover" });
    card.addEventListener("pointerdown", (e) => e.stopPropagation());

    // Header
    const head = card.createDiv({ cls: "ln-pen-pop-head" });
    const titleWrap = head.createDiv({ cls: "ln-pen-pop-title" });
    appendIcon(titleWrap, "plus", 15);
    titleWrap.createSpan({ text: "Add Page & Insert" });
    const headActions = head.createDiv({ cls: "ln-inline-flex" });
    const closeBtn = headActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      text: "×",
      attr: { type: "button", title: "Close", "aria-label": "Close" },
    });
    closeBtn.addEventListener("click", () => {
      this.showInsertMenu = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    // Quick Media / Import Row (Add Image + Import PDF)
    const mediaRow = card.createDiv({ cls: "ln-insert-media-row" });
    const imgBtn = mediaRow.createEl("button", {
      cls: "ln-insert-media-btn",
      attr: { type: "button" },
    });
    appendIcon(imgBtn, "upload", 14);
    imgBtn.createSpan({ text: "Add Image…" });
    imgBtn.addEventListener("click", () => {
      this.showInsertMenu = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.pickAndInsertImageOntoPage(page);
    });

    const pdfBtn = mediaRow.createEl("button", {
      cls: "ln-insert-media-btn",
      attr: { type: "button" },
    });
    appendIcon(pdfBtn, "import", 14);
    pdfBtn.createSpan({ text: "Import PDF…" });
    pdfBtn.addEventListener("click", () => {
      this.showInsertMenu = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.pickAndAppendPdfIntoNotebook();
    });

    // Position selector (After Current / Before Current / At End)
    const posSec = card.createDiv({ cls: "ln-pen-pop-section" });
    posSec.createDiv({ cls: "ln-pen-sec-head" }).createSpan({ text: "Insert Position" });
    const posRow = posSec.createDiv({ cls: "ln-pen-seg-row" });
    const positions: ["after" | "before" | "end", string][] = [
      ["after", "After Page"],
      ["before", "Before Page"],
      ["end", "At End"],
    ];
    for (const [val, label] of positions) {
      const b = posRow.createEl("button", {
        cls: `ln-pen-seg-btn ${this.insertPosition === val ? "is-active" : ""}`,
        text: label,
        attr: { type: "button" },
      });
      b.addEventListener("click", () => {
        this.insertPosition = val;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }

    // Paper Tint selector
    const tintSec = card.createDiv({ cls: "ln-pen-pop-section" });
    tintSec.createDiv({ cls: "ln-pen-sec-head" }).createSpan({ text: "Paper Color" });
    const tintRow = tintSec.createDiv({ cls: "ln-insert-tint-row" });
    const tints: { id: PaperTint; label: string; bg: string }[] = [
      { id: "cream", label: "Cream", bg: "#fdfbf3" },
      { id: "white", label: "White", bg: "#ffffff" },
      { id: "vintage", label: "Vintage", bg: "#f7efda" },
      { id: "dark", label: "Dark", bg: "#161922" },
      { id: "blueprint", label: "Blueprint", bg: "#0f2c59" },
    ];
    for (const t of tints) {
      const b = tintRow.createEl("button", {
        cls: `ln-insert-tint-pill ${this.insertPaperTint === t.id ? "is-selected" : ""}`,
        attr: { type: "button", title: t.label },
      });
      const dot = b.createSpan({ cls: "ln-insert-tint-dot" });
      dot.style.backgroundColor = t.bg;
      b.createSpan({ text: t.label });
      b.addEventListener("click", () => {
        this.insertPaperTint = t.id;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }

    const customTintWrap = tintRow.createEl("label", {
      cls: `ln-insert-tint-custom ${this.insertPaperTint === "custom" ? "is-selected" : ""}`,
      attr: { title: "Custom paper hex color" },
    });
    const customTintInput = customTintWrap.createEl("input", {
      attr: { type: "color", value: this.insertCustomPaperColor },
    });
    customTintWrap.createSpan({ text: "Custom" });
    customTintInput.addEventListener("input", () => {
      this.insertPaperTint = "custom";
      this.insertCustomPaperColor = customTintInput.value;
      this.buildWorkspaceDom();
      this.resizeCanvas();
    });

    // Page Templates Grid (choose ANY page type, including Checkered, with category filters & uniform thumbnails!)
    const tplSec = card.createDiv({ cls: "ln-pen-pop-section" });
    tplSec.createDiv({ cls: "ln-pen-sec-head" }).createSpan({ text: "Add Page Type" });

    const catRow = tplSec.createDiv({ cls: "ln-insert-cat-row" });
    const tplCats: Array<"All" | TemplateMetadata["category"]> = [
      "All",
      "Basic",
      "Academic / STEM",
      "Planning",
      "Creative",
    ];
    for (const cat of tplCats) {
      const chip = catRow.createEl("button", {
        cls: `ln-insert-cat-chip ${this.insertTemplateCategory === cat ? "is-active" : ""}`,
        text: cat,
        attr: { type: "button" },
      });
      chip.addEventListener("click", () => {
        this.insertTemplateCategory = cat;
        this.buildWorkspaceDom();
        this.resizeCanvas();
      });
    }

    const tplGrid = tplSec.createDiv({ cls: "ln-insert-tpl-grid" });

    const resolveInsertIndex = (): number => {
      if (this.insertPosition === "before") return this.currentPageIndex;
      if (this.insertPosition === "end") return nb.pages.length;
      return this.currentPageIndex + 1;
    };

    const visibleTemplates = TEMPLATE_CATALOG.filter(
      (t) => this.insertTemplateCategory === "All" || t.category === this.insertTemplateCategory,
    );

    for (const tpl of visibleTemplates) {
      const btn = tplGrid.createEl("button", {
        cls: "ln-insert-tpl-card",
        attr: { type: "button", title: tpl.description },
      });

      // Live visual paper template thumbnail (updates dynamically with selected Paper Color!)
      const thumbWrap = btn.createDiv({ cls: "ln-insert-tpl-thumb" });
      if (tpl.kind === "cover") {
        const cover = nb.handle.metadata.cover;
        if (cover.style === "custom" && cover.customImageDataUrl) {
          const img = thumbWrap.createEl("img", {
            cls: "ln-insert-tpl-cover-img",
            attr: { src: cover.customImageDataUrl, alt: "Cover" },
          });
          img.addClass("ln-cover-fill-img");
        } else {
          const doc = new DOMParser().parseFromString(generateCoverSvg(cover), "image/svg+xml");
          if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === "svg") {
            thumbWrap.appendChild(activeDocument.importNode(doc.documentElement, true));
          }
        }
      } else {
        const tCanvas = thumbWrap.createEl("canvas", { cls: "ln-insert-tpl-canvas" });
        const cw = 120;
        const ch = 160;
        tCanvas.width = cw;
        tCanvas.height = ch;
        const tctx = tCanvas.getContext("2d");
        if (tctx) {
          tctx.save();
          const scale = cw / 595;
          tctx.scale(scale, scale);
          renderPageTemplate(tctx, 595, Math.round(ch / scale), {
            kind: tpl.kind,
            paperTint: this.insertPaperTint,
            customPaperColor:
              this.insertPaperTint === "custom" ? this.insertCustomPaperColor : undefined,
          });
          tctx.restore();
        }
      }

      const info = btn.createDiv({ cls: "ln-insert-tpl-meta" });
      info.createDiv({ cls: "ln-insert-tpl-name", text: tpl.name });
      info.createDiv({ cls: "ln-insert-tpl-cat", text: tpl.category });
      btn.addEventListener("click", () => void (async () => {
        const targetIdx = resolveInsertIndex();
        this.showInsertMenu = false;
        await this.changePageList(() => this.plugin.store.addPage(nb.handle, nb.pages, {
          insertIndex: targetIdx,
          template: {
            kind: tpl.kind,
            paperTint: this.insertPaperTint,
            customPaperColor:
              this.insertPaperTint === "custom" ? this.insertCustomPaperColor : undefined,
            lineSpacingPt: 24,
            marginLeftPt: 64,
          },
        }));
        new Notice(`Added "${tpl.name}" page.`);
        await this.goToPage(targetIdx);
      })());
    }
  }

  private renderPenCustomizerBar(stage: HTMLElement): void {
    const isHl = this.activeTool === "highlighter" || this.activeStyle.brush.startsWith("highlighter");
    const card = stage.createDiv({ cls: "ln-pen-popover" });
    card.addEventListener("pointerdown", (e) => e.stopPropagation());

    // Header: Brush Name + Close button
    const head = card.createDiv({ cls: "ln-pen-pop-head" });
    const titleWrap = head.createDiv({ cls: "ln-pen-pop-title" });
    appendIcon(titleWrap, this.brushIconName(this.activeStyle.brush), 15);
    const brushTitle = isHl
      ? "Highlighter"
      : this.activeStyle.brush.charAt(0).toUpperCase() + this.activeStyle.brush.slice(1) + " Pen";
    titleWrap.createSpan({ text: brushTitle });

    const headActions = head.createDiv({ cls: "ln-inline-flex" });
    if (this.plugin.settings.penPresets.length > 1) {
      const delPresetBtn = headActions.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Delete this preset from dock", "aria-label": "Delete preset" },
      });
      appendIcon(delPresetBtn, "trash", 14);
      delPresetBtn.addEventListener("click", () => {
        this.showPenPopover = false;
        void this.deletePreset(this.plugin.settings.activePresetId);
      });
    }

    const closeBtn = headActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      text: "×",
      attr: { type: "button", title: "Close", "aria-label": "Close" },
    });
    closeBtn.addEventListener("click", () => {
      this.showPenPopover = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    // Live Curved Stroke Preview Strip
    const previewWrap = card.createDiv({ cls: "ln-pen-preview-box" });
    const renderPreviewSvg = () => {
      previewWrap.empty();
      const eff = getInkEffectDef(this.activeStyle.effect);
      const sw = Math.min(22, Math.max(1.2, this.activeStyle.width * (isHl ? 0.72 : 1.35)));
      const op = isHl ? Math.min(0.6, Math.max(0.22, this.activeStyle.opacity)) : this.activeStyle.opacity;
      const gradMarkup = eff
        ? `<defs><linearGradient id="lnPrevGrad" x1="0%" y1="0%" x2="100%" y2="0%">${eff.stops
            .map((c, i) => `<stop offset="${Math.round((i / Math.max(1, eff.stops.length - 1)) * 100)}%" stop-color="${c}"/>`)
            .join("")}</linearGradient></defs>`
        : "";
      const strokePaint = eff ? "url(#lnPrevGrad)" : this.activeStyle.color;
      const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 44" class="ln-pen-preview-svg">${gradMarkup}<path d="M 18 28 Q 75 6 130 22 T 242 18" fill="none" stroke="${strokePaint}" stroke-width="${sw.toFixed(1)}" stroke-linecap="round" opacity="${op.toFixed(2)}"/></svg>`;
      const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml");
      if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === "svg") {
        previewWrap.appendChild(activeDocument.importNode(doc.documentElement, true));
      }
    };
    renderPreviewSvg();

    // Highlighter tip selector (Chisel / Round / Straight)
    if (isHl) {
      const tipRow = card.createDiv({ cls: "ln-pen-seg-row" });
      const hlTypes: [BrushType, string][] = [
        ["highlighter-chisel", "Chisel"],
        ["highlighter-round", "Round"],
        ["highlighter-straight", "Straight"],
      ];
      for (const [b, label] of hlTypes) {
        const btn = tipRow.createEl("button", {
          cls: `ln-pen-seg-btn ${this.activeStyle.brush === b ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" },
        });
        btn.addEventListener("click", () => {
          this.activeStyle.brush = b;
          this.lastHighlighterStyle = { ...this.activeStyle };
          this.syncActivePreset();
          this.buildWorkspaceDom();
          this.resizeCanvas();
        });
      }
    }

    // Size Section: Quick Thickness Pills + Sleek Slider
    const sizeSec = card.createDiv({ cls: "ln-pen-pop-section" });
    const sizeHead = sizeSec.createDiv({ cls: "ln-pen-sec-head" });
    sizeHead.createSpan({ text: "Stroke Size" });
    const sizeVal = sizeHead.createSpan({
      cls: "ln-pen-sec-val",
      text: `${this.activeStyle.width.toFixed(1)} pt`,
    });

    const quickSizes = isHl ? [10, 16, 22, 30] : [1.4, 2.4, 3.8, 6.4];
    const quickRow = sizeSec.createDiv({ cls: "ln-size-presets" });
    for (const sz of quickSizes) {
      const activeSz = Math.abs(this.activeStyle.width - sz) < 0.25;
      const b = quickRow.createEl("button", {
        cls: `ln-size-pill ${activeSz ? "is-active" : ""}`,
        attr: { type: "button", title: `${sz} pt` },
      });
      const dot = b.createSpan({ cls: "ln-size-pill-dot" });
      const px = isHl ? Math.round(6 + sz * 0.28) : Math.round(3 + sz * 1.45);
      dot.style.width = `${px}px`;
      dot.style.height = `${px}px`;
      b.addEventListener("click", () => {
        this.activeStyle.width = sz;
        if (isHl) this.lastHighlighterStyle = { ...this.activeStyle };
        else this.lastPenStyle = { ...this.activeStyle };
        this.syncActivePreset();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    const sizeSlider = sizeSec.createEl("input", {
      cls: "ln-slim-slider",
      attr: {
        type: "range",
        min: isHl ? "8" : "0.8",
        max: isHl ? "36" : "16",
        step: isHl ? "1" : "0.2",
        value: String(this.activeStyle.width),
      },
    });
    sizeSlider.addEventListener("input", () => {
      this.activeStyle.width = parseFloat(sizeSlider.value);
      sizeVal.setText(`${this.activeStyle.width.toFixed(1)} pt`);
      if (isHl) this.lastHighlighterStyle = { ...this.activeStyle };
      else this.lastPenStyle = { ...this.activeStyle };
      this.syncActivePreset();
      renderPreviewSvg();
    });

    // Color Palette Grid
    const colorSec = card.createDiv({ cls: "ln-pen-pop-section" });
    const colorHead = colorSec.createDiv({ cls: "ln-pen-sec-head" });
    colorHead.createSpan({ text: "Color" });
    const customLabel = colorHead.createEl("label", { cls: "ln-pen-custom-color-btn" });
    customLabel.createSpan({ text: "Custom" });
    const picker = customLabel.createEl("input", {
      attr: { type: "color", value: this.activeStyle.color, title: "Pick any color" },
    });
    picker.addEventListener("input", () => {
      this.activeStyle.color = picker.value;
      this.activeStyle.effect = undefined;
      if (isHl) this.lastHighlighterStyle = { ...this.activeStyle };
      else this.lastPenStyle = { ...this.activeStyle };
      this.syncActivePreset();
      renderPreviewSvg();
    });

    const palette = isHl
      ? HIGHLIGHTER_COLORS
      : this.plugin.settings.favoriteColors;

    const swatchGrid = colorSec.createDiv({ cls: "ln-pen-swatch-grid" });
    for (const hex of palette) {
      const selected =
        !this.activeStyle.effect && this.activeStyle.color.toLowerCase() === hex.toLowerCase();
      const sw = swatchGrid.createEl("button", {
        cls: `ln-pen-swatch ${selected ? "is-selected" : ""}`,
        attr: { type: "button", title: hex, "aria-label": hex },
      });
      sw.style.backgroundColor = hex;
      sw.addEventListener("click", () => {
        this.activeStyle.color = hex;
        this.activeStyle.effect = undefined;
        if (isHl) this.lastHighlighterStyle = { ...this.activeStyle };
        else this.lastPenStyle = { ...this.activeStyle };
        this.syncActivePreset();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
      });
    }

    // Special Effect Inks (for Pens only)
    if (!isHl) {
      const effSec = card.createDiv({ cls: "ln-pen-pop-section" });
      effSec.createDiv({ cls: "ln-pen-sec-head" }).createSpan({ text: "Special Inks" });
      const effGrid = effSec.createDiv({ cls: "ln-effect-pill-grid" });
      for (const ef of INK_EFFECTS) {
        const selected = this.activeStyle.effect === ef.id;
        const btn = effGrid.createEl("button", {
          cls: `ln-effect-pill ${selected ? "is-selected" : ""}`,
          attr: { type: "button", title: ef.label, "aria-label": ef.label },
        });
        const orb = btn.createSpan({ cls: "ln-effect-pill-orb" });
        orb.style.background = ef.cssGradient;
        btn.createSpan({
          cls: "ln-effect-pill-name",
          text: ef.label.replace(/\s*\(.*?\)/g, "").replace(/^Metallic\s+/i, ""),
        });
        btn.addEventListener("click", () => {
          this.activeStyle.effect = ef.id;
          this.activeStyle.color = ef.stops[2] ?? ef.stops[0];
          this.lastPenStyle = { ...this.activeStyle };
          this.syncActivePreset();
          this.buildWorkspaceDom();
          this.resizeCanvas();
          this.scheduleRender();
        });
      }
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

    const act = (label: string, fn: () => void, icon?: IconName) => {
      const btn = bar.createEl("button", { cls: "ln-btn-sm", attr: { type: "button" } });
      if (icon) appendIcon(btn, icon, 13);
      if (label) btn.createSpan({ text: label });
      btn.addEventListener("click", () => {
        fn();
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      });
    };

    const transformAroundCenter = (scale: number, rotation: number) => {
      const box = this.lassoTool.getSelectionState(page).bbox;
      if (!box) return;
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: scale,
        scaleY: scale,
        rotation,
        pivotX: (box.minX + box.maxX) * 0.5,
        pivotY: (box.minY + box.maxY) * 0.5,
      });
    };
    const change = (label: string, fn: () => void) => () => {
      const before = this.snapshotSelection(page);
      fn();
      this.pushSelectionChange(page, label, before);
    };
    act("Copy", () => this.copySelection(page), "duplicate");
    act("Cut", () => this.cutSelection(page));
    if (this.lassoTool.getClipboard()) act("Paste", () => void this.pasteSelection(page));
    act("Snip", () => this.snipSelection(page), "scan");
    act("+15°", change("Rotate selection", () => transformAroundCenter(1, (15 * Math.PI) / 180)), "rotate");
    act("Larger", change("Resize selection", () => transformAroundCenter(1.15, 0)), "plus");
    act("Smaller", change("Resize selection", () => transformAroundCenter(0.87, 0)), "minus");
    act("Duplicate", () => {
      this.lassoTool.duplicateSelection(page);
      this.pushInsertedSelection(page, "Duplicate selection");
    }, "duplicate");
    act("Group", change("Group selection", () => this.lassoTool.groupSelection(page)));
    act("Save as stamp", () => this.saveSelectionAsStamp(page), "stamp");

    const recolor = bar.createEl("input", {
      attr: { type: "color", value: this.activeStyle.color, title: "Recolor selection" },
    });
    let beforeRecolor: SelectionSnapshot | null = null;
    recolor.addEventListener("change", () => {
      if (beforeRecolor) this.pushSelectionChange(page, "Recolor selection", beforeRecolor);
      beforeRecolor = null;
    });
    recolor.addEventListener("input", () => {
      beforeRecolor ??= this.snapshotSelection(page);
      this.lassoTool.recolorSelection(page, recolor.value);
      for (const el of this.lassoTool.getSelectedElements(page)) {
        if (el.type === "sticker") this.retintSticker(el, recolor.value);
      }
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    });

    // Highlight whole text boxes in the selection
    const selectedText = this.lassoTool
      .getSelectedElements(page)
      .filter((e): e is TextElement => e.type === "text" && e.latex === undefined);
    if (selectedText.length > 0) {
      const hlWrap = bar.createDiv({ cls: "ln-lasso-hl", attr: { title: "Highlight selected text" } });
      hlWrap.createSpan({ cls: "ln-subbar-label", text: "Highlight:" });
      const applyHl = (color: string | null) => {
        const before = this.snapshotSelection(page);
        for (const el of selectedText) {
          const paras = getParagraphs(el);
          for (const para of paras) {
            for (const run of para.runs) {
              if (color) run.highlight = color;
              else delete run.highlight;
            }
          }
          el.paragraphs = paras;
          el.updatedAt = Date.now();
        }
        this.pushSelectionChange(page, "Highlight text", before);
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      };
      for (const hl of TEXT_HIGHLIGHT_COLORS.slice(0, 5)) {
        const dot = hlWrap.createEl("button", {
          cls: "ln-lasso-hl-dot",
          attr: { type: "button", title: hl.label, "aria-label": `Highlight ${hl.label}` },
        });
        dot.style.backgroundColor = hl.color;
        dot.addEventListener("click", () => applyHl(hl.color));
      }
      const none = hlWrap.createEl("button", {
        cls: "ln-lasso-hl-dot is-none",
        attr: { type: "button", title: "Remove highlight", "aria-label": "Remove highlight" },
      });
      none.addEventListener("click", () => applyHl(null));
    }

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

    act(
      "Delete",
      () => this.deleteSelection(page, "Delete selection"),
      "trash",
    );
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

  private renderStickerPanel(host: HTMLElement): void {
    const panel = host.createDiv({ cls: "ln-sticker-panel" });
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    panel.addEventListener("keydown", (e) => e.stopPropagation());

    const header = panel.createDiv({ cls: "ln-sticker-panel-head" });
    header.createSpan({ cls: "ln-sticker-panel-title", text: "Stickers & Headings" });
    const search = header.createEl("input", {
      cls: "ln-sticker-search",
      attr: { type: "search", placeholder: "Search…", value: this.stickerQuery },
    });
    const closeBtn = header.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      text: "✕",
      attr: { type: "button", title: "Hide sticker panel (tap the sticker tool to reopen)" },
    });
    closeBtn.addEventListener("click", () => {
      this.showStickerDrawer = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
    });

    const tabs = panel.createDiv({ cls: "ln-sticker-tabs" });
    const colorRow = panel.createDiv({ cls: "ln-sticker-colors" });
    const grid = panel.createDiv({ cls: "ln-sticker-grid" });
    panel.createDiv({
      cls: "ln-sticker-hint",
      text: "Tap a thumbnail to drop it on the page, or tap the paper to place it there. Drag the corner handles to resize and the round knob to rotate. Colors also recolor the selected sticker.",
    });

    const paintTabs = () => {
      tabs.empty();
      for (const cat of ["All", ...STICKER_CATEGORIES] as const) {
        const count =
          cat === "All" ? BUILTIN_STICKERS.length : BUILTIN_STICKERS.filter((s) => s.category === cat).length;
        const chip = tabs.createEl("button", {
          cls: `ln-sticker-tab ${this.stickerCategory === cat ? "is-active" : ""}`,
          text: `${cat} · ${count}`,
          attr: { type: "button" },
        });
        chip.addEventListener("click", () => {
          this.stickerCategory = cat;
          paintTabs();
          paintGrid();
        });
      }
    };

    const applyTint = (color: string | null) => {
      this.stickerTint = color;
      const page = this.getCurrentPage();
      if (page) {
        let changed = false;
        const before = this.snapshotSelection(page);
        for (const el of this.lassoTool.getSelectedElements(page)) {
          if (el.type === "sticker" && this.retintSticker(el, color)) changed = true;
        }
        if (changed) {
          this.pushSelectionChange(page, "Recolor sticker", before);
          this.queueAutosave();
        }
      }
      paintColors();
      paintGrid();
    };

    const paintColors = () => {
      colorRow.empty();
      colorRow.createSpan({ cls: "ln-sticker-colors-label", text: "Color" });
      const orig = colorRow.createEl("button", {
        cls: `ln-sticker-color-orig ${this.stickerTint === null ? "is-active" : ""}`,
        text: "Original",
        attr: { type: "button", title: "Use each sticker's original color" },
      });
      orig.addEventListener("click", () => applyTint(null));
      for (const sw of STICKER_COLOR_SWATCHES) {
        const dot = colorRow.createEl("button", {
          cls: `ln-sticker-swatch ${this.stickerTint === sw.color ? "is-active" : ""}`,
          attr: { type: "button", title: sw.label, "aria-label": sw.label },
        });
        dot.style.backgroundColor = sw.color;
        dot.addEventListener("click", () => applyTint(sw.color));
      }
      const custom = colorRow.createEl("input", {
        cls: "ln-sticker-custom-color",
        attr: { type: "color", value: this.stickerTint ?? "#4f46e5", title: "Custom color" },
      });
      custom.addEventListener("change", () => applyTint(custom.value));
    };

    const paintGrid = () => {
      grid.empty();
      const q = this.stickerQuery.trim().toLowerCase();
      const defs = BUILTIN_STICKERS.filter(
        (d) =>
          (this.stickerCategory === "All" || d.category === this.stickerCategory) &&
          (!q || d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)),
      );
      if (defs.length === 0) {
        grid.createDiv({ cls: "ln-sticker-empty", text: "No stickers match." });
        return;
      }
      let lastCat = "";
      for (const def of defs) {
        if (this.stickerCategory === "All" && def.category !== lastCat) {
          lastCat = def.category;
          grid.createDiv({ cls: "ln-sticker-grid-heading", text: def.category });
        }
        const wide = def.defaultWidth / def.defaultHeight > 2.2;
        const cell = grid.createEl("button", {
          cls: `ln-sticker-cell ${wide ? "is-wide" : ""} ${this.activeStickerId === def.id ? "is-active" : ""}`,
          attr: { type: "button", title: def.tintable ? `${def.name} (colorable)` : def.name },
        });
        const img = cell.createEl("img", {
          attr: {
            alt: def.name,
            draggable: "false",
            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
              renderStickerSvg(def, this.stickerTint ?? undefined),
            )}`,
          },
        });
        img.loading = "lazy";
        if (def.tintable) cell.createSpan({ cls: "ln-sticker-tint-dot", attr: { "aria-hidden": "true" } });
        cell.addEventListener("click", () => {
          this.activeStickerId = def.id;
          const page = this.getCurrentPage();
          if (page) this.placeSticker(page, this.getViewportCenterWorld(page));
          grid.querySelectorAll(".ln-sticker-cell.is-active").forEach((n) => n.removeClass("is-active"));
          cell.addClass("is-active");
        });
      }
    };

    search.addEventListener("input", () => {
      this.stickerQuery = search.value;
      paintGrid();
    });

    paintTabs();
    paintColors();
    paintGrid();
  }

  /** Re-colors a tintable sticker element; returns false for fixed-color stickers. */
  private retintSticker(el: StickerElement, color: string | null): boolean {
    const def = getStickerById(el.stickerId);
    if (!def?.tintable) return false;
    if (color) el.tintColor = color;
    else delete el.tintColor;
    el.svgData = renderStickerSvg(def, color ?? undefined);
    el.updatedAt = Date.now();
    this.imageCache.delete(`sticker:${el.id}`);
    this.cacheStickerSvg(el.id, el.svgData);
    this.tileRenderer.markDirty();
    this.scheduleRender();
    return true;
  }

  /** Topmost element under a world point (respects element rotation). */
  private hitTestElementAt(
    page: PageData,
    world: Point2D,
    filter: (el: PageElement) => boolean = () => true,
  ): PageElement | null {
    const ordered = page.elements
      .map((el, i) => ({ el, i }))
      .sort((a, b) => (b.el.zIndex ?? 0) - (a.el.zIndex ?? 0) || b.i - a.i);
    const pad = 4 / this.viewport.zoom;
    for (const { el } of ordered) {
      if (!filter(el) || el.locked) continue;
      const cx = el.x + el.width * 0.5;
      const cy = el.y + el.height * 0.5;
      const cos = Math.cos(-(el.rotation || 0));
      const sin = Math.sin(-(el.rotation || 0));
      const lx = (world.x - cx) * cos - (world.y - cy) * sin;
      const ly = (world.x - cx) * sin + (world.y - cy) * cos;
      if (Math.abs(lx) <= el.width * 0.5 + pad && Math.abs(ly) <= el.height * 0.5 + pad) return el;
    }
    return null;
  }

  /** Starts a handle resize/rotate or a body drag on the current selection. */
  private beginSelectionGesture(page: PageData, world: Point2D): boolean {
    if (!this.lassoTool.hasSelection()) return false;
    const handle = this.lassoTool.hitTestHandle(page, world, this.viewport.zoom);
    const sel = this.lassoTool.getSelectionState(page);
    if (!sel.bbox) return false;
    if (handle) {
      const centerX = (sel.bbox.minX + sel.bbox.maxX) * 0.5;
      const centerY = (sel.bbox.minY + sel.bbox.maxY) * 0.5;
      this.selectionGesture = {
        handle,
        centerX,
        centerY,
        lastAngle: Math.atan2(world.y - centerY, world.x - centerX),
      };
    } else if (this.lassoTool.hitTestSelection(page, world)) {
      this.draggingSelection = true;
    } else {
      return false;
    }
    this.selectionGestureBefore = this.snapshotSelection(page);
    return true;
  }

  private updateSelectionGesture(page: PageData, world: Point2D): void {
    const g = this.selectionGesture;
    if (!g) {
      if (!this.draggingSelection || !this.lastWorldPoint) return;
      this.lassoTool.applyTransform(page, {
        dx: world.x - this.lastWorldPoint.x,
        dy: world.y - this.lastWorldPoint.y,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        pivotX: 0,
        pivotY: 0,
      });
      this.tileRenderer.markDirty();
      return;
    }

    if (g.handle === "rotate") {
      const angle = Math.atan2(world.y - g.centerY, world.x - g.centerX);
      let delta = angle - g.lastAngle;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      g.lastAngle = angle;
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: delta,
        pivotX: g.centerX,
        pivotY: g.centerY,
      });
      this.tileRenderer.markDirty();
      return;
    }

    const box = this.lassoTool.getSelectionState(page).bbox;
    if (!box) return;
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const hx = g.handle.includes("e") ? 1 : g.handle.includes("w") ? -1 : 0;
    const hy = g.handle.includes("s") ? 1 : g.handle.includes("n") ? -1 : 0;
    // Pointer position mapped back from the padded marquee onto the raw bbox edge
    const px = world.x - hx * 6;
    const py = world.y - hy * 6;
    const anchorX = hx > 0 ? box.minX : hx < 0 ? box.maxX : (box.minX + box.maxX) * 0.5;
    const anchorY = hy > 0 ? box.minY : hy < 0 ? box.maxY : (box.minY + box.maxY) * 0.5;
    const minSize = 12;
    let sx = 1;
    let sy = 1;
    if (hx !== 0 && hy !== 0) {
      // Corner: uniform scale, projected onto the bbox diagonal so wide banners scale smoothly
      const dX = hx * w;
      const dY = hy * h;
      const len2 = dX * dX + dY * dY;
      if (len2 < 1) return;
      let s = ((px - anchorX) * dX + (py - anchorY) * dY) / len2;
      s = Math.max(s, minSize / Math.max(1, Math.min(w, h)));
      sx = s;
      sy = s;
    } else if (hx !== 0) {
      if (w < 1) return;
      sx = Math.max(minSize, hx * (px - anchorX)) / w;
    } else if (hy !== 0) {
      if (h < 1) return;
      sy = Math.max(minSize, hy * (py - anchorY)) / h;
    }
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || (Math.abs(sx - 1) < 1e-3 && Math.abs(sy - 1) < 1e-3)) {
      return;
    }
    this.lassoTool.applyTransform(page, {
      dx: 0,
      dy: 0,
      scaleX: sx,
      scaleY: sy,
      rotation: 0,
      pivotX: anchorX,
      pivotY: anchorY,
    });
    this.tileRenderer.markDirty();
  }

  private endSelectionGesture(page: PageData): void {
    const before = this.selectionGestureBefore;
    const label = this.selectionGesture
      ? this.selectionGesture.handle === "rotate"
        ? "Rotate selection"
        : "Resize selection"
      : "Move selection";
    this.selectionGesture = null;
    this.draggingSelection = false;
    this.selectionGestureBefore = null;
    if (before) this.pushSelectionChange(page, label, before);
    this.tileRenderer.markDirty();
    this.queueAutosave();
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
      sel.createEl("option", { value: r.id, text: `${r.title} (${formatClock(r.durationMs)})` });
    }
    const playing = this.audioEngine.getPlaybackState();
    const wanted = this.chosenRecordingId ?? playing?.audioId;
    if (wanted && recordings.some((r) => r.id === wanted)) sel.value = wanted;

    const playBtn = bar.createEl("button", { cls: "ln-btn-sm" });
    this.audioPlayBtn = playBtn;
    playBtn.setText(playing?.isPlaying && playing.audioId === sel.value ? "⏸ Pause" : "▶ Play");
    playBtn.addEventListener("click", () => void (async () => {
      const rec = recordings.find((r) => r.id === sel.value) ?? recordings[0];
      if (!rec) return;
      const state = this.audioEngine.getPlaybackState();
      if (state?.isPlaying && state.audioId === rec.id) {
        this.audioEngine.pause();
        playBtn.setText("▶ Play");
      } else {
        try {
          await this.ensureAudioLoaded(rec.id);
        } catch (err) {
          new Notice(`This recording could not be opened: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
        this.audioEngine.play();
        playBtn.setText("⏸ Pause");
        this.startPlaybackRenderLoop();
      }
    })());

    const speedSel = bar.createEl("select", { cls: "ln-compact-select" });
    for (const spd of [0.75, 1, 1.25, 1.5, 2]) {
      const opt = speedSel.createEl("option", { value: String(spd), text: `${spd}x` });
      if (spd === this.playbackRate) opt.selected = true;
    }
    speedSel.addEventListener("change", () => {
      this.playbackRate = parseFloat(speedSel.value);
      this.audioEngine.setPlaybackRate(this.playbackRate);
    });

    const selected = recordings.find((r) => r.id === sel.value) ?? recordings[0];
    if (selected) {
      const replayOn = this.isInkReplayOn(selected.id);
      const replayBtn = bar.createEl("button", {
        cls: `ln-btn-sm ${replayOn ? "is-active" : ""}`,
        attr: {
          type: "button",
          title: replayOn
            ? "Ink replay on: strokes appear as they were written and pages turn with the recording"
            : "Show the ink appearing as it was written while this recording plays",
        },
      });
      appendIcon(replayBtn, "pen", 13);
      replayBtn.createSpan({ text: selected.lossless ? "Replay ink · WAV" : "Replay ink" });
      replayBtn.addEventListener("click", () => {
        this.inkReplay.set(selected.id, !replayOn);
        this.tileRenderer.markDirty();
        this.rebuildWorkspace();
      });
    }

    this.renderAudioTimeline(bar, () => recordings.find((r) => r.id === sel.value) ?? recordings[0]);
    sel.addEventListener("change", () => {
      this.chosenRecordingId = sel.value;
      this.audioEngine.pause();
      this.buildWorkspaceDom();
      this.resizeCanvas();
    });

    if (this.plugin.settings.speechToText.enabled) {
      const sttBtn = bar.createEl("button", { cls: "ln-btn-sm", attr: { type: "button" } });
      appendIcon(sttBtn, "sparkles", 13);
      sttBtn.createSpan({ text: "Transcribe (Local Whisper)" });
      sttBtn.addEventListener("click", () => void (async () => {
        const rec = recordings.find((r) => r.id === sel.value) ?? recordings[0];
        const nb = this.notebook;
        if (!rec || !nb) return;
        try {
          const bytes = await this.plugin.fsAdapter.readBinary(
            joinVaultPath(nb.handle.dirPath, rec.filePath),
          );
          const segs = await this.speechTranscriber.transcribeAudio(
            bytes,
            rec.mimeType,
            this.plugin.settings.speechToText,
          );
          rec.transcript = segs;
          await this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
          await this.plugin.store.syncMarkdownBridge(
            nb.handle,
            nb.pages,
            nb.index,
          );
          new Notice(`Transcribed ${segs.length} audio segment(s) locally.`);
        } catch (err) {
          new Notice(`Transcription failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      })());
    }
  }

  private renderInNotebookSearchBar(root: HTMLElement): void {
    const bar = root.createDiv({ cls: "ln-subbar" });
    const input = bar.createEl("input", {
      cls: "ln-search-input ln-notebook-search",
      attr: { type: "search", placeholder: "Search this notebook (handwriting, LaTeX, text, audio)…" },
    });
    input.value = this.searchQuery;
    const resultsInfo = bar.createSpan({ cls: "ln-subbar-label" });
    const showCount = () => resultsInfo.setText(this.searchQuery.trim() ? `${this.searchHits().length} match(es)` : "");
    showCount();

    input.addEventListener("input", () => {
      this.searchQuery = input.value;
      showCount();
      const hits = this.searchHits();
      const target = hits[0]?.pageNumber;
      const here = this.getCurrentPage()?.id;
      // Stay where there is a match; otherwise go to the best one
      if (target && !hits.some((h) => h.pageId === here)) void this.goToPage(target - 1);
      this.updateSearchHighlights();
    });
    if (this.focusSearch) {
      this.focusSearch = false;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  private searchHits(): ReturnType<LibreNotesPlugin["searchEngine"]["search"]> {
    const id = this.notebook?.handle.metadata.id;
    if (!id || !this.searchQuery.trim()) return [];
    return this.plugin.searchEngine.search(this.searchQuery, { notebookId: id });
  }

  /** Marks the matches on the page on screen; none when the search bar is closed. */
  private updateSearchHighlights(): void {
    const pageId = this.getCurrentPage()?.id;
    this.searchHighlights = this.showSearchBar
      ? this.searchHits().flatMap((h) => (h.pageId === pageId && h.bbox ? [h.bbox] : []))
      : [];
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private renderPageNavigatorSidebar(body: HTMLElement): void {
    const nb = this.notebook!;
    const currentPage = this.getCurrentPage();
    const side = body.createDiv({ cls: "ln-page-sidebar" });
    const head = side.createDiv({ cls: "ln-page-sidebar-head" });
    head.createSpan({ text: `Pages (${nb.pages.length})` });
    const addBtn = head.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Add page", "aria-label": "Add page" },
    });
    appendIcon(addBtn, "plus", 14);
    addBtn.addEventListener("click", () => void (async () => {
      await this.changePageList(() => this.plugin.store.addPage(nb.handle, nb.pages));
      await this.goToPage(nb.pages.length - 1);
    })());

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
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;

    const pendingThumbs = new Map<Element, { canvas: HTMLCanvasElement; page: PageData }>();
    if (typeof IntersectionObserver !== "undefined") {
      this.thumbObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const job = pendingThumbs.get(entry.target);
            if (!job) continue;
            pendingThumbs.delete(entry.target);
            this.thumbObserver?.unobserve(entry.target);
            void this.paintPageThumbnail(job.canvas, job.page);
          }
        },
        { root: side, rootMargin: "220px 0px" },
      );
    }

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

      // Miniature live page visual thumbnail
      const previewBox = card.createDiv({ cls: "ln-page-thumb-preview" });
      const thumbCanvas = previewBox.createEl("canvas", { cls: "ln-page-thumb-canvas" });
      if (this.thumbObserver) {
        pendingThumbs.set(card, { canvas: thumbCanvas, page: p });
        this.thumbObserver.observe(card);
      } else {
        void this.paintPageThumbnail(thumbCanvas, p);
      }

      const infoRow = card.createDiv({ cls: "ln-page-thumb-footer" });
      const titleRow = infoRow.createDiv({ cls: "ln-page-thumb-title" });
      titleRow.createSpan({
        text: p.template.kind === "cover" ? "Cover" : `Page ${p.pageNumber}`,
      });
      if (p.bookmark) {
        appendIcon(titleRow, "bookmark-filled", 12);
      }
      if (p.pdfLinks && p.pdfLinks.length > 0) {
        const lBadge = titleRow.createSpan({ cls: "ln-page-link-badge" });
        appendIcon(lBadge, "pdf-links", 11);
        lBadge.createSpan({ text: String(p.pdfLinks.length) });
      }
      infoRow.createDiv({
        cls: "ln-page-thumb-meta",
        text: `${p.strokes.length} strokes`,
      });
      card.addEventListener("click", () => void this.goToPage(idx));

      const ops = card.createDiv({ cls: "ln-page-thumb-ops" });
      const copyLink = ops.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Copy Obsidian page link", "aria-label": "Copy Obsidian page link" },
      });
      appendIcon(copyLink, "wikilink", 13);
      copyLink.addEventListener("click", (e) => {
        e.stopPropagation();
        this.copyPageLink(nb.handle, p);
      });
      const dup = ops.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Duplicate page", "aria-label": "Duplicate page" },
      });
      appendIcon(dup, "duplicate", 13);
      dup.addEventListener("click", (e) => void (async () => {
        e.stopPropagation();
        await this.changePageList(() => this.plugin.store.duplicatePage(nb.handle, nb.pages, p.id));
        this.buildWorkspaceDom();
        this.resizeCanvas();
      })());
      const rot = ops.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Rotate page 90°", "aria-label": "Rotate page 90°" },
      });
      appendIcon(rot, "rotate", 13);
      rot.addEventListener("click", (e) => void (async () => {
        e.stopPropagation();
        this.finishGesture();
        this.closeEditor();
        await this.plugin.store.rotatePage(nb.handle, nb.pages, p.id, 90);
        this.buildWorkspaceDom();
        this.resizeCanvas();
        if (this.getCurrentPage() === p) this.fitPageToWidth();
        this.tileRenderer.markDirty();
        this.scheduleRender();
      })());
      if (nb.pages.length > 1) {
        const del = ops.createEl("button", {
          cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
          attr: { type: "button", title: "Move page to Trash", "aria-label": "Move page to Trash" },
        });
        appendIcon(del, "trash", 13);
        del.addEventListener("click", (e) => void (async () => {
          e.stopPropagation();
          await this.changePageList(() => this.plugin.store.trashPage(nb.handle, nb.pages, p.id));
          this.buildWorkspaceDom();
          this.resizeCanvas();
          this.scheduleRender();
        })());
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

  private async paintPageThumbnail(canvas: HTMLCanvasElement, page: PageData): Promise<void> {
    const nb = this.notebook;
    if (!nb || !canvas.isConnected) return;

    const targetCssW = 160;
    const view = new Viewport();
    view.setPage(page);
    const shown = view.shownSize;
    const aspect = Math.max(0.45, Math.min(2.2, shown.height / Math.max(1, shown.width)));
    const targetCssH = Math.round(targetCssW * aspect);
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    canvas.width = Math.max(1, Math.round(targetCssW * dpr));
    canvas.height = Math.max(1, Math.round(targetCssH * dpr));
    canvas.addClass("ln-full-width");
    canvas.style.aspectRatio = `${shown.width} / ${shown.height}`;

    const drawWithAssets = (
      pdfImg: HTMLCanvasElement | null,
      coverImg: HTMLImageElement | null,
    ) => {
      if (!canvas.isConnected) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const scaleX = canvas.width / Math.max(1, shown.width);
      const scaleY = canvas.height / Math.max(1, shown.height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.transform(...view.canvasTransform(1));
      this.pageRenderer.renderPage(
        ctx,
        page,
        { minX: 0, minY: 0, maxX: page.width, maxY: page.height },
        {
          pdfBackgroundImage: pdfImg,
          coverBackgroundImage: coverImg,
          imageCache: this.imageCache,
        },
      );
    };

    // Cover page thumbnail
    if (page.template.kind === "cover") {
      if (this.coverBgImage) {
        drawWithAssets(null, this.coverBgImage);
        return;
      }
      const cover = nb.handle.metadata.cover;
      const img = new Image();
      img.onload = () => {
        if (this.notebook !== nb) return;
        this.coverBgImage = img;
        drawWithAssets(null, img);
      };
      img.src =
        cover.style === "custom" && cover.customImageDataUrl
          ? cover.customImageDataUrl
          : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generateCoverSvg(cover))}`;
      return;
    }

    // PDF page thumbnail (use full cache or low-res thumbnail cache; lazily render if missing)
    if (page.pdfBackground) {
      const key = `${page.pdfBackground.pdfPath}#${page.pdfBackground.pdfPageNumber}`;
      const existing = this.pdfCanvasCache.get(key) ?? this.pdfThumbCache.get(key) ?? null;
      drawWithAssets(existing, null);
      if (existing) return;

      try {
        const full = joinVaultPath(nb.handle.dirPath, page.pdfBackground.pdfPath);
        const bytes = await this.plugin.fsAdapter.readBinary(full);
        const rendered = await this.pdfImporter.renderPdfPageToCanvas(
          bytes,
          page.pdfBackground.pdfPageNumber,
          0.35,
          full,
        );
        if (rendered) {
          if (this.pdfThumbCache.size >= this.maxCachedPdfThumbs) {
            const oldest = this.pdfThumbCache.keys().next().value;
            if (oldest) this.pdfThumbCache.delete(oldest);
          }
          this.pdfThumbCache.set(key, rendered);
          drawWithAssets(rendered, null);
        }
      } catch {
        // Non-fatal if PDF.js is busy or unavailable
      }
      return;
    }

    // Regular template + ink + elements thumbnail
    drawWithAssets(null, null);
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
              void this.executePdfLinkAction(node.action, node.pdfPath);
            } else if (node.pdfPageNumber) {
              void this.executePdfLinkAction({ kind: "goto", pdfPageNumber: node.pdfPageNumber }, node.pdfPath);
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
        const titleWrap = row.createSpan({ cls: "ln-outline-title ln-inline-flex" });
        appendIcon(titleWrap, "bookmark-filled", 12);
        titleWrap.createSpan({ text: p.bookmark!.title });
        row.createSpan({ cls: "ln-outline-page", text: `p.${p.pageNumber}` });
        row.addEventListener("click", () => void this.goToPage(idx, { recordHistory: true }));
      }
    }
  }

  // ─── Pointer, S Pen, Wacom & Multi-Touch Handling ──────────────────────────

  private bindCanvasEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("pointerover", (ev) => {
      if (ev.pointerType === "pen") {
        this.updateSpenDebugHud("pointerover", this.stylusManager.extractSingleSample(ev), true);
      }
    });
    canvas.addEventListener("pointerdown", (ev) => this.onPointerDown(ev));
    // Stamps dragged from the Stamps panel land where they are dropped
    canvas.addEventListener("dragover", (ev) => {
      if (ev.dataTransfer?.types.includes(STAMP_DRAG_TYPE)) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
      }
    });
    canvas.addEventListener("drop", (ev) => {
      const id = ev.dataTransfer?.getData(STAMP_DRAG_TYPE);
      const page = this.getCurrentPage();
      if (!id || !page || this.readOnlyMode) return;
      ev.preventDefault();
      this.placeStampById(page, id, this.clientToWorld(ev.clientX, ev.clientY));
    });
    canvas.addEventListener("pointermove", (ev) => this.onPointerMove(ev));
    canvas.addEventListener("pointerrawupdate" as keyof HTMLElementEventMap, (rawEv) => {
      const ev = rawEv as PointerEvent;
      if (ev.pointerType === "pen") {
        const sample = this.stylusManager.extractSingleSample(ev);
        // Only feed hover state while no stroke is active; mid-stroke button changes are handled
        // by evaluateMidStrokeOverride() on pointermove (onPointerHover would reset nibDown).
        if (
          this.activePointerId === null &&
          (this.stylusManager.isPrimaryBarrelButton(sample) || this.stylusManager.isWacomTailEraser(sample))
        ) {
          this.stylusManager.onPointerHover(sample);
        }
        this.updateSpenDebugHud("pointerrawupdate", sample);
      }
    });
    canvas.addEventListener("pointerup", (ev) => this.onPointerUp(ev));
    canvas.addEventListener("pointercancel", (ev) => this.onPointerUp(ev));
    canvas.addEventListener("pointerleave", (ev) => {
      const sample = this.stylusManager.extractSingleSample(ev);
      this.stylusManager.onPointerLeave(sample);
      if (!this.stylusManager.isBarrelDragActive()) this.endBarrelDragErase(this.getCurrentPage());
      this.hoverWorldPos = null;
      this.scheduleRender();
    });
    // Suppress right-click / auxclick / non-primary mouse events so S Pen & Wacom barrel buttons never trigger OS popups
    canvas.addEventListener("auxclick", (ev) => ev.preventDefault());
    canvas.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) ev.preventDefault();
    });
    canvas.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        const worldHover = this.viewport.screenToWorld(sx, sy);
        if (this.rulerTool.hitTestBody(worldHover)) {
          const step = ev.deltaY < 0 ? -5 : 5;
          this.rulerTool.setAngleDegrees(this.rulerTool.getAngleDegrees() + step, false);
          this.scheduleRender();
          return;
        }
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
    canvas.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      this.onCanvasContextMenu();
    });
  }

  /**
   * A `contextmenu` during a live pen contact = S Pen side button held (Android WebView never puts it
   * in `buttons`). Turn the contact into the button's eraser/lasso, wiping the ink it already laid.
   */
  private onCanvasContextMenu(): void {
    if (this.activePointerId === null) {
      this.noteHoverBarrelContextMenu();
      return;
    }
    if (this.readOnlyMode || !this.activePointerIsPen) return;
    if (this.tempOverrideTool !== null) return;
    const stroke = this.strokeEngine.getActiveStroke();
    const page = this.getCurrentPage();
    if (!stroke || !page) return; // only ink strokes convert; other tools keep their gesture
    const override = this.stylusManager.onContactContextMenu(
      Date.now() - this.penContactStartMs,
      this.penContactMaxDistPx,
    );
    if (this.isStylusDebugEnabled()) this.pushSpenDebugLine(`ctxmenu     → ${override ?? "long-press (ignored)"}`);
    if (!override) return;

    const path: Point2D[] = stroke.points.map((p) => ({ x: p.x, y: p.y }));
    this.strokeEngine.cancelStroke();
    this.clearHoldToSnapTimer();
    this.tempOverrideTool = override;
    if (override === "eraser") {
      this.pendingEraseRemoved = [];
      this.pendingEraseAdded = [];
      for (let i = 0; i < path.length; i++) {
        this.applyEraserSegment(page, path[Math.max(0, i - 1)], path[i]);
      }
    } else if (path.length > 0) {
      this.lassoTool.clearSelection();
      this.lassoTool.beginLasso(path[0]);
      for (let i = 1; i < path.length; i++) this.lassoTool.updateLasso(path[i]);
    }
    const last = path[path.length - 1];
    if (last) {
      this.lastWorldPoint = last;
      this.hoverWorldPos = last;
    }
    this.syncStylusToggleFeedback();
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  /**
   * Samsung S Pen on Android: Android turns the side button into a secondary-click, and may deliver
   * the held pen as mouse-typed pointer events (buttons & 2) while the pen stream is silent. Such an
   * event right after pen activity on this canvas is the pen, not a mouse (Android only).
   */
  private isPenButtonAsMouse(sample: NormalizedPointerInput): boolean {
    if (!this.stylusManager.isZeroPressureBarrelQuirkEnabled()) return false;
    if (sample.pointerType !== "mouse" || (sample.buttons & 2) === 0) return false;
    const now = Date.now();
    return (
      now - this.stylusManager.getLastPenActivityMs() <= PEN_CONTEXTMENU_WINDOW_MS ||
      now - this.lastPenButtonMouseMs <= 300
    );
  }

  private handlePenButtonAsMouse(page: PageData, samples: NormalizedPointerInput[]): void {
    this.lastPenButtonMouseMs = Date.now();
    if (this.isStylusDebugEnabled() && this.stylusManager.isBarrelDragActive() === false) {
      this.pushSpenDebugLine("mouse(btn2) → treated as S Pen button held");
    }
    this.stylusManager.noteHoverBarrelContextMenu();
    if (!this.stylusManager.isBarrelDragActive()) return; // only "eraser-hold" erases this way
    const asPen = samples.map((s) => ({ ...s, pointerType: "pen" }));
    this.applyBarrelDragErase(page, asPen);
    this.scheduleRender();
  }

  private swallowHoverBarrelContextMenu(ev: MouseEvent): void {
    if (!this.canvasEl || ev.target === this.canvasEl) return; // the canvas listener handles its own
    // Android may send pointerleave just before this event, so go by recent pen activity on this canvas
    if (Date.now() - this.stylusManager.getLastPenActivityMs() > PEN_CONTEXTMENU_WINDOW_MS) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (this.activePointerId === null) this.noteHoverBarrelContextMenu();
  }

  /** Android's secondary click while the S Pen hovers = side button pressed (Samsung hold-to-erase). */
  private noteHoverBarrelContextMenu(): void {
    if (this.readOnlyMode) return;
    const idle = Date.now() - this.stylusManager.getLastPenActivityMs();
    if (idle > PEN_CONTEXTMENU_WINDOW_MS) {
      if (this.isStylusDebugEnabled()) this.pushSpenDebugLine(`ctxmenu     → ignored (pen idle ${idle}ms)`);
      return;
    }
    this.stylusManager.noteHoverBarrelContextMenu();
    if (this.isStylusDebugEnabled()) {
      const how = this.stylusManager.isBarrelDragActive() ? "drag kept alive" : "barrel armed";
      this.pushSpenDebugLine(`ctxmenu     → ${how} (pen idle ${idle}ms)`);
    }
    this.scheduleRender();
  }

  private clientToWorld(clientX: number, clientY: number): Point2D {
    if (!this.canvasEl) return { x: 0, y: 0 };
    const rect = this.canvasEl.getBoundingClientRect();
    const page = this.getCurrentPage();
    if (page) this.viewport.setPage(page);
    return this.viewport.screenToWorld(clientX - rect.left, clientY - rect.top);
  }

  private onPointerDown(ev: PointerEvent): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl || this.openingNotebook) return;

    const sample = this.stylusManager.extractSingleSample(ev);
    if (this.isPenButtonAsMouse(sample)) {
      ev.preventDefault(); // never pan: this "mouse" is the S Pen with its side button held
      this.handlePenButtonAsMouse(page, [sample]);
      return;
    }
    try {
      this.handlePointerDown(ev, sample, page);
    } finally {
      // Log after the decision, so the line shows the tool this contact actually got (e.g. "eraser"),
      // not the pre-contact "eraser-armed" state.
      this.updateSpenDebugHud("down", sample);
    }
  }

  private handlePointerDown(ev: PointerEvent, sample: NormalizedPointerInput, page: PageData): void {
    if (sample.pointerType === "pen") {
      ev.preventDefault(); // Prevent Android WebView / browser from hijacking S Pen side button for context menus
      // On Samsung Galaxy Tab Android WebView, pressing the S Pen side button WHILE HOVERING can
      // fire pointerdown with pressure === 0 and (buttons & 1) === 0 before the nib touches glass.
      // Arm the hover barrel latch & show the red eraser ring, and wait for actual nib contact!
      const isHoverOnlyBarrelPress =
        !this.stylusManager.isPenContact(sample) &&
        (this.stylusManager.isPrimaryBarrelDown(sample) ||
          this.stylusManager.isWacomTailEraser(sample));
      if (isHoverOnlyBarrelPress) {
        this.stylusManager.onPointerHover(sample);
        this.hoverWorldPos = this.clientToWorld(sample.clientX, sample.clientY);
        this.scheduleRender();
        return;
      }
    }
    this.beginPointerContact(ev, sample, page);
  }

  private beginPointerContact(
    ev: PointerEvent,
    sample: NormalizedPointerInput,
    page: PageData,
  ): void {
    if (!this.canvasEl) return;
    this.endBarrelDragErase(page);
    if (this.showInsertMenu) {
      this.showInsertMenu = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
    }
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
    if (sample.pointerType === "touch" && this.drawingTouch && this.activePointerId === this.drawingTouch.pointerId) {
      this.turnDrawingIntoPinch(page, this.drawingTouch);
      this.gestureEngine.onTouchDown(sample);
      return;
    }

    const world = this.clientToWorld(sample.clientX, sample.clientY);
    this.activePointerId = sample.pointerId;
    this.activePointerIsPen = sample.pointerType === "pen";
    // Any finger's work can still turn into a pinch when a second one lands
    this.drawingTouch = sample.pointerType === "touch" ? sample : null;
    this.undoTouchDown = null;
    this.penContactStartMs = Date.now();
    this.penContactMaxDistPx = 0;
    try {
      this.canvasEl.setPointerCapture(sample.pointerId);
    } catch {
      // Synthesized pen contact from pointermove may not always allow setPointerCapture on Android WebView
    }
    this.lastWorldPoint = world;

    // Hardware S Pen / Wacom overrides (tail eraser or barrel button)
    this.tempOverrideTool = this.readOnlyMode
      ? null
      : decision.kind === "erase-override"
        ? "eraser"
        : decision.kind === "lasso-override"
          ? "lasso"
          : null;

    const effectiveTool: ActiveTool = this.readOnlyMode
      ? "pan"
      : (this.tempOverrideTool ?? this.activeTool);

    // If an interactive Text/Sticky/LaTeX editor is open and user clicks on canvas, commit & close it
    this.closeEditor();

    // Check ruler rotation handles & body drag first
    if (this.rulerTool.hitTestRotateHandle(world)) {
      this.rotatingRuler = true;
      return;
    }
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
      this.addSpaceItems = {
        strokes: page.strokes.filter((s) => s.bbox.minY >= world.y),
        // Marks on PDF text stay with the printed text
        elements: page.elements.filter((el) => el.y >= world.y && el.type !== "pdf-annotation"),
        totalDy: 0,
      };
      return;
    }

    if (effectiveTool === "pdf-text") {
      this.beginPdfTextSelection(page, world);
      return;
    }

    if (effectiveTool === "snip") {
      this.snipDrag = { from: world, to: world };
      return;
    }

    if (effectiveTool === "eraser") {
      this.pendingEraseRemoved = [];
      this.pendingEraseAdded = [];
      this.applyEraserSegment(page, world, world);
      return;
    }

    if (effectiveTool === "lasso") {
      if (!this.beginSelectionGesture(page, world)) {
        this.lassoTool.clearSelection();
        this.lassoTool.beginLasso(world);
        this.lassoTapStart = world;
      }
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "text") {
      this.undoTouchDown = () => this.closeEditor();
      this.openOrPlaceInteractiveText(page, world, false);
      return;
    }
    if (effectiveTool === "latex") {
      this.undoTouchDown = () => this.closeEditor();
      this.openOrPlaceInteractiveText(page, world, true);
      return;
    }
    if (effectiveTool === "sticky") {
      const known = new Set(page.elements.map((e) => e.id));
      this.openOrPlaceInteractiveSticky(page, world);
      this.undoTouchDown = () => {
        this.closeEditor();
        if (page.elements.some((e) => !known.has(e.id))) this.undoManager.undo();
      };
      return;
    }
    if (effectiveTool === "tape") {
      // If tapping an existing tape, toggle reveal/hide; otherwise start drawing a new tape!
      const hitTape = this.hitTestTape(page, world);
      if (hitTape) {
        hitTape.revealed = !hitTape.revealed;
        this.undoTouchDown = () => {
          hitTape.revealed = !hitTape.revealed;
        };
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
        return;
      }
      this.tapeDragStart = world;
      this.draftTape = {
        id: generateId("tap"),
        type: "tape",
        color: this.tapeColor,
        pattern: this.tapePattern,
        revealed: false,
        label: "",
        x: world.x,
        y: world.y - this.tapeThickness * 0.5,
        width: 12,
        height: this.tapeThickness,
        rotation: 0,
        zIndex: page.elements.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.scheduleRender();
      return;
    }
    if (effectiveTool === "sticker") {
      // Noteshelf-style: drag handles to resize/rotate, drag body to move, tap another
      // sticker to select it, tap empty paper to deselect (then tap again to place).
      if (this.beginSelectionGesture(page, world)) {
        this.scheduleRender();
        return;
      }
      const hit = this.hitTestElementAt(page, world, (e) => e.type === "sticker");
      if (hit) {
        this.lassoTool.selectByIds([], [hit.id], page);
        this.beginSelectionGesture(page, world);
        this.scheduleRender();
        return;
      }
      if (this.lassoTool.hasSelection()) {
        this.lassoTool.clearSelection();
        this.scheduleRender();
        return;
      }
      this.placeSticker(page, world);
      this.undoTouchDown = () => this.undoManager.undo();
      return;
    }
    if (effectiveTool === "wikilink") {
      new InsertWikilinkModal(this.app, this.plugin, (target, alias) => {
        this.addElement(page, "Add link", {
          id: generateId("lnk"),
          type: "wikilink",
          target,
          alias,
          color: "#7c3aed",
          x: world.x,
          y: world.y,
          width: Math.max(110, (alias || target).length * 8.5 + 32),
          height: 30,
          rotation: uprightAngle(page),
          zIndex: page.elements.length,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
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

  /** A second finger landed while the first was at work: take that back and hand both to the gestures. */
  private turnDrawingIntoPinch(page: PageData, first: NormalizedPointerInput): void {
    this.clearHoldToSnapTimer();
    this.strokeEngine.cancelStroke();
    this.rulerTool.endStroke();
    if (this.pendingEraseRemoved.length > 0) {
      const added = new Set(this.pendingEraseAdded.map((s) => s.id));
      const removed = new Set(this.pendingEraseRemoved.map((s) => s.id));
      page.strokes = putBack(this.eraseBefore, removed, page.strokes.filter((s) => !added.has(s.id)));
    }
    this.pendingEraseRemoved = [];
    this.pendingEraseAdded = [];
    this.snapAdjust = null;
    if (this.selectionGestureBefore) {
      const before = this.selectionGestureBefore;
      this.pushSelectionChange(page, "Move selection", before);
      this.undoManager.undo();
    }
    this.selectionGesture = null;
    this.draggingSelection = false;
    this.selectionGestureBefore = null;
    if (this.addSpaceItems) this.shiftItemsDown(this.addSpaceItems, -this.addSpaceItems.totalDy);
    this.addSpaceItems = null;
    this.addSpaceOriginY = null;
    this.snipDrag = null;
    this.tapeDragStart = null;
    this.draftTape = null;
    if (this.lassoTapStart) this.lassoTool.clearSelection();
    this.lassoTapStart = null;
    if (this.pdfSelection?.dragging) this.pdfSelection = null;
    this.draggingRuler = false;
    this.rotatingRuler = false;
    this.panningWithMouse = false;
    this.undoTouchDown?.();
    this.undoTouchDown = null;
    this.tempOverrideTool = null;
    this.activePointerId = null;
    this.drawingTouch = null;
    this.lastWorldPoint = null;
    this.pointerDownClientPos = null;
    this.gestureEngine.onTouchDown(first);
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  /** Ends whatever the pen, finger or mouse is doing now, as if it had been lifted here. */
  private finishGesture(): void {
    const page = this.getCurrentPage();
    this.endBarrelDragErase(page);
    if (this.activePointerId === null) return;
    this.pointerDownClientPos = null; // not a click
    this.finalizeActivePointer({ pointerId: this.activePointerId } as NormalizedPointerInput, page);
  }

  private onPointerMove(ev: PointerEvent): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl) return;

    const samples = this.stylusManager.extractSamples(ev);
    const latest = samples[samples.length - 1];
    if (this.isPenButtonAsMouse(latest)) {
      this.handlePenButtonAsMouse(page, samples);
      return;
    }
    try {
      this.handlePointerMove(ev, page, samples, latest);
    } finally {
      // Log after the state machine consumed this sample, so the [transition] label is current
      if (latest.pointerType === "pen") this.updateSpenDebugHud("move", latest);
    }
  }

  private handlePointerMove(
    ev: PointerEvent,
    page: PageData,
    samples: NormalizedPointerInput[],
    latest: NormalizedPointerInput,
  ): void {
    if (!this.canvasEl) return;
    if (this.activePointerId === latest.pointerId && this.pointerDownClientPos) {
      this.penContactMaxDistPx = Math.max(
        this.penContactMaxDistPx,
        Math.hypot(latest.clientX - this.pointerDownClientPos.x, latest.clientY - this.pointerDownClientPos.y),
      );
    }

    // Track spotlight cursor position in Instructor Mode (works for mouse, S Pen hover, and touch!)
    if (this.instructorSpotlight && this.canvasEl) {
      const rect = this.canvasEl.getBoundingClientRect();
      this.spotlightScreenPos = { x: latest.clientX - rect.left, y: latest.clientY - rect.top };
      this.scheduleRender();
    }

    // Hover tracking: S Pen / Wacom hover ring + S Pen hover barrel button + PDF link cursor.
    // CRITICAL ANDROID S PEN FIX:
    // On Samsung Galaxy Tab (Android Chromium WebView), when the user holds the S Pen side button
    // while hovering (buttons=2 or 32, pressure=0) and THEN touches the nib to the screen,
    // Chromium does NOT fire `pointerdown` — it transitions directly to `pointermove` with
    // pressure > 0 (or buttons & 1)! Similarly, lifting the nib while still holding the side button
    // drops pressure back to 0 on `pointermove` without firing `pointerup`.
    const isPenTipTouching = latest.pointerType === "pen" && this.stylusManager.isPenContact(latest);

    // 1. Android S Pen nib lifted while side button still held (no pointerup fired!) -> finalize stroke cleanly
    if (
      this.activePointerId === latest.pointerId &&
      latest.pointerType === "pen" &&
      !isPenTipTouching
    ) {
      // A bare `buttons=0, pressure=0` sample mid-contact is a WebView glitch (seen right after
      // Android's side-button contextmenu), not a lift: a real lift sends pointerup. Ending the
      // stroke here used to cut it to a dot and drop the rest of the contact.
      if (!this.stylusManager.isPrimaryBarrelButton(latest) && (latest.buttons & ~1) === 0) return;
      this.finalizeActivePointer(latest, page);
      // No pointerup will follow for this contact, so close out stylus state + capture here.
      this.stylusManager.onPointerUp(latest);
      try {
        if (this.canvasEl.hasPointerCapture(latest.pointerId)) {
          this.canvasEl.releasePointerCapture(latest.pointerId);
        }
      } catch {
        // Capture may already be gone on some WebViews
      }
      this.stylusManager.onPointerHover(latest);
      this.hoverWorldPos = this.clientToWorld(latest.clientX, latest.clientY);
      this.syncBarrelDragErase(page, [latest]);
      this.scheduleRender();
      return;
    }

    // 2. Android S Pen nib landed while side button already held (no pointerdown fired!) -> begin contact immediately!
    // Per Pointer Events "chorded buttons", pointerdown is skipped ONLY when another button was
    // already down, so require a non-tip bit; a plain pressed pen dragged in from the toolbar
    // (buttons === 1) must not start a stroke.
    const penSnap = this.stylusManager.getStateSnapshot();
    if (
      this.activePointerId === null &&
      isPenTipTouching &&
      ((latest.buttons & ~1) !== 0 || penSnap.barrelDown || penSnap.tailEraserActive)
    ) {
      ev.preventDefault();
      this.beginPointerContact(ev, latest, page);
      return;
    }

    if (this.activePointerId === null && (latest.buttons === 0 || (latest.pointerType === "pen" && !isPenTipTouching))) {
      const hoverWorld = this.clientToWorld(latest.clientX, latest.clientY);
      if (latest.pointerType === "pen") {
        this.stylusManager.onPointerHover(latest);
        this.hoverWorldPos = hoverWorld;
        this.syncBarrelDragErase(page, samples);
        this.syncStylusToggleFeedback();
      }
      const inspectLinks =
        this.readOnlyMode ||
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
    if (this.drawingTouch) this.drawingTouch = latest;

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

    if (this.rotatingRuler) {
      this.rulerTool.rotateToward(world, true);
      this.scheduleRender();
      return;
    }

    if (this.draggingRuler && this.lastWorldPoint) {
      this.rulerTool.moveBy(world.x - this.lastWorldPoint.x, world.y - this.lastWorldPoint.y);
      this.lastWorldPoint = world;
      this.scheduleRender();
      return;
    }

    if (this.tapeDragStart && this.draftTape) {
      const dx = world.x - this.tapeDragStart.x;
      const dy = world.y - this.tapeDragStart.y;
      const len = Math.max(12, Math.hypot(dx, dy));
      let angle = Math.atan2(dy, dx);
      // Gentle snap to horizontal / vertical so straight revision bars are effortless
      const deg = ((angle * 180) / Math.PI + 360) % 360;
      const snapTargets = [0, 90, 180, 270, 360];
      for (const s of snapTargets) {
        if (Math.abs(deg - s) < 6) {
          angle = ((s % 360) * Math.PI) / 180;
          break;
        }
      }
      const midX = this.tapeDragStart.x + Math.cos(angle) * len * 0.5;
      const midY = this.tapeDragStart.y + Math.sin(angle) * len * 0.5;
      this.draftTape.width = len;
      this.draftTape.height = this.tapeThickness;
      this.draftTape.x = midX - len * 0.5;
      this.draftTape.y = midY - this.tapeThickness * 0.5;
      this.draftTape.rotation = angle;
      this.scheduleRender();
      return;
    }

    // The shape snapped and the pen is still down: keep moving to resize and turn it
    if (this.snapAdjust) {
      const adj = this.snapAdjust;
      if (!adj.moved && Math.hypot(world.x - adj.grab.x, world.y - adj.grab.y) * this.viewport.zoom < 8) return;
      adj.moved = true;
      Object.assign(adj.live, adjustSnappedShape(adj.base, adj.grab, world), { updatedAt: Date.now() });
      this.tileRenderer.markDirty();
      this.scheduleRender();
      return;
    }

    // Mid-stroke S Pen / Wacom barrel button detection (Samsung Galaxy Tab Android WebView!)
    // Only while drawing: switching tools during a move or a drag would lose that gesture's undo step
    const midGesture =
      this.addSpaceItems !== null || this.selectionGesture || this.draggingSelection || this.snipDrag || this.pdfSelection?.dragging;
    if (!this.readOnlyMode && !midGesture && latest.pointerType === "pen" && this.tempOverrideTool === null) {
      const midOverride = this.stylusManager.evaluateMidStrokeOverride(latest);
      if (midOverride) {
        this.strokeEngine.cancelStroke();
        this.tempOverrideTool = midOverride;
        if (midOverride === "eraser") {
          this.pendingEraseRemoved = [];
          this.pendingEraseAdded = [];
        } else if (midOverride === "lasso") {
          this.lassoTool.clearSelection();
          this.lassoTool.beginLasso(world);
        }
      }
    }

    const effectiveTool: ActiveTool = this.tempOverrideTool ?? this.activeTool;

    if (effectiveTool === "laser") {
      this.laserTrail.push({ x: world.x, y: world.y, time: Date.now() });
      this.scheduleRender();
      return;
    }

    if (this.pdfSelection?.dragging) {
      this.pdfSelection.to = world;
      this.updatePdfTextSelection();
      return;
    }

    if (this.snipDrag) {
      this.snipDrag.to = world;
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "add-space" && this.addSpaceOriginY !== null && this.lastWorldPoint) {
      const dy = world.y - this.lastWorldPoint.y;
      if (Math.abs(dy) > 0.5 && this.addSpaceItems) {
        this.shiftItemsDown(this.addSpaceItems, dy);
        this.addSpaceItems.totalDy += dy;
        this.addSpaceOriginY += dy;
        this.lastWorldPoint = world;
        this.tileRenderer.markDirty();
        this.scheduleRender();
      }
      return;
    }

    if (effectiveTool === "eraser" && this.lastWorldPoint) {
      this.hoverWorldPos = world;
      this.applyEraserSegment(page, this.lastWorldPoint, world);
      this.lastWorldPoint = world;
      return;
    }

    if (this.selectionGesture || this.draggingSelection) {
      this.updateSelectionGesture(page, world);
      this.lastWorldPoint = world;
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "lasso") {
      this.lassoTool.updateLasso(world);
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "sticker") return;

    // Feed all coalesced high-Hz S Pen / Wacom samples into StrokeEngine
    if (this.strokeEngine.getActiveStroke()) {
      for (const s of samples) {
        if (s.pointerType === "pen" && !this.stylusManager.isPenContact(s)) continue; // glitch samples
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
    const sample = this.stylusManager.extractSingleSample(ev);
    // Log every pointer type here so a pen re-identified as a finger touch shows up in the debugger
    this.updateSpenDebugHud(ev.type === "pointercancel" ? "cancel" : "up", sample, true);
    this.stylusManager.onPointerUp(sample);

    if (sample.pointerType === "touch" && this.activePointerId !== sample.pointerId) {
      if (ev.type === "pointercancel") this.gestureEngine.onTouchCancel(sample);
      else this.gestureEngine.onTouchUp(sample);
      return;
    }

    if (this.activePointerId !== sample.pointerId) return;
    if (ev.type === "pointercancel") this.snipDrag = null; // interrupted, so not a finished box
    this.finalizeActivePointer(sample, page);
  }

  private finalizeActivePointer(sample: NormalizedPointerInput, page: PageData | null): void {
    if (this.activePointerId !== sample.pointerId) return;
    this.activePointerId = null;
    this.drawingTouch = null;
    this.undoTouchDown = null;
    if (this.activePointerIsPen) {
      const live = this.strokeEngine.getActiveStroke();
      const now = Date.now();
      this.lastPenContact = {
        endMs: now,
        durationMs: now - this.penContactStartMs,
        path: live ? live.points.map((p) => ({ x: p.x, y: p.y })) : [],
      };
    }
    this.clearHoldToSnapTimer();

    if (this.panningWithMouse) {
      const wasClick = this.pointerMovedDistance < 8 && this.pointerDownClientPos !== null;
      const clickPos = this.pointerDownClientPos;
      this.panningWithMouse = false;
      this.lastWorldPoint = null;
      this.pointerDownClientPos = null;
      if (wasClick && clickPos) {
        if (page && this.isLassoRightClick(sample)) this.showLassoMenu(page, clickPos);
        else this.handleInteractiveTap(clickPos.x, clickPos.y);
      }
      return;
    }

    if (this.rotatingRuler) {
      this.rotatingRuler = false;
      this.scheduleRender();
      return;
    }

    if (this.draggingRuler) {
      this.draggingRuler = false;
      return;
    }

    if (this.tapeDragStart && this.draftTape && page) {
      const committed = this.draftTape;
      this.tapeDragStart = null;
      this.draftTape = null;
      if (committed.width >= 16) {
        this.undoManager.execute({
          label: "Draw study tape",
          timestamp: Date.now(),
          execute: () => page.elements.push(committed),
          undo: () => {
            page.elements = page.elements.filter((e) => e.id !== committed.id);
          },
        });
        this.tileRenderer.markDirty();
        this.queueAutosave();
      }
      this.scheduleRender();
      return;
    }

    const effectiveTool: ActiveTool = this.tempOverrideTool ?? this.activeTool;
    this.tempOverrideTool = null;

    if (this.snapAdjust) {
      this.snapAdjust = null;
      this.rulerTool.endStroke();
      this.queueAutosave();
      this.scheduleRender();
      return;
    }

    if (this.pdfSelection?.dragging) {
      this.pdfSelection.dragging = false;
      this.updatePdfTextSelection();
      return;
    }

    const snip = this.snipDrag;
    this.snipDrag = null;
    if (!page) return;

    if (snip) {
      this.scheduleRender();
      const region = snipRegion(page, boxFromCorners(snip.from, snip.to));
      if (region) void this.saveSnip(page, region);
      else new Notice("Drag a box around the part you want to snip.");
      return;
    }

    if (effectiveTool === "laser") {
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "add-space") {
      this.addSpaceOriginY = null;
      const moved = this.addSpaceItems;
      this.addSpaceItems = null;
      if (moved && moved.totalDy !== 0 && moved.strokes.length + moved.elements.length > 0) {
        this.undoManager.pushExecuted({
          label: "Add space",
          timestamp: Date.now(),
          execute: () => this.shiftItemsDown(moved, moved.totalDy),
          undo: () => this.shiftItemsDown(moved, -moved.totalDy),
        });
      }
      this.queueAutosave();
      return;
    }

    if (effectiveTool === "eraser") {
      this.commitPendingErase(page);
      return;
    }

    if (this.selectionGesture || this.draggingSelection) {
      this.endSelectionGesture(page);
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "lasso") {
      const path = this.lassoTool.getLassoPath();
      const start = this.lassoTapStart;
      this.lassoTapStart = null;
      const last = path[path.length - 1];
      const isTap =
        !!start && (!last || Math.hypot(last.x - start.x, last.y - start.y) < 6 / this.viewport.zoom);
      this.lassoTool.completeLasso(page);
      if (isTap && start && !this.lassoTool.hasSelection()) {
        const hit = this.hitTestElementAt(page, start);
        if (hit) this.lassoTool.selectByIds([], [hit.id], page);
      }
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
      return;
    }

    if (effectiveTool === "sticker") {
      this.scheduleRender();
      return;
    }

    // Shapes are told apart better by every point the pen gave than by the thinned-out stroke
    const rawPoints = this.strokeEngine.getActiveStroke()?.points.slice();
    const finished = this.strokeEngine.endStroke();
    this.rulerTool.endStroke();
    if (!finished) return;

    // Auto-recognize geometric shape when using Shape tool
    if (effectiveTool === "shape") {
      const recognized = this.shapeRecognizer.recognize(rawPoints ? { ...finished, points: rawPoints } : finished);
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

  /** Push the erase gathered in pendingEraseRemoved/Added as one undo step. */
  private commitPendingErase(page: PageData): void {
    if (this.pendingEraseRemoved.length > 0) {
      // Pieces cut and then erased again in the same sweep belong to neither side
      const addedIds = new Set(this.pendingEraseAdded.map((s) => s.id));
      const removedIds = new Set(this.pendingEraseRemoved.map((s) => s.id));
      const removed = this.pendingEraseRemoved.filter((s) => !addedIds.has(s.id));
      const added = this.pendingEraseAdded.filter((s) => !removedIds.has(s.id));
      const before = this.eraseBefore;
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
          page.strokes = putBack(before, new Set(removed.map((s) => s.id)), page.strokes.filter((s) => !addSet.has(s.id)));
        },
      });
      this.queueAutosave();
    }
    this.pendingEraseRemoved = [];
    this.pendingEraseAdded = [];
  }

  /**
   * Samsung S Pen, side button held with the nib on the glass: the WebView ends the contact after a
   * couple of samples and streams the rest as zero-pressure "hover" samples. Erase along them.
   */
  private applyBarrelDragErase(page: PageData, samples: NormalizedPointerInput[]): void {
    if (this.readOnlyMode) return;
    if (!this.barrelEraseLast) {
      this.pendingEraseRemoved = [];
      this.pendingEraseAdded = [];
      const contact = this.lastPenContact;
      // Only a drag that starts straight out of a contact continues it (BARREL_DRAG_START_MS window).
      if (contact && Date.now() - contact.endMs <= 250 && contact.path.length > 0) {
        // A short contact is the start of this same gesture: wipe the ink blip it left. A long one was
        // real writing with the button pressed mid-stroke, so erasing starts from where it ended.
        if (contact.durationMs <= 250 || contact.path.length <= 8) {
          for (let i = 0; i < contact.path.length; i++) {
            this.applyEraserSegment(page, contact.path[Math.max(0, i - 1)], contact.path[i]);
          }
        }
        this.barrelEraseLast = contact.path[contact.path.length - 1];
      }
      if (this.isStylusDebugEnabled()) this.pushSpenDebugLine("drag        → eraser (button held on glass)");
    }
    // Every pen sample counts: after Android's contextmenu the held button reads buttons=0.
    for (const s of samples) {
      if (s.pointerType !== "pen") continue;
      const w = this.clientToWorld(s.clientX, s.clientY);
      this.applyEraserSegment(page, this.barrelEraseLast ?? w, w);
      this.barrelEraseLast = w;
    }
    this.hoverWorldPos = this.barrelEraseLast;
  }

  private endBarrelDragErase(page: PageData | null): void {
    if (!this.barrelEraseLast) return;
    this.barrelEraseLast = null;
    this.lastPenContact = null;
    if (page) this.commitPendingErase(page);
  }

  private syncBarrelDragErase(page: PageData, samples: NormalizedPointerInput[]): void {
    if (this.stylusManager.isBarrelDragActive()) this.applyBarrelDragErase(page, samples);
    else this.endBarrelDragErase(page);
  }

  private applyEraserSegment(page: PageData, from: Point2D, to: Point2D): void {
    const res = this.eraserEngine.eraseAlongSegment(
      page.strokes,
      from,
      to,
      this.eraserRadius,
      this.eraserMode,
    );
    if (res.removedStrokeIds.length === 0) return;

    if (this.pendingEraseRemoved.length === 0) this.eraseBefore = page.strokes;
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

  // ─── Selection Editing, Clipboard, Snips & Palette Commands ────────────────

  private refreshAfterEdit(): void {
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private snapshotSelection(page: PageData): SelectionSnapshot {
    return {
      strokes: this.lassoTool.getSelectedStrokes(page).map((st) => JSON.parse(JSON.stringify(st)) as Stroke),
      elements: this.lassoTool.getSelectedElements(page).map((el) => JSON.parse(JSON.stringify(el)) as PageElement),
    };
  }

  /** Records an edit already made to the selected items (same items, new values) as one undo step. */
  private pushSelectionChange(page: PageData, label: string, before: SelectionSnapshot): void {
    this.pushItemsChange(page, label, before, this.snapshotSelection(page));
  }

  /** One undo step for items that went from `before` to `after` (deep copies). */
  private pushItemsChange(page: PageData, label: string, before: SelectionSnapshot, after: SelectionSnapshot): void {
    // Only the fields this edit changed, so undoing a move keeps text typed after it
    const put = (live: object, saved: object, other: object | undefined) => {
      const to = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
      const from = (other ?? {}) as Record<string, unknown>;
      for (const key of new Set([...Object.keys(to), ...Object.keys(from)])) {
        if (JSON.stringify(to[key]) === JSON.stringify(from[key])) continue;
        if (key in to) Reflect.set(live, key, to[key]);
        else Reflect.deleteProperty(live, key);
      }
    };
    const restore = (snap: SelectionSnapshot, from: SelectionSnapshot) => {
      const fromById = new Map<string, object>([...from.strokes, ...from.elements].map((it) => [it.id, it]));
      const strokes = new Map(page.strokes.map((st) => [st.id, st]));
      const elements = new Map(page.elements.map((el) => [el.id, el]));
      for (const st of snap.strokes) {
        const live = strokes.get(st.id);
        if (live) put(live, st, fromById.get(st.id));
      }
      for (const el of snap.elements) {
        const live = elements.get(el.id);
        if (live) put(live, el, fromById.get(el.id));
        if (live?.type === "sticker" && live.svgData) {
          this.imageCache.delete(`sticker:${el.id}`);
          this.cacheStickerSvg(el.id, live.svgData);
        }
      }
      this.tileRenderer.markDirty();
    };
    this.undoManager.pushExecuted({
      label,
      timestamp: Date.now(),
      execute: () => restore(after, before),
      undo: () => restore(before, after),
    });
  }

  /** Records items just added to the page (and now selected) as one undo step. */
  private pushInsertedSelection(page: PageData, label: string): void {
    const strokes = this.lassoTool.getSelectedStrokes(page);
    const elements = this.lassoTool.getSelectedElements(page);
    const strokeIds = new Set(strokes.map((s) => s.id));
    const elementIds = new Set(elements.map((e) => e.id));
    this.undoManager.pushExecuted({
      label,
      timestamp: Date.now(),
      execute: () => {
        page.strokes.push(...strokes);
        page.elements.push(...elements);
      },
      undo: () => {
        page.strokes = page.strokes.filter((s) => !strokeIds.has(s.id));
        page.elements = page.elements.filter((e) => !elementIds.has(e.id));
        this.lassoTool.clearSelection();
      },
    });
  }

  private deleteSelection(page: PageData, label: string): void {
    const strokesBefore = page.strokes;
    const elementsBefore = page.elements;
    const { removedStrokes, removedElements } = this.lassoTool.deleteSelection(page);
    if (removedStrokes.length + removedElements.length === 0) return;
    const strokeIds = new Set(removedStrokes.map((s) => s.id));
    const elementIds = new Set(removedElements.map((e) => e.id));
    this.undoManager.pushExecuted({
      label,
      timestamp: Date.now(),
      execute: () => {
        page.strokes = page.strokes.filter((s) => !strokeIds.has(s.id));
        page.elements = page.elements.filter((e) => !elementIds.has(e.id));
        this.lassoTool.clearSelection();
      },
      undo: () => {
        page.strokes = putBack(strokesBefore, strokeIds, page.strokes);
        page.elements = putBack(elementsBefore, elementIds, page.elements);
      },
    });
    this.refreshAfterEdit();
  }

  private copySelection(page: PageData): void {
    if (!this.lassoTool.copySelection(page, this.notebook?.handle.dirPath)) return;
    new Notice("Copied. Paste it on any page or in another notebook.");
    this.buildWorkspaceDom();
    this.resizeCanvas();
  }

  private cutSelection(page: PageData): void {
    if (!this.lassoTool.copySelection(page, this.notebook?.handle.dirPath)) return;
    this.deleteSelection(page, "Cut selection");
  }

  /** Pastes with its center on `at`; without it, next to the original or in the middle of the view. */
  private async pasteSelection(page: PageData, at?: Point2D): Promise<void> {
    const nb = this.notebook;
    const copied = this.lassoTool.getClipboard();
    if (!nb || !copied) return;
    const payload = copied.sourceDir === nb.handle.dirPath ? copied : await this.bringClipboardInto(nb.handle, copied);
    // Copying pictures takes a moment; the reader may have turned the page meanwhile
    if (this.getCurrentPage() !== page) return;
    if (payload.strokes.length + payload.elements.length === 0) return;
    const samePage = copied.sourcePageId === page.id;
    if (!this.lassoTool.pasteClipboard(page, at ?? (samePage ? undefined : this.getViewportCenterWorld(page)), payload)) return;
    this.pushInsertedSelection(page, "Paste");
    this.activeTool = "lasso";
    this.refreshAfterEdit();
    void this.preloadCurrentPageAssets();
  }

  /** A mouse right-click with the lasso. Android also reports the S Pen side button as a right-click; that one erases. */
  private isLassoRightClick(sample: NormalizedPointerInput): boolean {
    return (
      sample.pointerType === "mouse" &&
      sample.button === 2 &&
      this.activeTool === "lasso" &&
      !this.readOnlyMode &&
      Date.now() - this.stylusManager.getLastPenActivityMs() > PEN_CONTEXTMENU_WINDOW_MS
    );
  }

  private showLassoMenu(page: PageData, client: Point2D): void {
    const at = this.clientToWorld(client.x, client.y);
    const hasSelection = this.lassoTool.hasSelection();
    const menu = new Menu();
    const add = (title: string, icon: string, enabled: boolean, run: () => void) =>
      menu.addItem((item) => item.setTitle(title).setIcon(icon).setDisabled(!enabled).onClick(run));
    add("Copy", "copy", hasSelection, () => this.copySelection(page));
    add("Cut", "scissors", hasSelection, () => this.cutSelection(page));
    add("Paste here", "clipboard-paste", this.lassoTool.getClipboard() !== null, () => void this.pasteSelection(page, at));
    menu.addSeparator();
    add("Delete", "trash-2", hasSelection, () => this.deleteSelection(page, "Delete selection"));
    menu.showAtPosition(client, this.canvasEl?.ownerDocument);
  }

  /** Makes a copy from another notebook self-contained: pictures are copied, recording links dropped. */
  private async bringClipboardInto(handle: NotebookHandle, copied: ClipboardPayload): Promise<ClipboardPayload> {
    const payload = JSON.parse(JSON.stringify(copied)) as ClipboardPayload;
    for (const item of [...payload.strokes, ...payload.elements]) {
      delete item.audioId;
      delete item.audioStartMs;
    }
    for (const stroke of payload.strokes) {
      delete stroke.audioEndMs;
      for (const pt of stroke.points) delete pt.audioTimeMs;
    }
    const moved = new Map<string, string | null>();
    for (const el of payload.elements) {
      if (el.type !== "image") continue;
      if (!moved.has(el.src)) {
        try {
          const bytes = await this.plugin.fsAdapter.readBinary(joinVaultPath(copied.sourceDir ?? "", el.src));
          const name = `${generateId("paste")}-${el.src.split("/").pop() ?? "image.png"}`;
          moved.set(el.src, await this.plugin.store.saveAttachment(handle.dirPath, name, bytes));
        } catch {
          moved.set(el.src, null);
        }
      }
    }
    const missing = payload.elements.filter((el) => el.type === "image" && !moved.get(el.src)).length;
    if (missing > 0) new Notice(`${missing} picture(s) could not be read and were not pasted.`);
    payload.elements = payload.elements.filter((el) => el.type !== "image" || moved.get(el.src));
    for (const el of payload.elements) {
      if (el.type === "image") el.src = moved.get(el.src) ?? el.src;
    }
    return payload;
  }

  // ─── PDF Text Selection ────────────────────────────────────────────────────

  private loadPdfWords(page: PageData): Promise<PdfWord[] | null> {
    const cached = this.pdfWords.get(page.id);
    if (cached) return cached;
    const nb = this.notebook;
    const pdf = page.pdfBackground;
    if (!nb || !pdf) return Promise.resolve(null);
    const full = joinVaultPath(nb.handle.dirPath, pdf.pdfPath);
    const loading = this.plugin.fsAdapter
      .readBinary(full)
      .then((bytes) => this.pdfImporter.readPageWords(bytes, pdf.pdfPageNumber, page.width, page.height, full))
      .catch(() => null);
    if (this.pdfWords.size >= 12) {
      const oldest = this.pdfWords.keys().next().value;
      if (oldest !== undefined) this.pdfWords.delete(oldest);
    }
    this.pdfWords.set(page.id, loading);
    void loading.then((words) => {
      if (words === null) this.pdfWords.delete(page.id); // allow another try
    });
    return loading;
  }

  private beginPdfTextSelection(page: PageData, world: Point2D): void {
    if (!page.pdfBackground) {
      new Notice("This page has no PDF text to select.");
      return;
    }
    const selection = {
      pageId: page.id,
      from: world,
      to: world,
      dragging: true,
      words: [] as PdfWord[],
      range: null,
      rects: [],
    };
    this.pdfSelection = selection;
    this.scheduleRender();
    void this.loadPdfWords(page).then((words) => {
      if (this.pdfSelection !== selection) return;
      if (!words || words.length === 0) {
        this.pdfSelection = null;
        new Notice(words ? "This PDF page has no selectable text. It may be a scan." : "The text of this PDF could not be read.");
        return;
      }
      selection.words = words;
      this.updatePdfTextSelection();
    });
  }

  private updatePdfTextSelection(): void {
    const sel = this.pdfSelection;
    if (!sel) return;
    if (sel.words.length > 0) {
      const isTap = Math.hypot(sel.to.x - sel.from.x, sel.to.y - sel.from.y) * this.viewport.zoom < 5;
      if (isTap) {
        // A tap picks the word under it; a tap on empty paper clears the selection
        const at = pdfWordAt(sel.words, sel.from, 4);
        sel.range = at >= 0 ? joinPieces(sel.words, { from: at, to: at }) : null;
      } else {
        sel.range = selectPdfWords(sel.words, sel.from, sel.to);
      }
      sel.rects = sel.range ? pdfRangeRects(sel.words, sel.range) : [];
      if (!sel.range && !sel.dragging) this.pdfSelection = null;
    }
    this.scheduleRender();
  }

  /** The text selection, if it belongs to what is on screen right now. */
  private currentPdfSelection(page: PageData): CanvasView["pdfSelection"] {
    return this.activeTool === "pdf-text" && this.pdfSelection?.pageId === page.id ? this.pdfSelection : null;
  }

  private copyPdfText(): void {
    const sel = this.pdfSelection;
    if (!sel?.range) return;
    const text = pdfRangeText(sel.words, sel.range);
    const failed = () => new Notice("The text could not be copied.");
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      failed();
      return;
    }
    void navigator.clipboard.writeText(text).then(() => new Notice("Copied text."), failed);
  }

  private markPdfText(page: PageData, kind: "highlight" | "underline" | "strikeout", color?: string): void {
    const sel = this.currentPdfSelection(page);
    if (!sel?.range || this.readOnlyMode) return;
    const el = this.pdfAnnotator.addAnnotation(page, kind, sel.rects, { color, opacity: kind === "highlight" ? 0.55 : 0.9 });
    this.undoManager.pushExecuted({
      label: `PDF ${kind}`,
      timestamp: Date.now(),
      execute: () => page.elements.push(el),
      undo: () => {
        page.elements = page.elements.filter((e) => e.id !== el.id);
      },
    });
    this.finishPdfTextEdit();
  }

  /** Highlights, underlines and strikeouts that touch the selected text. */
  private marksOnPdfSelection(page: PageData): PageElement[] {
    const rects = this.currentPdfSelection(page)?.rects ?? [];
    const inset = (r: BoundingBox) => ({ minX: r.minX + 1, minY: r.minY + 2, maxX: r.maxX - 1, maxY: r.maxY - 2 });
    return page.elements.filter(
      (el) => el.type === "pdf-annotation" && el.rects.some((r) => rects.some((s) => bboxIntersects(inset(r), inset(s)))),
    );
  }

  private removePdfMarks(page: PageData): void {
    const ids = new Set(this.marksOnPdfSelection(page).map((el) => el.id));
    if (ids.size === 0 || this.readOnlyMode) return;
    const before = page.elements;
    const remove = () => {
      page.elements = page.elements.filter((e) => !ids.has(e.id));
    };
    this.undoManager.execute({
      label: "Remove PDF marks",
      timestamp: Date.now(),
      execute: remove,
      undo: () => {
        page.elements = putBack(before, ids, page.elements);
      },
    });
    this.finishPdfTextEdit();
  }

  private finishPdfTextEdit(): void {
    this.pdfSelection = null;
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  /** Shows the Copy / Highlight bar next to finished text selections and keeps it there while panning. */
  private syncPdfTextBar(page: PageData): void {
    const sel = this.currentPdfSelection(page);
    if (!sel?.range || sel.dragging || !this.stageEl) {
      this.pdfTextBarEl?.remove();
      this.pdfTextBarEl = null;
      return;
    }
    // Rebuilt for every new selection and whenever the workspace around it was rebuilt
    if (!this.pdfTextBarEl || this.pdfTextBarEl.parentElement !== this.stageEl || this.pdfTextBarEl.dataset.range !== `${sel.range.from}-${sel.range.to}`) {
      this.pdfTextBarEl?.remove();
      this.pdfTextBarEl = this.buildPdfTextBar(this.stageEl, page);
      this.pdfTextBarEl.dataset.range = `${sel.range.from}-${sel.range.to}`;
    }
    const bar = this.pdfTextBarEl;
    const box = mergeBBoxes(sel.rects);
    const a = this.viewport.worldToScreen(box.minX, box.minY);
    const b = this.viewport.worldToScreen(box.maxX, box.maxY);
    const top = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
    const bottom = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
    const maxLeft = Math.max(8, this.stageEl.clientWidth - bar.offsetWidth - 8);
    const maxTop = Math.max(8, this.stageEl.clientHeight - bar.offsetHeight - 8);
    const above = top.y - bar.offsetHeight - 10;
    const wantedTop = above >= 8 ? above : bottom.y + 10;
    const left = Math.min(maxLeft, Math.max(8, (top.x + bottom.x - bar.offsetWidth) * 0.5));
    bar.style.left = `${left}px`;
    bar.style.top = `${Math.min(maxTop, Math.max(8, wantedTop))}px`;
  }

  private buildPdfTextBar(stage: HTMLElement, page: PageData): HTMLElement {
    const bar = stage.createDiv({ cls: "ln-pdf-text-bar", attr: { role: "toolbar", "aria-label": "Selected PDF text" } });
    // Keep presses on the bar away from the canvas underneath
    bar.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    const button = (label: string, title: string, run: () => void, icon?: IconName) => {
      const btn = bar.createEl("button", { cls: "ln-btn-sm", attr: { type: "button", title } });
      if (icon) appendIcon(btn, icon, 13);
      btn.createSpan({ text: label });
      btn.addEventListener("click", run);
    };
    button("Copy", "Copy text (Ctrl+C)", () => this.copyPdfText(), "duplicate");
    if (this.readOnlyMode) return bar;
    for (const color of HIGHLIGHTER_COLORS.slice(0, 5)) {
      const dot = bar.createEl("button", {
        cls: "ln-lasso-hl-dot",
        attr: { type: "button", title: "Highlight", "aria-label": `Highlight ${color}` },
      });
      dot.style.backgroundColor = color;
      dot.addEventListener("click", () => this.markPdfText(page, "highlight", color));
    }
    button("Underline", "Underline this text", () => this.markPdfText(page, "underline"));
    button("Strike", "Strike this text out", () => this.markPdfText(page, "strikeout"));
    if (this.marksOnPdfSelection(page).length > 0) {
      button("Remove", "Remove the marks on this text", () => this.removePdfMarks(page), "trash");
    }
    return bar;
  }

  private shiftItemsDown(items: { strokes: Stroke[]; elements: PageElement[] }, dy: number): void {
    for (const s of items.strokes) {
      for (const pt of s.points) pt.y += dy;
      s.bbox.minY += dy;
      s.bbox.maxY += dy;
    }
    for (const el of items.elements) el.y += dy;
  }

  private snipOutline(): Point2D[] | null {
    if (!this.snipDrag) return null;
    const { minX, minY, maxX, maxY } = boxFromCorners(this.snipDrag.from, this.snipDrag.to);
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }

  private snipSelection(page: PageData): void {
    const box = this.lassoTool.getSelectionState(page).bbox;
    const region = box ? snipRegion(page, box, 8) : null;
    if (region) void this.saveSnip(page, region);
    else new Notice("Select something with the lasso first.");
  }

  /** Saves part of the page as a PNG in the notebook's attachments and copies an embed link to it. */
  private async saveSnip(page: PageData, region: BoundingBox): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    const pdf = page.pdfBackground;
    try {
      const bytes = await renderSnip(new PageRenderer(this.brushEngine), page, region, {
        pdfBackgroundImage: pdf ? this.pdfCanvasCache.get(`${pdf.pdfPath}#${pdf.pdfPageNumber}`) ?? null : null,
        coverBackgroundImage: page.template.kind === "cover" ? this.coverBgImage : null,
        imageCache: this.imageCache,
        hiddenStrokeIds: this.reveal && this.reveal.pageId === page.id ? this.reveal.hidden : null,
      });
      if (!bytes) throw new Error("the picture could not be drawn");
      const name = snipFileName(new Date(), generateId("s").slice(-4));
      const rel = await this.plugin.store.saveAttachment(nb.handle.dirPath, name, bytes);
      this.copyLinkText(`![[${joinVaultPath(nb.handle.dirPath, rel)}]]`, "Snip saved, link copied");
    } catch (err) {
      new Notice(`Could not save the snip: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Zooms so all ink and elements on the page are visible (handy on infinite boards). */
  private fitInk(page: PageData): void {
    if (!this.stageEl) return;
    const boxes = [
      ...page.strokes.map((s) => s.bbox),
      ...page.elements.map((e) => ({ minX: e.x, minY: e.y, maxX: e.x + e.width, maxY: e.y + e.height })),
    ];
    if (boxes.length === 0) {
      new Notice("Nothing is written on this page yet.");
      return;
    }
    this.viewport.fitToBounds(mergeBBoxes(boxes), this.stageEl.clientWidth, this.stageEl.clientHeight);
    this.scheduleRender();
  }

  private clearInk(page: PageData): void {
    if (page.strokes.length === 0) {
      new Notice("There is no ink on this page.");
      return;
    }
    this.lassoTool.selectByIds(page.strokes.map((s) => s.id), [], page);
    this.deleteSelection(page, "Clear page ink");
    new Notice("Cleared the ink on this page. Undo brings it back.");
  }

  private activateTool(tool: ActiveTool): void {
    if (tool === "pen") this.activeStyle = { ...this.lastPenStyle };
    if (tool === "highlighter") this.activeStyle = { ...this.lastHighlighterStyle };
    if (tool !== "lasso") this.lassoTool.clearSelection();
    this.activeTool = tool;
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  /** Runs a command-palette action; with `checking`, only reports whether it applies right now. */
  runCommand(command: CanvasCommand, checking: boolean): boolean {
    const page = this.getCurrentPage();
    if (!page || this.audienceOf || this.activePointerId !== null) return false;
    const viewOnly = ["undo", "redo", "copy", "snip-selection", "fit-ink"].includes(command.kind);
    if (this.readOnlyMode && !viewOnly) return false;
    const needsSelection = command.kind === "copy" || command.kind === "cut" || command.kind === "snip-selection";
    if (needsSelection && !this.lassoTool.hasSelection()) return false;
    if (command.kind === "tool" && command.tool === "pdf-text" && !page.pdfBackground) return false;
    if (command.kind === "paste" && !this.lassoTool.getClipboard()) return false;
    const preset =
      command.kind === "preset"
        ? this.plugin.settings.penPresets.filter(
            (p) => p.style.brush.startsWith("highlighter") === command.highlighter,
          )[command.slot - 1]
        : undefined;
    if (command.kind === "preset" && !preset) return false;
    if (checking) return true;

    switch (command.kind) {
      case "tool":
        this.activateTool(command.tool);
        break;
      case "preset":
        if (preset) this.selectPreset(preset);
        this.lassoTool.clearSelection();
        this.buildWorkspaceDom();
        this.resizeCanvas();
        this.scheduleRender();
        break;
      case "undo":
        this.performUndo();
        break;
      case "redo":
        this.performRedo();
        break;
      case "copy":
        this.copySelection(page);
        break;
      case "cut":
        this.cutSelection(page);
        break;
      case "paste":
        void this.pasteSelection(page);
        break;
      case "snip-selection":
        this.snipSelection(page);
        break;
      case "next-color":
      case "next-size":
        this.cycleInk(command.kind === "next-color");
        break;
      case "fit-ink":
        this.fitInk(page);
        break;
      case "clear-ink":
        this.clearInk(page);
        break;
    }
    return true;
  }

  /** Steps the current pen (or highlighter) to its next favourite colour or next size. */
  private cycleInk(color: boolean): void {
    const isHl = this.activeStyle.brush.startsWith("highlighter");
    if (color) {
      const colors = isHl ? HIGHLIGHTER_COLORS : this.plugin.settings.favoriteColors;
      if (colors.length === 0) return;
      const at = this.activeStyle.effect
        ? -1
        : colors.findIndex((c) => c.toLowerCase() === this.activeStyle.color.toLowerCase());
      this.activeStyle.color = colors[(at + 1) % colors.length];
      this.activeStyle.effect = undefined;
    } else {
      const sizes = isHl ? HIGHLIGHTER_SIZES : PEN_SIZES;
      this.activeStyle.width = sizes.find((w) => w > this.activeStyle.width + 0.01) ?? sizes[0];
      new Notice(`${isHl ? "Highlighter" : "Pen"} size: ${this.activeStyle.width} pt`, 1000);
    }
    if (isHl) this.lastHighlighterStyle = { ...this.activeStyle };
    else this.lastPenStyle = { ...this.activeStyle };
    this.syncActivePreset();
    this.buildWorkspaceDom();
    this.resizeCanvas();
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
        const tip = active.points[active.points.length - 1];
        this.strokeEngine.cancelStroke();
        const el = snapped.element;
        el.zIndex = page.elements.length;
        this.snapAdjust = {
          live: el,
          base: JSON.parse(JSON.stringify(el)) as ShapeElement,
          grab: { x: tip.x, y: tip.y },
          moved: false,
        };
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
      this.addElement(page, "Convert to link", {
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
      this.addElement(page, "Convert to text", {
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

    new Notice(`Converted to ${target}: ${res.output}`);
  }

  /** Puts a new element on `page` as one undo step. The page may have been turned while a dialog was open. */
  private addElement(page: PageData, label: string, el: PageElement, nb = this.notebook): void {
    if (this.getCurrentPage() !== page) {
      if (!nb?.pages.includes(page)) return;
      page.elements.push(el);
      this.plugin.store
        .savePage(nb.handle, page, nb.pages, nb.index, { syncMarkdown: this.plugin.settings.autoSyncMarkdown })
        .catch((err: unknown) => new Notice(`Could not save page ${page.pageNumber}: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    this.undoManager.execute({
      label,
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

  private hitTestTape(page: PageData, world: Point2D): TapeElement | null {
    for (let i = page.elements.length - 1; i >= 0; i--) {
      const e = page.elements[i];
      if (e.type !== "tape") continue;
      const cx = e.x + e.width * 0.5;
      const cy = e.y + e.height * 0.5;
      const cos = Math.cos(-(e.rotation || 0));
      const sin = Math.sin(-(e.rotation || 0));
      const dx = world.x - cx;
      const dy = world.y - cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= e.width * 0.5 + 4 && Math.abs(ly) <= e.height * 0.5 + 4) {
        return e;
      }
    }
    return null;
  }

  private openOrPlaceInteractiveText(page: PageData, world: Point2D, asLatex: boolean): void {
    const existing = page.elements.find(
      (e): e is TextElement => e.type === "text" && hitsElement(e, world, 6),
    );
    if (existing) {
      this.openEditor(page, existing);
      return;
    }

    const fontSize = asLatex ? 18 : 15;
    const el: TextElement = {
      id: generateId("txt"),
      type: "text",
      content: "",
      latex: asLatex ? "" : undefined,
      fontFamily: "sans-serif",
      fontSize,
      color: this.activeStyle.color,
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: true,
      ...(asLatex ? {} : { autoWidth: true }),
      // OneNote-style: the caret lands where you tapped (box padding is 8 × 6)
      x: asLatex ? world.x : world.x - 8,
      y: asLatex ? world.y : world.y - 6 - fontSize * 0.7,
      width: asLatex ? 280 : 60,
      height: asLatex ? 64 : fontSize * 1.38 + 12,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    standUpright(page, el, world);
    page.elements.push(el);
    this.openEditor(page, el, true);
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private openOrPlaceInteractiveSticky(page: PageData, world: Point2D): void {
    const existing = page.elements.find(
      (e): e is StickyNoteElement =>
        e.type === "sticky-note" && hitsElement(e, world, 0, e.collapsed ? 30 : e.height),
    );
    if (existing) {
      this.openEditor(page, existing);
      return;
    }

    const el: StickyNoteElement = {
      id: generateId("stk"),
      type: "sticky-note",
      title: "Sticky Note",
      content: "",
      color: "#fef08a",
      collapsed: false,
      x: world.x,
      y: world.y,
      width: 190,
      height: 145,
      rotation: 0,
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    standUpright(page, el, world);
    page.elements.push(el);
    this.openEditor(page, el, true);
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private insertMathElementAtViewportCenter(latexExpr: string): void {
    const page = this.getCurrentPage();
    if (!page) return;
    const center = this.getViewportCenterWorld(page);
    const el: TextElement = {
      id: generateId("txt"),
      type: "text",
      content: `$$${latexExpr}$$`,
      latex: latexExpr,
      fontFamily: "Georgia, serif",
      fontSize: 18,
      color: this.activeStyle.color,
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: true,
      x: center.x - 120,
      y: center.y - 28,
      width: Math.max(180, latexExpr.length * 11 + 36),
      height: 46,
      rotation: uprightAngle(page),
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.addElement(page, "Insert math equation", el);
    new Notice("Inserted equation onto page.");
  }

  /** Starts typing in a text box, sticky note or equation. `created`: it was just put on the page. */
  private openEditor(page: PageData, el: PageElement, created = false): void {
    this.closeEditor();
    this.editSession = {
      page,
      id: el.id,
      before: created ? null : (JSON.parse(JSON.stringify(el)) as PageElement),
      list: page.elements,
    };
    this.editingElementId = el.id;
    this.renderInteractiveEditorOverlay();
  }

  /** Ends typing. Everything done to the box since it was opened becomes one undo step. */
  private closeEditor(): void {
    const session = this.editSession;
    const id = this.editingElementId;
    this.editSession = null;
    this.editingElementId = null;
    if (id === null) return;
    this.renderInteractiveEditorOverlay();
    if (!session) return;
    const { page, before, list } = session;
    const placed = page.elements.find((e) => e.id === id);
    this.removeIfEmptyText(page, id);
    const now = page.elements.find((e) => e.id === id);
    const remove = () => {
      page.elements = page.elements.filter((e) => e.id !== id);
    };
    if (!before && now) {
      this.undoManager.pushExecuted({
        label: now.type === "sticky-note" ? "Add sticky note" : "Add text",
        timestamp: Date.now(),
        execute: () => page.elements.push(now),
        undo: remove,
      });
    } else if (before && now) {
      const { updatedAt: _a, ...was } = before;
      const { updatedAt: _b, ...is } = now;
      if (JSON.stringify(was) !== JSON.stringify(is)) {
        now.updatedAt = Date.now();
        const after = JSON.parse(JSON.stringify(now)) as PageElement;
        this.pushItemsChange(page, "Edit text", { strokes: [], elements: [before] }, { strokes: [], elements: [after] });
      }
    } else if (before && (placed || list.some((e) => e.id === id))) {
      // Deleted with its bin button, or emptied
      const old = list.map((e) => (e.id === id ? before : e));
      this.undoManager.pushExecuted({
        label: "Delete text",
        timestamp: Date.now(),
        execute: remove,
        undo: () => {
          page.elements = putBack(old, new Set([id]), page.elements);
        },
      });
    }
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private renderInteractiveEditorOverlay(): void {
    const layer = this.overlayLayerEl;
    if (!layer) return;
    layer.empty();
    this.activeEditorEl = null;

    const page = this.getCurrentPage();
    if (!page || !this.editingElementId) return;
    const el = page.elements.find((e) => e.id === this.editingElementId);
    if (!el || (el.type !== "text" && el.type !== "sticky-note")) {
      this.editingElementId = null;
      return;
    }

    const isRich = el.type === "text" && el.latex === undefined;
    const card = layer.createDiv({
      cls: `ln-inline-editor ${el.type === "sticky-note" ? "is-sticky" : el.latex !== undefined ? "is-latex" : "is-text is-rich is-onenote"}`,
    });
    this.activeEditorEl = card;
    card.addEventListener("pointerdown", (e) => e.stopPropagation());
    card.addEventListener("keydown", (e) => e.stopPropagation());

    const toolbar = card.createDiv({ cls: "ln-inline-editor-bar" });
    const dragHandle = toolbar.createSpan({ cls: "ln-inline-drag-handle", text: "⋮⋮" });
    dragHandle.setAttr("title", "Drag to move");

    // Direct canvas dragging via header
    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let origX = el.x;
    let origY = el.y;
    const onMove = (ev: PointerEvent) => {
      if (!dragging) return;
      const moved = this.viewport.screenVectorToWorld(ev.clientX - startClientX, ev.clientY - startClientY);
      el.x = origX + moved.x;
      el.y = origY + moved.y;
      this.syncInteractiveEditorPosition();
      this.tileRenderer.markDirty();
      this.scheduleRender();
    };
    const win = card.win ?? window;
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      win.removeEventListener("pointermove", onMove);
      win.removeEventListener("pointerup", onUp);
      win.removeEventListener("pointercancel", onUp);
      this.windowDragCleanups.delete(onUp);
      this.queueAutosave();
    };
    dragHandle.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      dragging = true;
      startClientX = ev.clientX;
      startClientY = ev.clientY;
      origX = el.x;
      origY = el.y;
      win.addEventListener("pointermove", onMove);
      win.addEventListener("pointerup", onUp);
      win.addEventListener("pointercancel", onUp);
      this.windowDragCleanups.add(onUp);
    });

    if (el.type === "sticky-note") {
      card.style.backgroundColor = el.color || "#fef08a";
      const stickyPalette = ["#fef08a", "#fecdd3", "#bae6fd", "#bbf7d0", "#e9d5ff"];
      for (const hex of stickyPalette) {
        const dot = toolbar.createEl("button", {
          cls: `ln-inline-swatch ${el.color === hex ? "is-selected" : ""}`,
          attr: { type: "button", title: "Sticky color" },
        });
        dot.style.backgroundColor = hex;
        dot.addEventListener("click", () => {
          el.color = hex;
          card.style.backgroundColor = hex;
          this.tileRenderer.markDirty();
          this.queueAutosave();
          this.scheduleRender();
        });
      }

      const foldBtn = toolbar.createEl("button", {
        cls: "ln-inline-mini-btn",
        text: el.collapsed ? "Expand" : "Fold",
        attr: { type: "button" },
      });
      foldBtn.addEventListener("click", () => {
        el.collapsed = !el.collapsed;
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.renderInteractiveEditorOverlay();
        this.scheduleRender();
      });
    } else if (!isRich) {
      const minusBtn = toolbar.createEl("button", {
        cls: "ln-inline-mini-btn",
        text: "A−",
        attr: { type: "button", title: "Decrease font size" },
      });
      minusBtn.addEventListener("click", () => {
        el.fontSize = Math.max(10, el.fontSize - 2);
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.renderInteractiveEditorOverlay();
        this.scheduleRender();
      });

      const plusBtn = toolbar.createEl("button", {
        cls: "ln-inline-mini-btn",
        text: "A+",
        attr: { type: "button", title: "Increase font size" },
      });
      plusBtn.addEventListener("click", () => {
        el.fontSize = Math.min(48, el.fontSize + 2);
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.renderInteractiveEditorOverlay();
        this.scheduleRender();
      });

      const boldBtn = toolbar.createEl("button", {
        cls: `ln-inline-mini-btn ${el.bold ? "is-active" : ""}`,
        text: "B",
        attr: { type: "button", title: "Bold" },
      });
      boldBtn.addEventListener("click", () => {
        el.bold = !el.bold;
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.renderInteractiveEditorOverlay();
        this.scheduleRender();
      });

      const colorIn = toolbar.createEl("input", {
        cls: "ln-inline-color-input",
        attr: { type: "color", value: el.color || "#1a1d24", title: "Text color" },
      });
      colorIn.addEventListener("input", () => {
        el.color = colorIn.value;
        this.tileRenderer.markDirty();
        this.queueAutosave();
        this.scheduleRender();
      });
    }

    const delBtn = toolbar.createEl("button", {
      cls: "ln-inline-mini-btn ln-inline-del-btn",
      attr: { type: "button", title: "Delete element" },
    });
    appendIcon(delBtn, "trash", 12);
    delBtn.addEventListener("click", () => {
      page.elements = page.elements.filter((item) => item.id !== el.id);
      this.closeEditor();
    });

    const doneBtn = toolbar.createEl("button", {
      cls: "ln-inline-mini-btn is-done",
      text: "Done",
      attr: { type: "button" },
    });
    doneBtn.addEventListener("click", () => this.closeEditor());

    // Live LaTeX Preview + Quick Chips when editing LaTeX
    let latexPreview: HTMLElement | null = null;
    if (el.type === "text" && el.latex !== undefined) {
      latexPreview = card.createDiv({
        cls: "ln-latex-live-preview",
        text: el.latex.trim() ? formatLatexForCanvas(el.latex) : "Preview: E = mc²",
      });

      const chips = card.createDiv({ cls: "ln-latex-chips" });
      const snips = [
        ["a/b", "\\frac{a}{b}"],
        ["√", "\\sqrt{x}"],
        ["xⁿ", "^{2}"],
        ["xₙ", "_{0}"],
        ["∫", "\\int_{a}^{b}"],
        ["∑", "\\sum_{i=1}^{n}"],
        ["α", "\\alpha"],
        ["θ", "\\theta"],
        ["π", "\\pi"],
        ["∞", "\\infty"],
        ["±", "\\pm"],
      ];
      for (const [label, code] of snips) {
        const chip = chips.createEl("button", {
          cls: "ln-latex-chip",
          text: label,
          attr: { type: "button", title: code },
        });
        chip.addEventListener("click", () => {
          el.latex = (el.latex ?? "") + code;
          el.content = `$$${el.latex}$$`;
          area.value = el.latex;
          if (latexPreview) latexPreview.setText(formatLatexForCanvas(el.latex));
          this.tileRenderer.markDirty();
          this.queueAutosave();
          this.scheduleRender();
          area.focus();
        });
      }
    }

    if (isRich && el.type === "text") {
      // OneNote container: a thin grab bar on top (move / delete); the text itself is typed
      // straight onto the page, and tapping anywhere else finishes it
      toolbar.addClass("ln-onenote-grip");
      dragHandle.setText("");
      dragHandle.addClass("ln-onenote-grip-handle");
      delBtn.addClass("ln-onenote-grip-del");
      toolbar.appendChild(delBtn);
      doneBtn.remove();
      const editor = new RichTextEditor(card, el, {
        zoom: this.viewport.zoom,
        frameless: true,
        onChange: () => {
          this.fitEditingText(page, el);
          this.syncInteractiveEditorPosition();
          this.tileRenderer.markDirty();
          this.queueAutosave();
          this.scheduleRender();
        },
        onDone: () => doneBtn.click(),
      });
      this.attachInlineResizeHandle(card, el, () => {
        if (el.type === "text") {
          el.autoWidth = false;
          this.fitEditingText(page, el);
        }
      });
      this.fitEditingText(page, el);
      this.syncInteractiveEditorPosition();
      editor.focus();
      return;
    }

    const area = card.createEl("textarea", {
      cls: "ln-inline-textarea",
      attr: {
        placeholder:
          el.type === "sticky-note"
            ? "Write sticky note…"
            : el.latex !== undefined
              ? "LaTeX: e.g. \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}"
              : "Type directly on page…",
      },
    });
    area.value = el.type === "text" && el.latex !== undefined ? el.latex : el.content;
    if (el.type === "text") {
      area.style.fontSize = `${Math.max(12, el.fontSize)}px`;
      area.style.fontWeight = el.bold ? "700" : "400";
    }
    area.addEventListener("input", () => {
      if (el.type === "text" && el.latex !== undefined) {
        el.latex = area.value;
        el.content = `$$${area.value}$$`;
        if (latexPreview) {
          latexPreview.setText(area.value.trim() ? formatLatexForCanvas(area.value) : "Preview");
        }
      } else {
        el.content = area.value;
      }
      el.updatedAt = Date.now();
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    });
    area.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        doneBtn.click();
      }
    });

    this.attachInlineResizeHandle(card, el);

    this.syncInteractiveEditorPosition();
    area.focus();
  }

  /** Bottom-right drag handle that resizes the element being edited. */
  private attachInlineResizeHandle(card: HTMLElement, el: PageElement, afterResize?: () => void): void {
    const resizer = card.createDiv({ cls: "ln-inline-resize-handle", attr: { title: "Drag to resize" } });
    let resizing = false;
    let rsX = 0;
    let rsY = 0;
    let origW = el.width;
    let origH = el.height;
    const onResizeMove = (ev: PointerEvent) => {
      if (!resizing) return;
      const moved = this.viewport.screenVectorToWorld(ev.clientX - rsX, ev.clientY - rsY);
      const along = rotatePoint(moved, -(el.rotation || 0));
      keepingCorner(el, () => {
        el.width = Math.max(afterResize ? 48 : 120, origW + along.x);
        el.height = Math.max(48, origH + along.y);
      });
      afterResize?.();
      this.syncInteractiveEditorPosition();
      this.tileRenderer.markDirty();
      this.scheduleRender();
    };
    const win = card.win ?? window;
    const onResizeUp = () => {
      if (!resizing) return;
      resizing = false;
      win.removeEventListener("pointermove", onResizeMove);
      win.removeEventListener("pointerup", onResizeUp);
      win.removeEventListener("pointercancel", onResizeUp);
      this.windowDragCleanups.delete(onResizeUp);
      this.queueAutosave();
    };
    resizer.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      resizing = true;
      rsX = ev.clientX;
      rsY = ev.clientY;
      origW = el.width;
      origH = el.height;
      win.addEventListener("pointermove", onResizeMove);
      win.addEventListener("pointerup", onResizeUp);
      win.addEventListener("pointercancel", onResizeUp);
      this.windowDragCleanups.add(onResizeUp);
    });

  }

  private syncInteractiveEditorPosition(): void {
    const card = this.activeEditorEl;
    const page = this.getCurrentPage();
    if (!card || !page || !this.editingElementId) return;
    const el = page.elements.find((e) => e.id === this.editingElementId);
    if (!el) return;
    const corner = topLeftCorner(el);
    const pos = this.viewport.worldToScreen(corner.x, corner.y);
    const turn = (el.rotation || 0) + (this.viewport.rotation * Math.PI) / 180;
    const upright = Math.abs(Math.sin(turn)) < 1e-6 && Math.cos(turn) > 0;
    card.style.transform = upright ? "" : `rotate(${turn}rad)`;
    card.style.left = `${Math.round(pos.x)}px`;
    card.style.top = `${Math.round(pos.y)}px`;
    if (card.hasClass("is-onenote")) {
      // Exactly over the text on the page; the ribbon drops below when there is no room above
      card.toggleClass("ribbon-below", pos.y < 130);
      card.style.width = `${Math.round(el.width * this.viewport.zoom)}px`;
      card.style.minHeight = `${Math.round(el.height * this.viewport.zoom)}px`;
      return;
    }
    card.style.width = `${Math.max(200, Math.round(el.width * this.viewport.zoom))}px`;
    card.style.minHeight = `${Math.max(88, Math.round(el.height * this.viewport.zoom))}px`;
  }

  /** Width follows the text up to the page edge (until resized by hand); height always follows. */
  private fitEditingText(page: PageData, el: TextElement): void {
    if (el.latex !== undefined) return;
    if (!this.textMeasureCtx) this.textMeasureCtx = createEl("canvas").getContext("2d");
    const ctx = this.textMeasureCtx;
    if (!ctx) return;
    // From the box's corner to the edge of the page, in the direction the text runs
    const corner = topLeftCorner(el);
    const along = rotatePoint({ x: 1, y: 0 }, el.rotation || 0);
    const room = Math.min(
      along.x > 1e-6 ? (page.width - corner.x) / along.x : along.x < -1e-6 ? -corner.x / along.x : Infinity,
      along.y > 1e-6 ? (page.height - corner.y) / along.y : along.y < -1e-6 ? -corner.y / along.y : Infinity,
    );
    keepingCorner(el, () => fitTextBox(ctx, el, Math.max(120, (Number.isFinite(room) ? room : page.width) - 24)));
  }

  /** Finishing a box that was never typed in removes it (OneNote never leaves empty containers). */
  private removeIfEmptyText(page: PageData, id: string): void {
    const el = page.elements.find((e) => e.id === id);
    if (!el || el.type !== "text") return;
    const empty = el.latex !== undefined
      ? !el.latex.trim()
      : !el.content.trim() && getParagraphs(el).every((p) => p.runs.every((r) => !r.text.trim()));
    if (empty) page.elements = page.elements.filter((e) => e.id !== id);
  }

  private pickAndInsertImageOntoPage(page: PageData): void {
    const nb = this.notebook;
    if (!nb) return;
    const input = createEl("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/svg+xml,image/gif";
    input.addEventListener("change", () => void (async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const relPath = await this.plugin.store.saveAttachment(nb.handle.dirPath, file.name, bytes);
        const blobUrl = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: file.type || "image/png" }));
        const img = new Image();
        img.onload = () => {
          const maxW = Math.min(page.width * 0.65, 360);
          const ratio = img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.75;
          const w = Math.min(maxW, Math.max(120, img.naturalWidth || 260));
          const h = Math.max(80, Math.round(w * ratio));
          const center = this.getViewportCenterWorld(page);
          const el = {
            id: generateId("img"),
            type: "image" as const,
            src: relPath,
            alt: file.name,
            opacity: 1,
            x: center.x - w * 0.5,
            y: center.y - h * 0.5,
            width: w,
            height: h,
            rotation: uprightAngle(page),
            zIndex: page.elements.length,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          if (this.notebook === nb) this.imageCache.set(relPath, img);
          this.addElement(page, "Insert image", el, nb);
          new Notice(`Added image "${file.name}" to page.`);
        };
        img.src = blobUrl;
      } catch (err) {
        new Notice(`Could not add image: ${err instanceof Error ? err.message : String(err)}`);
      }
    })());
    input.click();
  }

  private pickAndAppendPdfIntoNotebook(): void {
    const nb = this.notebook;
    if (!nb) return;
    const input = createEl("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.addEventListener("change", () => void (async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        new Notice(`Importing PDF pages from "${file.name}"…`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const insertAt = this.currentPageIndex + 1;
        const added = await this.pdfImporter.appendPdfToNotebook(
          this.plugin.store,
          nb.handle,
          nb.pages,
          bytes,
          file.name,
          insertAt,
        );
        new Notice(`Appended ${added.length} PDF page(s) from "${file.name}".`);
        await this.goToPage(insertAt);
      } catch (err) {
        new Notice(`PDF import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    })());
    input.click();
  }

  // ─── Stamps ─────────────────────────────────────────────────────────────────

  private get myStamps(): MyStamp[] {
    return (this.plugin.settings.myStamps ??= []);
  }

  private renderStampPanel(host: HTMLElement): void {
    const panel = host.createDiv({ cls: "ln-stamp-panel" });
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    const head = panel.createDiv({ cls: "ln-stamp-head" });
    head.createSpan({ cls: "ln-stamp-title", text: "Stamps" });
    const page = this.getCurrentPage();
    const hasSelection = !!page && this.lassoTool.hasSelection() && this.lassoTool.getSelectedStrokes(page).length > 0;
    const saveBtn = head.createEl("button", {
      cls: "ln-stamp-round-btn",
      attr: {
        type: "button",
        title: hasSelection ? "Save selection as stamp" : "Select ink with the lasso first, then save it as a stamp",
        "aria-label": "Save selection as stamp",
      },
    });
    saveBtn.disabled = !hasSelection;
    appendIcon(saveBtn, "check", 16);
    saveBtn.addEventListener("click", () => {
      if (page) this.saveSelectionAsStamp(page);
    });
    const closeBtn = head.createEl("button", { cls: "ln-stamp-round-btn", attr: { type: "button", title: "Close", "aria-label": "Close stamps" } });
    closeBtn.setText("✕");
    closeBtn.addEventListener("click", () => {
      this.showStampPanel = false;
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    });

    panel.createDiv({ cls: "ln-stamp-hint", text: "Tap a stamp to place it in the middle of the page, or drag it onto the page. Built-in stamps use your pen colour." });

    const cell = (grid: HTMLElement, id: string, name: string, svg: string | null, imgSrc?: string): HTMLElement => {
      const c = grid.createEl("button", { cls: "ln-stamp-cell", attr: { type: "button", title: name, draggable: "true" } });
      const thumb = c.createDiv({ cls: "ln-stamp-thumb" });
      thumb.createEl("img", {
        attr: { alt: name, draggable: "false", src: imgSrc ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg ?? "")}` },
      });
      c.createDiv({ cls: "ln-stamp-name", text: name });
      c.addEventListener("click", () => {
        const pg = this.getCurrentPage();
        if (pg) this.placeStampById(pg, id, this.getViewportCenterWorld(pg));
      });
      c.addEventListener("dragstart", (ev) => {
        ev.dataTransfer?.setData(STAMP_DRAG_TYPE, id);
        if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "copy";
      });
      return c;
    };

    panel.createDiv({ cls: "ln-stamp-section", text: "Built-in" });
    const builtin = panel.createDiv({ cls: "ln-stamp-grid" });
    const penColor = this.lastPenStyle.color;
    for (const def of BUILTIN_STAMPS) cell(builtin, `builtin:${def.id}`, def.name, stampThumbnailSvg(def, penColor));

    panel.createDiv({ cls: "ln-stamp-section", text: "My stamps" });
    const mine = this.myStamps;
    if (mine.length === 0) {
      panel.createDiv({ cls: "ln-stamp-hint", text: "No personal stamps yet. Select something with the lasso and choose Save as stamp, or make one below." });
    } else {
      const grid = panel.createDiv({ cls: "ln-stamp-grid" });
      for (const st of mine) {
        const c = cell(grid, `mine:${st.id}`, st.name, st.kind === "ink" ? stampThumbnailSvg(st) : null, st.kind === "image" ? st.imageDataUrl : undefined);
        const del = c.createSpan({ cls: "ln-stamp-delete", attr: { role: "button", title: `Delete "${st.name}"`, "aria-label": `Delete stamp ${st.name}` } });
        del.setText("✕");
        del.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this.plugin.settings.myStamps = this.myStamps.filter((m) => m.id !== st.id);
          void this.plugin.saveSettings();
          this.buildWorkspaceDom();
          this.resizeCanvas();
        });
      }
    }

    const actions = panel.createDiv({ cls: "ln-stamp-actions" });
    const fromFile = actions.createEl("button", { cls: "ln-btn-sm", attr: { type: "button", title: "Make a stamp from a picture" } });
    appendIcon(fromFile, "image", 13);
    fromFile.createSpan({ text: "From file…" });
    fromFile.addEventListener("click", () => this.createStampFromFile());
    const draw = actions.createEl("button", { cls: "ln-btn-sm", attr: { type: "button", title: "Draw a stamp on a blank canvas" } });
    appendIcon(draw, "pen", 13);
    draw.createSpan({ text: "Draw…" });
    draw.addEventListener("click", () => {
      new StampDrawModal(this.app, this.lastPenStyle.color, Math.max(1.5, this.lastPenStyle.width), (stamp) => this.addMyStamp(stamp)).open();
    });
  }

  private addMyStamp(stamp: MyStamp): void {
    this.plugin.settings.myStamps = [...this.myStamps, stamp];
    void this.plugin.saveSettings();
    new Notice(`Saved stamp "${stamp.name}".`);
    this.showStampPanel = true;
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private saveSelectionAsStamp(page: PageData): void {
    const strokes = this.lassoTool.getSelectedStrokes(page);
    if (strokes.length === 0) {
      new Notice("Select some ink with the lasso first.");
      return;
    }
    new TextInputModal(this.app, "Save selection as stamp", "Stamp name", (name) => {
      const stamp = stampFromStrokes(strokes, name);
      if (stamp) this.addMyStamp(stamp);
    }).open();
  }

  private createStampFromFile(): void {
    const input = createEl("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.addEventListener("change", () => void (async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        new Notice("Stamp pictures are kept in your settings, so they must be under 2 MB.");
        return;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(file);
      });
      if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl)) {
        new Notice("That file is not a PNG, JPEG, WebP or GIF picture.");
        return;
      }
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 100;
        const h = img.naturalHeight || 100;
        const k = Math.min(1, 120 / Math.max(w, h));
        this.addMyStamp({
          id: generateId("stamp"),
          name: file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Picture",
          kind: "image",
          width: Math.round(w * k),
          height: Math.round(h * k),
          imageDataUrl: dataUrl,
          createdAt: Date.now(),
        });
      };
      img.onerror = () => new Notice("That picture could not be read.");
      img.src = dataUrl;
    })());
    input.click();
  }

  /** Places a stamp ("builtin:<id>" or "mine:<id>") centred on a world point. */
  private placeStampById(page: PageData, id: string, world: Point2D): void {
    const [source, key] = id.split(":");
    if (source === "builtin") {
      const def = BUILTIN_STAMPS.find((d) => d.id === key);
      if (!def) return;
      const width = Math.max(2, Math.min(6, this.lastPenStyle.width));
      this.placeStampStrokes(page, builtinStampStrokes(def, world.x, world.y, this.lastPenStyle.color, width), def.name);
      return;
    }
    const stamp = this.myStamps.find((m) => m.id === key);
    if (!stamp) return;
    if (stamp.kind === "ink") this.placeStampStrokes(page, myStampStrokes(stamp, world.x, world.y, page.width * 0.8), stamp.name);
    else void this.placeImageStamp(page, stamp, world);
  }

  private placeStampStrokes(page: PageData, strokes: Stroke[], name: string): void {
    if (strokes.length === 0) return;
    const ids = new Set(strokes.map((s) => s.id));
    this.undoManager.execute({
      label: `Stamp: ${name}`,
      timestamp: Date.now(),
      execute: () => page.strokes.push(...strokes),
      undo: () => {
        page.strokes = page.strokes.filter((s) => !ids.has(s.id));
        this.lassoTool.clearSelection();
      },
    });
    // Select it so it can be moved, resized or recoloured straight away
    this.lassoTool.selectByIds([...ids], [], page);
    const box = this.lassoTool.getSelectionState(page).bbox;
    if (box && uprightAngle(page) !== 0) {
      this.lassoTool.applyTransform(page, {
        dx: 0,
        dy: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: uprightAngle(page),
        pivotX: (box.minX + box.maxX) * 0.5,
        pivotY: (box.minY + box.maxY) * 0.5,
      });
    }
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  private async placeImageStamp(page: PageData, stamp: MyStamp, world: Point2D): Promise<void> {
    const nb = this.notebook;
    const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(stamp.imageDataUrl ?? "");
    if (!nb || !m) return;
    const ext = m[1] === "image/jpeg" ? "jpg" : m[1].slice(6);
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    try {
      const relPath = await this.plugin.store.saveAttachment(nb.handle.dirPath, `stamp-${stamp.name.replace(/[^\w-]+/g, "_")}.${ext}`, bytes);
      const img = new Image();
      img.src = stamp.imageDataUrl ?? "";
      this.imageCache.set(relPath, img);
      const now = Date.now();
      const el: PageElement = {
        id: generateId("img"),
        type: "image",
        src: relPath,
        alt: stamp.name,
        opacity: 1,
        x: world.x - stamp.width / 2,
        y: world.y - stamp.height / 2,
        width: stamp.width,
        height: stamp.height,
        rotation: uprightAngle(page),
        zIndex: page.elements.length,
        createdAt: now,
        updatedAt: now,
      };
      this.undoManager.execute({
        label: `Stamp: ${stamp.name}`,
        timestamp: now,
        execute: () => page.elements.push(el),
        undo: () => {
          page.elements = page.elements.filter((e) => e.id !== el.id);
          this.lassoTool.clearSelection();
        },
      });
      this.lassoTool.selectByIds([], [el.id], page);
      img.onload = () => {
        this.tileRenderer.markDirty();
        this.scheduleRender();
      };
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    } catch (err) {
      new Notice(`Could not place stamp: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private placeSticker(page: PageData, world: Point2D): void {
    const def = BUILTIN_STICKERS.find((s) => s.id === this.activeStickerId) ?? BUILTIN_STICKERS[0];
    const elId = generateId("stc");
    const tint = def.tintable ? this.stickerTint ?? def.defaultColor : undefined;
    const svg = renderStickerSvg(def, tint);
    page.elements.push({
      id: elId,
      type: "sticker",
      stickerId: def.id,
      svgData: svg,
      tintColor: tint,
      x: world.x - def.defaultWidth * 0.5,
      y: world.y - def.defaultHeight * 0.5,
      width: def.defaultWidth,
      height: def.defaultHeight,
      rotation: uprightAngle(page),
      zIndex: page.elements.length,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    this.cacheStickerSvg(elId, svg);
    // Select the fresh sticker so its resize / rotate handles are immediately available
    this.lassoTool.selectByIds([], [elId], page);
    const placed = page.elements[page.elements.length - 1];
    this.undoManager.pushExecuted({
      label: "Place sticker",
      timestamp: Date.now(),
      execute: () => {
        if (!page.elements.some((e) => e.id === elId)) page.elements.push(placed);
      },
      undo: () => {
        page.elements = page.elements.filter((e) => e.id !== elId);
        this.lassoTool.clearSelection();
      },
    });
    this.tileRenderer.markDirty();
    this.queueAutosave();
    this.scheduleRender();
  }

  // ─── Audio & Lecture Video Recording ───────────────────────────────────────

  private formatDurationMs(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  private openRecordingStudio(initialMode: RecordingMode): void {
    if (!this.notebook) return;
    new RecordingStudioModal(
      this.app,
      () => this.canvasEl,
      {
        mode: initialMode,
        micDeviceId: this.preferredMicDeviceId,
        outputDeviceId: this.preferredOutputDeviceId,
        monitorDuringRecording: this.monitorMicDuringRec,
      },
      (cfg: RecordingStudioConfig) => {
        this.preferredMicDeviceId = cfg.micDeviceId;
        this.preferredOutputDeviceId = cfg.outputDeviceId;
        this.monitorMicDuringRec = cfg.monitorDuringRecording;
        void this.audioEngine.setOutputDevice(cfg.outputDeviceId);
        if (cfg.mode === "video") {
          void this.startVideoRecordingWithConfig(cfg);
        } else if (cfg.mode === "lossless") {
          void this.startAudioRecordingWithConfig({ ...cfg, lossless: true });
        } else {
          void this.startAudioRecordingWithConfig(cfg);
        }
      },
    ).open();
  }

  private async toggleVideoRecording(): Promise<void> {
    if (!this.notebook) return;

    if (this.videoRecorder.isRecording()) {
      await this.stopVideoRecordingAndSave(true);
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
      return;
    }

    this.openRecordingStudio("video");
  }

  private async startVideoRecordingWithConfig(cfg: RecordingStudioConfig): Promise<void> {
    if (!this.notebook) return;
    try {
      const started = await this.videoRecorder.start(() => this.canvasEl, {
        fps: 30,
        includeAudio: cfg.includeAudio,
        audioDeviceId: cfg.micDeviceId,
        monitorOutputDeviceId: cfg.outputDeviceId,
        monitorToHeadphones: cfg.monitorDuringRecording,
        backgroundColor: this.instructorMode ? "#0b0d12" : "#111318",
      });

      if (this.videoRecTimerHandle !== null) {
        window.clearInterval(this.videoRecTimerHandle);
      }
      this.videoRecTimerHandle = window.setInterval(() => {
        if (!this.videoRecorder.isRecording()) return;
        if (this.videoRecTimeEl) {
          this.videoRecTimeEl.setText(this.formatDurationMs(this.videoRecorder.getElapsedMs()));
        }
        if (this.videoRecLevelBars.length === 3) {
          const lvl = this.videoRecorder.getMicLevel();
          const h0 = Math.max(22, Math.min(100, Math.round(lvl * 95 + 14)));
          const h1 = Math.max(28, Math.min(100, Math.round(lvl * 120 + 18)));
          const h2 = Math.max(20, Math.min(100, Math.round(lvl * 85 + 12)));
          this.videoRecLevelBars[0].style.height = `${h0}%`;
          this.videoRecLevelBars[1].style.height = `${h1}%`;
          this.videoRecLevelBars[2].style.height = `${h2}%`;
        }
      }, 120);

      new Notice(
        started.hasAudio
          ? "Recording lecture video (canvas + selected microphone)..."
          : cfg.includeAudio
            ? "Recording lecture video (canvas only — microphone unavailable)."
            : "Recording lecture video (canvas only).",
      );
    } catch (err) {
      new Notice(`Video recording error: ${err instanceof Error ? err.message : String(err)}`);
    }

    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private async stopVideoRecordingAndSave(showPreview = false): Promise<void> {
    if (this.videoRecTimerHandle !== null) {
      window.clearInterval(this.videoRecTimerHandle);
      this.videoRecTimerHandle = null;
    }
    this.videoRecTimeEl = null;
    this.videoRecLevelBars = [];

    const nb = this.notebook;
    try {
      const done = await this.videoRecorder.stop();
      if (done && nb) {
        const nbDir = nb.handle.dirPath;
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        const stamp =
          `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
          `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const filename = `lecture-video-${stamp}.${done.extension}`;
        const save = async () => {
          const path = await this.plugin.store.saveAttachment(nb.handle.dirPath, filename, done.bytes);
          this.videoRecorder.markSaved(done);
          return path;
        };
        let relPath: string;
        try {
          relPath = await save();
        } catch (err) {
          this.offerRetry("lecture video", err, save);
          return;
        }
        const fullPath = joinVaultPath(nbDir, relPath);
        const durLabel = this.formatDurationMs(done.durationMs);
        new Notice(`Saved lecture video (${durLabel}) to ${fullPath}`, 6000);

        if (showPreview) {
          new RecordingPreviewModal(this.app, {
            kind: "video",
            bytes: done.bytes,
            mimeType: done.mimeType,
            vaultPath: fullPath,
            durationLabel: durLabel,
            initialOutputDeviceId: this.preferredOutputDeviceId,
            onDiscard: async () => {
              await this.plugin.fsAdapter.remove(fullPath);
            },
          }).open();
        }
      }
    } catch (err) {
      new Notice(`Failed to save video: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ─── Lecture workspace ─────────────────────────────────────────────────────

  private rebuildWorkspace(): void {
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  /** Runs once a notebook is open: lecture neighbours, then the start action or the overview. */
  private async afterLectureOpened(dirPath: string): Promise<void> {
    const nb = this.notebook;
    if (!nb || nb.handle.dirPath !== dirPath) return;
    const pending = this.plugin.pendingLectureStart?.dirPath === dirPath ? this.plugin.pendingLectureStart : null;
    const jump = this.plugin.pendingLectureJump?.dirPath === dirPath ? this.plugin.pendingLectureJump : null;
    if (pending) this.plugin.pendingLectureStart = null;
    if (jump) this.plugin.pendingLectureJump = null;
    const info = nb.handle.metadata.lecture;
    if (!info) return;

    try {
      const all = await this.plugin.store.listNotebooks();
      if (this.notebook !== nb) return;
      this.lectureNeighbours = lectureNeighbours(
        all.map((h) => ({ dirPath: h.dirPath, metadata: h.metadata })),
        dirPath,
      );
    } catch {
      this.lectureNeighbours = {};
    }

    if (pending?.instructor && !this.instructorMode) this.enterInstructorMode();
    else this.rebuildWorkspace();

    if (pending?.record && !this.audioEngine.isRecording()) {
      await this.startAudioRecordingWithConfig({ micDeviceId: this.preferredMicDeviceId });
    }
    if (pending?.play) {
      const rec = nb.handle.metadata.audioRecordings[0];
      if (rec) {
        await this.ensureAudioLoaded(rec.id);
        this.audioEngine.play();
        this.startPlaybackRenderLoop();
        this.rebuildWorkspace();
      }
    }
    if (jump) {
      const m = info.markers.find((x) => x.id === jump.markerId);
      if (m) await this.jumpToMarker(m);
    } else if (!pending && (info.markers.length > 0 || nb.handle.metadata.audioRecordings.length > 0)) {
      this.openLectureDashboard();
    }
  }

  private async saveLectureMeta(): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    await this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
    await this.plugin.store.syncMarkdownBridge(nb.handle, nb.pages, nb.index);
  }

  private renderLectureBar(root: HTMLElement): void {
    const nb = this.notebook!;
    const info = nb.handle.metadata.lecture!;
    const bar = root.createDiv({ cls: "ln-subbar ln-lecture-bar" });
    if (info.color) bar.style.setProperty("--ln-course-color", info.color);

    const nav = bar.createDiv({ cls: "ln-lecture-bar-nav" });
    const { prev, next } = this.lectureNeighbours;
    const navBtn = (entry: LectureEntry | undefined, dir: "prev" | "next"): void => {
      const l = entry?.metadata.lecture;
      const label = entry ? `${dir === "prev" ? "Previous" : "Next"} lecture: ${l?.number ? `Lecture ${l.number}` : l?.date ?? ""}${l?.topic ? ` — ${l.topic}` : ""}` : `No ${dir === "prev" ? "previous" : "next"} lecture`;
      const b = nav.createEl("button", { cls: "ln-icon-btn", attr: { type: "button", title: label, "aria-label": label } });
      appendIcon(b, dir === "prev" ? "chevron-left" : "chevron-right", 15);
      b.disabled = !entry;
      b.addEventListener("click", () => {
        if (!entry) return;
        void this.flushAutosave().then(() => this.plugin.openNotebook(entry.dirPath));
      });
    };
    navBtn(prev, "prev");
    const title = nav.createEl("button", { cls: "ln-lecture-bar-title", attr: { type: "button", title: "Lecture overview" } });
    title.createSpan({ cls: "ln-course-dot" });
    title.createSpan({ cls: "ln-lecture-bar-course", text: [info.course, info.number ? `L${info.number}` : ""].filter(Boolean).join(" · ") });
    if (info.topic) title.createSpan({ cls: "ln-lecture-bar-topic", text: info.topic });
    title.addEventListener("click", () => this.openLectureDashboard());
    navBtn(next, "next");

    if (!this.readOnlyMode) {
      const marks = bar.createDiv({ cls: "ln-lecture-marks" });
      for (const k of MARKER_KINDS) {
        const b = marks.createEl("button", {
          cls: "ln-lecture-mark-btn",
          attr: { type: "button", title: `${k.label}: mark this moment`, "aria-label": `Mark ${k.label}` },
        });
        b.style.setProperty("--ln-marker-color", k.color);
        b.createSpan({ cls: "ln-lecture-mark-symbol", text: k.symbol });
        b.createSpan({ cls: "ln-lecture-mark-label", text: k.label });
        b.addEventListener("click", () => void this.addLectureMarker(k.kind));
      }
    }

    const right = bar.createDiv({ cls: "ln-lecture-bar-right" });
    if (!this.readOnlyMode) {
      const isRec = this.audioEngine.isRecording();
      const rec = right.createEl("button", {
        cls: `ln-btn-sm ln-lecture-rec ${isRec ? "is-recording" : ""}`,
        attr: { type: "button", title: isRec ? "Stop recording" : "Record the lecture (synchronized with your ink)" },
      });
      if (isRec) {
        rec.createSpan({ cls: "ln-rec-dot" });
        this.lectureRecTimeEl = rec.createSpan({ text: formatClock(this.audioEngine.getRecordingElapsedMs()) });
      } else {
        appendIcon(rec, "mic", 14);
        rec.createSpan({ text: "Record" });
        this.lectureRecTimeEl = null;
      }
      rec.addEventListener("click", () => {
        if (this.audioEngine.isRecording()) void this.toggleAudioRecording();
        else void this.startAudioRecordingWithConfig({ micDeviceId: this.preferredMicDeviceId });
      });
    }
    this.syncLectureRecTicker();
    const overview = right.createEl("button", { cls: "ln-icon-btn", attr: { type: "button", title: "Lecture overview", "aria-label": "Lecture overview" } });
    appendIcon(overview, "list", 15);
    overview.addEventListener("click", () => this.openLectureDashboard());
  }

  /** Keeps the lecture bar's recording clock ticking while a recording runs. */
  private syncLectureRecTicker(): void {
    const recording = this.audioEngine.isRecording();
    if (recording && this.lectureRecTicker === null) {
      this.lectureRecTicker = window.setInterval(() => {
        if (!this.audioEngine.isRecording()) {
          if (this.lectureRecTicker !== null) window.clearInterval(this.lectureRecTicker);
          this.lectureRecTicker = null;
          return;
        }
        this.lectureRecTimeEl?.setText(formatClock(this.audioEngine.getRecordingElapsedMs()));
      }, 1000);
    } else if (!recording && this.lectureRecTicker !== null) {
      window.clearInterval(this.lectureRecTicker);
      this.lectureRecTicker = null;
    }
  }

  /** ★ ? ! ✓ ↺ e.g.: drops a marker at this moment of the recording (or playback) and page. */
  private async addLectureMarker(kind: LectureMarkerKind): Promise<void> {
    const nb = this.notebook;
    const info = nb?.handle.metadata.lecture;
    const page = this.getCurrentPage();
    if (!nb || !info || !page) return;
    let audioId: string | undefined;
    let timeMs: number | undefined;
    if (this.audioEngine.isRecording()) {
      audioId = this.audioEngine.getActiveRecordingId() ?? undefined;
      timeMs = this.audioEngine.getRecordingElapsedMs();
    } else {
      const st = this.audioEngine.getPlaybackState();
      if (st && (st.isPlaying || st.currentTimeMs > 0)) {
        audioId = st.audioId;
        timeMs = st.currentTimeMs;
      }
    }
    const marker: LectureMarker = {
      id: generateId("mk"),
      kind,
      pageId: page.id,
      ...(audioId ? { audioId } : {}),
      ...(timeMs !== undefined ? { timeMs } : {}),
      createdAt: Date.now(),
    };
    info.markers.push(marker);
    const k = markerKindInfo(kind);
    new Notice(`${k.symbol} ${k.label}${timeMs !== undefined ? ` at ${formatClock(timeMs)}` : ` on page ${page.pageNumber}`}`, 1800);
    await this.saveLectureMeta();
    if (this.audioEngine.getPlaybackState()) this.rebuildWorkspace();
  }

  private openLectureDashboard(afterClass?: { durationMs: number }): void {
    const nb = this.notebook;
    if (!nb?.handle.metadata.lecture) return;
    new LectureDashboardModal(this.app, {
      notebook: nb,
      neighbours: this.lectureNeighbours,
      afterClass,
      onContinue: () => this.rebuildWorkspace(),
      onPlay: (audioId, timeMs) => void (async () => {
        const rec = nb.handle.metadata.audioRecordings.find((r) => r.id === audioId) ?? nb.handle.metadata.audioRecordings[0];
        if (!rec) return;
        await this.ensureAudioLoaded(rec.id);
        if (timeMs !== undefined) this.audioEngine.seekToMs(timeMs);
        this.audioEngine.play();
        this.startPlaybackRenderLoop();
        this.rebuildWorkspace();
      })(),
      onJumpToMarker: (m) => void this.jumpToMarker(m),
      onMarkersChanged: () => void this.saveLectureMeta(),
      onCreateReviewPage: () => void this.createLectureReviewPage(),
      onOpenLecture: (dirPath) => void this.flushAutosave().then(() => this.plugin.openNotebook(dirPath)),
      onOpenMarkdown: () => void this.flushAutosave().then(() => this.app.workspace.openLinkText(nb.handle.markdownPath, "", true)),
    }).open();
  }

  /** Goes to the marker's page and plays the recording from a few seconds before it. */
  private async jumpToMarker(m: LectureMarker): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    const idx = nb.pages.findIndex((p) => p.id === m.pageId);
    if (idx >= 0 && idx !== this.currentPageIndex) await this.goToPage(idx);
    if (m.audioId && m.timeMs !== undefined && nb.handle.metadata.audioRecordings.some((r) => r.id === m.audioId)) {
      await this.ensureAudioLoaded(m.audioId);
      this.audioEngine.seekToMs(Math.max(0, m.timeMs - 3000));
      this.audioEngine.play();
      this.startPlaybackRenderLoop();
    }
    this.rebuildWorkspace();
  }

  /** Appends a review page built from the lecture's own markers (no AI). */
  private async createLectureReviewPage(): Promise<void> {
    const nb = this.notebook;
    const info = nb?.handle.metadata.lecture;
    if (!nb || !info) return;
    const text = buildReviewText(info, (id) => {
      const i = nb.pages.findIndex((p) => p.id === id);
      return i >= 0 ? i + 1 : undefined;
    });
    const lines = text.split("\n");
    const paragraphs: RichTextParagraph[] = lines.map((line, i): RichTextParagraph => {
      if (i === 0) return { runs: [{ text: line, color: info.color }], style: "h1" };
      if (/^\s+•\s?/.test(line)) return { runs: [{ text: line.replace(/^\s+•\s?/, "") }], list: "bullet" };
      if (line && line === line.toUpperCase() && /[A-Z]/.test(line)) return { runs: [{ text: line, bold: true }], style: "h3" };
      return { runs: [{ text: line }] };
    });
    await this.flushAutosave();
    const page = await this.plugin.store.addPage(nb.handle, nb.pages, {
      template: { kind: "ruled-college", paperTint: "white" },
      sizePreset: "a4",
      orientation: "portrait",
    });
    const now = Date.now();
    const el: TextElement = {
      id: generateId("txt"),
      type: "text",
      content: text,
      paragraphs,
      fontFamily: "sans-serif",
      fontSize: 13,
      color: "#1f2937",
      backgroundColor: "transparent",
      align: "left",
      x: 48,
      y: 48,
      width: page.width - 96,
      height: Math.min(page.height - 96, 30 + lines.length * 22),
      rotation: 0,
      zIndex: 1,
      createdAt: now,
      updatedAt: now,
    };
    page.elements.push(el);
    await this.plugin.store.savePage(nb.handle, page, nb.pages, nb.index);
    await this.goToPage(nb.pages.length - 1);
    new Notice("Review page added at the end of the lecture.");
  }

  private renderAudioTimeline(bar: HTMLElement, current: () => { id: string; durationMs: number } | undefined): void {
    const rec = current();
    if (!rec) return;
    const info = this.notebook?.handle.metadata.lecture;
    const st = this.audioEngine.getPlaybackState();
    const durationMs = rec.durationMs || (st?.audioId === rec.id ? st.durationMs : 0);
    const tl = bar.createDiv({ cls: "ln-timeline" });
    const track = tl.createDiv({ cls: "ln-timeline-track", attr: { title: "Tap to play from here" } });
    const fill = track.createDiv({ cls: "ln-timeline-fill" });
    const time = tl.createSpan({ cls: "ln-timeline-time", text: `${formatClock(st?.audioId === rec.id ? st.currentTimeMs : 0)} / ${formatClock(durationMs)}` });
    if (st?.audioId === rec.id && durationMs > 0) fill.style.width = `${Math.min(100, (st.currentTimeMs / durationMs) * 100)}%`;

    const seekTo = async (ms: number): Promise<void> => {
      await this.ensureAudioLoaded(rec.id);
      this.audioEngine.seekToMs(Math.max(0, ms));
      this.audioEngine.play();
      this.startPlaybackRenderLoop();
      this.updateAudioTimeline();
    };
    track.addEventListener("click", (ev) => {
      if (durationMs <= 0) return;
      const r = track.getBoundingClientRect();
      void seekTo(((ev.clientX - r.left) / Math.max(1, r.width)) * durationMs);
    });
    if (info && durationMs > 0) {
      for (const m of info.markers) {
        if (m.audioId !== rec.id || m.timeMs === undefined) continue;
        const k = markerKindInfo(m.kind);
        const tick = track.createEl("button", {
          cls: "ln-timeline-mark",
          text: k.symbol,
          attr: { type: "button", title: `${formatClock(m.timeMs)} ${k.label}${m.note ? `: ${m.note}` : ""}` },
        });
        tick.style.left = `${Math.min(100, (m.timeMs / durationMs) * 100)}%`;
        tick.style.setProperty("--ln-marker-color", k.color);
        tick.addEventListener("click", (ev) => {
          ev.stopPropagation();
          void this.jumpToMarker(m);
        });
      }
    }
    this.timelineEls = { fill, time, audioId: rec.id, durationMs };
  }

  private updateAudioTimeline(): void {
    const els = this.timelineEls;
    if (!els || !els.fill.isConnected) return;
    const st = this.audioEngine.getPlaybackState();
    if (!st || st.audioId !== els.audioId) return;
    const dur = els.durationMs || st.durationMs;
    if (dur > 0) els.fill.style.width = `${Math.min(100, (st.currentTimeMs / dur) * 100)}%`;
    els.time.setText(`${formatClock(st.currentTimeMs)} / ${formatClock(dur)}`);
  }

  /** Groups the page's ink into steps (a pause of over 1.2 s, or a lasso group, starts a new step). */
  private startReveal(page: PageData, quiet = false): void {
    const groups = groupRevealSteps(page.strokes);
    this.reveal = { pageId: page.id, groups, shown: 0, hidden: new Set(groups.flat()) };
    if (groups.length === 0 && !quiet) new Notice("Nothing to reveal on this page yet: write the derivation first, then start revealing.");
  }

  private revealNextStep(): void {
    const r = this.reveal;
    if (!r || r.shown >= r.groups.length) return;
    for (const id of r.groups[r.shown]) r.hidden.delete(id);
    r.shown++;
    this.tileRenderer.markDirty();
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  // ─── Ink replay ────────────────────────────────────────────────────────────

  private isInkReplayOn(audioId: string): boolean {
    const set = this.inkReplay.get(audioId);
    if (set !== undefined) return set;
    return Boolean(this.notebook?.handle.metadata.audioRecordings.find((r) => r.id === audioId)?.lossless);
  }

  /** Playback state for the renderer, with ink replay when it is on for that recording. */
  private playbackOverlay(): RenderOverlayState["audioPlayback"] {
    const st = this.audioEngine.getPlaybackState();
    if (!st) return null;
    return this.isInkReplayOn(st.audioId) ? { ...st, replay: true } : st;
  }

  /** During ink replay, show the page that was on screen at this moment of the recording. */
  private async followReplayPage(audioId: string, timeMs: number): Promise<void> {
    const nb = this.notebook;
    if (!nb || this.replayTurningPage || !this.isInkReplayOn(audioId)) return;
    // Someone is writing or typing here: turning the page now would tear that apart
    if (this.activePointerId !== null || this.barrelEraseLast || this.editingElementId) return;
    const rec = nb.handle.metadata.audioRecordings.find((r) => r.id === audioId);
    if (!rec) return;
    let pageId: string | undefined;
    if (rec.pageTimeline && rec.pageTimeline.length > 0) {
      for (const e of rec.pageTimeline) if (e.timeMs <= timeMs) pageId = e.pageId;
    } else {
      // Older recordings: the page of the latest stroke written so far
      let best = -1;
      for (const p of nb.pages) {
        for (const st of p.strokes) {
          const t = st.audioStartMs ?? -1;
          if (st.audioId === audioId && t <= timeMs && t > best) {
            best = t;
            pageId = p.id;
          }
        }
      }
    }
    const idx = pageId ? nb.pages.findIndex((p) => p.id === pageId) : -1;
    if (idx < 0 || idx === this.currentPageIndex) return;
    this.replayTurningPage = true;
    try {
      await this.goToPage(idx);
    } finally {
      this.replayTurningPage = false;
    }
  }

  // ─── Second screen: audience window ────────────────────────────────────────

  /** Opens (or closes) a pop-out window that shows only the board, mirrored from this view. */
  private async toggleAudienceWindow(): Promise<void> {
    if (!this.notebook) return;
    if (this.audienceViews.size > 0) {
      for (const v of [...this.audienceViews]) v.leaf.detach();
      this.rebuildWorkspace();
      return;
    }
    let leaf: WorkspaceLeaf;
    try {
      leaf = this.app.workspace.openPopoutLeaf({ size: { width: 1280, height: 720 } });
    } catch {
      new Notice("Pop-out windows are only available in the desktop app.");
      return;
    }
    await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_CANVAS, active: false });
    const view = leaf.view;
    if (!(view instanceof CanvasView)) return;
    view.attachAsAudience(this);
    this.audienceViews.add(view);
    new Notice("Audience window open: drag it to the projector and make it full screen. Your notes and tools stay on this screen.", 7000);
    this.rebuildWorkspace();
  }

  /** Turns this view into a chrome-free mirror of the presenter's board. */
  private attachAsAudience(presenter: CanvasView): void {
    this.audienceOf = presenter;
    this.notebook = presenter.notebook;
    this.currentPageIndex = presenter.currentPageIndex;
    this.readOnlyMode = true;
    // Same notebook objects and caches as the presenter (pop-outs share one JavaScript heap)
    this.imageCache = presenter.imageCache;
    this.pdfCanvasCache = presenter.pdfCanvasCache;
    this.coverBgImage = presenter.coverBgImage;
    this.buildAudienceDom();
  }

  private buildAudienceDom(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("ln-canvas-root");
    root.addClass("ln-audience-root");
    const body = root.createDiv({ cls: "ln-workspace-body" });
    this.stageEl = body.createDiv({ cls: "ln-canvas-stage ln-audience-stage" });
    this.canvasEl = this.stageEl.createEl("canvas", { cls: "ln-canvas" });
    this.overlayLayerEl = null;
    this.audienceResizeObserver?.disconnect();
    const win = this.stageEl.win as Window & { ResizeObserver?: typeof ResizeObserver };
    const RO = win.ResizeObserver ?? ResizeObserver;
    this.audienceResizeObserver = new RO(() => {
      this.resizeCanvas();
      this.fitAudiencePage();
    });
    this.audienceResizeObserver.observe(this.stageEl);
    this.resizeCanvas();
    this.fitAudiencePage();
  }

  /** The whole page, centred, as large as the window allows. */
  private fitAudiencePage(): void {
    const page = this.getCurrentPage();
    if (!page || !this.stageEl) return;
    this.viewport.setPage(page);
    const size = this.viewport.shownSize;
    this.viewport.fitToPage(size.width, size.height, this.stageEl.clientWidth, this.stageEl.clientHeight, 12);
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  /** Called on every presenter frame: page, live ink, laser, reveal and spotlight. */
  private syncFromPresenter(p: CanvasView): void {
    if (!this.stageEl?.isConnected) return;
    if (this.notebook !== p.notebook) this.notebook = p.notebook;
    if (this.currentPageIndex !== p.currentPageIndex || this.coverBgImage !== p.coverBgImage) {
      this.currentPageIndex = p.currentPageIndex;
      this.coverBgImage = p.coverBgImage;
      this.fitAudiencePage();
    }
    this.laserTrail = p.laserTrail.slice();
    this.reveal = p.reveal;
    this.instructorMode = p.instructorMode;
    this.instructorSpotlight = p.instructorSpotlight;
    if (p.spotlightScreenPos) {
      const w = p.viewport.screenToWorld(p.spotlightScreenPos.x, p.spotlightScreenPos.y);
      this.spotlightScreenPos = this.viewport.worldToScreen(w.x, w.y);
    } else {
      this.spotlightScreenPos = null;
    }
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  private async toggleAudioRecording(): Promise<void> {
    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    if (this.audioEngine.isRecording()) {
      const nb = this.notebook;
      const done = await this.audioEngine.stopRecording();
      const savedMeta = done
        ? await this.storeAudioRecording(nb, done).catch((err: unknown) => {
            this.offerRetry("audio recording", err, () => this.storeAudioRecording(nb, done));
            return null;
          })
        : null;
      if (done && savedMeta) {
        const durationMs = done.meta.durationMs;
        const fullPath = joinVaultPath(nb.handle.dirPath, savedMeta.filePath);
        const durLabel = this.formatDurationMs(done.meta.durationMs);
        new Notice(`Saved synchronized audio "${done.meta.title}".`);
        const lecture = nb.handle.metadata.lecture;
        let discarded = false;
        if (lecture) {
          lecture.finishedAt = Date.now();
          await this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
        }

        new RecordingPreviewModal(this.app, {
          onClosed: () => {
            if (lecture && !discarded && this.notebook === nb) this.openLectureDashboard({ durationMs });
          },
          kind: "audio",
          bytes: done.bytes,
          mimeType: done.meta.mimeType,
          vaultPath: fullPath,
          durationLabel: durLabel,
          initialOutputDeviceId: this.preferredOutputDeviceId,
          onDiscard: async () => {
            discarded = true;
            await this.plugin.fsAdapter.remove(fullPath);
            nb.handle.metadata.audioRecordings = nb.handle.metadata.audioRecordings.filter(
              (r) => r.id !== savedMeta.id,
            );
            await this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
            await this.plugin.store.syncMarkdownBridge(nb.handle, nb.pages, nb.index);
            this.buildWorkspaceDom();
            this.resizeCanvas();
          },
        }).open();
      }
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
    } else {
      this.openRecordingStudio("audio");
    }
  }

  private async startAudioRecordingWithConfig(
    cfg: Pick<RecordingStudioConfig, "micDeviceId"> & { lossless?: boolean },
  ): Promise<void> {
    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    try {
      const count = this.notebook.handle.metadata.audioRecordings.length + 1;
      await this.audioEngine.startRecording(`${cfg.lossless ? "Lossless" : "Lecture"} ${String(count).padStart(2, "0")}`, page.id, {
        audioDeviceId: cfg.micDeviceId,
        lossless: cfg.lossless,
      });
      this.recordingPageTimeline = [{ timeMs: 0, pageId: page.id }];
      new Notice(
        cfg.lossless
          ? "Lossless recording: your ink is recorded for replay and your voice as WAV."
          : "Recording synchronized audio — ink strokes are now linked to timestamps!",
      );
    } catch (err) {
      new Notice(`Audio recording error: ${err instanceof Error ? err.message : String(err)}`);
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
    this.audioEngine.setPlaybackRate(this.playbackRate);
    this.chosenRecordingId = rec.id;
  }

  private stopAudioPlayback(): void {
    this.audioEngine.stopPlayback();
    this.chosenRecordingId = null;
    if (this.playbackRafId !== null) window.cancelAnimationFrame(this.playbackRafId);
    this.playbackRafId = null;
  }

  private startPlaybackRenderLoop(): void {
    const tick = () => {
      const st = this.audioEngine.getPlaybackState();
      if (!st || !st.isPlaying) {
        this.playbackRafId = null;
        this.audioPlayBtn?.setText("▶ Play");
        this.tileRenderer.markDirty();
        this.scheduleRender();
        return;
      }
      this.tileRenderer.markDirty();
      this.scheduleRender();
      this.updateAudioTimeline();
      void this.followReplayPage(st.audioId, st.currentTimeMs);
      this.playbackRafId = window.requestAnimationFrame(tick);
    };
    if (this.playbackRafId === null) {
      this.playbackRafId = window.requestAnimationFrame(tick);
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

    // 1. Study Tape reveal/hide (supports rotated drawn tapes!)
    const hitTape = this.hitTestTape(page, world);
    if (hitTape) {
      hitTape.revealed = !hitTape.revealed;
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
      return true;
    }

    // 1b. Interactive Sticky Note / Text Box / LaTeX editor on click
    if (!this.readOnlyMode) {
      const hitEditable = page.elements.find(
        (e) =>
          (e.type === "sticky-note" || e.type === "text") &&
          hitsElement(e, world, 0, e.type === "sticky-note" && e.collapsed ? 30 : e.height),
      );
      if (hitEditable) {
        this.openEditor(page, hitEditable);
        return true;
      }
    }

    // 2. Obsidian [[Wikilink]] chip
    const hitWiki = page.elements.find(
      (e) => e.type === "wikilink" && hitsElement(e, world),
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
   * `pdfPath` is the PDF the action comes from; the current page's PDF if left out.
   */
  private async executePdfLinkAction(action: PdfLinkAction, pdfPath?: string): Promise<void> {
    if (!this.notebook) return;
    const page = this.getCurrentPage();

    if (action.kind === "goto") {
      const targetIdx = resolvePdfLinkTargetPageIndex(
        this.notebook.pages,
        action.pdfPageNumber,
        pdfPath ?? page?.pdfBackground?.pdfPath,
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

    if (action.kind === "page") {
      const targetIdx = this.notebook.pages.findIndex((p) => p.id === action.pageId);
      if (targetIdx === -1) {
        new Notice("The linked page is no longer in this notebook.");
        return;
      }
      await this.goToPage(targetIdx, { recordHistory: true });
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
    await this.stepHistory(this.navBackStack, this.navForwardStack);
  }

  private async navigateHistoryForward(): Promise<void> {
    await this.stepHistory(this.navForwardStack, this.navBackStack);
  }

  private async stepHistory(from: string[], to: string[]): Promise<void> {
    const here = this.getCurrentPage();
    for (let id = from.pop(); id !== undefined; id = from.pop()) {
      const at = this.notebook?.pages.findIndex((p) => p.id === id) ?? -1;
      if (at < 0 || at === this.currentPageIndex) continue; // Trashed meanwhile
      if (here) to.push(here.id);
      await this.goToPage(at, { recordHistory: false });
      return;
    }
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
          nb.handle.metadata.pdfOutline = [
            ...(nb.handle.metadata.pdfOutline ?? []),
            ...outlineOfFile(extracted.outline, relPath),
          ];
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

  /** A drag that is still moving items has no undo step yet; undoing under it would mix both up. */
  private dragInProgress(): boolean {
    return Boolean(
      this.selectionGestureBefore || this.addSpaceItems || this.draftTape || this.snapAdjust || this.pendingEraseRemoved.length > 0,
    );
  }

  private performUndo(): void {
    if (this.dragInProgress()) return;
    this.closeEditor();
    if (this.undoManager.undo()) {
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    }
  }

  private performRedo(): void {
    if (this.dragInProgress()) return;
    this.closeEditor();
    if (this.undoManager.redo()) {
      this.tileRenderer.markDirty();
      this.queueAutosave();
      this.scheduleRender();
    }
  }

  private async reorderPreset(sourceId: string, targetId: string): Promise<void> {
    const list = this.plugin.settings.penPresets;
    const fromIdx = list.findIndex((p) => p.id === sourceId);
    const toIdx = list.findIndex((p) => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    await this.plugin.saveSettings();
    this.buildWorkspaceDom();
    this.resizeCanvas();
  }

  private async deletePreset(presetId: string): Promise<void> {
    const list = this.plugin.settings.penPresets;
    if (list.length <= 1) {
      new Notice("Keep at least one pen preset in the dock.");
      return;
    }
    const idx = list.findIndex((p) => p.id === presetId);
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    if (this.plugin.settings.activePresetId === presetId) {
      const fallback = list[Math.max(0, idx - 1)] ?? list[0];
      if (fallback) this.selectPreset(fallback);
    }
    await this.plugin.saveSettings();
    new Notice(`Removed "${removed.name}" from dock.`);
    this.buildWorkspaceDom();
    this.resizeCanvas();
    this.scheduleRender();
  }

  private selectPreset(preset: PenPreset): void {
    this.plugin.settings.activePresetId = preset.id;
    this.activeStyle = { ...preset.style };
    const isHl = preset.style.brush.startsWith("highlighter");
    this.activeTool = isHl ? "highlighter" : "pen";
    if (isHl) {
      this.lastHighlighterStyle = { ...preset.style };
      this.lastHighlighterPresetId = preset.id;
    } else {
      this.lastPenStyle = { ...preset.style };
      this.lastPenPresetId = preset.id;
    }
    void this.plugin.saveSettings();
  }

  private syncActivePreset(): void {
    // Not simply the active preset: with a pen preset active, the highlighter tool must not overwrite it
    const isHl = this.activeStyle.brush.startsWith("highlighter");
    const id = isHl ? this.lastHighlighterPresetId : this.lastPenPresetId;
    const preset = this.plugin.settings.penPresets.find((p) => p.id === id);
    if (preset && preset.style.brush.startsWith("highlighter") === isHl) {
      preset.style = { ...this.activeStyle };
      void this.plugin.saveSettings();
    }
  }

  /** Copies a native Obsidian wikilink to `page`, falling back to showing it in a notice. */
  private copyPageLink(handle: NotebookHandle, page: PageData): void {
    const sourcePath = this.plugin.app.workspace.getActiveFile()?.path ?? "";
    this.copyLinkText(this.plugin.obsidianIntegration.pageMarkdownLink(handle, page, sourcePath), "Copied page link");
  }

  private copyLinkText(link: string, message: string): void {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(link).then(
        () => new Notice(`${message}: ${link}`),
        () => new Notice(link, 6000),
      );
    } else {
      new Notice(link, 6000);
    }
  }

  private async goToPage(
    index: number,
    options?: { recordHistory?: boolean; scrollToX?: number; scrollToY?: number },
  ): Promise<void> {
    const nb = this.notebook;
    if (!nb) return;
    const clamped = Math.max(0, Math.min(nb.pages.length - 1, index));
    if (clamped === this.currentPageIndex) {
      if (options?.scrollToY !== undefined && this.stageEl) {
        this.scrollToPagePoint(options.scrollToX ?? 0, options.scrollToY);
        this.scheduleRender();
      }
      return;
    }

    const target = nb.pages[clamped];
    const left = this.getCurrentPage();
    try {
      await this.saveOpenPage();
    } catch (err) {
      new Notice(`This page could not be saved, so it stays open: ${err instanceof Error ? err.message : String(err)}`, 8000);
      return;
    }
    // Meanwhile another notebook may have been opened, or pages added before this one
    const at = nb.pages.indexOf(target);
    if (this.notebook !== nb || at < 0) return;
    if (options?.recordHistory && left) {
      this.navBackStack.push(left.id);
      if (this.navBackStack.length > 50) this.navBackStack.shift();
      this.navForwardStack = [];
    }
    this.currentPageIndex = at;
    if (this.audioEngine.isRecording()) {
      this.recordingPageTimeline.push({ timeMs: this.audioEngine.getRecordingElapsedMs(), pageId: target.id });
    }
    this.hoveredPdfLinkId = null;
    nb.handle.metadata.lastPageId = target.id;
    this.lassoTool.clearSelection();
    this.undoManager.clear();
    this.updateSearchHighlights();
    this.fitPageToWidth();
    await this.preloadCurrentPageAssets();
    if (this.getCurrentPage() !== target) return; // Turned again while its pictures were loading
    this.buildWorkspaceDom();
    this.fitPageToWidth();
    if (options?.scrollToY !== undefined) this.scrollToPagePoint(options.scrollToX ?? 0, options.scrollToY);
    this.tileRenderer.markDirty();
    this.scheduleRender();
  }

  /** Scrolls so a point of the page is near the top of the view. */
  private scrollToPagePoint(x: number, y: number): void {
    const p = this.viewport.worldToShown(x, y);
    this.viewport.offsetY = Math.min(24, -(p.y * this.viewport.zoom) + 36);
  }

  private async preloadCurrentPageAssets(): Promise<void> {
    const nb = this.notebook;
    const page = this.getCurrentPage();
    if (!nb || !page) return;

    // Cache front cover image for Cover Page 1
    if (page.template.kind === "cover" && typeof Image !== "undefined") {
      const cover = nb.handle.metadata.cover;
      const cacheKey = `${nb.handle.dirPath}:${cover.style}:${cover.accentColor}:${cover.customImageDataUrl ? "img" : "svg"}`;
      if (this.coverBgKey !== cacheKey || !this.coverBgImage) {
        this.coverBgKey = cacheKey;
        const img = new Image();
        img.onload = () => {
          if (this.coverBgKey !== cacheKey) return; // Another cover was asked for meanwhile
          this.coverBgImage = img;
          this.tileRenderer.markDirty();
          this.scheduleRender();
        };
        if (cover.style === "custom" && cover.customImageDataUrl) {
          img.src = cover.customImageDataUrl;
        } else {
          const svg = generateCoverSvg(cover);
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        }
      }
    }

    // Cache sticker SVGs
    for (const el of page.elements) {
      if (el.type === "sticker" && el.svgData) {
        this.cacheStickerSvg(el.id, el.svgData);
      } else if (el.type === "image" && !this.imageCache.has(el.src)) {
        try {
          const full = joinVaultPath(nb.handle.dirPath, el.src);
          if (await this.plugin.fsAdapter.exists(full)) {
            const bytes = await this.plugin.fsAdapter.readBinary(full);
            const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: imageMime(bytes, el.src) }));
            const img = new Image();
            img.onload = () => {
              this.tileRenderer.markDirty();
              this.scheduleRender();
            };
            img.src = url;
            if (this.notebook !== nb) return;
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
            // If this is Page 1 of a PDF notebook without a saved thumbnail cover yet, persist its real Page 1 cover!
            if (page.pageNumber === 1 && !nb.handle.metadata.cover.customImageDataUrl) {
              const thumb = this.pdfImporter.canvasToCoverThumbnail(canvas, 440);
              if (thumb) {
                nb.handle.metadata.cover = {
                  ...nb.handle.metadata.cover,
                  style: "custom",
                  customImageDataUrl: thumb,
                };
                void this.plugin.store.saveMetadata(nb.handle.dirPath, nb.handle.metadata);
              }
            }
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
    if (typeof Image === "undefined" || (this.imageCache.has(key) && this.stickerSvgs.get(key) === svgMarkup)) return;
    this.stickerSvgs.set(key, svgMarkup);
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
    this.unsavedSinceMs ??= Date.now();
    // Writing without a pause must not put the save off forever
    const delay = this.plugin.settings.autosaveDelayMs;
    const latest = this.unsavedSinceMs + Math.max(MAX_UNSAVED_MS, delay) - Date.now();
    this.autosaveTimer = window.setTimeout(() => {
      this.autosaveTimer = null;
      this.flushAutosave().catch((err: unknown) => {
        new Notice(`LibreNotes could not save this page: ${err instanceof Error ? err.message : String(err)}`, 8000);
        this.queueAutosave();
      });
    }, Math.max(0, Math.min(delay, latest)));
  }

  /** Saves the open page before it is left, with ink and typing that arrive while it is being saved. */
  private async saveOpenPage(): Promise<void> {
    for (;;) {
      const page = this.getCurrentPage();
      await this.flushAutosave();
      this.finishGesture();
      this.closeEditor();
      if (!page || this.getCurrentPage() !== page || !this.plugin.store.hasUnsavedChanges(page)) return;
    }
  }

  private async flushAutosave(): Promise<void> {
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.unsavedSinceMs = null;
    if (!this.notebook) return;
    const page = this.getCurrentPage();
    if (!page) return;

    const nb = this.notebook;
    if (!this.plugin.store.hasUnsavedChanges(page)) return;

    // Offline handwriting indexing
    if (this.plugin.settings.autoIndexHandwriting) {
      // Gives way to the pen now and then, so a full page does not freeze the first time
      const regions = await this.plugin.recognizer.recognizePageStrokesAsync(page.id, page.strokes.slice());
      if (regions) nb.index.pages[page.id] = regions;
      await this.plugin.store.saveHandwritingIndex(nb.handle.dirPath, nb.index);
    }

    // A version in the page history at most every 5 minutes of editing
    const last = this.lastSnapshotMs.get(page.id) ?? 0;
    const createSnapshot = page.strokes.length + page.elements.length > 0 && Date.now() - last > 300_000;
    if (createSnapshot) this.lastSnapshotMs.set(page.id, Date.now());
    await this.plugin.store.savePage(nb.handle, page, nb.pages, nb.index, {
      syncMarkdown: this.plugin.settings.autoSyncMarkdown,
      createSnapshot,
    });

    this.plugin.searchEngine.indexNotebook(nb.handle.dirPath, nb.handle.metadata, nb.pages, nb.index);
    if (this.showSearchBar && this.notebook === nb) this.updateSearchHighlights();
  }

  private fitPageToWidth(): void {
    const page = this.getCurrentPage();
    if (!page || !this.stageEl) return;
    this.viewport.setPage(page);
    this.viewport.fitToWidth(this.viewport.shownSize.width, Math.max(320, this.stageEl.clientWidth), 24);
  }

  private resizeCanvas(): void {
    if (!this.canvasEl || !this.stageEl) return;
    const dpr = (this.canvasEl?.win ?? window).devicePixelRatio || 1;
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
    this.rafId = (this.canvasEl?.win ?? window).requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  private renderNow(): void {
    const page = this.getCurrentPage();
    if (!page || !this.canvasEl || !this.stageEl) return;
    const ctx = this.canvasEl.getContext("2d");
    if (!ctx) return;
    this.viewport.setPage(page);

    for (const el of page.elements) {
      if (el.type === "sticker" && el.svgData) this.cacheStickerSvg(el.id, el.svgData);
    }

    const dpr = (this.canvasEl?.win ?? window).devicePixelRatio || 1;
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
        activeStroke: (this.audienceOf ?? this).strokeEngine.getActiveStroke(),
        draftTape: this.audienceOf ? null : this.draftTape,
        lassoPath: this.audienceOf ? undefined : this.snipOutline() ?? this.lassoTool.getLassoPath(),
        selection: !this.audienceOf && this.lassoTool.hasSelection() ? this.lassoTool.getSelectionState(page) : null,
        textSelection: this.audienceOf ? undefined : this.currentPdfSelection(page)?.rects,
        ruler: this.audienceOf ? this.audienceOf.rulerTool : this.rulerTool,
        searchHighlights: this.audienceOf ? [] : this.searchHighlights,
        audioPlayback: (this.audienceOf ?? this).playbackOverlay(),
        stylusHover: this.audienceOf ? null : this.getRenderStylusHover(),
        hoverWorldPos: this.audienceOf ? null : this.hoverWorldPos,
        activeToolBrushRadius:
          this.activeTool === "eraser" ||
          this.tempOverrideTool === "eraser" ||
          this.stylusManager.getToggledOverride() === "eraser"
            ? this.eraserRadius
            : this.activeStyle.width * 0.5,
        pdfBackgroundImage: pdfKey ? this.pdfCanvasCache.get(pdfKey) ?? null : null,
        coverBackgroundImage: page.template.kind === "cover" ? this.coverBgImage : null,
        imageCache: this.imageCache,
        showPdfLinkOverlays: this.showPdfLinkOverlays,
        hoveredPdfLinkId: this.hoveredPdfLinkId,
        hiddenStrokeIds: this.reveal && this.reveal.pageId === page.id ? this.reveal.hidden : null,
        skipElementId: this.activeEditorEl?.hasClass("is-onenote") ? this.editingElementId : null,
      },
    );
    if (!this.audienceOf) {
      this.syncInteractiveEditorPosition();
      this.syncPdfTextBar(page);
    }
    for (const v of this.audienceViews) v.syncFromPresenter(this);

    if (this.showAuthors && !this.audienceOf && this.plugin.store.collabDevice) this.drawAuthors(ctx, page, dpr);

    // Paint fading glowing Laser Pointer trail if active
    const now = Date.now();
    this.laserTrail = this.laserTrail.filter((pt) => now - pt.time < 900);
    if (this.laserTrail.length > 0) {
      ctx.save();
      ctx.setTransform(...this.viewport.canvasTransform(dpr));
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

    // Instructor Mode Equation Spotlight overlay (dims surroundings, illuminates pointer!)
    if (this.instructorMode && this.instructorSpotlight && this.spotlightScreenPos) {
      const cssW = this.stageEl.clientWidth;
      const cssH = this.stageEl.clientHeight;
      const sx = this.spotlightScreenPos.x * dpr;
      const sy = this.spotlightScreenPos.y * dpr;
      const radius = 135 * dpr;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const grad = ctx.createRadialGradient(sx, sy, radius * 0.45, sx, sy, radius * 1.15);
      grad.addColorStop(0, "rgba(8, 11, 20, 0)");
      grad.addColorStop(0.7, "rgba(8, 11, 20, 0.25)");
      grad.addColorStop(1, "rgba(8, 11, 20, 0.62)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cssW * dpr, cssH * dpr);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(sx, sy, radius * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Hover ring: show the red eraser ring while the S Pen button toggle has the eraser armed. */
  private getRenderStylusHover(): ReturnType<StylusInputManager["getHoverState"]> {
    const hover = this.stylusManager.getHoverState();
    if (this.stylusManager.getToggledOverride() === "eraser") hover.isEraserEnd = true;
    return hover;
  }

  /** Tell the user when an S Pen button click toggled the eraser/lasso (otherwise invisible). */
  private syncStylusToggleFeedback(): void {
    const version = this.stylusManager.getToggleVersion();
    if (version === this.stylusToggleSeen) return;
    this.stylusToggleSeen = version;
    const mode = this.stylusManager.getToggledOverride();
    new Notice(mode === "eraser" ? "S Pen: eraser" : mode === "lasso" ? "S Pen: lasso" : "S Pen: pen", 1200);
    if (this.isStylusDebugEnabled()) {
      this.pushSpenDebugLine(`toggle      → ${mode ?? "pen"}`);
    }
    this.scheduleRender();
  }

  /**
   * Append a debugger line prefixed with the ms elapsed since the previous line, and how many samples
   * were collapsed (deduplicated) in between, so a copied log shows real timing.
   */
  private pushSpenDebugLine(line: string): void {
    const now = Math.round(performance.now());
    const delta = this.spenLastLogMs === null ? 0 : now - this.spenLastLogMs;
    this.spenLastLogMs = now;
    const skipped = this.spenSkippedSamples > 0 ? ` (×${this.spenSkippedSamples} same)` : "";
    this.spenSkippedSamples = 0;
    this.spenDebugLog.push(`+${String(delta).padStart(4)}ms${skipped} ${line}`);
    if (this.spenDebugLog.length > SPEN_DEBUG_LOG_MAX) this.spenDebugLog.shift();
    this.renderSpenDebugLog();
  }

  private logWindowEventForStylusDebug(ev: Event): void {
    if (!this.isStylusDebugEnabled() || !this.spenDebugEl) return;
    const onCanvas = ev.target === this.canvasEl;
    const isPointer = typeof PointerEvent !== "undefined" && ev instanceof PointerEvent;
    // Pen pointer events on the canvas are already logged by the canvas handlers
    if (onCanvas && isPointer && (ev.type === "pointerdown" || ev.pointerType === "pen")) return;
    const target = ev.target as HTMLElement | null;
    const where = target
      ? `${target.tagName?.toLowerCase() ?? "?"}${target.classList?.length ? "." + target.classList[0] : ""}`
      : "?";
    let detail = "";
    if (typeof PointerEvent !== "undefined" && ev instanceof PointerEvent) {
      detail = ` type=${ev.pointerType} btn=${ev.button} btns=${ev.buttons} p=${ev.pressure.toFixed(2)} w=${Math.round(ev.width)}`;
    } else if (typeof TouchEvent !== "undefined" && ev instanceof TouchEvent && (ev.touches.length > 0 || ev.changedTouches.length > 0)) {
      const t = (ev.touches[0] ?? ev.changedTouches[0]) as Touch & { touchType?: string };
      detail = ` touches=${ev.touches.length} force=${(t.force ?? 0).toFixed(2)} r=${Math.round(t.radiusX ?? 0)}${t.touchType ? " kind=" + t.touchType : ""}`;
    } else if (ev instanceof MouseEvent) {
      detail = ` btn=${ev.button} btns=${ev.buttons}`;
    }
    const line = `win:${ev.type.padEnd(11)} @${where}${detail}`;
    // High-rate move events: collapse repeats into the next line's (×N same) count
    if (ev.type.endsWith("move") && line === this.spenLastWinLine) {
      this.spenSkippedSamples++;
      return;
    }
    this.spenLastWinLine = line;
    this.pushSpenDebugLine(line);
  }

  private isStylusDebugEnabled(): boolean {
    return this.showSpenDebugHud || Boolean(this.plugin.settings.stylus.showStylusDebugger);
  }

  private updateSpenDebugHud(
    phase: string,
    sample: NormalizedPointerInput,
    forceLog = false,
  ): void {
    if (!this.isStylusDebugEnabled() || !this.spenDebugEl) return;
    const snap = this.stylusManager.getStateSnapshot();
    const tipDown = this.stylusManager.isPenContact(sample);
    const barrelDown =
      snap.barrelDown || this.stylusManager.isPrimaryBarrelButton(sample) || this.stylusManager.isBarrelArmed();
    const eraserActive =
      this.tempOverrideTool === "eraser" ||
      snap.tailEraserActive ||
      barrelDown ||
      this.stylusManager.getToggledOverride() === "eraser";
    const override = this.tempOverrideTool ?? (eraserActive ? "eraser-armed" : "none");

    const liveSummary =
      `${phase} | type=${sample.pointerType}${sample.spenViaTouch ? "(from touch)" : ""} id=${sample.pointerId} primary=${sample.isPrimary ? "T" : "F"} ` +
      `btn=${sample.button} btns=${sample.buttons} p=${sample.pressure.toFixed(2)} ` +
      `tilt=(${Math.round(sample.tiltX)},${Math.round(sample.tiltY)}) | ` +
      `tip:${tipDown ? "✓" : "·"} barrel:${barrelDown ? "✓" : "·"} eraser:${eraserActive ? "✓" : "·"}`;

    if (this.spenDebugLiveEl) {
      this.spenDebugLiveEl.setText(liveSummary);
    }

    const histLine =
      `${phase.padEnd(11)}${sample.spenViaTouch ? " [spen-touch]" : ""} btn=${sample.button} btns=${sample.buttons} ` +
      `p=${sample.pressure.toFixed(2)} w=${Math.round(sample.width)} tilt=${Math.round(sample.tiltX)},${Math.round(sample.tiltY)} ` +
      `[${snap.lastTransition}] → ${override}`;
    // move + pointerrawupdate carry the same data; collapse them so repeats don't flood the history
    const phaseKey = phase === "move" || phase === "pointerrawupdate" ? "move" : phase;
    const sig = `${phaseKey}|${sample.pointerType}|${sample.button}|${sample.buttons}|${tipDown ? 1 : 0}|${override}|${snap.lastTransition}`;
    if (
      forceLog ||
      phase === "down" ||
      phase === "up" ||
      phase === "cancel" ||
      phase === "pointerover" ||
      sig !== this.spenLastSignature
    ) {
      this.spenLastSignature = sig;
      this.pushSpenDebugLine(histLine);
    } else {
      this.spenSkippedSamples++;
    }
  }

  private renderSpenDebugLog(): void {
    if (!this.spenDebugHistoryEl) return;
    this.spenDebugHistoryEl.empty();
    const recent = this.spenDebugLog.slice(-8);
    for (const entry of recent) {
      this.spenDebugHistoryEl.createDiv({ cls: "ln-spen-debug-entry", text: entry });
    }
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    // Only handle keys when this canvas view is active and not typing in an input.
    // The listener is window-wide, so everything below must stay behind these guards
    // (otherwise every open canvas reacts, and debug logging would capture typing in notes).
    if (this.app.workspace.getActiveViewOfType(CanvasView) !== this) return;
    if (this.audienceOf) return;
    const target = ev.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    if (this.isStylusDebugEnabled()) {
      const kLine = `keydown     key=${ev.key} code=${ev.code} keyCode=${legacyKeyCode(ev)}`;
      if (this.spenDebugLiveEl) this.spenDebugLiveEl.setText(kLine);
      this.spenDebugLog.push(kLine);
      if (this.spenDebugLog.length > SPEN_DEBUG_LOG_MAX) this.spenDebugLog.shift();
      this.renderSpenDebugLog();
    }
    // Android S Pen Bluetooth / Air Action stylus button key fallback
    if (ev.key === "F20" || isSpenButtonKeyCode(legacyKeyCode(ev))) {
      ev.preventDefault();
      this.activeTool = this.activeTool === "eraser" ? "pen" : "eraser";
      this.buildWorkspaceDom();
      this.resizeCanvas();
      this.scheduleRender();
      return;
    }

    const mod = ev.ctrlKey || ev.metaKey;
    const page = this.getCurrentPage();
    if (!page) return;

    // Instructor reveal: Space shows the next step of the derivation
    if (this.instructorMode && this.reveal && ev.key === " " && !mod) {
      ev.preventDefault();
      this.revealNextStep();
      return;
    }

    if (mod && this.readOnlyMode && ["z", "y"].includes(ev.key.toLowerCase())) {
      ev.preventDefault(); // Read mode changes nothing
    } else if (mod && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (ev.shiftKey) this.performRedo();
      else this.performUndo();
    } else if (mod && ev.key.toLowerCase() === "y") {
      ev.preventDefault();
      this.performRedo();
    } else if (mod && ev.key.toLowerCase() === "f") {
      ev.preventDefault();
      this.showSearchBar = true;
      this.focusSearch = true;
      this.updateSearchHighlights();
      this.buildWorkspaceDom();
      this.resizeCanvas();
    } else if (mod && ev.key.toLowerCase() === "c" && this.currentPdfSelection(page)?.range) {
      ev.preventDefault();
      this.copyPdfText();
    } else if (mod && ev.key.toLowerCase() === "c" && this.lassoTool.hasSelection()) {
      ev.preventDefault();
      this.copySelection(page);
    } else if (mod && ev.key.toLowerCase() === "x" && this.lassoTool.hasSelection() && !this.readOnlyMode) {
      ev.preventDefault();
      this.cutSelection(page);
    } else if (mod && ev.key.toLowerCase() === "v" && !this.readOnlyMode) {
      if (this.lassoTool.getClipboard()) {
        ev.preventDefault();
        void this.pasteSelection(page);
      }
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      if (this.lassoTool.hasSelection() && !this.readOnlyMode) {
        ev.preventDefault();
        this.deleteSelection(page, "Delete selection");
      }
    } else if (!mod) {
      switch (ev.key.toLowerCase()) {
        case "p":
          this.activeTool = "pen";
          if (this.activeStyle.brush.startsWith("highlighter")) this.activeStyle = { ...this.lastPenStyle };
          break;
        case "e":
          this.activeTool = "eraser";
          break;
        case "l":
          this.activeTool = "lasso";
          break;
        case "r": {
          const center = this.getViewportCenterWorld(page);
          this.rulerTool.toggle(center.x, center.y);
          this.tileRenderer.markDirty();
          break;
        }
        case "t":
          this.activeTool = "text";
          break;
        case "escape":
          if (this.instructorMode) {
            this.exitInstructorMode();
            return;
          }
          this.pdfSelection = null;
          this.scheduleRender();
          return;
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
