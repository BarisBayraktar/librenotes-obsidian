/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getInkEffectDef } from "../ink/BrushEngine";
import type { BrushType, InkEffect } from "../types/ink";
import type { FolderIconId } from "../types/settings";

/**
 * Crisp monochrome & branded vector SVG icons for LibreNotes UI.
 * Uses DOMParser safely (zero innerHTML) so icons stay sharp across every OS, DPI,
 * and Obsidian dark/light theme without inconsistent OS emojis.
 */

/** Official LibreNotes emblem (faceted Obsidian crystal + open notebook + centered vertical stylus) */
export const LIBRENOTES_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">
  <defs>
    <linearGradient id="lnLogoBarrel" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#a855f7"/>
      <stop offset="55%" stop-color="#9333ea"/>
      <stop offset="100%" stop-color="#7e22ce"/>
    </linearGradient>
    <linearGradient id="lnLogoCover" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#a855f7"/>
      <stop offset="100%" stop-color="#7e22ce"/>
    </linearGradient>
    <linearGradient id="lnLogoFacetLight" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#c084fc"/>
      <stop offset="100%" stop-color="#9333ea"/>
    </linearGradient>
    <linearGradient id="lnLogoFacetDark" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#7e22ce"/>
      <stop offset="100%" stop-color="#581c87"/>
    </linearGradient>
  </defs>
  <!-- Faceted Purple Obsidian Crystal peeking behind the open book -->
  <g stroke="#111322" stroke-width="2.4" stroke-linejoin="round">
    <!-- Left crystal wing -->
    <polygon points="44,12 23,29 35,33 44,21" fill="url(#lnLogoFacetLight)"/>
    <polygon points="44,21 35,33 38,47 44,47" fill="#8b5cf6"/>
    <polygon points="23,29 35,33 38,47 26,44" fill="url(#lnLogoFacetDark)"/>
    <!-- Right crystal wing -->
    <polygon points="56,12 77,29 65,33 56,21" fill="url(#lnLogoFacetLight)"/>
    <polygon points="56,21 65,33 62,47 56,47" fill="#8b5cf6"/>
    <polygon points="77,29 65,33 62,47 74,44" fill="url(#lnLogoFacetDark)"/>
  </g>
  <!-- Open Notebook Outer Purple Hardcover -->
  <path d="M8 50 C8 47.5 10 46 12.5 46 L87.5 46 C90 46 92 47.5 92 50 L92 85.5 C92 88.2 89.8 90.2 87 90.2 L58 90.2 C54.5 90.2 52.5 93.8 50 93.8 C47.5 93.8 45.5 90.2 42 90.2 L13 90.2 C10.2 90.2 8 88.2 8 85.5 Z" fill="url(#lnLogoCover)" stroke="#111322" stroke-width="2.2" stroke-linejoin="round"/>
  <!-- Open Notebook Page Stack (Crisp White Outer Frame) -->
  <path d="M13 42.5 C13 40.5 14.5 39.2 16.5 39.2 L20 39.2 C20 37.2 21.6 36 23.8 36.2 C33 36.8 41.5 39.5 47 44.5 L53 44.5 C58.5 39.5 67 36.8 76.2 36.2 C78.4 36 80 37.2 80 39.2 L83.5 39.2 C85.5 39.2 87 40.5 87 42.5 L87 80.5 C87 82.4 85.4 83.8 83.4 83.8 C71.5 83.5 60.5 84.8 50 88.8 C39.5 84.8 28.5 83.5 16.6 83.8 C14.6 83.8 13 82.4 13 80.5 Z" fill="#ffffff" stroke="#111322" stroke-width="2.6" stroke-linejoin="round"/>
  <!-- Inner Purple Page-Depth Accent Layer -->
  <path d="M16.5 43.2 L19.8 43.2 L19.8 74.5 C29.5 74.6 38.5 76.6 46 81.2 L46 83.2 C36.5 80.6 26.8 80 16.5 80.2 Z" fill="#8b5cf6"/>
  <path d="M83.5 43.2 L80.2 43.2 L80.2 74.5 C70.5 74.6 61.5 76.6 54 81.2 L54 83.2 C63.5 80.6 73.2 80 83.5 80.2 Z" fill="#8b5cf6"/>
  <!-- Crisp White Open Left & Right Pages -->
  <path d="M22.2 39.6 C31.5 40.4 38.8 43.2 43.8 47.6 L43.8 78.6 C37.2 74.4 29.8 72.8 22.2 72.5 Z" fill="#ffffff" stroke="#111322" stroke-width="2.6" stroke-linejoin="round"/>
  <path d="M77.8 39.6 C68.5 40.4 61.2 43.2 56.2 47.6 L56.2 78.6 C62.8 74.4 70.2 72.8 77.8 72.5 Z" fill="#ffffff" stroke="#111322" stroke-width="2.6" stroke-linejoin="round"/>
  <!-- Centered Vertical Stylus / S Pen (Dark Outer Separation + White Rim + Purple Barrel) -->
  <g>
    <!-- Dark halo separating stylus from book & crystal -->
    <path d="M50 6.5 L55.8 21.5 L55.8 75.5 C55.8 79.4 53.2 82.4 50 82.4 C46.8 82.4 44.2 79.4 44.2 75.5 L44.2 21.5 Z" fill="#111322" stroke="#111322" stroke-width="4.4" stroke-linejoin="round"/>
    <!-- White stylus shell & nib -->
    <path d="M50 6.5 L55.6 21.5 L55.6 75.5 C55.6 79.2 53.1 82 50 82 C46.9 82 44.4 79.2 44.4 75.5 L44.4 21.5 Z" fill="#ffffff" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
    <!-- Purple tapered nib cone -->
    <polygon points="50,11.5 53.5,20.5 46.5,20.5" fill="url(#lnLogoBarrel)"/>
    <!-- Purple stylus barrel -->
    <path d="M46.1 22.4 L53.9 22.4 L53.9 75.3 C53.9 77.8 52.2 79.8 50 79.8 C47.8 79.8 46.1 77.8 46.1 75.3 Z" fill="url(#lnLogoBarrel)"/>
    <!-- Iconic white side barrel button pill -->
    <rect x="48.35" y="29.5" width="3.3" height="14.5" rx="1.65" fill="#ffffff"/>
    <!-- Tail trim bands -->
    <rect x="46.1" y="69.2" width="7.8" height="1.8" fill="#ffffff"/>
    <rect x="46.1" y="73.2" width="7.8" height="1.8" fill="#ffffff"/>
  </g>
