/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Stroke } from "./ink";
import type { PageElement } from "./elements";

export const FORMAT_VERSION = 1;

export type PageSizePreset =
  | "a4"
  | "letter"
  | "legal"
  | "a5"
  | "b5"
  | "presentation-16-9"
  | "infinite"
  | "custom";

export type PageOrientation = "portrait" | "landscape";

export type PageMode = "paginated" | "vertical" | "infinite";

export type TemplateKind =
  | "blank"
  | "ruled-narrow"
  | "ruled-college"
  | "ruled-wide"
  | "cornell"
  | "grid-5mm"
  | "grid-10mm"
  | "grid-engineering"
  | "checkered"
  | "dot-grid"
  | "isometric"
  | "polar-astronomy"
  | "log-graph"
  | "music-staff"
  | "weekly-planner"
  | "daily-planner"
  | "storyboard"
  | "millimetre"
  | "hexagonal"
  | "calligraphy"
  | "lecture"
  | "planner-year"
  | "planner-month"
  | "planner-week"
  | "planner-day"
  | "cover"
  | "custom-image"
  | "pdf";

export type PaperTint =
  | "white"
  | "cream"
  | "vintage"
  | "dark"
  | "blueprint"
  | "custom";

export type CoverStyle =
  | "astro-nebula"
  | "astro-constellations"
  | "astro-blackhole"
  | "astro-saturn"
  | "astro-eclipse"
  | "astro-milkyway"
  | "astro-cosmic-latte"
  | "astro-hr-diagram"
  | "astro-lunar-phases"
  | "astro-red-giant"
  | "astro-milkyway-core"
  | "astro-hubble-udf"
  | "astro-mystic-nebula"
  | "astro-chalkboard"
  | "astro-agn"
  | "code-gnu-linux"
  | "code-terminal"
  | "code-git-graph"
  | "code-circuit"
  | "code-syntax-dark"
  | "code-matrix-binary"
  | "code-algorithms"
  | "math-calculus"
  | "math-golden-spiral"
  | "math-euler-complex"
  | "math-topology"
  | "math-linear-algebra"
  | "phys-quantum-atom"
  | "phys-schrodinger-cat"
  | "phys-relativity"
  | "phys-maxwell"
  | "phys-em-waves"
  | "phys-prism-optics"
  | "phys-feynman"
  | "chem-organic-hex"
  | "chem-periodic"
  | "chem-flask-lab"
  | "chem-molecular-3d"
  | "chem-crystal-lattice"
  | "bio-dna-helix"
  | "bio-cell-microscopy"
  | "bio-neuron-synapse"
  | "bio-botany-leaf"
  | "bio-microbiome"
  | "composition-cobalt"
  | "composition-obsidian"
  | "composition-crimson"
  | "composition-emerald"
  | "composition-gold"
  | "composition-violet"
  | "composition-teal"
  | "composition-rose"
  | "composition-midnight"
  | "marble-coral"
  | "marble-obsidian"
  | "marble-sage"
  | "marble-cobalt"
  | "marble-lavender"
  | "marble-maroon"
  | "marble-mustard"
  | "marble-teal"
  | "marble-rose"
  | "marble-navy"
  | "band-terracotta"
  | "band-slate"
  | "band-sage"
  | "band-plum"
  | "band-midnight"
  | "band-charcoal"
  | "band-maroon"
  | "band-mustard"
  | "band-forest"
  | "band-ocean"
  | "band-black-maroon"
  | "band-black-red"
  | "horizon-dawn"
  | "horizon-twilight"
  | "horizon-ocean"
  | "horizon-desert"
  | "horizon-nordic"
  | "horizon-sakura"
  | "horizon-emerald"
  | "horizon-crimson"
  | "grid-olive"
  | "grid-indigo"
  | "grid-charcoal"
  | "grid-blush"
  | "gradient-aurora"
  | "gradient-nebula"
  | "gradient-sunset"
  | "gradient-midnight"
  | "gradient-forest"
  | "leather-navy"
  | "leather-burgundy"
  | "leather-forest"
  | "leather-espresso"
  | "leather-obsidian"
  | "leather-cognac"
  | "linen-sand"
  | "minimal-slate"
  | "astronomy-cosmos"
  | "pastel-sage"
  | "pastel-lavender"
  | "blueprint-grid"
  | "art-botanical-sage"
  | "art-terrazzo"
  | "art-bauhaus"
  | "art-waves"
  | "art-arch"
  | "art-sunburst"
  | "pattern-topo"
  | "pattern-cells"
  | "pattern-graph"
  | "pattern-botanical"
  | "pattern-flow"
  | "pattern-ripple"
  | "pattern-function"
  | "pattern-leaf"
  | "astro-lensed-gold"
  | "astro-lensed-blue"
  | "astro-lensed-crimson"
  | "ship-fleet-navy"
  | "ship-fleet-gold"
  | "ship-fleet-midnight"
  | "ship-log-command"
  | "ship-log-science"
  | "ship-log-operations"
  | "ship-console-amber"
  | "ship-console-teal"
  | "ship-plan-red"
  | "ship-plan-blue"
  | "ship-academy-crimson"
  | "ship-academy-navy"
  | "custom";

