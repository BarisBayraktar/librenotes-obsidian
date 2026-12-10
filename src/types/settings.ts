/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { EraserMode, PenPreset } from "./ink";
import type {
  PageMode,
  PageOrientation,
  PageSizePreset,
  PageTemplateConfig,
} from "./notebook";

export interface LocalAiSettings {
  /** Strictly false by default — zero network calls unless user explicitly opts in */
  enabled: boolean;
  /** User acknowledged privacy & endpoint notice */
  explicitConsentGiven: boolean;
  /** Local OpenAI-compatible or Ollama endpoint, defaults to localhost */
  endpointUrl: string;
  /** Restrict endpoint strictly to localhost / loopback addresses */
  localhostOnly: boolean;
  modelName: string;
  /** Optional API key for local gateway (never transmitted anywhere else) */
  apiKey: string;
}

export interface SpeechToTextSettings {
  /** Strictly false by default */
  enabled: boolean;
  /** Local whisper.cpp / faster-whisper HTTP endpoint */
  localEndpointUrl: string;
  language: string;
}

export type StylusButtonAction =
  | "eraser-hold"
  | "eraser-toggle"
  | "lasso-hold"
  | "lasso-toggle"
  | "undo"
  | "quick-palette"
  | "none";

export interface StylusSettings {
  /** Ignore finger touch for drawing; fingers pan & zoom while pen draws */
  palmRejection: boolean;
  /** Suppress touch/palm events for N ms after pen leaves hover/contact (prevents wrist glitches on S Pen / Wacom) */
  palmRejectionCooldownMs: number;
  /** Maximum touch contact radius (px) accepted as a finger; larger contact blobs are rejected as palm */
  palmMaxTouchRadiusPx: number;
  /** Auto-activate eraser when flipping a Wacom stylus to its tail eraser end (pointerEvent.button === 5 / buttons & 32) */
  wacomTailEraser: boolean;
  /** Action when pressing the S Pen or Wacom primary barrel button (buttons & 2 / buttons & 32) */
  stylusPrimaryButtonAction: StylusButtonAction;
  /** Action when pressing the Wacom secondary barrel button (buttons & 4) */
  stylusSecondaryButtonAction: StylusButtonAction;
  /** Show live hover cursor ring (brush size + nib angle preview) while S Pen / Wacom hovers above screen */
  showHoverCursor: boolean;
  /** Use browser getCoalescedEvents() for high-Hz (120–240Hz) S Pen / Wacom stylus sampling */
  useCoalescedEvents: boolean;
  /** Pressure curve gamma (< 1 softer/darker, > 1 firmer) */
  pressureGamma: number;
  /** Enable hold-to-snap geometric shape recognition */
  holdToSnapShapes: boolean;
  /** Hold duration in ms before snapping freehand stroke to shape */
  holdToSnapDelayMs: number;
  /** Enable two-finger tap undo & three-finger tap redo */
  touchUndoRedoGestures: boolean;
  /** Enable double-tap zoom toggle */
  doubleTapZoom: boolean;
  /** Default stabilization / smoothing [0..1] */
  defaultSmoothing: number;
  /** Show live on-canvas raw PointerEvent debugger for S Pen / Wacom troubleshooting */
  showStylusDebugger?: boolean;
}

export type FolderIconId =
  | "none"
  | "grad-cap"
  | "book"
  | "atom"
  | "planet"
  | "telescope"
  | "math"
  | "code"
  | "flask"
  | "brain"
  | "music"
  | "briefcase"
  | "calendar"
  | "star"
  | "heart"
  | "globe"
  | "camera";

export type FolderPattern = "solid" | "dots" | "grid" | "diagonal" | "stars";

export interface FolderStyle {
  color?: string;
  icon?: FolderIconId;
  pattern?: FolderPattern;
}

