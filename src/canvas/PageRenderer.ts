/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { drawRichText } from "./RichText";
import type { BoundingBox, Point2D, Stroke } from "../types/ink";
import type {
  DiagramConnectorElement,
  PageElement,
  PdfAnnotationElement,
  ShapeElement,
  StickyNoteElement,
  TapeElement,
  TextElement,
  WikilinkElement,
} from "../types/elements";
import type { PageData } from "../types/notebook";
import { getInkEffectDef, type BrushEngine } from "../ink/BrushEngine";
import { roundedRectRadius, shapeInkStrokes } from "../tools/ShapeGeometry";
import type { HoverState } from "../ink/StylusInputManager";
import type { RulerTool } from "../tools/RulerTool";
import type { SelectionState } from "../tools/LassoTool";
import { renderPageTemplate } from "../templates/TemplateRenderer";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";
import { SpatialIndex } from "./SpatialIndex";
import { drawPageHeader } from "./PageHeader";
import { bboxIntersects } from "../utils/math";

export interface RenderOverlayState {
  activeStroke?: Stroke | null;
  lassoPath?: readonly Point2D[];
  /** Selected PDF text, one box per line */
  textSelection?: readonly BoundingBox[];
  selection?: SelectionState | null;
  ruler?: RulerTool | null;
  searchHighlights?: readonly BoundingBox[];
  /** Synchronized audio playback state for Notability-style live ink dimming/highlighting */
  audioPlayback?: {
    audioId: string;
    currentTimeMs: number;
    isPlaying: boolean;
    /** Ink replay: strokes of this recording appear as they were written (playing or paused) */
    replay?: boolean;
  } | null;
  /** S Pen / Wacom hover ring */
  stylusHover?: HoverState | null;
  hoverWorldPos?: Point2D | null;
  activeToolBrushRadius?: number;
  /** Optional pre-rendered PDF background canvas for this page */
  pdfBackgroundImage?: HTMLCanvasElement | HTMLImageElement | null;
  /** Optional notebook front cover image (for Page 1 cover pages) */
  coverBackgroundImage?: HTMLImageElement | null;
  /** Optional live Study Tape drag preview */
  draftTape?: TapeElement | null;
  /** Optional map of resolved attachment/sticker images */
  imageCache?: Map<string, HTMLImageElement>;
  /** Highlight extracted interactive PDF link/tab hotspots */
  showPdfLinkOverlays?: boolean;
  /** Currently hovered PDF link hotspot ID (for hover feedback & tooltip) */
  hoveredPdfLinkId?: string | null;
  /** Strokes not yet revealed in an instructor's step-by-step derivation */
  hiddenStrokeIds?: ReadonlySet<string> | null;
  /** Element being edited in a DOM editor laid exactly over it (not drawn, so no double text) */
  skipElementId?: string | null;
  /** The page title is being typed in a DOM field (header not drawn) */
  hidePageHeader?: boolean;
}

/** A picture that failed to load counts as "complete" too, but drawing it would stop the whole page. */
function isDrawable(img: HTMLImageElement | undefined): img is HTMLImageElement {
  return img !== undefined && img.complete && img.naturalWidth > 0;
}

/**
 * High-craft layered Canvas2D Page Renderer with spatial culling for 10,000+ strokes.
 */
export class PageRenderer {
  private strokeIndex = new SpatialIndex<Stroke>(128);
  private indexedPageId: string | null = null;
  private indexedStrokeCount = -1;

  constructor(private readonly brushEngine: BrushEngine) {}

  invalidateIndex(): void {
    this.indexedPageId = null;
    this.indexedStrokeCount = -1;
  }

  private ensureIndex(page: PageData): void {
    if (this.indexedPageId !== page.id || this.indexedStrokeCount !== page.strokes.length) {
      this.strokeIndex.rebuild(page.strokes);
      this.indexedPageId = page.id;
      this.indexedStrokeCount = page.strokes.length;
    }
  }