</svg>`;

/** Monochrome ribbon variant for Obsidian's left sidebar ribbon (uses currentColor) */
export const LIBRENOTES_RIBBON_ICON_INNER = `<polyline points="42,16 24,31 26,39" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><polyline points="58,16 76,31 74,39" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><path d="M12 47 L12 84 C26 84 39 85 50 90 C61 85 74 84 88 84 L88 47" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linejoin="round" stroke-linecap="round"/><path d="M21 40 C31 41 38 43 43 48 L43 76 C36 73 29 72 21 72 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/><path d="M79 40 C69 41 62 43 57 48 L57 76 C64 73 71 72 79 72 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/><path d="M50 8 L56 22 L56 75 C56 79 53.3 82 50 82 C46.7 82 44 79 44 75 L44 22 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/><line x1="50" y1="31" x2="50" y2="43" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/>`;

export type IconName =
  | "logo"
  | "library"
  | "pages"
  | "bookmark"
  | "bookmark-filled"
  | "undo"
  | "redo"
  | "back"
  | "forward"
  | "mic"
  | "stop"
  | "headphones"
  | "search"
  | "history"
  | "trainer"
  | "export"
  | "pen"
  | "fountain"
  | "ballpoint"
  | "felt"
  | "brush"
  | "pencil"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "shapes"
  | "ruler"
  | "laser"
  | "add-space"
  | "text"
  | "text-select"
  | "sticky"
  | "tape"
  | "sticker"
  | "wikilink"
  | "hand"
  | "read"
  | "palm"
  | "pdf-links"
  | "plus"
  | "minus"
  | "chevron-left"
  | "chevron-right"
  | "folder"
  | "folder-plus"
  | "folder-move"
  | "star"
  | "star-filled"
  | "clock"
  | "trash"
  | "grid"
  | "list"
  | "import"
  | "duplicate"
  | "rotate"
  | "sparkles"
  | "refresh"
  | "sort"
  | "settings"
  | "check"
  | "file"
  | "upload"
  | "palette"
  | "keyboard"
  | "scan"
  | "users"
  | "wrench"
  | "bug"
  | "lightbulb"
  | "calculator"
  | "sigma"
  | "sliders"
  | "edit"
  | "presentation"
  | "spotlight"
  | "video"
  | "shuffle"
  | "image"
  | "stamp";

