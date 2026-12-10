/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { sanitizeHexColor } from "../utils/sanitize";

export type StickerCategory =
  | "Headings & Banners"
  | "Torn Papers"
  | "Study & Callouts"
  | "Arrows & Diagrams"
  | "Astronomy & STEM"
  | "Planner";

export const STICKER_CATEGORIES: readonly StickerCategory[] = [
  "Headings & Banners",
  "Torn Papers",
  "Study & Callouts",
  "Arrows & Diagrams",
  "Astronomy & STEM",
  "Planner",
];

export const STICKER_COLOR_SWATCHES: readonly { label: string; color: string }[] = [
  { label: "Indigo", color: "#4f46e5" },
  { label: "Maroon", color: "#881337" },
  { label: "Crimson", color: "#dc2626" },
  { label: "Coral", color: "#ea580c" },
  { label: "Amber", color: "#d97706" },
  { label: "Emerald", color: "#059669" },
  { label: "Teal", color: "#0d9488" },
  { label: "Sapphire", color: "#2563eb" },
  { label: "Violet", color: "#7c3aed" },
  { label: "Rose", color: "#db2777" },
  { label: "Sage", color: "#4d7c0f" },
  { label: "Charcoal", color: "#334155" },
];

export interface StickerDefinition {
  id: string;
  name: string;
  category: StickerCategory;
  svg: string;
  defaultWidth: number;
  defaultHeight: number;
  /** When true, `svg` contains {{PRIMARY}}/{{FILL_LIGHT}}/{{FILL_MID}}/{{DARK}} tint tokens. */
  tintable?: boolean;
  /** Default hex color used for tintable stickers & headings. */
  defaultColor?: string;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = sanitizeHexColor(hex, "#4f46e5").slice(1);
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean.slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/**
 * Resolves harmonious light/mid/dark tones from any user-chosen hex color so
 * headings, banners, callouts, arrows, and planner badges stay balanced in every hue.
 */
export function tintStickerSvg(templateSvg: string, hexColor: string): string {
  const primary = sanitizeHexColor(hexColor, "#4f46e5");
  const rgb = parseHexRgb(primary);
  const fillLight = mixRgb(rgb, [255, 255, 255], 0.85);
  const fillMid = mixRgb(rgb, [255, 255, 255], 0.62);
  const dark = mixRgb(rgb, [15, 23, 42], 0.32);
  return templateSvg
    .replace(/\{\{PRIMARY\}\}/g, primary)
    .replace(/\{\{FILL_LIGHT\}\}/g, fillLight)
    .replace(/\{\{FILL_MID\}\}/g, fillMid)
    .replace(/\{\{DARK\}\}/g, dark);
}

export function renderStickerSvg(def: StickerDefinition, color?: string): string {
  if (!def.tintable) return def.svg;
  return tintStickerSvg(def.svg, color ?? def.defaultColor ?? "#4f46e5");
}

/**
 * 100% offline, zero-network built-in vector SVG sticker & heading packs.
 */
export const BUILTIN_STICKERS: StickerDefinition[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // 1. HEADINGS & BANNERS (14 colorable variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "heading-ribbon",
    name: "Classic Ribbon",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 210,
    defaultHeight: 46,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48"><path d="M8 7 H212 L198 24 L212 41 H8 L22 24 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.6" stroke-linejoin="round"/><path d="M26 12 H194" stroke="{{PRIMARY}}" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="4 3"/></svg>`,
  },
  {
    id: "heading-folded-ribbon",
    name: "3D Folded Scroll",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#881337",
    defaultWidth: 224,
    defaultHeight: 54,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 58"><path d="M8 18 H40 V48 H8 L20 33 Z" fill="{{FILL_MID}}" stroke="{{DARK}}" stroke-width="2" stroke-linejoin="round"/><path d="M232 18 H200 V48 H232 L220 33 Z" fill="{{FILL_MID}}" stroke="{{DARK}}" stroke-width="2" stroke-linejoin="round"/><polygon points="28,39 40,48 40,39" fill="{{DARK}}"/><polygon points="212,39 200,48 200,39" fill="{{DARK}}"/><rect x="28" y="8" width="184" height="32" rx="4" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.5"/></svg>`,
  },
  {
    id: "heading-pill",
    name: "Rounded Pill",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 200,
    defaultHeight: 42,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 44"><rect x="6" y="6" width="198" height="32" rx="16" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.4"/><circle cx="24" cy="22" r="5" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "heading-left-bar",
    name: "Accent Callout Bar",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#059669",
    defaultWidth: 214,
    defaultHeight: 46,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48"><rect x="8" y="6" width="204" height="36" rx="6" fill="{{FILL_LIGHT}}" stroke="{{FILL_MID}}" stroke-width="1.4"/><rect x="8" y="6" width="9" height="36" rx="4" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "heading-underline",
    name: "Ornamental Rule",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#7c3aed",
    defaultWidth: 220,
    defaultHeight: 34,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 36"><rect x="10" y="6" width="200" height="17" rx="3" fill="{{FILL_LIGHT}}" fill-opacity="0.55"/><line x1="10" y1="26" x2="98" y2="26" stroke="{{PRIMARY}}" stroke-width="2.8" stroke-linecap="round"/><line x1="122" y1="26" x2="210" y2="26" stroke="{{PRIMARY}}" stroke-width="2.8" stroke-linecap="round"/><polygon points="110,19 117,26 110,33 103,26" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "heading-double-rule",
    name: "Academic Double Rule",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#334155",
    defaultWidth: 220,
    defaultHeight: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 46"><rect x="8" y="8" width="204" height="30" fill="{{FILL_LIGHT}}" fill-opacity="0.6"/><line x1="8" y1="8" x2="212" y2="8" stroke="{{PRIMARY}}" stroke-width="2.8"/><line x1="8" y1="12" x2="212" y2="12" stroke="{{PRIMARY}}" stroke-width="1"/><line x1="8" y1="34" x2="212" y2="34" stroke="{{PRIMARY}}" stroke-width="1"/><line x1="8" y1="38" x2="212" y2="38" stroke="{{PRIMARY}}" stroke-width="2.8"/></svg>`,
  },
  {
    id: "heading-brush-swipe",
    name: "Brush Highlighter",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#d97706",
    defaultWidth: 216,
    defaultHeight: 42,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 44"><path d="M14 14 C64 8 152 10 206 12 L212 26 C168 35 66 36 10 32 L14 14 Z" fill="{{FILL_MID}}" fill-opacity="0.72"/><path d="M22 18 C78 13 148 15 200 16 L204 28 C154 33 78 33 18 29 Z" fill="{{PRIMARY}}" fill-opacity="0.28"/></svg>`,
  },
  {
    id: "heading-brackets",
    name: "Corner Brackets",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#0d9488",
    defaultWidth: 210,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 50"><rect x="14" y="8" width="192" height="34" rx="2" fill="{{FILL_LIGHT}}" fill-opacity="0.55"/><path d="M28 7 H10 V43 H28 M192 7 H210 V43 H192" fill="none" stroke="{{PRIMARY}}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "heading-chamfer",
    name: "Tech Cut-Corner",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 214,
    defaultHeight: 46,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48"><polygon points="20,6 212,6 212,30 200,42 8,42 8,18" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.4" stroke-linejoin="round"/><polygon points="8,18 20,6 20,18" fill="{{PRIMARY}}"/><line x1="28" y1="36" x2="192" y2="36" stroke="{{PRIMARY}}" stroke-opacity="0.4" stroke-width="1.4"/></svg>`,
  },
  {
    id: "heading-flag",
    name: "Bookmark Pennant",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#dc2626",
    defaultWidth: 204,
    defaultHeight: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 46"><path d="M8 7 H186 L204 23 L186 39 H8 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.5" stroke-linejoin="round"/><rect x="8" y="7" width="14" height="32" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "heading-torn-strip",
    name: "Torn Title Strip",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#881337",
    defaultWidth: 214,
    defaultHeight: 46,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 48"><path d="M12 8 L208 8 L204 14 L210 20 L205 26 L211 33 L206 40 L12 40 L16 33 L10 26 L15 20 L9 14 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2" stroke-linejoin="round"/><line x1="24" y1="34" x2="196" y2="34" stroke="{{PRIMARY}}" stroke-opacity="0.45" stroke-width="1.2"/></svg>`,
  },
  {
    id: "heading-washi-strip",
    name: "Washi Tape Header",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#db2777",
    defaultWidth: 212,
    defaultHeight: 40,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 42"><path d="M8 7 L212 7 L207 13 L213 21 L208 28 L212 35 L8 35 L13 28 L7 21 L12 13 Z" fill="{{FILL_MID}}" fill-opacity="0.72" stroke="{{PRIMARY}}" stroke-opacity="0.65" stroke-width="1.4"/><path d="M24 7 L18 35 M44 7 L38 35 M64 7 L58 35 M84 7 L78 35 M104 7 L98 35 M124 7 L118 35 M144 7 L138 35 M164 7 L158 35 M184 7 L178 35 M204 7 L198 35" stroke="#ffffff" stroke-opacity="0.32" stroke-width="3"/></svg>`,
  },
  {
    id: "heading-dotted-frame",
    name: "Stitched Dashed Box",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#4d7c0f",
    defaultWidth: 206,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 214 50"><rect x="6" y="6" width="202" height="38" rx="10" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="1.4"/><rect x="11" y="11" width="192" height="28" rx="7" fill="none" stroke="{{PRIMARY}}" stroke-width="1.8" stroke-dasharray="5 3.5"/></svg>`,
  },
  {
    id: "heading-star-header",
    name: "Cosmic Star Header",
    category: "Headings & Banners",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 218,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 224 50"><rect x="20" y="9" width="184" height="32" rx="16" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.2"/><path d="M20 14 L22.5 21.5 L30 24 L22.5 26.5 L20 34 L17.5 26.5 L10 24 L17.5 21.5 Z" fill="{{PRIMARY}}"/><path d="M204 14 L206.5 21.5 L214 24 L206.5 26.5 L204 34 L201.5 26.5 L194 24 L201.5 21.5 Z" fill="{{PRIMARY}}"/></svg>`,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. TORN PAPERS & STATIONERY SCRAPS (8 variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "torn-lined-paper",
    name: "Torn Lined Note",
    category: "Torn Papers",
    defaultWidth: 168,
    defaultHeight: 132,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 140"><defs><filter id="tpSh1" x="-8%" y="-8%" width="118%" height="122%"><feDropShadow dx="1" dy="3" stdDeviation="2.6" flood-color="#0f172a" flood-opacity="0.22"/></filter><linearGradient id="tpBg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fffef9"/><stop offset="100%" stop-color="#f7f2e4"/></linearGradient><clipPath id="tpClip1"><path d="M10 9 L169 8 L170 118 L165 121 L160 119 L155 123 L149 120 L144 125 L138 121 L132 124 L126 120 L120 125 L114 121 L108 124 L102 120 L96 126 L90 121 L84 124 L78 120 L72 125 L66 121 L60 124 L54 119 L48 125 L42 121 L36 124 L30 120 L24 124 L18 120 L13 123 L9 119 Z"/></clipPath></defs><g filter="url(#tpSh1)"><path d="M9 119 L13 125 L18 122 L24 126 L30 122 L36 126 L42 123 L48 127 L54 121 L60 126 L66 123 L72 127 L78 122 L84 126 L90 123 L96 128 L102 122 L108 126 L114 123 L120 127 L126 122 L132 126 L138 123 L144 127 L149 122 L155 125 L160 121 L165 123 L170 120 L170 118 L9 117 Z" fill="#ffffff" opacity="0.92"/><g clip-path="url(#tpClip1)"><rect x="8" y="7" width="164" height="122" fill="url(#tpBg1)"/><line x1="28" y1="8" x2="28" y2="128" stroke="#f09a9a" stroke-width="0.9" opacity="0.75"/><path d="M9 28 H171 M9 45 H171 M9 62 H171 M9 79 H171 M9 96 H171 M9 113 H171" stroke="#b9d0e8" stroke-width="0.85" opacity="0.82"/></g><path d="M10 9 L169 8 L170 118 L165 121 L160 119 L155 123 L149 120 L144 125 L138 121 L132 124 L126 120 L120 125 L114 121 L108 124 L102 120 L96 126 L90 121 L84 124 L78 120 L72 125 L66 121 L60 124 L54 119 L48 125 L42 121 L36 124 L30 120 L24 124 L18 120 L13 123 L9 119 Z" fill="none" stroke="#d8d1c2" stroke-width="0.7"/></g></svg>`,
  },
  {
    id: "torn-grid-paper",
    name: "Torn Grid Scrap",
    category: "Torn Papers",
    defaultWidth: 168,
    defaultHeight: 132,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 140"><defs><filter id="tpSh2" x="-8%" y="-8%" width="118%" height="122%"><feDropShadow dx="1.2" dy="3" stdDeviation="2.6" flood-color="#0f172a" flood-opacity="0.22"/></filter><linearGradient id="tpBg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#f3f5f8"/></linearGradient><clipPath id="tpClip2"><path d="M11 10 L164 9 L162 17 L166 24 L163 32 L167 40 L162 49 L166 57 L163 66 L167 74 L162 83 L166 91 L163 100 L166 109 L162 118 L156 122 L150 119 L144 124 L138 120 L131 124 L125 120 L118 125 L112 121 L105 124 L98 120 L92 125 L85 121 L78 124 L71 120 L64 125 L57 120 L50 124 L43 120 L36 124 L29 120 L22 123 L15 119 L10 121 Z"/></clipPath></defs><g filter="url(#tpSh2)"><path d="M164 9 L168 17 L165 24 L169 32 L165 40 L169 49 L165 57 L169 66 L165 74 L169 83 L165 91 L168 100 L165 109 L167 119 L156 124 L144 126 L131 126 L118 127 L105 126 L92 127 L78 126 L64 127 L50 126 L36 126 L22 125 L10 123 L10 117 L162 116 L162 9 Z" fill="#ffffff" opacity="0.9"/><g clip-path="url(#tpClip2)"><rect x="8" y="7" width="164" height="122" fill="url(#tpBg2)"/><path d="M24 8 V128 M40 8 V128 M56 8 V128 M72 8 V128 M88 8 V128 M104 8 V128 M120 8 V128 M136 8 V128 M152 8 V128 M10 24 H170 M10 40 H170 M10 56 H170 M10 72 H170 M10 88 H170 M10 104 H170 M10 120 H170" stroke="#cbd5e1" stroke-width="0.72" opacity="0.85"/></g><path d="M11 10 L164 9 L162 17 L166 24 L163 32 L167 40 L162 49 L166 57 L163 66 L167 74 L162 83 L166 91 L163 100 L166 109 L162 118 L156 122 L150 119 L144 124 L138 120 L131 124 L125 120 L118 125 L112 121 L105 124 L98 120 L92 125 L85 121 L78 124 L71 120 L64 125 L57 120 L50 124 L43 120 L36 124 L29 120 L22 123 L15 119 L10 121 Z" fill="none" stroke="#cbd5e1" stroke-width="0.7"/></g></svg>`,
  },
  {
    id: "torn-kraft-paper",
    name: "Torn Kraft Scrap",
    category: "Torn Papers",
    defaultWidth: 164,
    defaultHeight: 122,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 132"><defs><filter id="tpSh3" x="-8%" y="-8%" width="118%" height="122%"><feDropShadow dx="1.5" dy="3.2" stdDeviation="2.8" flood-color="#1c1917" flood-opacity="0.28"/></filter><linearGradient id="tpBg3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#d8be9e"/><stop offset="52%" stop-color="#c9ab87"/><stop offset="100%" stop-color="#b8966e"/></linearGradient></defs><g filter="url(#tpSh3)"><path d="M12 18 L20 15 L28 19 L37 15 L46 18 L55 15 L64 18 L73 14 L82 18 L92 15 L101 18 L111 14 L120 18 L130 15 L139 18 L149 15 L158 18 L167 16 L169 26 L166 35 L170 44 L166 54 L169 64 L166 74 L170 84 L166 94 L169 104 L165 113 L156 117 L147 113 L138 118 L129 114 L120 118 L111 114 L102 119 L92 114 L83 118 L74 114 L65 118 L56 113 L46 118 L37 114 L28 117 L19 113 L11 116 L14 106 L10 96 L14 86 L11 76 L14 66 L10 56 L14 46 L11 36 L14 27 Z" fill="#efe2d0" opacity="0.88" transform="translate(1.2,1.6)"/><path d="M12 18 L20 15 L28 19 L37 15 L46 18 L55 15 L64 18 L73 14 L82 18 L92 15 L101 18 L111 14 L120 18 L130 15 L139 18 L149 15 L158 18 L167 16 L169 26 L166 35 L170 44 L166 54 L169 64 L166 74 L170 84 L166 94 L169 104 L165 113 L156 117 L147 113 L138 118 L129 114 L120 118 L111 114 L102 119 L92 114 L83 118 L74 114 L65 118 L56 113 L46 118 L37 114 L28 117 L19 113 L11 116 L14 106 L10 96 L14 86 L11 76 L14 66 L10 56 L14 46 L11 36 L14 27 Z" fill="url(#tpBg3)" stroke="#a3825c" stroke-width="0.7"/><g opacity="0.22" stroke="#785a3a" stroke-width="0.6"><line x1="26" y1="34" x2="36" y2="33"/><line x1="88" y1="48" x2="104" y2="49"/><line x1="132" y1="72" x2="146" y2="71"/><line x1="42" y1="88" x2="58" y2="87"/><line x1="94" y1="98" x2="108" y2="99"/></g><rect x="66" y="4" width="48" height="17" rx="1.5" fill="#f8fafc" fill-opacity="0.62" stroke="#cbd5e1" stroke-width="0.6" transform="rotate(-2 90 12)"/></g></svg>`,
  },
  {
    id: "torn-pastel-note",
    name: "Colorable Torn Note",
    category: "Torn Papers",
    tintable: true,
    defaultColor: "#d97706",
    defaultWidth: 164,
    defaultHeight: 126,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 136"><path d="M12 16 H168 V116 L158 122 L146 117 L134 123 L122 118 L110 124 L98 118 L86 123 L74 117 L62 123 L50 118 L38 122 L26 117 L12 121 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="1.5" stroke-linejoin="round"/><rect x="64" y="6" width="52" height="16" rx="2" fill="{{FILL_MID}}" fill-opacity="0.82" stroke="{{PRIMARY}}" stroke-opacity="0.5" stroke-width="0.9" transform="rotate(-2 90 14)"/><path d="M24 44 H156 M24 64 H156 M24 84 H156 M24 104 H156" stroke="{{PRIMARY}}" stroke-opacity="0.28" stroke-width="1"/></svg>`,
  },
  {
    id: "torn-dot-memo",
    name: "Dot-Grid Memo Pad",
    category: "Torn Papers",
    tintable: true,
    defaultColor: "#0d9488",
    defaultWidth: 158,
    defaultHeight: 136,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 170 146"><rect x="10" y="14" width="150" height="122" rx="6" fill="#fffdf8" stroke="{{PRIMARY}}" stroke-width="1.6"/><rect x="10" y="14" width="150" height="20" rx="5" fill="{{FILL_MID}}"/><g fill="{{PRIMARY}}" fill-opacity="0.38"><circle cx="30" cy="52" r="1.6"/><circle cx="52" cy="52" r="1.6"/><circle cx="74" cy="52" r="1.6"/><circle cx="96" cy="52" r="1.6"/><circle cx="118" cy="52" r="1.6"/><circle cx="140" cy="52" r="1.6"/><circle cx="30" cy="74" r="1.6"/><circle cx="52" cy="74" r="1.6"/><circle cx="74" cy="74" r="1.6"/><circle cx="96" cy="74" r="1.6"/><circle cx="118" cy="74" r="1.6"/><circle cx="140" cy="74" r="1.6"/><circle cx="30" cy="96" r="1.6"/><circle cx="52" cy="96" r="1.6"/><circle cx="74" cy="96" r="1.6"/><circle cx="96" cy="96" r="1.6"/><circle cx="118" cy="96" r="1.6"/><circle cx="140" cy="96" r="1.6"/><circle cx="30" cy="118" r="1.6"/><circle cx="52" cy="118" r="1.6"/><circle cx="74" cy="118" r="1.6"/><circle cx="96" cy="118" r="1.6"/><circle cx="118" cy="118" r="1.6"/><circle cx="140" cy="118" r="1.6"/></g></svg>`,
  },
  {
    id: "torn-index-card",
    name: "Taped Index Card",
    category: "Torn Papers",
    defaultWidth: 172,
    defaultHeight: 118,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 184 126"><rect x="10" y="16" width="164" height="100" rx="3" fill="#fffef9" stroke="#cbd5e1" stroke-width="1.4"/><line x1="10" y1="38" x2="174" y2="38" stroke="#f87171" stroke-width="1.3"/><path d="M10 56 H174 M10 74 H174 M10 92 H174 M10 108 H174" stroke="#93c5fd" stroke-width="0.9" opacity="0.75"/><rect x="66" y="6" width="52" height="16" rx="1.5" fill="#fde68a" fill-opacity="0.78" stroke="#d97706" stroke-opacity="0.4" stroke-width="0.8" transform="rotate(2 92 14)"/></svg>`,
  },
  {
    id: "torn-spiral-memo",
    name: "Spiral Tear-Off",
    category: "Torn Papers",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 152,
    defaultHeight: 146,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 156"><rect x="10" y="20" width="140" height="126" rx="6" fill="#ffffff" stroke="{{PRIMARY}}" stroke-width="1.8"/><g stroke="{{DARK}}" stroke-width="2.4" fill="none" stroke-linecap="round"><path d="M28 10 V26 M48 10 V26 M68 10 V26 M88 10 V26 M108 10 V26 M128 10 V26"/></g><g fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="1.2"><circle cx="28" cy="28" r="3.2"/><circle cx="48" cy="28" r="3.2"/><circle cx="68" cy="28" r="3.2"/><circle cx="88" cy="28" r="3.2"/><circle cx="108" cy="28" r="3.2"/><circle cx="128" cy="28" r="3.2"/></g><path d="M22 54 H138 M22 76 H138 M22 98 H138 M22 120 H138" stroke="{{PRIMARY}}" stroke-opacity="0.28" stroke-width="1"/></svg>`,
  },
  {
    id: "torn-polaroid",
    name: "Polaroid Frame",
    category: "Torn Papers",
    defaultWidth: 142,
    defaultHeight: 164,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 174"><rect x="10" y="14" width="130" height="150" rx="3" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.6"/><rect x="20" y="24" width="110" height="102" fill="#f1f5f9" stroke="#e2e8f0" stroke-width="1"/><rect x="52" y="4" width="46" height="15" rx="1" fill="#e2e8f0" fill-opacity="0.72" transform="rotate(-3 75 11)"/></svg>`,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. STUDY & CALLOUTS (10 variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "callout-ribbon",
    name: "Section Banner",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 160,
    defaultHeight: 40,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 44"><path d="M8 6 H172 L162 22 L172 38 H8 L18 22 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "study-theorem-box",
    name: "Theorem / Proof Box",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 196,
    defaultHeight: 112,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 120"><rect x="8" y="16" width="194" height="96" rx="8" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.2"/><rect x="20" y="6" width="76" height="20" rx="10" fill="{{PRIMARY}}"/><text x="58" y="19.5" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.5" fill="#ffffff">THEOREM</text></svg>`,
  },
  {
    id: "study-definition-box",
    name: "Definition Frame",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#0d9488",
    defaultWidth: 196,
    defaultHeight: 108,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 116"><rect x="8" y="14" width="194" height="94" rx="8" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2"/><rect x="20" y="5" width="84" height="20" rx="4" fill="{{PRIMARY}}"/><text x="62" y="18.5" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9" fill="#ffffff">DEFINITION</text></svg>`,
  },
  {
    id: "study-formula-box",
    name: "Formula Highlight",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#881337",
    defaultWidth: 192,
    defaultHeight: 82,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 204 88"><rect x="8" y="8" width="188" height="72" rx="10" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.4"/><rect x="13" y="13" width="178" height="62" rx="6" fill="none" stroke="{{PRIMARY}}" stroke-opacity="0.4" stroke-width="1.2"/></svg>`,
  },
  {
    id: "study-speech-bubble",
    name: "Speech Callout",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 146,
    defaultHeight: 96,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 106"><path d="M18 10 H142 Q150 10 150 18 V68 Q150 76 142 76 H52 L28 96 L34 76 H18 Q10 76 10 68 V18 Q10 10 18 10 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "study-thought-cloud",
    name: "Thought Cloud",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#7c3aed",
    defaultWidth: 152,
    defaultHeight: 102,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 166 112"><path d="M44 74 H122 C138 74 148 63 148 50 C148 38 139 28 127 27 C124 14 110 6 95 9 C86 3 70 4 62 14 C48 12 34 22 33 36 C21 39 14 49 16 61 C18 70 29 74 44 74 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="38" cy="88" r="6" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2"/><circle cx="24" cy="100" r="3.6" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="1.8"/></svg>`,
  },
  {
    id: "study-bookmark-tag",
    name: "Important Bookmark",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#dc2626",
    defaultWidth: 52,
    defaultHeight: 74,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 80"><path d="M10 8 H46 V72 L28 58 L10 72 Z" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="3" stroke-linejoin="round"/><polygon points="28,20 31,28 39,28 33,33 35,41 28,36 21,41 23,33 17,28 25,28" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "study-lightbulb",
    name: "Key Idea",
    category: "Study & Callouts",
    defaultWidth: 54,
    defaultHeight: 60,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 72"><path d="M32 8 C19 8 12 18 14 30 C16 39 22 43 23 50 L41 50 C42 43 48 39 50 30 C52 18 45 8 32 8 Z" fill="#fef08a" stroke="#ca8a04" stroke-width="2.5"/><rect x="24" y="52" width="16" height="6" rx="2" fill="#94a3b8"/><rect x="26" y="60" width="12" height="5" rx="2" fill="#64748b"/></svg>`,
  },
  {
    id: "study-warning",
    name: "Exam Alert",
    category: "Study & Callouts",
    defaultWidth: 56,
    defaultHeight: 52,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 58"><polygon points="32,5 59,53 5,53" fill="#fee2e2" stroke="#dc2626" stroke-width="3" stroke-linejoin="round"/><line x1="32" y1="21" x2="32" y2="37" stroke="#dc2626" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="45" r="2.8" fill="#dc2626"/></svg>`,
  },
  {
    id: "study-question",
    name: "Review Question",
    category: "Study & Callouts",
    tintable: true,
    defaultColor: "#7c3aed",
    defaultWidth: 52,
    defaultHeight: 52,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="3"/><path d="M24 24 C24 18 39 18 39 25 C39 30 32 31 32 37" fill="none" stroke="{{PRIMARY}}" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="46" r="2.8" fill="{{PRIMARY}}"/></svg>`,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. ARROWS & DIAGRAMS (10 colorable variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "arrow-curved",
    name: "Curved Arrow",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 96,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="M10 38 Q48 4 86 24" fill="none" stroke="{{PRIMARY}}" stroke-width="3.5" stroke-linecap="round"/><polyline points="76,15 88,25 74,31" fill="none" stroke="{{PRIMARY}}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-straight-bold",
    name: "Bold Block Arrow",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#059669",
    defaultWidth: 108,
    defaultHeight: 42,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 46"><polygon points="8,16 80,16 80,6 112,23 80,40 80,30 8,30" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.8" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-double",
    name: "Bidirectional Arrow",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#7c3aed",
    defaultWidth: 112,
    defaultHeight: 36,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 38"><line x1="16" y1="19" x2="104" y2="19" stroke="{{PRIMARY}}" stroke-width="3.4" stroke-linecap="round"/><polyline points="24,10 12,19 24,28" fill="none" stroke="{{PRIMARY}}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><polyline points="96,10 108,19 96,28" fill="none" stroke="{{PRIMARY}}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-loop",
    name: "Cycle / Feedback Loop",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#0d9488",
    defaultWidth: 74,
    defaultHeight: 74,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M58 24 A24 24 0 1 0 64 44" fill="none" stroke="{{PRIMARY}}" stroke-width="3.6" stroke-linecap="round"/><polyline points="48,22 61,25 57,12" fill="none" stroke="{{PRIMARY}}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "diagram-curly-brace",
    name: "Grouping Brace {",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#334155",
    defaultWidth: 36,
    defaultHeight: 118,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 130"><path d="M30 8 C18 8 18 16 18 28 V48 C18 58 12 65 6 65 C12 65 18 72 18 82 V102 C18 114 18 122 30 122" fill="none" stroke="{{PRIMARY}}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "diagram-flow-box",
    name: "Flowchart Step",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 136,
    defaultHeight: 62,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 68"><rect x="8" y="8" width="132" height="52" rx="10" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.6"/></svg>`,
  },
  {
    id: "diagram-decision",
    name: "Decision Diamond",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#d97706",
    defaultWidth: 108,
    defaultHeight: 82,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><polygon points="60,6 114,45 60,84 6,45" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2.6" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "diagram-highlight-loop",
    name: "Hand Circle Callout",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#dc2626",
    defaultWidth: 132,
    defaultHeight: 62,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 68"><path d="M22 18 C52 4 114 6 128 24 C138 38 116 58 70 60 C24 62 6 46 14 28 C18 18 42 12 62 12" fill="none" stroke="{{PRIMARY}}" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  {
    id: "diagram-wavy-underline",
    name: "Wavy Emphasis Line",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#db2777",
    defaultWidth: 152,
    defaultHeight: 24,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 26"><path d="M8 14 Q18 5 28 14 T48 14 T68 14 T88 14 T108 14 T128 14 T152 14" fill="none" stroke="{{PRIMARY}}" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  },
  {
    id: "diagram-callout-pointer",
    name: "Elbow Pointer",
    category: "Arrows & Diagrams",
    tintable: true,
    defaultColor: "#ea580c",
    defaultWidth: 112,
    defaultHeight: 54,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 58"><polyline points="14,46 44,16 106,16" fill="none" stroke="{{PRIMARY}}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="14" cy="46" r="4.5" fill="{{PRIMARY}}"/></svg>`,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. ASTRONOMY & STEM (10 variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "stem-star",
    name: "Star / Important",
    category: "Astronomy & STEM",
    defaultWidth: 56,
    defaultHeight: 56,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><polygon points="32,6 39,24 58,24 43,36 49,54 32,43 15,54 21,36 6,24 25,24" fill="#fbbf24" stroke="#b45309" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "stem-saturn",
    name: "Ringed Planet",
    category: "Astronomy & STEM",
    defaultWidth: 72,
    defaultHeight: 56,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 64"><ellipse cx="40" cy="34" rx="34" ry="11" fill="none" stroke="#38bdf8" stroke-width="3.5" transform="rotate(-18 40 34)"/><circle cx="40" cy="32" r="16" fill="#6366f1" stroke="#312e81" stroke-width="2.5"/><path d="M12 42 Q40 50 68 26" fill="none" stroke="#7dd3fc" stroke-width="3"/></svg>`,
  },
  {
    id: "stem-atom",
    name: "Atom / Physics",
    category: "Astronomy & STEM",
    defaultWidth: 64,
    defaultHeight: 64,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><ellipse cx="32" cy="32" rx="26" ry="10" fill="none" stroke="#0ea5e9" stroke-width="2.2"/><ellipse cx="32" cy="32" rx="26" ry="10" fill="none" stroke="#0ea5e9" stroke-width="2.2" transform="rotate(60 32 32)"/><ellipse cx="32" cy="32" rx="26" ry="10" fill="none" stroke="#0ea5e9" stroke-width="2.2" transform="rotate(120 32 32)"/><circle cx="32" cy="32" r="4.5" fill="#0284c7"/></svg>`,
  },
  {
    id: "stem-axes",
    name: "XY Coordinate Plane",
    category: "Astronomy & STEM",
    defaultWidth: 140,
    defaultHeight: 140,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><line x1="12" y1="60" x2="108" y2="60" stroke="#334155" stroke-width="2"/><line x1="60" y1="108" x2="60" y2="12" stroke="#334155" stroke-width="2"/><polyline points="102,55 108,60 102,65" fill="none" stroke="#334155" stroke-width="2"/><polyline points="55,18 60,12 65,18" fill="none" stroke="#334155" stroke-width="2"/><text x="108" y="54" font-size="11" font-family="serif" fill="#334155">x</text><text x="66" y="16" font-size="11" font-family="serif" fill="#334155">y</text></svg>`,
  },
  {
    id: "stem-blackhole",
    name: "Black Hole / Accretion",
    category: "Astronomy & STEM",
    defaultWidth: 84,
    defaultHeight: 56,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64"><ellipse cx="48" cy="34" rx="42" ry="11" fill="none" stroke="#f97316" stroke-width="4" transform="rotate(-10 48 34)"/><circle cx="48" cy="32" r="14" fill="#09090b" stroke="#fdba74" stroke-width="2"/><path d="M10 38 Q48 48 86 26" fill="none" stroke="#fef08a" stroke-width="2.5"/></svg>`,
  },
  {
    id: "stem-galaxy",
    name: "Spiral Galaxy",
    category: "Astronomy & STEM",
    defaultWidth: 74,
    defaultHeight: 60,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 64"><path d="M40 32 C48 20 66 22 68 34 C70 46 50 56 32 50" fill="none" stroke="#818cf8" stroke-width="3.2" stroke-linecap="round"/><path d="M40 32 C32 44 14 42 12 30 C10 18 30 8 48 14" fill="none" stroke="#c084fc" stroke-width="3.2" stroke-linecap="round"/><circle cx="40" cy="32" r="6" fill="#fef08a"/></svg>`,
  },
  {
    id: "stem-moon-phases",
    name: "Moon Phases",
    category: "Astronomy & STEM",
    defaultWidth: 136,
    defaultHeight: 34,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><circle cx="20" cy="20" r="11" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/><path d="M50 9 A11 11 0 1 1 50 31 A7 11 0 1 0 50 9 Z" fill="#fef08a"/><circle cx="80" cy="20" r="11" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/><path d="M110 9 A11 11 0 1 0 110 31 A7 11 0 1 1 110 9 Z" fill="#fef08a"/><circle cx="140" cy="20" r="11" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/></svg>`,
  },
  {
    id: "stem-telescope",
    name: "Observatory Telescope",
    category: "Astronomy & STEM",
    defaultWidth: 68,
    defaultHeight: 64,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 68"><line x1="36" y1="36" x2="20" y2="62" stroke="#475569" stroke-width="3" stroke-linecap="round"/><line x1="36" y1="36" x2="52" y2="62" stroke="#475569" stroke-width="3" stroke-linecap="round"/><line x1="36" y1="36" x2="36" y2="62" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/><rect x="14" y="16" width="46" height="12" rx="3" fill="#38bdf8" stroke="#0369a1" stroke-width="2" transform="rotate(-24 37 22)"/></svg>`,
  },
  {
    id: "stem-dna",
    name: "DNA Helix",
    category: "Astronomy & STEM",
    defaultWidth: 54,
    defaultHeight: 92,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 100"><g stroke="#94a3b8" stroke-width="2.2"><line x1="18" y1="18" x2="42" y2="18"/><line x1="22" y1="34" x2="38" y2="34"/><line x1="22" y1="66" x2="38" y2="66"/><line x1="18" y1="82" x2="42" y2="82"/></g><path d="M16 8 C16 32 44 38 44 50 C44 62 16 68 16 92" fill="none" stroke="#0ea5e9" stroke-width="3.6" stroke-linecap="round"/><path d="M44 8 C44 32 16 38 16 50 C16 62 44 68 44 92" fill="none" stroke="#10b981" stroke-width="3.6" stroke-linecap="round"/></svg>`,
  },
  {
    id: "stem-flask",
    name: "Chemistry Flask",
    category: "Astronomy & STEM",
    defaultWidth: 60,
    defaultHeight: 68,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 76"><path d="M22 48 L12 64 Q10 68 16 68 H52 Q58 68 56 64 L46 48 Z" fill="#34d399" fill-opacity="0.72"/><path d="M24 10 H44 M27 10 V28 L12 64 Q10 68 16 68 H52 Q58 68 56 64 L41 28 V10" fill="none" stroke="#0f766e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="32" cy="56" r="2.6" fill="#ecfeff"/><circle cx="38" cy="40" r="2.2" fill="#6ee7b7"/></svg>`,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. PLANNER & PRODUCTIVITY (10 variations)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: "study-check",
    name: "Verified / Done",
    category: "Planner",
    defaultWidth: 48,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="#dcfce7" stroke="#16a34a" stroke-width="3"/><polyline points="19,33 28,42 46,22" fill="none" stroke="#15803d" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "planner-todo-card",
    name: "Mini Checklist",
    category: "Planner",
    tintable: true,
    defaultColor: "#059669",
    defaultWidth: 146,
    defaultHeight: 112,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 122"><rect x="8" y="8" width="144" height="106" rx="8" fill="#ffffff" stroke="{{PRIMARY}}" stroke-width="2"/><rect x="8" y="8" width="144" height="24" rx="6" fill="{{FILL_LIGHT}}"/><text x="20" y="23.5" font-family="sans-serif" font-weight="800" font-size="10" fill="{{DARK}}">TO DO</text><g fill="none" stroke="{{PRIMARY}}" stroke-width="1.6"><rect x="18" y="42" width="11" height="11" rx="2"/><rect x="18" y="64" width="11" height="11" rx="2"/><rect x="18" y="86" width="11" height="11" rx="2"/></g><path d="M36 48 H140 M36 70 H140 M36 92 H140" stroke="{{PRIMARY}}" stroke-opacity="0.32" stroke-width="1.2"/></svg>`,
  },
  {
    id: "planner-habit-week",
    name: "7-Day Habit Tracker",
    category: "Planner",
    tintable: true,
    defaultColor: "#7c3aed",
    defaultWidth: 176,
    defaultHeight: 62,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 68"><rect x="6" y="6" width="178" height="56" rx="8" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="1.8"/><g font-family="sans-serif" font-weight="700" font-size="8" text-anchor="middle" fill="{{DARK}}"><text x="24" y="22">M</text><text x="48" y="22">T</text><text x="72" y="22">W</text><text x="96" y="22">T</text><text x="120" y="22">F</text><text x="144" y="22">S</text><text x="168" y="22">S</text></g><g fill="#ffffff" stroke="{{PRIMARY}}" stroke-width="1.6"><circle cx="24" cy="42" r="8"/><circle cx="48" cy="42" r="8"/><circle cx="72" cy="42" r="8"/><circle cx="96" cy="42" r="8"/><circle cx="120" cy="42" r="8"/><circle cx="144" cy="42" r="8"/><circle cx="168" cy="42" r="8"/></g></svg>`,
  },
  {
    id: "planner-priority",
    name: "Priority Pill",
    category: "Planner",
    tintable: true,
    defaultColor: "#dc2626",
    defaultWidth: 108,
    defaultHeight: 34,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 38"><rect x="4" y="4" width="112" height="30" rx="15" fill="{{PRIMARY}}"/><text x="60" y="23" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="11" letter-spacing="1.2" fill="#ffffff">PRIORITY</text></svg>`,
  },
  {
    id: "planner-date-box",
    name: "Calendar Date Box",
    category: "Planner",
    tintable: true,
    defaultColor: "#2563eb",
    defaultWidth: 84,
    defaultHeight: 84,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><rect x="8" y="12" width="74" height="70" rx="10" fill="#ffffff" stroke="{{PRIMARY}}" stroke-width="2.4"/><path d="M8 22 C8 16 12 12 18 12 H72 C78 12 82 16 82 22 V32 H8 Z" fill="{{PRIMARY}}"/><line x1="28" y1="6" x2="28" y2="18" stroke="{{DARK}}" stroke-width="3.2" stroke-linecap="round"/><line x1="62" y1="6" x2="62" y2="18" stroke="{{DARK}}" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  },
  {
    id: "planner-weekly-bar",
    name: "Day / Week Header",
    category: "Planner",
    tintable: true,
    defaultColor: "#0d9488",
    defaultWidth: 168,
    defaultHeight: 42,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 46"><rect x="6" y="6" width="168" height="34" rx="8" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2"/><rect x="6" y="6" width="44" height="34" rx="8" fill="{{PRIMARY}}"/><text x="28" y="26.5" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="10" fill="#ffffff">WK</text></svg>`,
  },
  {
    id: "planner-stars-5",
    name: "5-Star Rating",
    category: "Planner",
    defaultWidth: 138,
    defaultHeight: 30,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 32"><g fill="#fbbf24" stroke="#b45309" stroke-width="1.3" stroke-linejoin="round"><polygon points="15,4 18,12 27,12 20,17 22,26 15,21 8,26 10,17 3,12 12,12"/><polygon points="45,4 48,12 57,12 50,17 52,26 45,21 38,26 40,17 33,12 42,12"/><polygon points="75,4 78,12 87,12 80,17 82,26 75,21 68,26 70,17 63,12 72,12"/><polygon points="105,4 108,12 117,12 110,17 112,26 105,21 98,26 100,17 93,12 102,12"/><polygon points="135,4 138,12 147,12 140,17 142,26 135,21 128,26 130,17 123,12 132,12"/></g></svg>`,
  },
  {
    id: "planner-progress",
    name: "Progress Meter",
    category: "Planner",
    tintable: true,
    defaultColor: "#4f46e5",
    defaultWidth: 158,
    defaultHeight: 32,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 170 34"><rect x="6" y="8" width="158" height="18" rx="9" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="2"/><rect x="9" y="11" width="96" height="12" rx="6" fill="{{PRIMARY}}"/></svg>`,
  },
  {
    id: "planner-pushpin",
    name: "Pushpin",
    category: "Planner",
    tintable: true,
    defaultColor: "#dc2626",
    defaultWidth: 44,
    defaultHeight: 54,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 60"><line x1="24" y1="36" x2="24" y2="55" stroke="#64748b" stroke-width="3" stroke-linecap="round"/><path d="M12 10 H36 L32 24 L38 36 H10 L16 24 Z" fill="{{PRIMARY}}" stroke="{{DARK}}" stroke-width="2" stroke-linejoin="round"/><rect x="14" y="13" width="6" height="8" rx="2" fill="#ffffff" fill-opacity="0.32"/></svg>`,
  },
  {
    id: "planner-clock",
    name: "Deadline Clock",
    category: "Planner",
    tintable: true,
    defaultColor: "#ea580c",
    defaultWidth: 52,
    defaultHeight: 52,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><circle cx="30" cy="30" r="24" fill="{{FILL_LIGHT}}" stroke="{{PRIMARY}}" stroke-width="3"/><line x1="30" y1="30" x2="30" y2="16" stroke="{{DARK}}" stroke-width="3" stroke-linecap="round"/><line x1="30" y1="30" x2="41" y2="34" stroke="{{PRIMARY}}" stroke-width="2.8" stroke-linecap="round"/><circle cx="30" cy="30" r="3" fill="{{DARK}}"/></svg>`,
  },
];

export function getStickerById(id: string): StickerDefinition | undefined {
  return BUILTIN_STICKERS.find((s) => s.id === id);
}
