/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  FORMAT_VERSION,
  STANDARD_PAGE_SIZES,
  type LectureInfo,
  type LectureMarker,
  type LectureMarkerKind,
  type LectureMode,
  type NotebookMetadata,
  type SlideLayout,
  type PageData,
  type PageTemplateConfig,
  type PdfLinkAction,
  type PdfLinkRegion,
  type PdfNamedAction,
  type PdfOutlineNode,
} from "../types/notebook";
import type { BrushType, Stroke, StrokePoint } from "../types/ink";
import type { PageElement } from "../types/elements";
import { computeChecksum } from "../utils/checksum";
import { generateId } from "../utils/id";
import { computeBBox } from "../utils/math";
import { isPlainName, sanitizeHexColor, sanitizeLinkUri, withoutTraversal } from "../utils/sanitize";

export interface ParseResult<T> {
  data: T;
  migrated: boolean;
  recovered: boolean;
  warnings: string[];
  checksumValid: boolean;
}

const VALID_BRUSHES = new Set<BrushType>([
  "fountain",
  "ballpoint",
  "felt",
  "brush",
  "pencil",
  "highlighter-chisel",
  "highlighter-round",
  "highlighter-straight",
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asFiniteNumber(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function sanitizeStrokePoint(raw: unknown): StrokePoint | null {
  if (!isRecord(raw)) return null;
  const x = asFiniteNumber(raw.x, NaN);
  const y = asFiniteNumber(raw.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const point: StrokePoint = {
    x,
    y,
    pressure: Math.max(0, Math.min(1, asFiniteNumber(raw.pressure, 0.5))),
    tiltX: Math.max(-90, Math.min(90, asFiniteNumber(raw.tiltX, 0))),
    tiltY: Math.max(-90, Math.min(90, asFiniteNumber(raw.tiltY, 0))),
    timestamp: asFiniteNumber(raw.timestamp, Date.now()),
  };
  if (typeof raw.twist === "number" && Number.isFinite(raw.twist)) {
    point.twist = raw.twist;
  }
  if (typeof raw.audioTimeMs === "number" && Number.isFinite(raw.audioTimeMs)) {
    point.audioTimeMs = Math.max(0, raw.audioTimeMs);
  }
  return point;
}

function sanitizeStroke(raw: unknown, warnings: string[]): Stroke | null {
  if (!isRecord(raw)) {
    warnings.push("Skipped non-object stroke entry");
    return null;
  }
  const rawPoints = Array.isArray(raw.points) ? raw.points : [];
  const points: StrokePoint[] = [];
  for (const rp of rawPoints) {
    const pt = sanitizeStrokePoint(rp);
    if (pt) points.push(pt);
  }
  if (points.length === 0) {
    warnings.push(`Skipped empty/corrupt stroke ${typeof raw.id === "string" ? raw.id : "unknown"}`);
    return null;
  }

  // Support v0 legacy flat stroke properties (brush, width, color, opacity) as well as v1 nested style
  const rawStyle = isRecord(raw.style) ? raw.style : raw;
  const rawBrush = typeof rawStyle.brush === "string" ? rawStyle.brush : "fountain";
  const brush: BrushType = VALID_BRUSHES.has(rawBrush as BrushType)
    ? (rawBrush as BrushType)
    : rawBrush === "highlighter"
      ? "highlighter-chisel"
      : "fountain";

  const width = Math.max(0.25, Math.min(200, asFiniteNumber(rawStyle.width, 2.2)));
  const color = sanitizeHexColor(typeof rawStyle.color === "string" ? rawStyle.color : "#1a1d24", "#1a1d24");
  const isHighlighter = brush.startsWith("highlighter");
  const opacity = Math.max(
    0.05,
    Math.min(1, asFiniteNumber(rawStyle.opacity, isHighlighter ? 0.38 : 1)),
  );

  const bbox = computeBBox(points, width);

  const stroke: Stroke = {
    id: typeof raw.id === "string" && raw.id.length > 0 ? raw.id : generateId("str"),
    points,
    style: {
      brush,
      width,
      color,
      effect:
        typeof rawStyle.effect === "string" && INK_EFFECT_IDS.has(rawStyle.effect)
          ? (rawStyle.effect as Stroke["style"]["effect"])
          : undefined,
      opacity,
      smoothing: Math.max(0, Math.min(1, asFiniteNumber(rawStyle.smoothing, 0.4))),
      pressureSensitivity: Math.max(
        0,
        Math.min(1, asFiniteNumber(rawStyle.pressureSensitivity, isHighlighter ? 0.1 : 0.65)),
      ),
      tiltSensitivity: Math.max(
        0,
        Math.min(1, asFiniteNumber(rawStyle.tiltSensitivity, 0.4)),
      ),
      nibAngle:
        typeof rawStyle.nibAngle === "number" && Number.isFinite(rawStyle.nibAngle)
          ? rawStyle.nibAngle
          : undefined,
      taperEnds: typeof rawStyle.taperEnds === "boolean" ? rawStyle.taperEnds : !isHighlighter,
    },
    bbox,
    createdAt: asFiniteNumber(raw.createdAt, points[0].timestamp),
    layer:
      raw.layer === "under-ink" || (raw.layer === undefined && isHighlighter)
        ? "under-ink"
        : "ink",
  };

  if (typeof raw.audioId === "string" && raw.audioId.length > 0) {
    stroke.audioId = raw.audioId;
    if (typeof raw.audioStartMs === "number") stroke.audioStartMs = Math.max(0, raw.audioStartMs);
    if (typeof raw.audioEndMs === "number") stroke.audioEndMs = Math.max(0, raw.audioEndMs);
  }
  if (typeof raw.groupId === "string" && raw.groupId.length > 0) {
    stroke.groupId = raw.groupId;
  }
  if (typeof raw.by === "string" && raw.by) stroke.by = raw.by.slice(0, 64);
  return stroke;
}

const INK_EFFECT_IDS = new Set(["solid", "rainbow", "galaxy", "maroon-black", "nova", "lava", "ocean", "gold", "silver", "bronze"]);

function sanitizeElements(rawElements: unknown, warnings: string[]): PageElement[] {
  if (!Array.isArray(rawElements)) return [];
  const valid: PageElement[] = [];
  const allowedTypes = new Set([
    "shape",
    "text",
    "image",
    "sticky-note",
    "sticker",
    "tape",
    "wikilink",
    "connector",
    "pdf-annotation",
  ]);
  for (const item of rawElements) {
    if (!isRecord(item) || typeof item.type !== "string" || !allowedTypes.has(item.type)) {
      warnings.push("Skipped invalid or unsupported page element");
      continue;
    }
    const id = typeof item.id === "string" && item.id ? item.id : generateId("el");
    const base = {
      ...item,
      id,
      x: asFiniteNumber(item.x, 0),
      y: asFiniteNumber(item.y, 0),
      width: Math.max(1, asFiniteNumber(item.width, 100)),
      height: Math.max(1, asFiniteNumber(item.height, 40)),
      rotation: asFiniteNumber(item.rotation, 0),
      zIndex: asFiniteNumber(item.zIndex, valid.length),
      createdAt: asFiniteNumber(item.createdAt, Date.now()),
      updatedAt: asFiniteNumber(item.updatedAt, Date.now()),
    };
    const el = base as Record<string, unknown>;
    if ("opacity" in el) el.opacity = Math.max(0, Math.min(1, asFiniteNumber(el.opacity, 1)));
    if ("strokeWidth" in el) el.strokeWidth = Math.max(0, Math.min(200, asFiniteNumber(el.strokeWidth, 2)));
    if ("effect" in el && !(typeof el.effect === "string" && INK_EFFECT_IDS.has(el.effect))) delete el.effect;
    // Text everywhere that code reads as text: files can be edited by hand or come from elsewhere
    for (const key of ELEMENT_TEXTS[item.type] ?? []) el[key] = typeof el[key] === "string" ? el[key] : "";
    for (const key of ["latex", "label", "alias", "title", "alt", "note", "groupId", "by", "svgData", "tintColor"]) {
      if (key in el && typeof el[key] !== "string") delete el[key];
    }
    if (item.type === "image") el.src = withoutTraversal(el.src as string);
    if (item.type === "pdf-annotation") {
      el.rects = (Array.isArray(item.rects) ? item.rects : []).filter(isRecord).map((r) => ({
        minX: asFiniteNumber(r.minX, 0),
        minY: asFiniteNumber(r.minY, 0),
        maxX: asFiniteNumber(r.maxX, 0),
        maxY: asFiniteNumber(r.maxY, 0),
      }));
    }
    valid.push(base as unknown as PageElement);
  }
  return valid;
}

/** Text fields each element type cannot do without */
const ELEMENT_TEXTS: Record<string, readonly string[]> = {
  text: ["content"],
  image: ["src"],
  "sticky-note": ["content"],
  wikilink: ["target"],
};

const VALID_PDF_NAMED_ACTIONS = new Set<PdfNamedAction>([
  "NextPage",
  "PrevPage",
  "FirstPage",
  "LastPage",
  "GoBack",
  "GoForward",
]);

function sanitizePdfLinkAction(raw: unknown): PdfLinkAction | null {
  if (!isRecord(raw) || typeof raw.kind !== "string") return null;
  if (raw.kind === "goto") {
    const pageNum = Math.floor(asFiniteNumber(raw.pdfPageNumber, 0));
    if (pageNum < 1) return null;
    const action: PdfLinkAction = { kind: "goto", pdfPageNumber: pageNum };
    if (typeof raw.destX === "number" && Number.isFinite(raw.destX)) action.destX = raw.destX;
    if (typeof raw.destY === "number" && Number.isFinite(raw.destY)) action.destY = raw.destY;
    if (typeof raw.destZoom === "number" && Number.isFinite(raw.destZoom)) action.destZoom = raw.destZoom;
    if (typeof raw.namedDest === "string" && raw.namedDest.length > 0) action.namedDest = raw.namedDest;
    return action;
  }
  if (raw.kind === "named" && typeof raw.action === "string" && VALID_PDF_NAMED_ACTIONS.has(raw.action as PdfNamedAction)) {
    return { kind: "named", action: raw.action as PdfNamedAction };
  }
  if (raw.kind === "uri" && typeof raw.uri === "string") {
    const safe = sanitizeLinkUri(raw.uri);
    if (!safe) return null;
    return { kind: "uri", uri: safe };
  }
  if (raw.kind === "page" && typeof raw.pageId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(raw.pageId)) {
    return { kind: "page", pageId: raw.pageId };
  }
  if (raw.kind === "remote-goto" && typeof raw.file === "string" && raw.file.trim().length > 0) {
    const action: PdfLinkAction = { kind: "remote-goto", file: raw.file.trim() };
    if (typeof raw.pdfPageNumber === "number" && Number.isFinite(raw.pdfPageNumber) && raw.pdfPageNumber >= 1) {
      action.pdfPageNumber = Math.floor(raw.pdfPageNumber);
    }
    return action;
  }
  return null;
}

function sanitizePdfLinks(rawLinks: unknown): PdfLinkRegion[] | undefined {
  if (!Array.isArray(rawLinks) || rawLinks.length === 0) return undefined;
  const out: PdfLinkRegion[] = [];
  for (const item of rawLinks) {
    if (!isRecord(item) || !isRecord(item.bbox)) continue;
    const minX = asFiniteNumber(item.bbox.minX, NaN);
    const minY = asFiniteNumber(item.bbox.minY, NaN);
    const maxX = asFiniteNumber(item.bbox.maxX, NaN);
    const maxY = asFiniteNumber(item.bbox.maxY, NaN);
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      continue;
    }
    const action = sanitizePdfLinkAction(item.action);
    if (!action) continue;
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : generateId("pdfl"),
      bbox: {
        minX: Math.min(minX, maxX),
        minY: Math.min(minY, maxY),
        maxX: Math.max(minX, maxX),
        maxY: Math.max(minY, maxY),
      },
      action,
      label: typeof item.label === "string" && item.label.length > 0 ? item.label : undefined,
      sourceSubtype: item.sourceSubtype === "Widget" ? "Widget" : "Link",
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizePdfOutline(rawOutline: unknown, depth = 0): PdfOutlineNode[] | undefined {
  if (!Array.isArray(rawOutline) || rawOutline.length === 0 || depth > 12) return undefined;
  const out: PdfOutlineNode[] = [];
  for (const item of rawOutline) {
    if (!isRecord(item) || typeof item.title !== "string" || !item.title.trim()) continue;
    const action = item.action ? sanitizePdfLinkAction(item.action) ?? undefined : undefined;
    const pageNum =
      typeof item.pdfPageNumber === "number" && Number.isFinite(item.pdfPageNumber) && item.pdfPageNumber >= 1
        ? Math.floor(item.pdfPageNumber)
        : action?.kind === "goto"
          ? action.pdfPageNumber
          : undefined;
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : generateId("out"),
      title: item.title.trim(),
      pdfPageNumber: pageNum,
      ...(typeof item.pdfPath === "string" && item.pdfPath ? { pdfPath: withoutTraversal(item.pdfPath) } : {}),
      action,
      children: sanitizePdfOutline(item.children, depth + 1) ?? [],
    });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Serializes a PageData object into the open documented .ink JSON v1 format
 * with a deterministic integrity checksum.
 */
export function serializePageData(page: PageData): string {
  const withoutChecksum: Omit<PageData, "checksum"> = {
    formatVersion: FORMAT_VERSION,
    id: page.id,
    pageNumber: page.pageNumber,
    width: page.width,
    height: page.height,
    orientation: page.orientation,
    sizePreset: page.sizePreset,
    template: page.template,
    ...(page.pdfBackground ? { pdfBackground: page.pdfBackground } : {}),
    ...(page.pdfLinks && page.pdfLinks.length > 0 ? { pdfLinks: page.pdfLinks } : {}),
    rotation: page.rotation ?? 0,
    strokes: page.strokes,
    elements: page.elements,
    ...(page.bookmark ? { bookmark: page.bookmark } : {}),
    ...(typeof page.title === "string" ? { title: page.title } : {}),
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
  };
  const body = JSON.stringify(withoutChecksum);
  const checksum = computeChecksum(body);
  const finalPayload: PageData = { ...withoutChecksum, checksum };
  return JSON.stringify(finalPayload, null, 2);
}

/**
 * Parses, migrates (v0 -> v1), validates checksums, and gracefully recovers malformed .ink JSON.
 * Never throws on partial/corrupt files unless input is completely unrecoverable;
 * even on syntax errors, attempts best-effort stroke extraction so user work isn't lost.
 */
export function parsePageData(
  rawText: string,
  fallbackMeta?: { id?: string; pageNumber?: number },
): ParseResult<PageData> {
  const warnings: string[] = [];
  let parsed: unknown;
  let recovered = false;

  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    warnings.push(`JSON syntax error: ${err instanceof Error ? err.message : String(err)}`);
    recovered = true;
    // Best-effort salvage: extract any well-formed stroke objects from truncated JSON
    parsed = salvageTruncatedPageJson(rawText, warnings);
  }

  if (!isRecord(parsed)) {
    warnings.push("Root .ink document was not an object; created clean recovered page.");
    recovered = true;
    parsed = {};
  }

  const record = parsed as Record<string, unknown>;
  const rawVersion = asFiniteNumber(record.formatVersion, 0);
  const migrated = rawVersion < FORMAT_VERSION;
  if (rawVersion > FORMAT_VERSION) {
    warnings.push(
      `Page formatVersion ${rawVersion} is newer than supported v${FORMAT_VERSION}; reading known fields safely.`,
    );
  }

  // Verify checksum if present
  let checksumValid = true;
  if (typeof record.checksum === "string" && record.checksum.length > 0 && !recovered) {
    const clone = { ...record };
    delete clone.checksum;
    const expected = computeChecksum(JSON.stringify(clone));
    if (expected !== record.checksum) {
      checksumValid = false;
      warnings.push("Checksum mismatch detected (file may have been edited externally or partially synced).");
    }
  }

  const rawStrokes = Array.isArray(record.strokes) ? record.strokes : [];
  const strokes: Stroke[] = [];
  for (const rs of rawStrokes) {
    const s = sanitizeStroke(rs, warnings);
    if (s) strokes.push(s);
    else recovered = true;
  }

  const elements = sanitizeElements(record.elements, warnings);

  const rawTemplate = isRecord(record.template) ? record.template : {};
  const template: PageTemplateConfig = {
    kind: (typeof rawTemplate.kind === "string"
      ? rawTemplate.kind
      : "blank") as PageTemplateConfig["kind"],
    paperTint: (typeof rawTemplate.paperTint === "string"
      ? rawTemplate.paperTint
      : "cream") as PageTemplateConfig["paperTint"],
    customPaperColor:
      typeof rawTemplate.customPaperColor === "string"
        ? sanitizeHexColor(rawTemplate.customPaperColor, "#ffffff")
        : undefined,
    lineColor:
      typeof rawTemplate.lineColor === "string"
        ? sanitizeHexColor(rawTemplate.lineColor, "#cbd5e1")
        : undefined,
    lineSpacingPt:
      typeof rawTemplate.lineSpacingPt === "number"
        ? Math.max(8, Math.min(200, rawTemplate.lineSpacingPt))
        : undefined,
    marginLeftPt:
      typeof rawTemplate.marginLeftPt === "number"
        ? Math.max(0, Math.min(300, rawTemplate.marginLeftPt))
        : undefined,
    customBackgroundPath:
      typeof rawTemplate.customBackgroundPath === "string"
        ? withoutTraversal(rawTemplate.customBackgroundPath)
        : undefined,
  };

  const now = Date.now();
  const page: PageData = {
    formatVersion: FORMAT_VERSION,
    id:
      typeof record.id === "string" && isPlainName(record.id)
        ? record.id
        : fallbackMeta?.id ?? generateId("pg"),
    pageNumber: Math.max(
      1,
      Math.floor(asFiniteNumber(record.pageNumber, fallbackMeta?.pageNumber ?? 1)),
    ),
    width: Math.max(100, asFiniteNumber(record.width, STANDARD_PAGE_SIZES.a4.width)),
    height: Math.max(100, asFiniteNumber(record.height, STANDARD_PAGE_SIZES.a4.height)),
    orientation: record.orientation === "landscape" ? "landscape" : "portrait",
    sizePreset: (typeof record.sizePreset === "string"
      ? record.sizePreset
      : "a4") as PageData["sizePreset"],
    template,
    rotation: [0, 90, 180, 270].includes(Number(record.rotation)) ? Number(record.rotation) : 0,
    strokes,
    elements,
    createdAt: asFiniteNumber(record.createdAt, now),
    updatedAt: asFiniteNumber(record.updatedAt, now),
  };

  if (isRecord(record.pdfBackground) && typeof record.pdfBackground.pdfPath === "string") {
    page.pdfBackground = {
      pdfPath: withoutTraversal(record.pdfBackground.pdfPath),
      pdfPageNumber: Math.max(1, Math.floor(asFiniteNumber(record.pdfBackground.pdfPageNumber, 1))),
      rotation: asFiniteNumber(record.pdfBackground.rotation, 0),
    };
  }

  const pdfLinks = sanitizePdfLinks(record.pdfLinks);
  if (pdfLinks) {
    page.pdfLinks = pdfLinks;
  }

  if (isRecord(record.bookmark) && typeof record.bookmark.title === "string") {
    page.bookmark = {
      id: typeof record.bookmark.id === "string" ? record.bookmark.id : generateId("bm"),
      title: record.bookmark.title,
      color: sanitizeHexColor(typeof record.bookmark.color === "string" ? record.bookmark.color : "#f59e0b", "#f59e0b"),
      createdAt: asFiniteNumber(record.bookmark.createdAt, now),
    };
  }

  if (typeof record.title === "string") page.title = record.title.slice(0, 500);

  return {
    data: page,
    migrated,
    recovered,
    warnings,
    checksumValid,
  };
}

/**
 * Attempts to salvage intact stroke objects from a truncated or partially corrupted JSON file.
 */
function salvageTruncatedPageJson(rawText: string, warnings: string[]): Record<string, unknown> {
  const salvagedStrokes: unknown[] = [];
  const strokesIdx = rawText.indexOf('"strokes"');
  if (strokesIdx !== -1) {
    const arrStart = rawText.indexOf("[", strokesIdx);
    if (arrStart !== -1) {
      let depth = 0;
      let objStart = -1;
      let inString = false;
      let escape = false;
      for (let i = arrStart + 1; i < rawText.length; i++) {
        const ch = rawText[i];
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === "\\" && inString) {
          escape = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (inString) continue;
        if (ch === "{") {
          if (depth === 0) objStart = i;
          depth++;
        } else if (ch === "}") {
          depth--;
          if (depth === 0 && objStart !== -1) {
            const candidate = rawText.slice(objStart, i + 1);
            try {
              salvagedStrokes.push(JSON.parse(candidate));
            } catch {
              // ignore individual broken object
            }
            objStart = -1;
          }
        } else if (ch === "]" && depth === 0) {
          break;
        }
      }
    }
  }
  if (salvagedStrokes.length > 0) {
    warnings.push(`Salvaged ${salvagedStrokes.length} intact stroke(s) from corrupted .ink file.`);
  }
  return { strokes: salvagedStrokes, elements: [] };
}

function sanitizePageRemovals(raw: Record<string, unknown>): NonNullable<NotebookMetadata["pageRemovals"]> {
  const out: NonNullable<NotebookMetadata["pageRemovals"]> = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!isRecord(entry) || typeof entry.t !== "number" || !Number.isFinite(entry.t)) continue;
    // A device whose clock is far ahead must not win forever
    out[id] = { t: Math.min(entry.t, Date.now() + 86_400_000), gone: entry.gone === true };
  }
  return out;
}

/**
 * Validates and migrates notebook.json / NotebookMetadata.
 */
export function parseNotebookMetadata(
  rawText: string,
  fallbackTitle = "Recovered Notebook",
): ParseResult<NotebookMetadata> {
  const warnings: string[] = [];
  let recovered = false;
  let parsed: unknown = {};
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    warnings.push(`Metadata JSON error: ${err instanceof Error ? err.message : String(err)}`);
    recovered = true;
  }
  const rec = isRecord(parsed) ? parsed : {};
  const rawVer = asFiniteNumber(rec.formatVersion, 0);
  const migrated = rawVer < FORMAT_VERSION;
  const now = Date.now();

  const rawCover = isRecord(rec.cover) ? rec.cover : {};
  const rawTemplate = isRecord(rec.defaultTemplate) ? rec.defaultTemplate : {};

  const meta: NotebookMetadata = {
    formatVersion: FORMAT_VERSION,
    id: typeof rec.id === "string" && rec.id ? rec.id : generateId("nb"),
    title: typeof rec.title === "string" && rec.title.trim() ? rec.title.trim() : fallbackTitle,
    ...(typeof rec.description === "string" && rec.description.trim()
      ? { description: rec.description.trim().slice(0, 2000) }
      : {}),
    folder: typeof rec.folder === "string" ? rec.folder : "",
    cover: {
      style: (typeof rawCover.style === "string"
        ? rawCover.style
        : "leather-navy") as NotebookMetadata["cover"]["style"],
      accentColor: sanitizeHexColor(typeof rawCover.accentColor === "string" ? rawCover.accentColor : "#38bdf8", "#38bdf8"),
      customColor:
        typeof rawCover.customColor === "string"
          ? sanitizeHexColor(rawCover.customColor, "#1e293b")
          : undefined,
      customSpineColor:
        typeof rawCover.customSpineColor === "string"
          ? sanitizeHexColor(rawCover.customSpineColor, "#0f172a")
          : undefined,
      customImagePath:
        typeof rawCover.customImagePath === "string" ? withoutTraversal(rawCover.customImagePath) : undefined,
      customImageDataUrl:
        typeof rawCover.customImageDataUrl === "string" &&
        rawCover.customImageDataUrl.startsWith("data:image/")
          ? rawCover.customImageDataUrl
          : undefined,
      icon: typeof rawCover.icon === "string" ? rawCover.icon : undefined,
      subtitle: typeof rawCover.subtitle === "string" ? rawCover.subtitle : undefined,
    },
    pageMode:
      rec.pageMode === "vertical" || rec.pageMode === "infinite" ? rec.pageMode : "paginated",
    defaultPageSize: (typeof rec.defaultPageSize === "string"
      ? rec.defaultPageSize
      : "a4") as NotebookMetadata["defaultPageSize"],
    defaultOrientation: rec.defaultOrientation === "landscape" ? "landscape" : "portrait",
    defaultTemplate: {
      kind: (typeof rawTemplate.kind === "string"
        ? rawTemplate.kind
        : "ruled-college") as PageTemplateConfig["kind"],
      paperTint: (typeof rawTemplate.paperTint === "string"
        ? rawTemplate.paperTint
        : "cream") as PageTemplateConfig["paperTint"],
      ...(typeof rawTemplate.customPaperColor === "string"
        ? { customPaperColor: sanitizeHexColor(rawTemplate.customPaperColor, "#ffffff") }
        : {}),
      ...(typeof rawTemplate.lineColor === "string"
        ? { lineColor: sanitizeHexColor(rawTemplate.lineColor, "#cbd5e1") }
        : {}),
      lineSpacingPt: Math.max(8, Math.min(200, asFiniteNumber(rawTemplate.lineSpacingPt, 24))),
      marginLeftPt: asFiniteNumber(rawTemplate.marginLeftPt, 64),
      ...(typeof rawTemplate.customBackgroundPath === "string"
        ? { customBackgroundPath: withoutTraversal(rawTemplate.customBackgroundPath) }
        : {}),
    },
    tags: Array.isArray(rec.tags)
      ? rec.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : [],
    isFavorite: Boolean(rec.isFavorite),
    isArchived: Boolean(rec.isArchived),
    pageOrder: Array.isArray(rec.pageOrder)
      ? [...new Set(rec.pageOrder.filter((id): id is string => typeof id === "string" && isPlainName(id)))]
      : [],
    pageFiles: isRecord(rec.pageFiles)
      ? Object.fromEntries(
          Object.entries(rec.pageFiles).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string" && isPlainName(entry[1]),
          ),
        )
      : {},
    ...(isRecord(rec.pageRemovals) ? { pageRemovals: sanitizePageRemovals(rec.pageRemovals) } : {}),
    audioRecordings: (Array.isArray(rec.audioRecordings) ? rec.audioRecordings : [])
      .filter((r): r is Record<string, unknown> => isRecord(r) && typeof r.id === "string" && typeof r.filePath === "string")
      .map((r) => ({ ...r, filePath: withoutTraversal(r.filePath as string) }) as unknown as NotebookMetadata["audioRecordings"][number]),
    ...(sanitizePdfOutline(rec.pdfOutline) ? { pdfOutline: sanitizePdfOutline(rec.pdfOutline) } : {}),
    createdAt: asFiniteNumber(rec.createdAt, now),
    updatedAt: asFiniteNumber(rec.updatedAt, now),
    lastOpenedAt: asFiniteNumber(rec.lastOpenedAt, now),
    lastPageId: typeof rec.lastPageId === "string" ? rec.lastPageId : undefined,
  };
  const lecture = sanitizeLectureInfo(rec.lecture);
  if (lecture) meta.lecture = lecture;

  return {
    data: meta,
    migrated,
    recovered,
    warnings,
    checksumValid: true,
  };
}