export interface LibreNotesSettings {
  /** Root folder in Obsidian vault where notebooks are stored */
  notebooksRoot: string;
  /** Automatically sync recognized text, headings, tags, and wikilinks into <Notebook>.note.md */
  autoSyncMarkdown: boolean;
  /** Autosave debounce interval in ms */
  autosaveDelayMs: number;
  /** Maximum undo history steps in memory */
  maxUndoSteps: number;
  /** Maximum version history snapshots retained per page */
  maxVersionSnapshotsPerPage: number;
  /** Days to retain items in .trash before manual/optional purge */
  trashRetentionDays: number;
  /** Default notebook creation preferences */
  defaultPageMode: PageMode;
  defaultPageSize: PageSizePreset;
  defaultOrientation: PageOrientation;
  defaultTemplate: PageTemplateConfig;
  /** Favorite colors in toolbar palette */
  favoriteColors: string[];
  /** Quick-access pen & highlighter presets (Noteshelf-style toolbar slots) */
  penPresets: PenPreset[];
  activePresetId: string;
  defaultEraserMode: EraserMode;
  eraserRadiusPt: number;
  stylus: StylusSettings;
  /** Offline handwriting recognition auto-indexing */
  autoIndexHandwriting: boolean;
  /** Strictly opt-in local AI bridge (disabled by default) */
  localAi: LocalAiSettings;
  /** Strictly opt-in offline speech-to-text */
  speechToText: SpeechToTextSettings;
  /** UI layout */
  toolbarPosition: "top" | "bottom" | "left";
  showPageThumbnailsSidebar: boolean;
  leftHandedMode: boolean;
  /** Custom folder colors keyed by relative folder path (legacy / quick access) */
  folderColors?: Record<string, string>;
  /** Full folder customization (color, icon, pattern) keyed by relative folder path */
  folderStyles?: Record<string, FolderStyle>;
}

export const DEFAULT_PEN_PRESETS: PenPreset[] = [
  {
    id: "preset-fountain-black",
    name: "Fountain Ink",
    isFavorite: true,
    style: {
      brush: "fountain",
      width: 2.4,
      color: "#1a1d24",
      opacity: 1,
      smoothing: 0.45,
      pressureSensitivity: 0.75,
      tiltSensitivity: 0.6,
      nibAngle: 42,
      taperEnds: true,
    },
  },
  {
    id: "preset-ballpoint-navy",
    name: "Ballpoint Navy",
    isFavorite: true,
    style: {
      brush: "ballpoint",
      width: 1.8,
      color: "#1e3a8a",
      opacity: 1,
      smoothing: 0.35,
      pressureSensitivity: 0.25,
      tiltSensitivity: 0.1,
      taperEnds: false,
    },
  },
  {
    id: "preset-pencil-graphite",
    name: "2B Graphite Pencil",
    isFavorite: true,
    style: {
      brush: "pencil",
      width: 2.2,
      color: "#3f444e",
      opacity: 0.88,
      smoothing: 0.25,
      pressureSensitivity: 0.65,
      tiltSensitivity: 0.85,
      taperEnds: true,
    },
  },
  {
    id: "preset-felt-crimson",
    name: "Felt Annotation",
    isFavorite: true,
    style: {
      brush: "felt",
      width: 3.0,
      color: "#b91c1c",
      opacity: 1,
      smoothing: 0.4,
      pressureSensitivity: 0.3,
      tiltSensitivity: 0.15,
      taperEnds: false,
    },
  },
  {
    id: "preset-brush-teal",
    name: "Calligraphy Brush",
    isFavorite: false,
    style: {
      brush: "brush",
      width: 4.5,
      color: "#0f766e",
      opacity: 1,
      smoothing: 0.55,
      pressureSensitivity: 0.9,
      tiltSensitivity: 0.5,
      taperEnds: true,
    },
  },
  {
    id: "preset-galaxy-ink",
    name: "Galaxy Ink",
    isFavorite: true,
    style: {
      brush: "fountain",
      width: 3.8,
      color: "#7c3aed",
      effect: "galaxy",
      opacity: 1,
      smoothing: 0.45,
      pressureSensitivity: 0.7,
      tiltSensitivity: 0.45,
      nibAngle: 35,
      taperEnds: true,
    },
  },
  {
    id: "preset-maroon-black-ink",
    name: "Maroon Black (Astro)",
    isFavorite: true,
    style: {
      brush: "fountain",
      width: 3.0,
      color: "#7f1d1d",
      effect: "maroon-black",
      opacity: 1,
      smoothing: 0.45,
      pressureSensitivity: 0.72,
      tiltSensitivity: 0.5,
      nibAngle: 40,
      taperEnds: true,
    },
  },
  {
    id: "preset-rainbow-ink",
    name: "Rainbow Ink",
    isFavorite: true,
    style: {
      brush: "brush",
      width: 3.6,
      color: "#f59e0b",
      effect: "rainbow",
      opacity: 1,
      smoothing: 0.5,
      pressureSensitivity: 0.75,
      tiltSensitivity: 0.4,
      taperEnds: true,
    },
  },
  {
    id: "preset-highlighter-yellow",
    name: "Chisel Highlighter",
    isFavorite: true,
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
  },
  {
    id: "preset-highlighter-straight-mint",
    name: "Straight Highlighter",
    isFavorite: true,
    style: {
      brush: "highlighter-straight",
      width: 14,
      color: "#6ee7b7",
      opacity: 0.36,
      smoothing: 0.6,
      pressureSensitivity: 0,
      tiltSensitivity: 0,
      taperEnds: false,
    },
  },
];

