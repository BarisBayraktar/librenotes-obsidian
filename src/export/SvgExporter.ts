/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { NotebookCover, PageData } from "../types/notebook";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { PageElement } from "../types/elements";
import type { Stroke } from "../types/ink";
import { StrokeEngine } from "../ink/StrokeEngine";
import { BrushEngine, getInkEffectDef } from "../ink/BrushEngine";
import { renderPageTemplate, resolvePaperPalette } from "../templates/TemplateRenderer";
import { PageRenderer } from "../canvas/PageRenderer";
import { generateCoverSvg } from "../ui/CoverArt";
import { escapeXml, joinVaultPath } from "../utils/sanitize";
import { bytesToDataUrl, imageMime } from "../utils/image";
import { PdfImporter } from "../pdf/PdfImporter";
import { num, withSafeNumbers } from "./SafeElement";
import { alphaOf, fontSizeOf, VectorCanvas, type PathStep, type TextRun, type VectorGradient } from "./VectorCanvas";
import { PAGE_HEADER } from "../canvas/PageHeader";

export interface SvgExportOptions {
  includeTemplate?: boolean;
  cover?: NotebookCover;
  /** Pictures on the page as data URLs, by their `src`; `loadPageImages` collects them */
  images?: ReadonlyMap<string, string>;
  /** The page of the PDF underneath, as a data URL */
  pdfBackground?: string;
}

/** The attached pictures of a page as data URLs, for `SvgExportOptions.images`. */
export async function loadPageImages(
  fs: FileSystemAdapter,
  notebookDir: string,
  page: PageData,
): Promise<Map<string, string>> {
  const images = new Map<string, string>();
  for (const el of page.elements) {
    if (el.type !== "image" || !el.src || images.has(el.src)) continue;
    try {
      const bytes = await fs.readBinary(joinVaultPath(notebookDir, el.src));
      images.set(el.src, bytesToDataUrl(bytes, imageMime(bytes, el.src)));
    } catch {
      // Missing picture: left out, as on the page
    }
  }
  return images;
}

/**
 * Everything a page shows that lives in other files: its pictures and the PDF page underneath
 * (left out where there is no canvas to draw it on).
 */
export async function loadSvgAssets(
  fs: FileSystemAdapter,
  notebookDir: string,
  page: PageData,
): Promise<Pick<SvgExportOptions, "images" | "pdfBackground">> {
  const images = await loadPageImages(fs, notebookDir, page);
  if (!page.pdfBackground) return { images };
  const pdf = new PdfImporter();
  try {
    const path = joinVaultPath(notebookDir, page.pdfBackground.pdfPath);
    const bytes = await fs.readBinary(path);
    const pdfBackground = await pdf.renderPdfPageToDataUrl(bytes, page.pdfBackground.pdfPageNumber, path);
    return { images, pdfBackground: pdfBackground ?? undefined };
  } catch {
    return { images };
  } finally {
    pdf.clearCache();
  }
}

/**
 * Crisp standalone SVG Vector Exporter for any LibreNotes page.
 * Generates variable-width vector ribbons for calligraphy/fountain/brush ink,
 * template lines, shapes, text boxes, sticky notes, and Obsidian wikilink chips.
 */
export class SvgExporter {
  private readonly brush: BrushEngine;
  private readonly renderer: PageRenderer;

  constructor(private readonly strokeEngine = new StrokeEngine()) {
    this.brush = new BrushEngine(strokeEngine);
    this.renderer = new PageRenderer(this.brush);
  }

