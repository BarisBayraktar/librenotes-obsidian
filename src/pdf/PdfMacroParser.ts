/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFObject,
  type PDFPage,
} from "pdf-lib";
import type { BoundingBox, Point2D } from "../types/ink";
import type {
  PageData,
  PdfLinkAction,
  PdfLinkRegion,
  PdfNamedAction,
  PdfOutlineNode,
} from "../types/notebook";
import { generateId } from "../utils/id";
import { sanitizeLinkUri } from "../utils/sanitize";

export interface ExtractedPdfMacros {
  /** Map from 1-based PDF page number -> extracted interactive link/button regions in top-left canvas space */
  linksByPage: Map<number, PdfLinkRegion[]>;
  /** Hierarchical PDF Table of Contents / Bookmarks (/Outlines) */
  outline: PdfOutlineNode[];
  /** Summary counts for telemetry-free local diagnostics & UI badges */
  stats: {
    totalLinks: number;
    gotoLinks: number;
    namedLinks: number;
    uriLinks: number;
    remoteLinks: number;
    widgetLinks: number;
    outlineItems: number;
  };
}

interface PageBoxInfo {
  x0: number;
  y0: number;
  width: number;
  height: number;
  rotation: number;
}

const NAMED_ACTION_MAP: Record<string, PdfNamedAction> = {
  NextPage: "NextPage",
  PrevPage: "PrevPage",
  FirstPage: "FirstPage",
  LastPage: "LastPage",
  GoBack: "GoBack",
  GoForward: "GoForward",
};

/**
 * 100% Offline PDF Interactive Macro, Link, Widget Button & Outline Extractor.
 *
 * Recognizes and resolves:
 * - Internal page-jump links & digital planner tabs (`/Link` + `/GoTo` or direct `/Dest`)
 * - Named destinations (`/Catalog /Names /Dests` name trees & legacy `/Catalog /Dests`)
 * - Navigation macro actions (`/Named`: NextPage, PrevPage, FirstPage, LastPage, GoBack, GoForward)
 * - Interactive button widgets (`/Widget` with `/A` or `/AA` `/U` `/D` actions)
 * - External & Obsidian URIs (`/URI` — strictly sanitized against `javascript:`/`data:`/`file:`)
 * - Remote PDF cross-references (`/GoToR`)
 * - Hierarchical PDF Bookmarks / Table of Contents (`/Outlines`)
 */
export function extractPdfMacrosFromDocument(doc: PDFDocument): ExtractedPdfMacros {
  const ctx = doc.context;
  const pages = doc.getPages();

  // 1. Map every PDFPage indirect ref -> 1-based page number + coordinate box info
  const pageRefToNum = new Map<string, number>();
  const pageBoxes: PageBoxInfo[] = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    pageRefToNum.set(page.ref.toString(), i + 1);
    pageBoxes.push(getPageBoxInfo(page));
  }

  // 2. Build Named Destinations lookup map (/Catalog/Names/Dests + legacy /Catalog/Dests)
  const namedDests = collectNamedDestinations(doc);

  const stats = {
    totalLinks: 0,
    gotoLinks: 0,
    namedLinks: 0,
    uriLinks: 0,
    remoteLinks: 0,
    widgetLinks: 0,
    outlineItems: 0,
  };

  // 3. Extract /Link and interactive /Widget annotations from every page
  const linksByPage = new Map<number, PdfLinkRegion[]>();

  for (let i = 0; i < pages.length; i++) {
    const pageNum = i + 1;
    const page = pages[i];
    const box = pageBoxes[i];
    const annotsObj = page.node.lookup(PDFName.of("Annots"));
    if (!(annotsObj instanceof PDFArray)) continue;

    const pageLinks: PdfLinkRegion[] = [];
    for (let j = 0; j < annotsObj.size(); j++) {
      const annot = annotsObj.lookup(j);
      if (!(annot instanceof PDFDict)) continue;

      const subtype = decodePdfName(annot.get(PDFName.of("Subtype")));
      if (subtype !== "Link" && subtype !== "Widget") continue;

      const bbox = extractAnnotCanvasBBox(annot, box);
      if (!bbox) continue;

      const action = resolveAnnotationAction(annot, ctx, pageRefToNum, pageBoxes, namedDests);
      if (!action) continue;

      const rawLabel =
        decodePdfText(annot.lookup(PDFName.of("Contents"))) ||
        decodePdfText(annot.lookup(PDFName.of("TU"))) ||
        decodePdfText(annot.lookup(PDFName.of("T")));

      const region: PdfLinkRegion = {
        id: generateId("pdfl"),
        bbox,
        action,
        label: rawLabel || deriveDefaultLabel(action),
        sourceSubtype: subtype,
      };
      pageLinks.push(region);

      stats.totalLinks++;
      if (subtype === "Widget") stats.widgetLinks++;
      if (action.kind === "goto") stats.gotoLinks++;
      else if (action.kind === "named") stats.namedLinks++;
      else if (action.kind === "uri") stats.uriLinks++;
      else if (action.kind === "remote-goto") stats.remoteLinks++;
      else if (action.kind === "page") stats.gotoLinks++;
    }

    if (pageLinks.length > 0) {
      linksByPage.set(pageNum, pageLinks);
    }
  }

  // 4. Extract hierarchical PDF /Outlines (Table of Contents / Bookmarks)
  const outline = extractOutlines(doc, pageRefToNum, pageBoxes, namedDests);
  stats.outlineItems = countOutlineNodes(outline);

  return { linksByPage, outline, stats };
}

