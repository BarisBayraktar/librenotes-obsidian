/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { NotebookCover, PageData } from "../types/notebook";
import type { PageElement } from "../types/elements";
import type { BoundingBox, Stroke } from "../types/ink";
import { StrokeEngine } from "../ink/StrokeEngine";
import { INK_EFFECTS, getInkEffectDef } from "../ink/BrushEngine";
import { resolvePaperPalette } from "../templates/TemplateRenderer";
import { generateCoverSvg } from "../ui/CoverArt";
import { escapeXml } from "../utils/sanitize";
import { arrowheadPoints, roundedRectRadius } from "../tools/ShapeGeometry";
import { PAGE_HEADER } from "../canvas/PageHeader";

/** Numbers go into the markup as they are, so anything else in a damaged page file becomes 0. */
function num(value: unknown, fallback = 0): number {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

function safeBoxes(value: unknown): BoundingBox[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
    .map((r) => ({ minX: num(r.minX), minY: num(r.minY), maxX: num(r.maxX), maxY: num(r.maxY) }));
}

/** A copy whose numeric fields are certain to be numbers. */
function withSafeNumbers(el: PageElement): PageElement {
  const safe = { ...el, x: num(el.x), y: num(el.y), width: num(el.width), height: num(el.height), rotation: num(el.rotation) };
  if (safe.type === "shape") {
    safe.strokeWidth = num(safe.strokeWidth, 1);
    safe.opacity = num(safe.opacity, 1);
    safe.vertices = Array.isArray(safe.vertices)
      ? safe.vertices.map((v) => ({ x: num(v?.x), y: num(v?.y) }))
      : undefined;
  } else if (safe.type === "pdf-annotation") {
    safe.opacity = num(safe.opacity, 1);
    safe.rects = safeBoxes(safe.rects);
  } else if (safe.type === "text") {
    safe.fontSize = num(safe.fontSize, 16);
  }
  return safe;
}

/**
 * Crisp standalone SVG Vector Exporter for any LibreNotes page.
 * Generates variable-width vector ribbons for calligraphy/fountain/brush ink,
 * template lines, shapes, text boxes, sticky notes, and Obsidian wikilink chips.
 */
export class SvgExporter {
  constructor(private readonly strokeEngine = new StrokeEngine()) {}

  exportPageToSvg(
    page: PageData,
    options?: { includeTemplate?: boolean; cover?: NotebookCover },
  ): string {
    const w = Math.round(page.width * 100) / 100;
    const h = Math.round(page.height * 100) / 100;
    const palette = resolvePaperPalette(page.template);

    const effectDefs = INK_EFFECTS.map(
      (ef) =>
        `    <linearGradient id="ln-eff-${ef.id}" x1="0%" y1="0%" x2="100%" y2="100%">` +
        ef.stops
          .map(
            (stop, idx) =>
              `<stop offset="${Math.round((idx / Math.max(1, ef.stops.length - 1)) * 100)}%" stop-color="${stop}" />`,
          )
          .join("") +
        `</linearGradient>`,
    );

    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
      `  <defs>`,
      ...effectDefs,
      `  </defs>`,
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
      parts.push(...this.renderTemplateSvg(page, palette.line, palette.accentLine));
    }

    // Under-ink highlighters
    parts.push(`  <g id="layer-under-ink" style="mix-blend-mode:multiply">`);
    for (const s of page.strokes) {
      if (s.layer === "under-ink") parts.push(this.strokeToSvg(s));
    }
    parts.push(`  </g>`);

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

    // Elements
    parts.push(`  <g id="layer-elements">`);
    const gradientIds = new Set<string>();
    for (const raw of page.elements) {
      const el = withSafeNumbers(raw);
      if (el.type === "shape") {
        const effect = getInkEffectDef(el.effect);
        // The shape's own id only if it can stand inside url(#…) and is not taken yet
        const ownId = /^[\w-]+$/.test(el.id) && !gradientIds.has(el.id) ? el.id : `n${gradientIds.size + 1}`;
        if (effect) gradientIds.add(ownId);
        const gradientId = `ln-shape-${ownId}`;
        const stroke = effect ? `url(#${gradientId})` : escapeXml(el.strokeColor);
        if (effect) {
          // In page units: a gradient relative to the shape's own box disappears on straight lines
          const stops = effect.stops.map(
            (color, i) => `<stop offset="${Math.round((i / (effect.stops.length - 1)) * 100)}%" stop-color="${color}" />`,
          );
          parts.push(
            `    <linearGradient id="${gradientId}" gradientUnits="userSpaceOnUse" x1="${el.x}" y1="${el.y}" x2="${el.x + Math.max(40, el.width)}" y2="${el.y + Math.max(40, el.height)}">${stops.join("")}</linearGradient>`,
          );
        }
        const fill = el.fillColor && el.fillColor !== "transparent" ? escapeXml(el.fillColor) : "none";
        const turned = Boolean(el.rotation);
        if (turned) {
          const deg = ((el.rotation * 180) / Math.PI).toFixed(3);
          parts.push(`    <g transform="rotate(${deg} ${el.x + el.width * 0.5} ${el.y + el.height * 0.5})">`);
        }
        if (el.shapeKind === "rectangle" || el.shapeKind === "rounded-rect") {
          const rx = el.shapeKind === "rounded-rect" ? roundedRectRadius(el) : 0;
          parts.push(
            `    <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${el.opacity}" />`,
          );
        } else if (el.shapeKind === "circle" || el.shapeKind === "ellipse") {
          parts.push(
            `    <ellipse cx="${el.x + el.width * 0.5}" cy="${el.y + el.height * 0.5}" rx="${el.width * 0.5}" ry="${el.height * 0.5}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" opacity="${el.opacity}" />`,
          );
        } else if (el.vertices && el.vertices.length >= 2) {
          const ptsStr = el.vertices.map((v) => `${(el.x + v.x).toFixed(2)},${(el.y + v.y).toFixed(2)}`).join(" ");
          const tag = el.shapeKind === "triangle" || el.shapeKind === "polygon" ? "polygon" : "polyline";
          parts.push(
            `    <${tag} points="${ptsStr}" fill="${fill}" stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${el.opacity}" />`,
          );
          if (el.shapeKind === "arrow" || el.shapeKind === "double-arrow") {
            const [a, b] = el.vertices.map((v) => ({ x: el.x + v.x, y: el.y + v.y }));
            const size = Math.max(8, el.strokeWidth * 3.5);
            for (const [from, to] of el.shapeKind === "arrow" ? [[a, b]] : [[a, b], [b, a]]) {
              const [p, q] = arrowheadPoints(from, to, size);
              const head = [p, to, q].map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).join(" ");
              parts.push(
                `    <polyline points="${head}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${el.opacity}" />`,
              );
            }
          }
        }
        if (turned) parts.push(`    </g>`);
      } else if (el.type === "pdf-annotation") {
        const color = escapeXml(el.color);
        for (const r of el.rects) {
          if (el.annotationKind === "highlight") {
            parts.push(
              `    <rect x="${r.minX}" y="${r.minY}" width="${r.maxX - r.minX}" height="${r.maxY - r.minY}" fill="${color}" opacity="${el.opacity}" style="mix-blend-mode:multiply" />`,
            );
          } else if (el.annotationKind === "underline" || el.annotationKind === "strikeout") {
            const y = el.annotationKind === "underline" ? r.maxY : (r.minY + r.maxY) * 0.5;
            parts.push(
              `    <line x1="${r.minX}" y1="${y}" x2="${r.maxX}" y2="${y}" stroke="${color}" stroke-width="1.6" opacity="${el.opacity}" />`,
            );
          }
        }
      } else if (el.type === "text") {
        const lines = (el.latex ? el.latex : el.content).split("\n");
        for (let i = 0; i < lines.length; i++) {
          const y = el.y + el.fontSize + i * el.fontSize * 1.35;
          parts.push(
            `    <text x="${el.x + 4}" y="${y}" font-size="${el.fontSize}" font-family="${escapeXml(el.fontFamily)}" fill="${escapeXml(el.color)}">${escapeXml(lines[i])}</text>`,
          );
        }
      } else if (el.type === "sticky-note") {
        parts.push(
          `    <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="4" fill="${escapeXml(el.color)}" />`,
          `    <text x="${el.x + 8}" y="${el.y + 22}" font-size="11" font-family="sans-serif" fill="#1e293b">${escapeXml(el.content)}</text>`,
        );
      } else if (el.type === "wikilink") {
        parts.push(
          `    <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="${escapeXml(el.color)}" fill-opacity="0.12" stroke="${escapeXml(el.color)}" stroke-width="1.2" />`,
          `    <text x="${el.x + 10}" y="${el.y + el.height * 0.65}" font-size="12" font-weight="600" font-family="sans-serif" fill="${escapeXml(el.color)}">${escapeXml(`[[${el.alias || el.target}]]`)}</text>`,
        );
      }
    }
    parts.push(`  </g>`);

    // Ink strokes
    parts.push(`  <g id="layer-ink">`);
    for (const s of page.strokes) {
      if (s.layer !== "under-ink") parts.push(this.strokeToSvg(s));
    }
    parts.push(`  </g>`);

    parts.push(`</svg>`);
    return parts.join("\n");
  }

  private strokeToSvg(stroke: Stroke): string {
    if (stroke.style.brush.startsWith("highlighter")) {
      const d = stroke.points
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
        .join(" ");
      return `    <path d="${d}" fill="none" stroke="${escapeXml(stroke.style.color)}" stroke-width="${num(stroke.style.width, 1)}" stroke-opacity="${num(stroke.style.opacity, 1)}" stroke-linecap="round" stroke-linejoin="round" />`;
    }

    const { polygon } = this.strokeEngine.buildStrokeOutline(stroke);
    if (polygon.length < 3) return "";
    const d =
      polygon
        .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
        .join(" ") + " Z";
    const eff = getInkEffectDef(stroke.style.effect);
    const fillAttr = eff ? `url(#ln-eff-${eff.id})` : escapeXml(stroke.style.color);
    return `    <path d="${d}" fill="${fillAttr}" fill-opacity="${num(stroke.style.opacity, 1)}" />`;
  }

  private renderTemplateSvg(page: PageData, lineColor: string, accentColor: string): string[] {
    const out: string[] = [];
    const kind = page.template.kind;
    if (kind === "ruled-narrow" || kind === "ruled-college" || kind === "ruled-wide") {
      const step = page.template.lineSpacingPt ?? (kind === "ruled-narrow" ? 18 : kind === "ruled-wide" ? 32 : 24);
      out.push(`  <g id="layer-template" stroke="${escapeXml(lineColor)}" stroke-width="0.7">`);
      for (let y = 72; y < page.height - 24; y += step) {
        out.push(`    <line x1="0" y1="${y}" x2="${page.width}" y2="${y}" />`);
      }
      const marginX = page.template.marginLeftPt ?? 64;
      if (marginX > 0) {
        out.push(`    <line x1="${marginX}" y1="0" x2="${marginX}" y2="${page.height}" stroke="${escapeXml(accentColor)}" stroke-opacity="0.6" />`);
      }
      out.push(`  </g>`);
    } else if (kind === "grid-5mm" || kind === "grid-10mm" || kind === "grid-engineering") {
      const step = kind === "grid-10mm" ? 28.35 : 14.17;
      out.push(`  <g id="layer-template" stroke="${escapeXml(lineColor)}" stroke-width="0.55">`);
      for (let x = step; x < page.width; x += step) {
        out.push(`    <line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${page.height}" />`);
      }
      for (let y = step; y < page.height; y += step) {
        out.push(`    <line x1="0" y1="${y.toFixed(1)}" x2="${page.width}" y2="${y.toFixed(1)}" />`);
      }
      out.push(`  </g>`);
    } else if (kind === "checkered") {
      const step = page.template.lineSpacingPt ?? 24;
      out.push(`  <g id="layer-template" stroke="${escapeXml(lineColor)}" stroke-opacity="0.85" stroke-width="0.6">`);
      for (let x = step; x < page.width; x += step) {
        out.push(`    <line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${page.height}" />`);
      }
      for (let y = step; y < page.height; y += step) {
        out.push(`    <line x1="0" y1="${y.toFixed(1)}" x2="${page.width}" y2="${y.toFixed(1)}" />`);
      }
      out.push(`  </g>`);
    }
    return out;
  }
}