export interface PageTemplateConfig {
  kind: TemplateKind;
  paperTint: PaperTint;
  customPaperColor?: string;
  lineColor?: string;
  lineSpacingPt?: number;
  marginLeftPt?: number;
  customBackgroundPath?: string;
}

export interface PdfBackgroundRef {
  /** Path to PDF relative to notebook directory (e.g. "attachments/lecture.pdf") */
  pdfPath: string;
  /** 1-based page index inside the source PDF */
  pdfPageNumber: number;
  /** Original PDF page rotation in degrees (0, 90, 180, 270) */
  rotation?: number;
}

export type PdfNamedAction =
  | "NextPage"
  | "PrevPage"
  | "FirstPage"
  | "LastPage"
  | "GoBack"
  | "GoForward";

export type PdfLinkAction =
  | {
      kind: "goto";
      /** 1-based target page number inside the source PDF */
      pdfPageNumber: number;
      /** Optional destination coordinates in top-left canvas page space */
      destX?: number;
      destY?: number;
      destZoom?: number;
      /** Original named destination key, if resolved via /Names/Dests or /Dests */
      namedDest?: string;
    }
  | {
      kind: "named";
      action: PdfNamedAction;
    }
  | {
      kind: "uri";
      /** Validated safe URI (https:, http:, mailto:, obsidian:) */
      uri: string;
    }
  | {
      kind: "remote-goto";
      /** Referenced external/relative PDF filename */
      file: string;
      pdfPageNumber?: number;
    }
  | {
      /** Jump to a page of this notebook by its stable page ID (generated planners) */
      kind: "page";
      pageId: string;
    };

export interface PdfLinkRegion {
  id: string;
  /** Interactive hotspot rectangle in top-left page coordinates */
  bbox: BoundingBox;
  action: PdfLinkAction;
  /** Optional human-readable tooltip/label (e.g. "Page 31" or widget /T title) */
  label?: string;
  /** Originating PDF annotation subtype */
  sourceSubtype?: "Link" | "Widget";
}

export interface PdfOutlineNode {
  id: string;
  title: string;
  /** 1-based target page number in the source PDF */
  pdfPageNumber?: number;
  /** The PDF it belongs to, relative to the notebook; missing in notebooks saved before 0.2.5 */
  pdfPath?: string;
  /** Optional action (GoTo, Named, URI, etc.) */
  action?: PdfLinkAction;
  children: PdfOutlineNode[];
}

export interface PageBookmark {
  id: string;
  title: string;
  color: string;
  createdAt: number;
}

export interface PageData {
  formatVersion: number;
  id: string;
  /** 1-based visual page number */
  pageNumber: number;
  width: number;
  height: number;
  orientation: PageOrientation;
  sizePreset: PageSizePreset;
  template: PageTemplateConfig;
  pdfBackground?: PdfBackgroundRef;
  /** Interactive PDF link/button hotspots extracted from PDF /Link & /Widget annotations (tabs, TOC, GoTo, Named, URI) */
  pdfLinks?: PdfLinkRegion[];
  rotation: number; // 0, 90, 180, 270
  strokes: Stroke[];
  elements: PageElement[];
  bookmark?: PageBookmark;
  /** OneNote-style page title, drawn at the top of the page with the page's date and time */
  title?: string;
  createdAt: number;
  updatedAt: number;
  /** Deterministic checksum for integrity checks & crash recovery */
  checksum?: string;
}

export interface AudioRecordingMeta {
  id: string;
  /** Path relative to notebook directory, e.g. "audio/lecture-001.webm" */
  filePath: string;
  title: string;
  mimeType: string;
  createdAt: number;
  durationMs: number;
  /** Page ID active when recording started */
  startPageId: string;
  /** Optional offline transcript segments */
  transcript?: TranscriptSegment[];
  /** Lossless recording: uncompressed WAV audio, ink replayed stroke by stroke on playback */
  lossless?: boolean;
  /** Which page was on screen from when (lets ink replay turn the pages) */
  pageTimeline?: { timeMs: number; pageId: string }[];
}

export interface TranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
  confidence?: number;
}

export interface NotebookCover {
  style: CoverStyle;
  accentColor: string;
  customColor?: string;
  customSpineColor?: string;
  /** Vault/notebook-relative path to a custom uploaded cover image (e.g. "attachments/cover.png") */
  customImagePath?: string;
  /** Optional inline data URL preview for custom covers */
  customImageDataUrl?: string;
  icon?: string;
  subtitle?: string;
}