  exportPageToSvg(
    page: PageData,
    options?: SvgExportOptions,
  ): string {
    const w = Math.round(page.width * 100) / 100;
    const h = Math.round(page.height * 100) / 100;
    // A turned page: the sheet swaps its sides and everything on it turns clockwise with it
    const turn = [90, 180, 270].includes(page.rotation) ? page.rotation : 0;
    const [sheetW, sheetH] = turn % 180 === 90 ? [h, w] : [w, h];
    const shift = turn === 90 ? `${h} 0` : turn === 180 ? `${w} ${h}` : `0 ${w}`;
    const palette = resolvePaperPalette(page.template);

    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheetW} ${sheetH}" width="${sheetW}" height="${sheetH}">`,
      ...(turn ? [`  <g transform="translate(${shift}) rotate(${turn})">`] : []),
      `  <rect x="0" y="0" width="${w}" height="${h}" fill="${escapeXml(palette.background)}" />`,
    ];

    if (page.template.kind === "cover" && options?.cover) {
      const coverHref =
        options.cover.style === "custom" && options.cover.customImageDataUrl
          ? options.cover.customImageDataUrl
          : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generateCoverSvg(options.cover))}`;
      parts.push(
        `  <image x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" href="${escapeXml(coverHref)}" />`,
      );
    } else if (options?.includeTemplate !== false) {
      const paint = new SvgPaint("template");
      renderPageTemplate(paint as unknown as CanvasRenderingContext2D, page.width, page.height, page.template);
      parts.push(`  <g id="layer-template">`, ...paint.finish(), `  </g>`);
    }
    if (options?.pdfBackground) {
      parts.push(
        `  <image x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" href="${escapeXml(options.pdfBackground)}" />`,
      );
    }

    // OneNote-style page title
    if (typeof page.title === "string") {
      const dark = page.template.paperTint === "dark" || page.template.paperTint === "blueprint";
      const titleBase = PAGE_HEADER.top + PAGE_HEADER.titleSize * 1.05;
      const title = page.title.trim();
      if (title) {
        parts.push(
          `  <g id="page-title">`,
          `    <text x="${PAGE_HEADER.x}" y="${titleBase.toFixed(1)}" font-size="${PAGE_HEADER.titleSize}" font-weight="600" font-family="sans-serif" fill="${dark ? "#f1f5f9" : "#111827"}">${escapeXml(title)}</text>`,
          `  </g>`,
        );
      }
    }

    // Marks on PDF text and highlighters go under the ink
    const elements = page.elements.map(withSafeNumbers).sort((a, b) => a.zIndex - b.zIndex);
    const isTextMark = (el: PageElement) => el.type === "pdf-annotation" && el.annotationKind === "highlight";
    parts.push(`  <g id="layer-text-marks">`);
    for (const el of elements) if (isTextMark(el)) parts.push(...this.elementToSvg(el, 0, options));
    parts.push(`  </g>`);

    // Under-ink highlighters
    parts.push(`  <g id="layer-under-ink" style="mix-blend-mode:multiply">`);
    for (const s of page.strokes) {
      if (s.layer === "under-ink") parts.push(this.strokeToSvg(s));
    }
    parts.push(`  </g>`);

    // Elements in their stacking order, drawn by the same code as on the page
    parts.push(`  <g id="layer-elements">`);
    const gradientIds = new Set<string>();
    elements.forEach((el, i) => {
      if (isTextMark(el)) return;
      // The element's own id only if it can stand inside url(#…) and is not taken yet
      const ownId = /^[\w-]+$/.test(el.id) && !gradientIds.has(el.id) ? el.id : `n${gradientIds.size + 1}`;
      if (el.type === "tape" || (el.type === "shape" && getInkEffectDef(el.effect))) gradientIds.add(ownId);
      // Embedded pages share one document: ids for clipping come from the element, not its position
      parts.push(...this.elementToSvg(el, el.type === "shape" || el.type === "tape" ? ownId : i, options));
    });
    parts.push(`  </g>`);

    // Ink strokes
    parts.push(`  <g id="layer-ink">`);
    for (const s of page.strokes) {
      if (s.layer !== "under-ink") parts.push(this.strokeToSvg(s));
    }
    parts.push(`  </g>`);

    if (turn) parts.push(`  </g>`);
    parts.push(`</svg>`);
    // One control character (pasted text has them) would make the whole file unreadable
    return parts.join("\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, " ");
  }

  private elementToSvg(el: PageElement, id: string | number, options?: SvgExportOptions): string[] {
    const images = new Map<string, HTMLImageElement>();
    if (el.type === "image" || el.type === "sticker") {
      const href =
        el.type === "image" ? options?.images?.get(el.src) : el.svgData?.startsWith("data:") ? el.svgData : el.svgData && svgUrl(el.svgData);
      if (!href) return []; // Not a grey box in place of a picture that is not there
      const picture = { complete: true, naturalWidth: 1, href } as unknown as HTMLImageElement;
      images.set(el.type === "image" ? el.src : `sticker:${el.id}`, picture);
    }
    const paint = new SvgPaint(`ln-shape-${id}`);
    this.renderer.renderElement(paint as unknown as CanvasRenderingContext2D, el, images);
    return paint.finish();
  }

  private strokeToSvg(stroke: Stroke): string {
    const pencil = stroke.style.brush === "pencil"; // draws special effect inks in their plain color
    const effect = pencil ? undefined : getInkEffectDef(stroke.style.effect);
    if (effect || stroke.style.brush.startsWith("highlighter")) {
      // By the same code as on the page (gradients and sparkles; straight highlighters, dots)
      const paint = new SvgPaint(`ln-${effect ? `eff-${effect.id}` : "hl"}-${stroke.id.replace(/[^\w-]/g, "")}`);
      this.brush.renderStroke(paint as unknown as CanvasRenderingContext2D, stroke);
      return paint.finish().join("\n");
    }

    // A damaged point is left out, as on screen
    const polygon = this.strokeEngine.buildStrokeOutline(stroke).polygon.filter((pt) => Number.isFinite(pt.x + pt.y));
    if (polygon.length < 3) return "";
    const d =
      polygon
        .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
        .join(" ") + " Z";
    // Pencil grain lets the paper through: one flat shape needs to be lighter to look the same
    const shade = pencil ? 0.65 : 1;
    return `    <path d="${d}" fill="${escapeXml(stroke.style.color)}" fill-opacity="${n(num(stroke.style.opacity, 1) * shade)}" />`;
  }
}