/**
 * Convenience wrapper to extract macros directly from raw PDF bytes.
 */
export async function extractPdfMacrosFromBytes(pdfBytes: Uint8Array): Promise<ExtractedPdfMacros> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  return extractPdfMacrosFromDocument(doc);
}

/**
 * Resolves a target 1-based `pdfPageNumber` to the current 0-based index in `notebook.pages`.
 * Works accurately even after users insert blank note pages, delete pages, or reorder pages!
 */
export function resolvePdfLinkTargetPageIndex(
  pages: readonly PageData[],
  targetPdfPageNumber: number,
  currentPdfPath?: string,
): number | null {
  if (pages.length === 0 || targetPdfPageNumber < 1) return null;

  if (currentPdfPath) {
    const exact = pages.findIndex(
      (p) =>
        p.pdfBackground?.pdfPath === currentPdfPath &&
        p.pdfBackground.pdfPageNumber === targetPdfPageNumber,
    );
    if (exact !== -1) return exact;
  }

  const anyPdf = pages.findIndex((p) => p.pdfBackground?.pdfPageNumber === targetPdfPageNumber);
  if (anyPdf !== -1) return anyPdf;

  if (targetPdfPageNumber <= pages.length) {
    return targetPdfPageNumber - 1;
  }
  return null;
}

/**
 * Hit-tests a world-coordinate point against a page's extracted PDF link/button hotspots.
 * When multiple hotspots overlap, prefers the smallest-area hotspot for accurate tap targeting.
 */
export function hitTestPdfLinks(
  links: readonly PdfLinkRegion[] | undefined,
  worldPoint: Point2D,
  tolerance = 2,
): PdfLinkRegion | null {
  if (!links || links.length === 0) return null;
  let best: PdfLinkRegion | null = null;
  let bestArea = Infinity;

  for (const link of links) {
    const { minX, minY, maxX, maxY } = link.bbox;
    if (
      worldPoint.x >= minX - tolerance &&
      worldPoint.x <= maxX + tolerance &&
      worldPoint.y >= minY - tolerance &&
      worldPoint.y <= maxY + tolerance
    ) {
      const area = Math.max(1, (maxX - minX) * (maxY - minY));
      if (area < bestArea) {
        bestArea = area;
        best = link;
      }
    }
  }
  return best;
}

// ─── Internal PDF Structure Helpers ──────────────────────────────────────────

function getPageBoxInfo(page: PDFPage): PageBoxInfo {
  const rotation = ((page.getRotation().angle || 0) % 360 + 360) % 360;
  try {
    const crop = page.getCropBox();
    if (crop && crop.width > 0 && crop.height > 0) {
      return { x0: crop.x, y0: crop.y, width: crop.width, height: crop.height, rotation };
    }
  } catch {
    // Fall through to getSize
  }
  const { width, height } = page.getSize();
  return { x0: 0, y0: 0, width: Math.max(100, width), height: Math.max(100, height), rotation };
}