const STROKE_ATTRS = `fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"`;

const ICON_PATHS: Record<Exclude<IconName, "logo">, string> = {
  stamp: `<path d="M9 3h6v4l-1.5 5h-3L9 7z"/><path d="M4 15h16v3H4z"/><line x1="6" y1="21" x2="18" y2="21"/>`,
  shuffle: `<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>`,
  image: `<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>`,
  library: `<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>`,
  pages: `<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/>`,
  bookmark: `<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>`,
  "bookmark-filled": `<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" fill="currentColor"/>`,
  undo: `<path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>`,
  redo: `<path d="M15 14l5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>`,
  back: `<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>`,
  forward: `<path d="M5 12h14"/><path d="M12 5l7 7-7 7"/>`,
  mic: `<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>`,
  headphones: `<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>`,
  search: `<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>`,
  history: `<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>`,
  trainer: `<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="M19 12v4"/><path d="M17 14h4"/>`,
  export: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>`,
  pen: `<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/>`,
  fountain: `<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="1.8"/>`,
  ballpoint: `<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="M15 5l4 4"/>`,
  felt: `<path d="M18 2l4 4-11 11-5 1 1-5Z"/><path d="M14 6l4 4"/><path d="M5 19l2-2"/>`,
  brush: `<path d="M9.06 11.9l8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08"/><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z"/>`,
  pencil: `<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="M15 5l4 4"/><path d="M5 15l4 4"/>`,
  highlighter: `<path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>`,
  eraser: `<path d="M20 20H7L3 16a2 2 0 0 1 0-2.83L13.17 3a2 2 0 0 1 2.83 0L21 8a2 2 0 0 1 0 2.83L11.83 20"/><path d="M9.5 6.5l8 8"/>`,
  lasso: `<path d="M7 22a5 5 0 0 1-2-4"/><path d="M3.3 14A6.8 6.8 0 0 1 2 10c0-4.4 4.5-8 10-8s10 3.6 10 8-4.5 8-10 8a12 12 0 0 1-5-1"/><circle cx="5" cy="16" r="2"/>`,
  shapes: `<circle cx="8" cy="8" r="4.5"/><rect x="12.5" y="12.5" width="8" height="8" rx="1.2"/><path d="M16.5 3.5l4 6.5h-8z"/>`,
  ruler: `<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0Z"/><path d="M14.5 12.5l2-2"/><path d="M11.5 9.5l2-2"/><path d="M8.5 6.5l2-2"/><path d="M17.5 15.5l2-2"/>`,
  laser: `<path d="M3 21l9-9"/><circle cx="15.5" cy="8.5" r="2.2" fill="currentColor"/><path d="M15.5 2.5v2"/><path d="M21.5 8.5h-2"/><path d="M19.8 4.2l-1.4 1.4"/><path d="M19.8 12.8l-1.4-1.4"/>`,
  "add-space": `<path d="M12 3v18"/><path d="M8 7l4-4 4 4"/><path d="M8 17l4 4 4-4"/><line x1="4" y1="12" x2="20" y2="12" stroke-dasharray="2 2"/>`,
  "text-select": `<path d="M4 4h2M18 4h2M4 20h2M18 20h2"/><line x1="4" y1="9" x2="13" y2="9"/><line x1="4" y1="15" x2="11" y2="15"/><path d="M15 7h4M15 17h4M17 7v10"/>`,
  text: `<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>`,
  sticky: `<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><polyline points="14 3 14 9 20 9"/>`,
  tape: `<rect x="3" y="8" width="18" height="8" rx="1.5"/><path d="M7 8v8"/><path d="M17 8v8"/><path d="M10.5 12h3"/>`,
  sticker: `<path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M14 3v4a2 2 0 0 0 2 2h4"/><path d="M8 13h.01"/><path d="M16 13h.01"/><path d="M10 16s.8 1 2 1c1.3 0 2-1 2-1"/>`,
  wikilink: `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`,
  hand: `<path d="M18 11V6a2 2 0 0 0-4 0v4"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.7-2.4L3.3 15a2 2 0 0 1 3-2.6L8 14"/>`,
  read: `<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>`,
  palm: `<path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.5 0-4.2-.8-5.5-2.2"/><line x1="2" y1="2" x2="22" y2="22"/>`,
  "pdf-links": `<circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>`,
  plus: `<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>`,
  minus: `<line x1="5" y1="12" x2="19" y2="12"/>`,
  "chevron-left": `<polyline points="15 18 9 12 15 6"/>`,
  "chevron-right": `<polyline points="9 18 15 12 9 6"/>`,
  folder: `<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>`,
  "folder-plus": `<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>`,
  "folder-move": `<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M9 14h6"/><path d="M12 11l3 3-3 3"/>`,
  star: `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`,
  "star-filled": `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>`,
  trash: `<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>`,
  grid: `<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>`,
  list: `<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>`,
  import: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>`,
  duplicate: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`,
  rotate: `<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>`,
  sparkles: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 3l.8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8Z"/>`,
  refresh: `<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>`,
  sort: `<path d="M3 8l4-4 4 4"/><path d="M7 4v16"/><path d="M21 16l-4 4-4-4"/><path d="M17 20V4"/>`,
  settings: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
  check: `<polyline points="20 6 9 17 4 12"/>`,
  file: `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>`,
  upload: `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 12 15 15"/>`,
  palette: `<circle cx="13.5" cy="6.5" r="1" fill="currentColor"/><circle cx="17.5" cy="10.5" r="1" fill="currentColor"/><circle cx="8.5" cy="7.5" r="1" fill="currentColor"/><circle cx="6.5" cy="12.5" r="1" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z"/>`,
  keyboard: `<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>`,
  scan: `<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/>`,
  users: `<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>`,
  wrench: `<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>`,
  bug: `<path d="M8 2l1.88 1.88"/><path d="M14.12 3.88L16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>`,
  lightbulb: `<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>`,
  calculator: `<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="16" y1="14" x2="16" y2="18"/><line x1="8" y1="10" x2="8.01" y2="10"/><line x1="12" y1="10" x2="12.01" y2="10"/><line x1="16" y1="10" x2="16.01" y2="10"/><line x1="8" y1="14" x2="8.01" y2="14"/><line x1="12" y1="14" x2="12.01" y2="14"/><line x1="8" y1="18" x2="8.01" y2="18"/><line x1="12" y1="18" x2="12.01" y2="18"/>`,
  sigma: `<path d="M18 7V4H6l6 8-6 8h12v-3"/>`,
  sliders: `<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>`,
  edit: `<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>`,
  presentation: `<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><path d="M7 11l3-3 2 2 5-5"/>`,
  spotlight: `<circle cx="12" cy="12" r="8" stroke-dasharray="3 2.5"/><circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>`,
  video: `<rect x="2" y="6" width="14" height="12" rx="2"/><polygon points="22 8 16 12 22 16 22 8"/>`,
};