const LECTURE_MODES = new Set(["live", "slides", "study", "instructor"]);
const SLIDE_LAYOUTS = new Set(["annotate", "side", "interleaved"]);
const MARKER_KINDS = new Set(["important", "question", "exam", "understand", "review", "example"]);

/** Validates the optional `lecture` block of notebook.json; drops anything malformed. */
export function sanitizeLectureInfo(raw: unknown): LectureInfo | undefined {
  if (!isRecord(raw)) return undefined;
  const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const markers: LectureMarker[] = [];
  if (Array.isArray(raw.markers)) {
    for (const m of raw.markers) {
      if (!isRecord(m) || typeof m.kind !== "string" || !MARKER_KINDS.has(m.kind)) continue;
      markers.push({
        id: str(m.id, 64) || generateId("mk"),
        kind: m.kind as LectureMarkerKind,
        pageId: str(m.pageId, 64),
        ...(str(m.audioId, 64) ? { audioId: str(m.audioId, 64) } : {}),
        ...(typeof m.timeMs === "number" && Number.isFinite(m.timeMs) && m.timeMs >= 0 ? { timeMs: Math.round(m.timeMs) } : {}),
        ...(str(m.note, 2000) ? { note: str(m.note, 2000) } : {}),
        ...(m.done === true ? { done: true } : {}),
        createdAt: asFiniteNumber(m.createdAt, Date.now()),
      });
    }
  }
  const notes: Record<string, string> = {};
  if (isRecord(raw.presenterNotes)) {
    for (const [k, v] of Object.entries(raw.presenterNotes)) {
      if (typeof v === "string" && v.trim()) notes[k] = v.slice(0, 20000);
    }
  }
  const date = str(raw.date, 10);
  const num = typeof raw.number === "number" && Number.isFinite(raw.number) && raw.number > 0 ? Math.round(raw.number) : undefined;
  return {
    course: str(raw.course, 120),
    ...(num ? { number: num } : {}),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
    topic: str(raw.topic, 300),
    mode: (typeof raw.mode === "string" && LECTURE_MODES.has(raw.mode) ? raw.mode : "live") as LectureMode,
    ...(typeof raw.slideLayout === "string" && SLIDE_LAYOUTS.has(raw.slideLayout) ? { slideLayout: raw.slideLayout as SlideLayout } : {}),
    ...(typeof raw.color === "string" ? { color: sanitizeHexColor(raw.color, "#8b5cf6") } : {}),
    markers,
    ...(Object.keys(notes).length ? { presenterNotes: notes } : {}),
    ...(typeof raw.finishedAt === "number" && Number.isFinite(raw.finishedAt) ? { finishedAt: raw.finishedAt } : {}),
  };
}