function extractAnnotCanvasBBox(annot: PDFDict, box: PageBoxInfo): BoundingBox | null {
  const rectObj = annot.lookup(PDFName.of("Rect"));
  if (!(rectObj instanceof PDFArray) || rectObj.size() < 4) return null;

  const n0 = asPdfNumber(rectObj.lookup(0));
  const n1 = asPdfNumber(rectObj.lookup(1));
  const n2 = asPdfNumber(rectObj.lookup(2));
  const n3 = asPdfNumber(rectObj.lookup(3));
  if (n0 === null || n1 === null || n2 === null || n3 === null) return null;

  const rx1 = Math.min(n0, n2);
  const ry1 = Math.min(n1, n3);
  const rx2 = Math.max(n0, n2);
  const ry2 = Math.max(n1, n3);
  if (rx2 - rx1 < 1 || ry2 - ry1 < 1) return null;

  // Convert bottom-left PDF space -> top-left canvas space (respecting CropBox offset & page rotation)
  const corners = [
    pdfPointToCanvas(rx1, ry1, box),
    pdfPointToCanvas(rx2, ry1, box),
    pdfPointToCanvas(rx2, ry2, box),
    pdfPointToCanvas(rx1, ry2, box),
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }

  const canvasW = box.rotation === 90 || box.rotation === 270 ? box.height : box.width;
  const canvasH = box.rotation === 90 || box.rotation === 270 ? box.width : box.height;

  // Clamp slightly out-of-bounds tab rectangles (common in digital planners!) cleanly to page edge
  const clampedMinX = Math.max(0, Math.min(canvasW, minX));
  const clampedMinY = Math.max(0, Math.min(canvasH, minY));
  const clampedMaxX = Math.max(0, Math.min(canvasW, maxX));
  const clampedMaxY = Math.max(0, Math.min(canvasH, maxY));

  if (clampedMaxX - clampedMinX < 1 || clampedMaxY - clampedMinY < 1) return null;
  return {
    minX: Number(clampedMinX.toFixed(2)),
    minY: Number(clampedMinY.toFixed(2)),
    maxX: Number(clampedMaxX.toFixed(2)),
    maxY: Number(clampedMaxY.toFixed(2)),
  };
}

function pdfPointToCanvas(px: number, py: number, box: PageBoxInfo): Point2D {
  const lx = px - box.x0;
  const ly = py - box.y0;
  switch (box.rotation) {
    case 90:
      return { x: ly, y: lx };
    case 180:
      return { x: box.width - lx, y: ly };
    case 270:
      return { x: box.height - ly, y: box.width - lx };
    default:
      return { x: lx, y: box.height - ly };
  }
}

function collectNamedDestinations(doc: PDFDocument): Map<string, PDFObject> {
  const map = new Map<string, PDFObject>();
  const ctx = doc.context;

  // 1. Modern PDF 1.2+ Name Tree: /Catalog -> /Names -> /Dests
  const namesObj = doc.catalog.lookup(PDFName.of("Names"));
  if (namesObj instanceof PDFDict) {
    const destsTree = namesObj.lookup(PDFName.of("Dests"));
    if (destsTree instanceof PDFDict) {
      walkNameTree(destsTree, ctx, map, new Set<PDFObject>(), 0);
    }
  }

  // 2. Legacy PDF 1.1 dictionary: /Catalog -> /Dests
  const legacyDests = doc.catalog.lookup(PDFName.of("Dests"));
  if (legacyDests instanceof PDFDict) {
    for (const key of legacyDests.keys()) {
      const val = legacyDests.lookup(key);
      if (val) {
        map.set(decodePdfName(key), val);
      }
    }
  }

  return map;
}