export interface PageRemoval {
  t: number;
  gone: boolean;
}

export interface NotebookMetadata {
  formatVersion: number;
  id: string;
  title: string;
  /** Optional free-text description ("What is it for?") */
  description?: string;
  /** Folder path relative to Notebooks root (e.g. "University/Astrophysics") */
  folder: string;
  cover: NotebookCover;
  pageMode: PageMode;
  defaultPageSize: PageSizePreset;
  defaultOrientation: PageOrientation;
  defaultTemplate: PageTemplateConfig;
  tags: string[];
  isFavorite: boolean;
  isArchived?: boolean;
  /** Ordered list of page IDs matching pages/<NNN>.ink */
  pageOrder: string[];
  /** Map from pageId -> relative filename inside pages/ */
  pageFiles: Record<string, string>;
  /**
   * Pages moved to Trash (`gone`) or restored, and when. The newest entry per page wins, so a device
   * that still has a trashed page open does not bring it back when the vault syncs.
   */
  pageRemovals?: Record<string, PageRemoval>;
  audioRecordings: AudioRecordingMeta[];
  /** Extracted hierarchical PDF Table of Contents / Outlines (if imported from PDF with bookmarks) */
  pdfOutline?: PdfOutlineNode[];
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  lastPageId?: string;
  /** Present when the notebook is a Lecture (course, number, mode, timeline markers…) */
  lecture?: LectureInfo;
}

/** How a lecture is used: attending, annotating provided slides, reviewing, or teaching. */
export type LectureMode = "live" | "slides" | "study" | "instructor";

/** How provided slides sit next to your notes. */
export type SlideLayout = "annotate" | "side" | "interleaved";

export type LectureMarkerKind = "important" | "question" | "exam" | "understand" | "review" | "example";

/** A quick marker dropped while listening (★ ? ! ✓ ↺ Example), tied to the recording time when there is one. */
export interface LectureMarker {
  id: string;
  kind: LectureMarkerKind;
  pageId: string;
  /** Recording the marker belongs to (when one was recording or playing) */
  audioId?: string;
  /** Offset into that recording */
  timeMs?: number;
  /** Optional words typed later ("Why does ṙ vanish at turning points?") */
  note?: string;
  /** Question answered / review done */
  done?: boolean;
  createdAt: number;
}

export interface LectureInfo {
  course: string;
  /** Lecture number within the course (1, 2, 3…) */
  number?: number;
  /** ISO date, YYYY-MM-DD */
  date: string;
  topic: string;
  mode: LectureMode;
  slideLayout?: SlideLayout;
  /** Course identity colour shared by every lecture of the course */
  color?: string;
  markers: LectureMarker[];
  /** Private instructor notes per page id (never drawn on the page or in recordings) */
  presenterNotes?: Record<string, string>;
  /** When the last recording of this lecture stopped */
  finishedAt?: number;
}

export interface RecognizedRegion {
  id: string;
  pageId: string;
  strokeIds: string[];
  bbox: BoundingBox;
  text: string;
  kind: "text" | "math" | "heading" | "wikilink" | "tag" | "list-item";
  latex?: string;
  confidence: number;
  updatedAt: number;
}

export interface HandwritingIndex {
  formatVersion: number;
  notebookId: string;
  updatedAt: number;
  pages: Record<string, RecognizedRegion[]>;
}

export interface PageVersionSnapshot {
  id: string;
  pageId: string;
  timestamp: number;
  label: string;
  strokeCount: number;
  elementCount: number;
  snapshotPath: string;
}

export interface TrashEntry {
  id: string;
  kind: "page" | "notebook";
  title: string;
  originalPath: string;
  trashPath: string;
  deletedAt: number;
  parentNotebookId?: string;
  pageNumber?: number;
}

export interface PageDimensions {
  width: number;
  height: number;
}

export const STANDARD_PAGE_SIZES: Record<
  Exclude<PageSizePreset, "custom">,
  PageDimensions
> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
  a5: { width: 419.53, height: 595.28 },
  b5: { width: 498.9, height: 708.66 },
  "presentation-16-9": { width: 960, height: 540 },
  infinite: { width: 4000, height: 4000 },
};

export function resolvePageDimensions(
  preset: PageSizePreset,
  orientation: PageOrientation,
  custom?: PageDimensions,
): PageDimensions {
  const base =
    preset === "custom"
      ? custom ?? STANDARD_PAGE_SIZES.a4
      : STANDARD_PAGE_SIZES[preset];
  if (preset === "infinite") return { ...base };
  if (orientation === "landscape" && base.height > base.width) {
    return { width: base.height, height: base.width };
  }
  if (orientation === "portrait" && base.width > base.height) {
    return { width: base.height, height: base.width };
  }
  return { ...base };
}