function svgUrl(markup: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

function n(value: number): string {
  return String(Math.round(num(value) * 100) / 100);
}

/** Writes canvas drawing as SVG markup. */
class SvgPaint extends VectorCanvas {
  private readonly out: string[] = [];
  private readonly gradients = new Map<VectorGradient, string>();
  /** Groups opened since each `save`, to be closed by its `restore` */
  private readonly open: number[] = [0];

  /** `id` names the gradient (and clip paths), which must be unique in the file. */
  constructor(private readonly id: string) {
    super();
  }

  finish(): string[] {
    this.flush();
    while (this.open.length) this.closeGroups();
    return this.out;
  }

  private group(attributes: string): void {
    this.out.push(`    <g ${attributes}>`);
    this.open[this.open.length - 1]++;
  }

  private closeGroups(): void {
    for (let i = this.open.pop() ?? 0; i > 0; i--) this.out.push(`    </g>`);
  }

  protected writeSave(): void {
    this.open.push(0);
  }

  protected writeRestore(): void {
    this.closeGroups();
  }

  protected writeTransform(kind: "translate" | "rotate", a: number, b: number): void {
    this.group(`transform="${kind === "translate" ? `translate(${n(a)} ${n(b)})` : `rotate(${((num(a) * 180) / Math.PI).toFixed(3)})`}"`);
  }

  private paintOf(style: string | VectorGradient): string {
    if (typeof style === "string") return escapeXml(style);
    let id = this.gradients.get(style);
    if (!id) {
      id = this.gradients.size ? `${this.id}-${this.gradients.size + 1}` : this.id;
      this.gradients.set(style, id);
      const stops = style.stops.map((s) => `<stop offset="${n(s.offset * 100)}%" stop-color="${escapeXml(s.color)}" />`);
      // In page units: a gradient relative to the shape's own box disappears on straight lines
      this.out.push(
        `    <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(style.x0)}" y1="${n(style.y0)}" x2="${n(style.x1)}" y2="${n(style.y1)}">${stops.join("")}</linearGradient>`,
      );
    }
    return `url(#${id})`;
  }

  private common(): string {
    const alpha = this.globalAlpha === 1 ? "" : ` opacity="${Math.round(alphaOf(this.globalAlpha) * 1000) / 1000}"`;
    return alpha + (this.globalCompositeOperation === "multiply" ? ` style="mix-blend-mode:multiply"` : "");
  }

  protected writePath(steps: readonly PathStep[], kind: "fill" | "stroke"): void {
    const paint = this.paintOf(kind === "fill" ? this.fillStyle : this.strokeStyle);
    let look = `fill="${paint}"`;
    if (kind === "stroke") {
      look = `fill="none" stroke="${paint}" stroke-width="${n(this.lineWidth)}"`;
      if (this.lineCap !== "butt") look += ` stroke-linecap="${this.lineCap}"`;
      if (this.lineJoin !== "miter") look += ` stroke-linejoin="${this.lineJoin}"`;
      if (this.dash.length) look += ` stroke-dasharray="${this.dash.map(n).join(" ")}"`;
    }
    this.out.push(`    <path d="${pathData(steps)}" ${look}${this.common()} />`);
  }

  protected writeClip(steps: readonly PathStep[]): void {
    const id = `${this.id}-clip`;
    this.out.push(`    <clipPath id="${id}"><path d="${pathData(steps)}" /></clipPath>`);
    this.group(`clip-path="url(#${id})"`);
  }

  protected writeImage(image: unknown, x: number, y: number, width: number, height: number): void {
    const { href } = image as { href: string };
    this.out.push(
      `    <image x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" preserveAspectRatio="none" href="${escapeXml(href)}"${this.common()} />`,
    );
  }

  protected writeText(run: TextRun): void {
    const { font, fillStyle, globalAlpha } = run.state;
    const [, before = "", family = "sans-serif"] = /^(.*?)[\d.]+px\s*(.*)$/.exec(font) ?? [];
    const weight = /(\d00|bold)/.exec(before)?.[1];
    // Another program may use another font: keep the width it has on the page
    const fit = this.measures && run.width > 0 ? ` textLength="${n(run.width)}" lengthAdjust="spacingAndGlyphs"` : "";
    this.out.push(
      `    <text x="${n(run.x)}" y="${n(run.y)}" font-size="${n(fontSizeOf(font))}" font-family="${escapeXml(family)}"` +
        `${weight ? ` font-weight="${weight}"` : ""}${before.includes("italic") ? ` font-style="italic"` : ""}` +
        ` fill="${this.paintOf(fillStyle)}"${globalAlpha === 1 ? "" : ` opacity="${n(globalAlpha)}"`}${fit} xml:space="preserve" style="white-space:pre">${escapeXml(run.text)}</text>`,
    );
  }

  /** Roughly the width of sans-serif letters; only used where there is no canvas. */
  protected estimateWidth(text: string): number {
    return text.length * fontSizeOf(this.font) * 0.52;
  }
}

function pathData(steps: readonly PathStep[]): string {
  return steps
    .map((s) =>
      s.op === "Z"
        ? "Z"
        : s.op === "C"
          ? `C${n(s.x1)} ${n(s.y1)} ${n(s.x2)} ${n(s.y2)} ${n(s.x)} ${n(s.y)}`
          : `${s.op}${n(s.x)} ${n(s.y)}`,
    )
    .join(" ");
}