function walkNameTree(
  node: PDFDict,
  ctx: PDFDocument["context"],
  out: Map<string, PDFObject>,
  visited: Set<PDFObject>,
  depth: number,
): void {
  if (depth > 32 || visited.has(node)) return;
  visited.add(node);

  const namesArr = node.lookup(PDFName.of("Names"));
  if (namesArr instanceof PDFArray) {
    for (let i = 0; i + 1 < namesArr.size(); i += 2) {
      const k = decodePdfText(namesArr.lookup(i));
      const v = namesArr.lookup(i + 1);
      if (k && v) {
        out.set(k, v);
      }
    }
  }

  const kidsArr = node.lookup(PDFName.of("Kids"));
  if (kidsArr instanceof PDFArray) {
    for (let i = 0; i < kidsArr.size(); i++) {
      const kid = kidsArr.lookup(i);
      if (kid instanceof PDFDict) {
        walkNameTree(kid, ctx, out, visited, depth + 1);
      }
    }
  }
}

function resolveAnnotationAction(
  annot: PDFDict,
  ctx: PDFDocument["context"],
  pageRefToNum: Map<string, number>,
  pageBoxes: readonly PageBoxInfo[],
  namedDests: Map<string, PDFObject>,
): PdfLinkAction | null {
  // 1. Primary /A action dictionary
  const actionObj = annot.lookup(PDFName.of("A"));
  if (actionObj instanceof PDFDict) {
    const resolved = parseActionDict(actionObj, ctx, pageRefToNum, pageBoxes, namedDests, 0);
    if (resolved) return resolved;
  }

  // 2. Direct /Dest entry on /Link annotation
  const destObj = annot.lookup(PDFName.of("Dest"));
  if (destObj) {
    const resolved = resolveDestination(destObj, ctx, pageRefToNum, pageBoxes, namedDests);
    if (resolved) return resolved;
  }

  // 3. Additional Actions /AA on interactive /Widget pushbuttons (/U mouse-up, /D mouse-down)
  const aaObj = annot.lookup(PDFName.of("AA"));
  if (aaObj instanceof PDFDict) {
    for (const trigger of ["U", "D", "Fo"]) {
      const subAction = aaObj.lookup(PDFName.of(trigger));
      if (subAction instanceof PDFDict) {
        const resolved = parseActionDict(subAction, ctx, pageRefToNum, pageBoxes, namedDests, 0);
        if (resolved) return resolved;
      }
    }
  }

  return null;
}

function parseActionDict(
  actionDict: PDFDict,
  ctx: PDFDocument["context"],
  pageRefToNum: Map<string, number>,
  pageBoxes: readonly PageBoxInfo[],
  namedDests: Map<string, PDFObject>,
  depth: number,
  seen: Set<PDFDict> = new Set(),
): PdfLinkAction | null {
  // Each action is tried once: /Next arrays may refer back to themselves
  if (depth > 6 || seen.has(actionDict)) return null;
  seen.add(actionDict);
  const actionType = decodePdfName(actionDict.get(PDFName.of("S")));

  if (actionType === "GoTo") {
    const dest = actionDict.lookup(PDFName.of("D"));
    if (dest) {
      const resolved = resolveDestination(dest, ctx, pageRefToNum, pageBoxes, namedDests);
      if (resolved) return resolved;
    }
  } else if (actionType === "Named") {
    const namedKey = decodePdfName(actionDict.get(PDFName.of("N")));
    const mapped = NAMED_ACTION_MAP[namedKey];
    if (mapped) {
      return { kind: "named", action: mapped };
    }
  } else if (actionType === "URI") {
    const rawUri = decodePdfText(actionDict.lookup(PDFName.of("URI")));
    if (rawUri) {
      const safe = sanitizeLinkUri(rawUri);
      if (safe) {
        return { kind: "uri", uri: safe };
      }
    }
  } else if (actionType === "GoToR") {
    const fObj = actionDict.lookup(PDFName.of("F"));
    let file: string;
    if (fObj instanceof PDFDict) {
      file =
        decodePdfText(fObj.lookup(PDFName.of("UF"))) ||
        decodePdfText(fObj.lookup(PDFName.of("F"))) ||
        "";
    } else {
      file = decodePdfText(fObj) || "";
    }
    if (file) {
      let targetPage: number | undefined;
      const d = actionDict.lookup(PDFName.of("D"));
      if (d instanceof PDFArray && d.size() > 0) {
        const firstNum = asPdfNumber(d.lookup(0));
        if (firstNum !== null && firstNum >= 0) {
          targetPage = Math.floor(firstNum) + 1;
        }
      }
      return { kind: "remote-goto", file, pdfPageNumber: targetPage };
    }
  }

  // Check chained /Next action if primary action wasn't supported (e.g. SetOCGState -> GoTo)
  const nextObj = actionDict.lookup(PDFName.of("Next"));
  if (nextObj instanceof PDFDict) {
    return parseActionDict(nextObj, ctx, pageRefToNum, pageBoxes, namedDests, depth + 1, seen);
  }
  if (nextObj instanceof PDFArray) {
    for (let i = 0; i < nextObj.size(); i++) {
      const item = nextObj.lookup(i);
      if (item instanceof PDFDict) {
        const res = parseActionDict(item, ctx, pageRefToNum, pageBoxes, namedDests, depth + 1, seen);
        if (res) return res;
      }
    }
  }

  return null;
}