export function getIconSvg(name: IconName, size = 18): string {
  if (name === "logo") {
    return LIBRENOTES_LOGO_SVG.replace(
      "<svg ",
      `<svg width="${size}" height="${size}" class="ln-svg-icon ln-svg-logo" `,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" ${STROKE_ATTRS} class="ln-svg-icon">${ICON_PATHS[name]}</svg>`;
}

/**
 * Safely appends a crisp vector SVG icon to `parent` without ever using `innerHTML`.
 */
export function appendIcon(parent: HTMLElement, name: IconName, size = 18): HTMLElement {
  const wrap = parent.createSpan({ cls: "ln-ico" });
  const parser = new DOMParser();
  const doc = parser.parseFromString(getIconSvg(name, size), "image/svg+xml");
  const svg = doc.documentElement;
  if (svg && svg.nodeName.toLowerCase() === "svg") {
    wrap.appendChild(activeDocument.importNode(svg, true));
  }
  return wrap;
}

let pen3dUidCounter = 0;

/**
 * Generates a tactile, shaded 3D horizontal pen/pencil/brush/highlighter SVG
 * for the floating Favorite Pens dock (pointing toward the page).
 */
export function get3dPenSvg(brush: BrushType, color: string, effect?: InkEffect): string {
  const uid = `ln3d_${++pen3dUidCounter}`;
  const eff = getInkEffectDef(effect);

  // Build ink fill (solid 3D shaded gradient OR multi-stop special effect gradient)
  const inkStops = eff
    ? eff.stops
        .map((c, i) => `<stop offset="${Math.round((i / Math.max(1, eff.stops.length - 1)) * 100)}%" stop-color="${c}"/>`)
        .join("")
    : `<stop offset="0%" stop-color="${color}"/><stop offset="55%" stop-color="${color}"/><stop offset="100%" stop-color="#090b10"/>`;

  const sparkleDots =
    effect === "galaxy"
      ? `<circle cx="11" cy="11" r="0.9" fill="#ffffff" opacity="0.95"/><circle cx="18" cy="15" r="0.7" fill="#bae6fd" opacity="0.9"/><circle cx="24" cy="10.5" r="0.8" fill="#f5d0fe" opacity="0.95"/><circle cx="31" cy="13.5" r="0.6" fill="#ffffff" opacity="0.9"/>`
      : effect === "maroon-black"
        ? `<circle cx="13" cy="11.5" r="0.7" fill="#fda4af" opacity="0.85"/><circle cx="22" cy="15" r="0.65" fill="#fecdd3" opacity="0.8"/><circle cx="29" cy="12" r="0.55" fill="#fda4af" opacity="0.9"/>`
        : "";

  const defs = `<defs>
    <linearGradient id="${uid}_ink" x1="0%" y1="0%" x2="100%" y2="100%">${inkStops}</linearGradient>
    <linearGradient id="${uid}_cyl" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.48"/>
      <stop offset="28%" stop-color="#ffffff" stop-opacity="0.10"/>
      <stop offset="68%" stop-color="#000000" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.45"/>
    </linearGradient>
    <linearGradient id="${uid}_metal" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="40%" stop-color="#cbd5e1"/>
      <stop offset="75%" stop-color="#64748b"/>
      <stop offset="100%" stop-color="#e2e8f0"/>
    </linearGradient>
    <linearGradient id="${uid}_gold" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="45%" stop-color="#eab308"/>
      <stop offset="80%" stop-color="#854d0e"/>
      <stop offset="100%" stop-color="#fde047"/>
    </linearGradient>
    <linearGradient id="${uid}_wood" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#fde6c4"/>
      <stop offset="55%" stop-color="#dfb17a"/>
      <stop offset="100%" stop-color="#a87643"/>
    </linearGradient>
    <filter id="${uid}_sh" x="-10%" y="-25%" width="125%" height="165%">
      <feDropShadow dx="0" dy="1.8" stdDeviation="1.4" flood-color="#000000" flood-opacity="0.48"/>
    </filter>
  </defs>`;

  let body: string;

  if (brush.startsWith("highlighter")) {
    // 3D Chunky Beveled Chisel Highlighter (visually unmistakable from pens!)
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="5" width="22" height="16" rx="3.5" fill="#1e2430"/>
      <rect x="4" y="6.5" width="16" height="13" rx="2" fill="url(#${uid}_ink)" opacity="0.92"/>
      <rect x="1" y="5" width="22" height="16" rx="3.5" fill="url(#${uid}_cyl)"/>
      <path d="M23 6.5 L30 8 L30 18 L23 19.5 Z" fill="#334155"/>
      <path d="M23 6.5 L30 8 L30 18 L23 19.5 Z" fill="url(#${uid}_cyl)"/>
      <path d="M30 8.5 L42 6.8 L44 16.8 L30 17.8 Z" fill="url(#${uid}_ink)"/>
      <path d="M30 8.5 L42 6.8 L42.5 11.2 L30 12.2 Z" fill="#ffffff" opacity="0.34"/>
      <path d="M42 6.8 L44 16.8" stroke="#ffffff" stroke-width="0.9" opacity="0.5"/>
    </g>`;
  } else if (brush === "pencil") {
    // 3D Hexagonal Graphite Pencil with shaded wood cone
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="7.5" width="24" height="11" rx="2" fill="#334155"/>
      <rect x="1" y="7.5" width="24" height="3.6" fill="#64748b" opacity="0.65"/>
      <rect x="1" y="14.9" width="24" height="3.6" fill="#0f172a" opacity="0.55"/>
      <rect x="3" y="10.8" width="19" height="4.4" fill="url(#${uid}_ink)" opacity="0.85"/>
      <polygon points="25,7.5 39,12.1 39,13.9 25,18.5" fill="url(#${uid}_wood)"/>
      <polygon points="37.5,11.6 44,13 37.5,14.4" fill="url(#${uid}_ink)"/>
      <line x1="26" y1="10.2" x2="36.5" y2="12.2" stroke="#ffffff" stroke-width="0.7" opacity="0.45"/>
    </g>`;
  } else if (brush === "brush") {
    // 3D Lacquered Calligraphy Brush with metallic ferrule & glossy bristle tip
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="7" width="20" height="12" rx="4" fill="url(#${uid}_ink)"/>
      <rect x="1" y="7" width="20" height="12" rx="4" fill="url(#${uid}_cyl)"/>
      ${sparkleDots}
      <rect x="20" y="7.5" width="7" height="11" rx="1" fill="url(#${uid}_metal)"/>
      <path d="M27 8.2 Q36 8.2 44.5 13 Q36 17.8 27 17.8 Z" fill="url(#${uid}_ink)"/>
      <path d="M28 9.6 Q35 9.8 41.5 12.6 Q35 12.2 28 12 Z" fill="#ffffff" opacity="0.38"/>
    </g>`;
  } else if (brush === "felt") {
    // 3D Bold Felt Marker with rounded bullet nib
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="6.5" width="22" height="13" rx="3.5" fill="url(#${uid}_ink)"/>
      <rect x="1" y="6.5" width="22" height="13" rx="3.5" fill="url(#${uid}_cyl)"/>
      ${sparkleDots}
      <path d="M23 7.5 L31 9 L31 17 L23 18.5 Z" fill="#e2e8f0"/>
      <path d="M23 7.5 L31 9 L31 17 L23 18.5 Z" fill="url(#${uid}_cyl)"/>
      <path d="M31 9.5 L38 9.5 C42 9.5 43.5 11.2 43.5 13 C43.5 14.8 42 16.5 38 16.5 L31 16.5 Z" fill="url(#${uid}_ink)"/>
      <path d="M32 10.6 L38.5 10.6 C40.5 10.6 41.5 11.3 41.8 12" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round" opacity="0.45" fill="none"/>
    </g>`;
  } else if (brush === "ballpoint") {
    // 3D Precision Ballpoint Pen with chrome cone & colored ink tip
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="7.5" width="23" height="11" rx="3.5" fill="url(#${uid}_ink)"/>
      <rect x="1" y="7.5" width="23" height="11" rx="3.5" fill="url(#${uid}_cyl)"/>
      ${sparkleDots}
      <rect x="23" y="7.8" width="2.5" height="10.4" fill="url(#${uid}_metal)"/>
      <polygon points="25.5,8 39.5,11.9 39.5,14.1 25.5,18" fill="url(#${uid}_metal)"/>
      <polygon points="39.5,12 44,13 39.5,14" fill="url(#${uid}_ink)"/>
      <circle cx="43.8" cy="13" r="1.2" fill="url(#${uid}_ink)"/>
    </g>`;
  } else {
    // 3D Sculpted Fountain Pen with gold ring & metallic split nib
    body = `<g filter="url(#${uid}_sh)">
      <rect x="1" y="6.8" width="21" height="12.4" rx="4" fill="url(#${uid}_ink)"/>
      <rect x="1" y="6.8" width="21" height="12.4" rx="4" fill="url(#${uid}_cyl)"/>
      ${sparkleDots}
      <rect x="21" y="6.8" width="3.2" height="12.4" rx="0.6" fill="url(#${uid}_gold)"/>
      <path d="M24.2 8.2 L32 8.8 L44.5 13 L32 17.2 L24.2 17.8 Z" fill="url(#${uid}_metal)"/>
      <path d="M35.5 10.2 L44.5 13 L35.5 15.8 Z" fill="url(#${uid}_ink)" opacity="0.88"/>
      <line x1="31" y1="13" x2="43.5" y2="13" stroke="#1e293b" stroke-width="0.9" stroke-linecap="round"/>
      <circle cx="31" cy="13" r="1.35" fill="#1e293b"/>
    </g>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="46" height="26" viewBox="0 0 46 26" class="ln-3d-pen-svg">${defs}${body}</svg>`;
}

/**
 * Safely appends a tactile 3D pen or highlighter vector graphic without using `innerHTML`.
 */
export function append3dPenIcon(
  parent: HTMLElement,
  brush: BrushType,
  color: string,
  effect?: InkEffect,
): HTMLElement {
  const wrap = parent.createSpan({ cls: "ln-3d-pen-wrap" });
  const parser = new DOMParser();
  const doc = parser.parseFromString(get3dPenSvg(brush, color, effect), "image/svg+xml");
  const svg = doc.documentElement;
  if (svg && svg.nodeName.toLowerCase() === "svg") {
    wrap.appendChild(activeDocument.importNode(svg, true));
  }
  return wrap;
}

export interface FolderIconOption {
  id: FolderIconId;
  label: string;
}

export const FOLDER_ICON_OPTIONS: FolderIconOption[] = [
  { id: "none", label: "None" },
  { id: "grad-cap", label: "University" },
  { id: "book", label: "Books" },
  { id: "atom", label: "Physics" },
  { id: "planet", label: "Astronomy" },
  { id: "telescope", label: "Observatory" },
  { id: "math", label: "Math" },
  { id: "code", label: "Code" },
  { id: "flask", label: "Lab" },
  { id: "brain", label: "Philosophy" },
  { id: "music", label: "Music" },
  { id: "briefcase", label: "Work" },
  { id: "calendar", label: "Planner" },
  { id: "star", label: "Starred" },
  { id: "heart", label: "Personal" },
  { id: "globe", label: "World" },
  { id: "camera", label: "Visuals" },
];

const FOLDER_ICON_PATHS: Record<Exclude<FolderIconId, "none">, string> = {
  "grad-cap": `<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.8 2.7 3 6 3s6-1.2 6-3v-5"/><line x1="22" y1="10" x2="22" y2="16"/>`,
  book: `<path d="M2 4h7a4 4 0 0 1 3 1.4A4 4 0 0 1 15 4h7v15h-7a3 3 0 0 0-3 2.5A3 3 0 0 0 9 19H2z"/><line x1="12" y1="5.4" x2="12" y2="21.5"/>`,
  atom: `<circle cx="12" cy="12" r="1.8" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/>`,
  planet: `<circle cx="12" cy="12" r="5.5"/><path d="M2.5 14.8c2.2 2.2 7.5 1.5 12.2-1.2 4.7-2.7 7.3-6.2 6.3-8.1-.7-1.3-3-1.4-5.9-.5"/>`,
  telescope: `<path d="M3 11l14-5 3 6-14 5z"/><line x1="12" y1="13" x2="7" y2="21"/><line x1="12" y1="13" x2="17" y2="21"/><line x1="12" y1="13" x2="12" y2="21"/>`,
  math: `<path d="M18 6V4H6l6 8-6 8h12v-2"/>`,
  code: `<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/><line x1="14" y1="4" x2="10" y2="20"/>`,
  flask: `<path d="M9 3h6"/><path d="M10 3v6l-5.5 9.2A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.8L14 9V3"/><line x1="7.5" y1="15" x2="16.5" y2="15"/>`,
  brain: `<path d="M9.5 4A3.5 3.5 0 0 0 6 7.5c0 .4.1.8.2 1.2A3.5 3.5 0 0 0 5 15a3.5 3.5 0 0 0 2 6 3 3 0 0 0 5-1.5V4.5A2.5 2.5 0 0 0 9.5 4z"/><path d="M14.5 4A3.5 3.5 0 0 1 18 7.5c0 .4-.1.8-.2 1.2A3.5 3.5 0 0 1 19 15a3.5 3.5 0 0 1-2 6 3 3 0 0 1-5-1.5V4.5A2.5 2.5 0 0 1 14.5 4z"/>`,
  music: `<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>`,
  briefcase: `<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><line x1="2" y1="13" x2="22" y2="13"/>`,
  calendar: `<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>`,
  star: `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`,
  heart: `<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>`,
  globe: `<circle cx="12" cy="12" r="9.5"/><line x1="2.5" y1="12" x2="21.5" y2="12"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19z"/>`,
  camera: `<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>`,
};

export function appendFolderIcon(parent: HTMLElement, id: FolderIconId, size = 28): HTMLElement | null {
  if (!id || id === "none") return null;
  const pathMarkup = FOLDER_ICON_PATHS[id];
  if (!pathMarkup) return null;
  const wrap = parent.createSpan({ cls: "ln-ico ln-folder-emblem" });
  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" ${STROKE_ATTRS} class="ln-svg-icon">${pathMarkup}</svg>`;
  const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml");
  const svg = doc.documentElement;
  if (svg && svg.nodeName.toLowerCase() === "svg") {
    wrap.appendChild(activeDocument.importNode(svg, true));
  }
  return wrap;
}