  /**
   * Renders a full page in world coordinates (caller applies viewport pan/zoom transform).
   */
  renderPage(
    ctx: CanvasRenderingContext2D,
    page: PageData,
    visibleWorldBounds: BoundingBox,
    overlay?: RenderOverlayState,
  ): void {
    this.ensureIndex(page);

    ctx.save();

    // 1. Page drop shadow & clip
    if (page.sizePreset !== "infinite") {
      ctx.save();
      ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, page.width, page.height);
      ctx.restore();

      ctx.beginPath();
      ctx.rect(0, 0, page.width, page.height);
      ctx.clip();
    }

    // 2. Template background & optional Cover / PDF background layer
    renderPageTemplate(ctx, page.width, page.height, page.template);
    if (page.template.kind === "cover" && overlay?.coverBackgroundImage) {
      ctx.drawImage(overlay.coverBackgroundImage, 0, 0, page.width, page.height);
    }
    if (overlay?.pdfBackgroundImage) {
      ctx.drawImage(overlay.pdfBackgroundImage, 0, 0, page.width, page.height);
    }

    if (!overlay?.hidePageHeader) drawPageHeader(ctx, page);

    // 2b. Interactive PDF link/tab hotspot indicators (subtle overlay when toggled or hovered)
    if (page.pdfLinks && page.pdfLinks.length > 0) {
      this.renderPdfLinkHotspots(ctx, page, overlay?.showPdfLinkOverlays ?? false, overlay?.hoveredPdfLinkId ?? null);
    }

    // 3. Query only strokes intersecting the visible viewport
    const hidden = overlay?.hiddenStrokeIds;
    const visibleStrokes = hidden && hidden.size > 0
      ? this.strokeIndex.query(visibleWorldBounds).filter((s) => !hidden.has(s.id))
      : this.strokeIndex.query(visibleWorldBounds);