function resolveDestination(
  destObj: PDFObject,
  ctx: PDFDocument["context"],
  pageRefToNum: Map<string, number>,
  pageBoxes: readonly PageBoxInfo[],
  namedDests: Map<string, PDFObject>,
): PdfLinkAction | null {
  let targetArr: PDFArray | null = null;
  let namedKey: string | undefined;

  if (destObj instanceof PDFArray) {
    targetArr = destObj;
  } else if (destObj instanceof PDFString || destObj instanceof PDFHexString || destObj instanceof PDFName) {
    namedKey = destObj instanceof PDFName ? decodePdfName(destObj) : decodePdfText(destObj) ?? undefined;
    if (namedKey) {
      const entry = namedDests.get(namedKey);
      if (entry instanceof PDFArray) {
        targetArr = entry;
      } else if (entry instanceof PDFDict) {
        const d = entry.lookup(PDFName.of("D"));
        if (d instanceof PDFArray) targetArr = d;
      }
    }
  } else if (destObj instanceof PDFDict) {
    const d = destObj.lookup(PDFName.of("D"));
    if (d instanceof PDFArray) targetArr = d;
  }

  if (!targetArr || targetArr.size() === 0) return null;

  // Entry 0: indirect PDFRef to target Page dict OR 0-based page integer
  const rawPage = targetArr.get(0);
  let pdfPageNumber: number | null = null;

  if (rawPage instanceof PDFRef) {
    pdfPageNumber = pageRefToNum.get(rawPage.toString()) ?? null;
  } else {
    const looked = ctx.lookup(rawPage);
    const num = asPdfNumber(looked);
    if (num !== null && num >= 0 && num < pageBoxes.length) {
      pdfPageNumber = Math.floor(num) + 1;
    }
  }

  if (!pdfPageNumber || pdfPageNumber < 1) return null;

  const action: Extract<PdfLinkAction, { kind: "goto" }> = {
    kind: "goto",
    pdfPageNumber,
    ...(namedKey ? { namedDest: namedKey } : {}),
  };

  // Optional fit mode coordinates (/XYZ left top zoom, /FitH top, /FitBH top, /FitV left)
  if (targetArr.size() >= 2) {
    const fitMode = decodePdfName(targetArr.lookup(1));
    const box = pageBoxes[pdfPageNumber - 1];
    if (box) {
      if (fitMode === "XYZ") {
        const left = asPdfNumber(targetArr.lookup(2));
        const top = asPdfNumber(targetArr.lookup(3));
        const zoom = asPdfNumber(targetArr.lookup(4));
        if (left !== null || top !== null) {
          const pt = pdfPointToCanvas(left ?? box.x0, top ?? box.y0 + box.height, box);
          if (left !== null) action.destX = Number(pt.x.toFixed(1));
          if (top !== null) action.destY = Number(pt.y.toFixed(1));
        }
        if (zoom !== null && zoom > 0) {
          action.destZoom = zoom;
        }
      } else if (fitMode === "FitH" || fitMode === "FitBH") {
        const top = asPdfNumber(targetArr.lookup(2));
        if (top !== null) {
          const pt = pdfPointToCanvas(box.x0, top, box);
          action.destY = Number(pt.y.toFixed(1));
        }
      } else if (fitMode === "FitV" || fitMode === "FitBV") {
        const left = asPdfNumber(targetArr.lookup(2));
        if (left !== null) {
          const pt = pdfPointToCanvas(left, box.y0 + box.height, box);
          action.destX = Number(pt.x.toFixed(1));
        }
      }
    }
  }

  return action;
}