export const DEFAULT_SETTINGS: LibreNotesSettings = {
  notebooksRoot: "Notebooks",
  autoSyncMarkdown: true,
  autosaveDelayMs: 900,
  maxUndoSteps: 150,
  maxVersionSnapshotsPerPage: 25,
  trashRetentionDays: 30,
  defaultPageMode: "paginated",
  defaultPageSize: "a4",
  defaultOrientation: "portrait",
  defaultTemplate: {
    kind: "ruled-college",
    paperTint: "cream",
    lineSpacingPt: 24,
    marginLeftPt: 64,
  },
  favoriteColors: [
    "#1a1d24",
    "#1e3a8a",
    "#6b0f26",
    "#b91c1c",
    "#0f766e",
    "#6d28d9",
    "#c2410c",
    "#3f444e",
    "#fde047",
    "#6ee7b7",
    "#93c5fd",
    "#fda4af",
    "#d8b4fe",
  ],
  penPresets: DEFAULT_PEN_PRESETS,
  activePresetId: DEFAULT_PEN_PRESETS[0].id,
  defaultEraserMode: "precision",
  eraserRadiusPt: 12,
  stylus: {
    palmRejection: true,
    palmRejectionCooldownMs: 350,
    palmMaxTouchRadiusPx: 32,
    wacomTailEraser: true,
    stylusPrimaryButtonAction: "eraser-hold",
    stylusSecondaryButtonAction: "lasso-hold",
    showHoverCursor: true,
    useCoalescedEvents: true,
    pressureGamma: 1.0,
    holdToSnapShapes: true,
    holdToSnapDelayMs: 550,
    touchUndoRedoGestures: true,
    doubleTapZoom: true,
    defaultSmoothing: 0.4,
    showStylusDebugger: false,
  },
  autoIndexHandwriting: true,
  localAi: {
    enabled: false,
    explicitConsentGiven: false,
    endpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
    localhostOnly: true,
    modelName: "llama3.2-vision",
    apiKey: "",
  },
  speechToText: {
    enabled: false,
    localEndpointUrl: "http://127.0.0.1:8178/inference",
    language: "en",
  },
  toolbarPosition: "top",
  showPageThumbnailsSidebar: false,
  leftHandedMode: false,
  folderColors: {},
  folderStyles: {},
};