    // Maintain deterministic draw order while separating under-ink highlighters from ink
    const orderMap = new Map<string, number>();
    for (let i = 0; i < page.strokes.length; i++) {
      orderMap.set(page.strokes[i].id, i);
    }
    visibleStrokes.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));

    // 4. Under-ink layer (highlighters & PDF highlight annotations)
    for (const el of page.elements) {
      if (el.type === "pdf-annotation" && el.annotationKind === "highlight") {
        this.renderPdfAnnotation(ctx, el);
      }
    }
    for (const stroke of visibleStrokes) {
      if (stroke.layer === "under-ink") {
        this.renderStrokeWithAudioState(ctx, stroke, overlay?.audioPlayback);
      }
    }

    // 5. Page elements (sorted by zIndex)
    const sortedEls = page.elements
      .filter((e) => {
        const box: BoundingBox = {
          minX: e.x - 16,
          minY: e.y - 16,
          maxX: e.x + e.width + 16,
          maxY: e.y + e.height + 16,
        };
        return bboxIntersects(box, visibleWorldBounds);
      })
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const el of sortedEls) {
      if (el.type === "pdf-annotation" && el.annotationKind === "highlight") continue;
      if (overlay?.skipElementId && el.id === overlay.skipElementId) continue;
      this.renderElement(ctx, el, overlay?.imageCache);
    }

    // 6. Ink layer
    for (const stroke of visibleStrokes) {
      if (stroke.layer !== "under-ink") {
        this.renderStrokeWithAudioState(ctx, stroke, overlay?.audioPlayback);
      }
    }

    // 7. Live active stroke & draft tape preview
    if (overlay?.activeStroke) {
      this.brushEngine.renderStroke(ctx, overlay.activeStroke);
    }
    if (overlay?.draftTape) {
      this.renderElement(ctx, overlay.draftTape, overlay?.imageCache);
    }

    // 8. Search match highlights
    if (overlay?.searchHighlights && overlay.searchHighlights.length > 0) {
      ctx.save();
      ctx.fillStyle = "rgba(250, 204, 21, 0.32)";
      ctx.strokeStyle = "#eab308";
      ctx.lineWidth = 1.5;
      for (const box of overlay.searchHighlights) {
        ctx.fillRect(box.minX - 4, box.minY - 4, box.maxX - box.minX + 8, box.maxY - box.minY + 8);
        ctx.strokeRect(box.minX - 4, box.minY - 4, box.maxX - box.minX + 8, box.maxY - box.minY + 8);
      }
      ctx.restore();
    }

    // 9. Selection marquee & transform handles
    if (overlay?.selection?.bbox) {
      this.renderSelectionBox(ctx, overlay.selection.bbox);
    }
    if (overlay?.textSelection && overlay.textSelection.length > 0) {
      ctx.save();
      ctx.fillStyle = "rgba(37, 99, 235, 0.28)";
      for (const b of overlay.textSelection) ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
      ctx.restore();
    }
    if (overlay?.lassoPath && overlay.lassoPath.length >= 2) {
      this.renderLassoPath(ctx, overlay.lassoPath);
    }

    // 10. Straight-edge ruler overlay
    if (overlay?.ruler) {
      overlay.ruler.render(ctx);
    }

    // 11. S Pen / Wacom live hover cursor ring
    if (overlay?.stylusHover?.active && overlay.hoverWorldPos) {
      this.renderStylusHoverCursor(
        ctx,
        overlay.hoverWorldPos,
        overlay.stylusHover,
        overlay.activeToolBrushRadius ?? 4,
      );
    }

    ctx.restore();
  }

  private renderStrokeWithAudioState(
    ctx: CanvasRenderingContext2D,
    stroke: Stroke,
    playback?: RenderOverlayState["audioPlayback"],
  ): void {
    if (playback?.replay && stroke.audioId === playback.audioId) {
      const start = stroke.audioStartMs ?? 0;
      const end = stroke.audioEndMs ?? start;
      if (playback.currentTimeMs < start) return; // not written yet
      if (playback.currentTimeMs >= end) {
        this.brushEngine.renderStroke(ctx, stroke);
        return;
      }
      // Being written right now: only the points laid down so far
      const pts = stroke.points.filter((p) => (p.audioTimeMs ?? start) <= playback.currentTimeMs);
      if (pts.length > 0) this.brushEngine.renderStroke(ctx, { ...stroke, points: pts });
      return;
    }
    if (!playback || !playback.isPlaying || stroke.audioId !== playback.audioId) {
      this.brushEngine.renderStroke(ctx, stroke);
      return;
    }

    const start = stroke.audioStartMs ?? 0;
    const end = stroke.audioEndMs ?? start + 400;
    if (playback.currentTimeMs < start) {
      // Written later in lecture -> gently dimmed (Notability-style)
      this.brushEngine.renderStroke(ctx, stroke, { opacityMultiplier: 0.22 });
    } else if (playback.currentTimeMs >= start && playback.currentTimeMs <= end + 600) {
      // Currently being written at this moment in lecture -> vibrant highlight halo!
      this.brushEngine.renderStroke(ctx, stroke, { highlightColor: "#38bdf8" });
    } else {
      this.brushEngine.renderStroke(ctx, stroke);
    }
  }

  /** Draws one element; the PDF exporter uses it too, so both look the same. */
  renderElement(
    ctx: CanvasRenderingContext2D,
    el: PageElement,
    imageCache?: Map<string, HTMLImageElement>,
  ): void {
    ctx.save();
    if (el.rotation) {
      const cx = el.x + el.width * 0.5;
      const cy = el.y + el.height * 0.5;
      ctx.translate(cx, cy);
      ctx.rotate(el.rotation);
      ctx.translate(-cx, -cy);
    }

    switch (el.type) {
      case "shape":
        this.renderShape(ctx, el);
        if (getInkEffectDef(el.effect)) {
          for (const ink of shapeInkStrokes(el)) this.brushEngine.renderEffectSparkles(ctx, ink, el.opacity);
        }
        break;
      case "text":
        this.renderText(ctx, el);
        break;
      case "sticky-note":
        this.renderStickyNote(ctx, el);
        break;
      case "tape":
        this.renderTape(ctx, el);
        break;
      case "wikilink":
        this.renderWikilink(ctx, el);
        break;
      case "connector":
        this.renderConnector(ctx, el);
        break;
      case "pdf-annotation":
        this.renderPdfAnnotation(ctx, el);
        break;
      case "image": {
        const img = imageCache?.get(el.src);
        ctx.globalAlpha = el.opacity ?? 1;
        if (isDrawable(img)) {
          ctx.drawImage(img, el.x, el.y, el.width, el.height);
        } else {
          ctx.fillStyle = "rgba(148, 163, 184, 0.2)";
          ctx.strokeStyle = "#64748b";
          ctx.setLineDash([4, 4]);
          ctx.fillRect(el.x, el.y, el.width, el.height);
          ctx.strokeRect(el.x, el.y, el.width, el.height);
          ctx.fillStyle = "#475569";
          ctx.font = "11px sans-serif";
          ctx.fillText(el.alt || el.src.split("/").pop() || "Image", el.x + 8, el.y + 18);
        }
        break;
      }
      case "sticker": {
        const img = imageCache?.get(`sticker:${el.id}`);
        if (isDrawable(img)) {
          ctx.drawImage(img, el.x, el.y, el.width, el.height);
        } else {
          ctx.strokeStyle = "#6366f1";
          ctx.strokeRect(el.x, el.y, el.width, el.height);
        }
        break;
      }
    }

    ctx.restore();
  }

  private renderShape(ctx: CanvasRenderingContext2D, el: ShapeElement): void {
    ctx.globalAlpha = el.opacity;
    const ink = getInkEffectDef(el.effect) ? shapeInkStrokes(el)[0] : undefined;
    ctx.strokeStyle = ink ? this.brushEngine.resolvePaintStyle(ctx, ink) : el.strokeColor;
    ctx.lineWidth = el.strokeWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (el.dashArray) ctx.setLineDash(el.dashArray);

    const hasFill = el.fillColor && el.fillColor !== "transparent";
    if (hasFill) ctx.fillStyle = el.fillColor;

    ctx.beginPath();
    switch (el.shapeKind) {
      case "line":
      case "arrow":
      case "double-arrow": {
        const v0 = el.vertices?.[0] ?? { x: 0, y: el.height * 0.5 };
        const v1 = el.vertices?.[1] ?? { x: el.width, y: el.height * 0.5 };
        const x0 = el.x + v0.x;
        const y0 = el.y + v0.y;
        const x1 = el.x + v1.x;
        const y1 = el.y + v1.y;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        if (el.shapeKind === "arrow" || el.shapeKind === "double-arrow") {
          this.drawArrowhead(ctx, x0, y0, x1, y1, Math.max(8, el.strokeWidth * 3.5));
        }
        if (el.shapeKind === "double-arrow") {
          this.drawArrowhead(ctx, x1, y1, x0, y0, Math.max(8, el.strokeWidth * 3.5));
        }
        return;
      }
      case "rectangle":
        ctx.rect(el.x, el.y, el.width, el.height);
        break;
      case "rounded-rect": {
        ctx.roundRect(el.x, el.y, el.width, el.height, roundedRectRadius(el));
        break;
      }
      case "circle":
      case "ellipse":
        ctx.ellipse(
          el.x + el.width * 0.5,
          el.y + el.height * 0.5,
          el.width * 0.5,
          el.height * 0.5,
          0,
          0,
          Math.PI * 2,
        );
        break;
      case "triangle":
      case "polygon": {
        const verts =
          el.vertices && el.vertices.length >= 3
            ? el.vertices
            : [
                { x: el.width * 0.5, y: 0 },
                { x: el.width, y: el.height },
                { x: 0, y: el.height },
              ];
        ctx.moveTo(el.x + verts[0].x, el.y + verts[0].y);
        for (let i = 1; i < verts.length; i++) {
          ctx.lineTo(el.x + verts[i].x, el.y + verts[i].y);
        }
        ctx.closePath();
        break;
      }
      case "axes": {
        const cx = el.x + el.width * 0.5;
        const cy = el.y + el.height * 0.5;
        ctx.moveTo(el.x, cy);
        ctx.lineTo(el.x + el.width, cy);
        ctx.moveTo(cx, el.y + el.height);
        ctx.lineTo(cx, el.y);
        ctx.stroke();
        this.drawArrowhead(ctx, el.x, cy, el.x + el.width, cy, 8);
        this.drawArrowhead(ctx, cx, el.y + el.height, cx, el.y, 8);
        return;
      }
    }

    if (hasFill) ctx.fill();
    ctx.stroke();

    this.renderShapeLabel(ctx, el);
  }

  /** The text inside a shape; the PDF exporter draws it by itself when the PDF fonts cannot write it. */
  renderShapeLabel(ctx: CanvasRenderingContext2D, el: ShapeElement): void {
    if (!el.label) return;
    ctx.fillStyle = el.strokeColor;
    ctx.font = "500 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(el.label, el.x + el.width * 0.5, el.y + el.height * 0.5);
  }

  private renderText(ctx: CanvasRenderingContext2D, el: TextElement): void {
    if (el.backgroundColor && el.backgroundColor !== "transparent") {
      ctx.fillStyle = el.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(el.x, el.y, el.width, el.height, 6);
      ctx.fill();
    } else if (el.latex) {
      ctx.fillStyle = "rgba(99, 102, 241, 0.06)";
      ctx.strokeStyle = "rgba(99, 102, 241, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(el.x, el.y, el.width, el.height, 6);
      ctx.fill();
      ctx.stroke();
    }

    if (!el.latex) {
      drawRichText(ctx, el);
      return;
    }

    const weight = el.bold ? "700 " : "";
    const style = el.italic || el.latex ? "italic " : "";
    const fontFace = el.latex ? "Georgia, 'Times New Roman', serif" : el.fontFamily || "sans-serif";
    ctx.font = `${style}${weight}${el.fontSize}px ${fontFace}`;
    ctx.fillStyle = el.color;
    ctx.textAlign = el.align;
    ctx.textBaseline = "top";

    const display = el.latex ? formatLatexForCanvas(el.latex) : el.content;
    const lines = display.split("\n");
    const lineHeight = el.fontSize * 1.38;
    const textX =
      el.align === "center"
        ? el.x + el.width * 0.5
        : el.align === "right"
          ? el.x + el.width - 8
          : el.x + 8;

    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], textX, el.y + 6 + i * lineHeight, Math.max(24, el.width - 16));
    }
  }

  private renderStickyNote(ctx: CanvasRenderingContext2D, el: StickyNoteElement): void {
    ctx.shadowColor = "rgba(15, 23, 42, 0.14)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = el.color || "#fef08a";
    const h = el.collapsed ? 28 : el.height;
    ctx.fillRect(el.x, el.y, el.width, h);
    ctx.shadowColor = "transparent";

    // Top fold header bar
    ctx.fillStyle = "rgba(0,0,0,0.06)";
    ctx.fillRect(el.x, el.y, el.width, 22);

    ctx.fillStyle = "#1e293b";
    ctx.font = "600 10px sans-serif";
    ctx.fillText(el.title || "Sticky Note", el.x + 8, el.y + 14);

    if (!el.collapsed) {
      ctx.font = "11.5px sans-serif";
      const lines = el.content.split("\n");
      for (let i = 0; i < lines.length && 32 + i * 15 < h - 6; i++) {
        ctx.fillText(lines[i], el.x + 8, el.y + 34 + i * 15, Math.max(20, el.width - 16));
      }
    }
  }

  private renderTape(ctx: CanvasRenderingContext2D, el: TapeElement): void {
    if (el.revealed) {
      // Semi-transparent outline when user taps to reveal hidden study answer!
      ctx.strokeStyle = el.color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(el.x, el.y, el.width, el.height);
      return;
    }

    // Torn serrated zig-zag Washi / Revision Tape silhouette (like Noteshelf 3!)
    const zigW = 4.5;
    const zigCount = Math.max(3, Math.round(el.height / 6));
    const stepH = el.height / zigCount;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(el.x, el.y);
    ctx.lineTo(el.x + el.width, el.y);
    for (let i = 0; i < zigCount; i++) {
      ctx.lineTo(el.x + el.width - zigW, el.y + (i + 0.5) * stepH);
      ctx.lineTo(el.x + el.width, el.y + (i + 1) * stepH);
    }
    ctx.lineTo(el.x, el.y + el.height);
    for (let i = zigCount - 1; i >= 0; i--) {
      ctx.lineTo(el.x + zigW, el.y + (i + 0.5) * stepH);
      ctx.lineTo(el.x, el.y + i * stepH);
    }
    ctx.closePath();

    ctx.fillStyle = el.color || "#81e6d9";
    ctx.globalAlpha = 0.96;
    ctx.fill();
    ctx.clip();

    if (el.pattern === "striped") {
      ctx.strokeStyle = "rgba(255,255,255,0.38)";
      ctx.lineWidth = 3;
      for (let sx = el.x - el.height; sx < el.x + el.width + el.height; sx += 12) {
        ctx.beginPath();
        ctx.moveTo(sx, el.y + el.height);
        ctx.lineTo(sx + el.height, el.y);
        ctx.stroke();
      }
    } else if (el.pattern === "dots") {
      ctx.fillStyle = "rgba(255,255,255,0.52)";
      for (let y = el.y + 6; y < el.y + el.height; y += 10) {
        for (let x = el.x + 8; x < el.x + el.width; x += 12) {
          ctx.beginPath();
          ctx.arc(x + ((Math.round(y) % 20 === 0) ? 5 : 0), y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (el.pattern === "triangles") {
      ctx.fillStyle = "rgba(255,255,255,0.38)";
      for (let x = el.x + 6; x < el.x + el.width; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, el.y + el.height - 4);
        ctx.lineTo(x + 6, el.y + 4);
        ctx.lineTo(x + 12, el.y + el.height - 4);
        ctx.closePath();
        ctx.fill();
      }
    } else if (el.pattern === "stars") {
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      // A drawn star rather than the ✦ character, which many fonts (and every PDF font) lack
      const cy = el.y + el.height * 0.5;
      const [tip, waist] = [4.6, 1.3];
      for (let x = el.x + 10; x < el.x + el.width - 6; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, cy - tip);
        ctx.lineTo(x + waist, cy - waist);
        ctx.lineTo(x + tip, cy);
        ctx.lineTo(x + waist, cy + waist);
        ctx.lineTo(x, cy + tip);
        ctx.lineTo(x - waist, cy + waist);
        ctx.lineTo(x - tip, cy);
        ctx.lineTo(x - waist, cy - waist);
        ctx.closePath();
        ctx.fill();
      }
    }

    if (el.label) {
      ctx.fillStyle = "#1e293b";
      ctx.font = "600 9.5px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(el.label, el.x + el.width * 0.5, el.y + el.height * 0.5);
    }
    ctx.restore();
  }

  private renderWikilink(ctx: CanvasRenderingContext2D, el: WikilinkElement): void {
    const label = `[[${el.alias || el.target}]]`;
    ctx.fillStyle = "rgba(124, 58, 237, 0.12)";
    ctx.strokeStyle = el.color || "#7c3aed";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, el.width, el.height, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = el.color || "#6d28d9";
    ctx.font = "600 12px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, el.x + 10, el.y + el.height * 0.5, Math.max(24, el.width - 20));
  }

  private renderConnector(ctx: CanvasRenderingContext2D, el: DiagramConnectorElement): void {
    ctx.strokeStyle = el.strokeColor;
    ctx.lineWidth = el.strokeWidth;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(el.startPoint.x, el.startPoint.y);
    if (el.lineStyle === "curved" && el.controlPoint) {
      ctx.quadraticCurveTo(el.controlPoint.x, el.controlPoint.y, el.endPoint.x, el.endPoint.y);
    } else if (el.lineStyle === "orthogonal") {
      const midX = (el.startPoint.x + el.endPoint.x) * 0.5;
      ctx.lineTo(midX, el.startPoint.y);
      ctx.lineTo(midX, el.endPoint.y);
      ctx.lineTo(el.endPoint.x, el.endPoint.y);
    } else {
      ctx.lineTo(el.endPoint.x, el.endPoint.y);
    }
    ctx.stroke();

    if (el.arrowEnd) {
      this.drawArrowhead(
        ctx,
        el.controlPoint?.x ?? el.startPoint.x,
        el.controlPoint?.y ?? el.startPoint.y,
        el.endPoint.x,
        el.endPoint.y,
        9,
      );
    }
    if (el.arrowStart) {
      this.drawArrowhead(
        ctx,
        el.controlPoint?.x ?? el.endPoint.x,
        el.controlPoint?.y ?? el.endPoint.y,
        el.startPoint.x,
        el.startPoint.y,
        9,
      );
    }
  }

  private renderPdfAnnotation(ctx: CanvasRenderingContext2D, el: PdfAnnotationElement): void {
    ctx.save();
    ctx.globalAlpha = el.opacity;
    for (const r of el.rects) {
      const w = r.maxX - r.minX;
      const h = r.maxY - r.minY;
      if (el.annotationKind === "highlight") {
        // Multiply like a real marker, so the text underneath stays black
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = el.color;
        ctx.fillRect(r.minX, r.minY, w, h);
      } else if (el.annotationKind === "underline") {
        ctx.strokeStyle = el.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(r.minX, r.maxY);
        ctx.lineTo(r.maxX, r.maxY);
        ctx.stroke();
      } else if (el.annotationKind === "strikeout") {
        ctx.strokeStyle = el.color;
        ctx.lineWidth = 1.6;
        const midY = (r.minY + r.maxY) * 0.5;
        ctx.beginPath();
        ctx.moveTo(r.minX, midY);
        ctx.lineTo(r.maxX, midY);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawArrowhead(
    ctx: CanvasRenderingContext2D,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    size: number,
  ): void {
    const angle = Math.atan2(toY - fromY, toX - fromX);
    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  }

  private renderSelectionBox(ctx: CanvasRenderingContext2D, box: BoundingBox): void {
    const pad = 6;
    const x = box.minX - pad;
    const y = box.minY - pad;
    const w = box.maxX - box.minX + pad * 2;
    const h = box.maxY - box.minY + pad * 2;

    ctx.save();
    ctx.strokeStyle = "#3b82f6";
    ctx.fillStyle = "rgba(59, 130, 246, 0.06)";
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    // 8 resize handles + top rotation knob
    const handles: Point2D[] = [
      { x, y },
      { x: x + w * 0.5, y },
      { x: x + w, y },
      { x: x + w, y: y + h * 0.5 },
      { x: x + w, y: y + h },
      { x: x + w * 0.5, y: y + h },
      { x, y: y + h },
      { x, y: y + h * 0.5 },
    ];
    // Keep handles a constant, finger/pen-friendly size on screen at any zoom
    const t = ctx.getTransform();
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const zoom = Math.max(0.05, Math.hypot(t.a, t.b) / dpr);
    const hs = 5.5 / zoom;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 1.4 / zoom;
    for (const pt of handles) {
      ctx.beginPath();
      ctx.roundRect(pt.x - hs, pt.y - hs, hs * 2, hs * 2, hs * 0.4);
      ctx.fill();
      ctx.stroke();
    }

    // Rotation stem & circle
    const rotX = x + w * 0.5;
    const rotY = y - 22;
    ctx.beginPath();
    ctx.moveTo(rotX, y);
    ctx.lineTo(rotX, rotY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rotX, rotY, hs * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private renderLassoPath(ctx: CanvasRenderingContext2D, path: readonly Point2D[]): void {
    ctx.save();
    ctx.strokeStyle = "#2563eb";
    ctx.fillStyle = "rgba(37, 99, 235, 0.08)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) {
      ctx.lineTo(path[i].x, path[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private renderStylusHoverCursor(
    ctx: CanvasRenderingContext2D,
    pos: Point2D,
    hover: HoverState,
    brushRadius: number,
  ): void {
    ctx.save();
    const isEraser = hover.isEraserEnd || hover.primaryButtonHeld;
    const r = Math.max(3, isEraser ? Math.max(10, brushRadius) : brushRadius);
    ctx.strokeStyle = isEraser ? "#ef4444" : "#3b82f6";
    ctx.lineWidth = isEraser ? 1.5 : 1.2;
    if (isEraser) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.12)";
      ctx.setLineDash([4, 3]);
    }
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    if (isEraser) ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Tilt vector indicator for Wacom / S Pen calligraphy awareness
    if (Math.hypot(hover.tiltX, hover.tiltY) > 6) {
      ctx.strokeStyle = "rgba(59, 130, 246, 0.55)";
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(pos.x + hover.tiltX * 0.25, pos.y + hover.tiltY * 0.25);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderPdfLinkHotspots(
    ctx: CanvasRenderingContext2D,
    page: PageData,
    showAll: boolean,
    hoveredId: string | null,
  ): void {
    const links = page.pdfLinks;
    if (!links || links.length === 0) return;

    ctx.save();
    for (const link of links) {
      const isHovered = hoveredId === link.id;
      if (!showAll && !isHovered) continue;

      const x = link.bbox.minX;
      const y = link.bbox.minY;
      const w = Math.max(2, link.bbox.maxX - link.bbox.minX);
      const h = Math.max(2, link.bbox.maxY - link.bbox.minY);
      const isExternal = link.action.kind === "uri";

      ctx.fillStyle = isHovered
        ? isExternal
          ? "rgba(124, 58, 237, 0.24)"
          : "rgba(14, 165, 233, 0.24)"
        : isExternal
          ? "rgba(124, 58, 237, 0.1)"
          : "rgba(14, 165, 233, 0.12)";
      ctx.strokeStyle = isExternal ? "#7c3aed" : "#0284c7";
      ctx.lineWidth = isHovered ? 1.8 : 1.0;
      ctx.setLineDash(isHovered ? [] : [4, 3]);

      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();

      if (isHovered && link.label) {
        ctx.setLineDash([]);
        ctx.font = "600 10px sans-serif";
        const badgeText =
          link.action.kind === "goto"
            ? `↪ p.${link.action.pdfPageNumber}`
            : link.action.kind === "named"
              ? `↪ ${link.label}`
              : `↗ ${link.label.slice(0, 28)}`;
        const tw = Math.min(180, ctx.measureText(badgeText).width + 12);
        const bx = Math.max(4, Math.min(page.width - tw - 4, x));
        const by = y >= 22 ? y - 20 : Math.min(page.height - 20, y + h + 4);
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 17, 4);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(badgeText, bx + 6, by + 8.5, tw - 10);
      }
    }
    ctx.restore();
  }
}