function extractOutlines(
  doc: PDFDocument,
  pageRefToNum: Map<string, number>,
  pageBoxes: readonly PageBoxInfo[],
  namedDests: Map<string, PDFObject>,
): PdfOutlineNode[] {
  const outlinesObj = doc.catalog.lookup(PDFName.of("Outlines"));
  if (!(outlinesObj instanceof PDFDict)) return [];
  const firstRef = outlinesObj.get(PDFName.of("First"));
  if (!firstRef) return [];

  return walkOutlineSiblings(
    firstRef,
    doc.context,
    pageRefToNum,
    pageBoxes,
    namedDests,
    new Set<string>(),
    0,
  );
}

function walkOutlineSiblings(
  firstRef: PDFObject,
  ctx: PDFDocument["context"],
  pageRefToNum: Map<string, number>,
  pageBoxes: readonly PageBoxInfo[],
  namedDests: Map<string, PDFObject>,
  visited: Set<string>,
  depth: number,
): PdfOutlineNode[] {
  if (depth > 12) return [];
  const nodes: PdfOutlineNode[] = [];
  let curr: PDFObject | undefined = firstRef;

  while (curr && nodes.length < 500) {
    const key = curr instanceof PDFRef ? curr.toString() : "";
    if (key) {
      if (visited.has(key)) break;
      visited.add(key);
    }

    const dict: PDFObject | undefined = ctx.lookup(curr);
    if (!(dict instanceof PDFDict)) break;

    const title = decodePdfText(dict.lookup(PDFName.of("Title")))?.trim() || "Untitled Section";
    const action = resolveAnnotationAction(dict, ctx, pageRefToNum, pageBoxes, namedDests) ?? undefined;
    const pdfPageNumber = action?.kind === "goto" ? action.pdfPageNumber : undefined;

    const childRef = dict.get(PDFName.of("First"));
    const children = childRef
      ? walkOutlineSiblings(childRef, ctx, pageRefToNum, pageBoxes, namedDests, visited, depth + 1)
      : [];

    nodes.push({
      id: generateId("out"),
      title,
      pdfPageNumber,
      action,
      children,
    });

    curr = dict.get(PDFName.of("Next"));
  }

  return nodes;
}

function countOutlineNodes(nodes: readonly PdfOutlineNode[]): number {
  let count = 0;
  for (const n of nodes) {
    count += 1 + countOutlineNodes(n.children);
  }
  return count;
}

function deriveDefaultLabel(action: PdfLinkAction): string {
  switch (action.kind) {
    case "goto":
      return `Jump to Page ${action.pdfPageNumber}`;
    case "named":
      return action.action.replace(/([A-Z])/g, " $1").trim();
    case "uri":
      try {
        return `Open ${new URL(action.uri).hostname || action.uri}`;
      } catch {
        return "Open Link";
      }
    case "remote-goto":
      return action.pdfPageNumber
        ? `Open ${action.file} (Page ${action.pdfPageNumber})`
        : `Open ${action.file}`;
    case "page":
      return "Go to page";
  }
}

function decodePdfName(obj: PDFObject | undefined): string {
  if (!obj) return "";
  if (obj instanceof PDFName) {
    return obj.decodeText();
  }
  return obj.toString().replace(/^\//, "");
}

function decodePdfText(obj: PDFObject | undefined): string | null {
  if (!obj) return null;
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    try {
      return obj.decodeText();
    } catch {
      return obj.asString();
    }
  }
  if (obj instanceof PDFName) {
    return obj.decodeText();
  }
  return null;
}

function asPdfNumber(obj: PDFObject | undefined): number | null {
  if (obj instanceof PDFNumber) {
    const n = obj.asNumber();
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
