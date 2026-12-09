/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface StickerDefinition {
  id: string;
  name: string;
  category:
    | "Astronomy & STEM"
    | "Torn Papers"
    | "Study & Callouts"
    | "Arrows & Diagrams"
    | "Planner";
  svg: string;
  defaultWidth: number;
  defaultHeight: number;
}

/**
 * 100% offline, zero-network built-in vector SVG sticker packs.
 */
export const BUILTIN_STICKERS: StickerDefinition[] = [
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
    id: "study-check",
    name: "Verified / Done",
    category: "Planner",
    defaultWidth: 48,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="#dcfce7" stroke="#16a34a" stroke-width="3"/><polyline points="19,33 28,42 46,22" fill="none" stroke="#15803d" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: "arrow-curved",
    name: "Curved Arrow",
    category: "Arrows & Diagrams",
    defaultWidth: 96,
    defaultHeight: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="M10 38 Q48 4 86 24" fill="none" stroke="#2563eb" stroke-width="3.5" stroke-linecap="round"/><polyline points="76,15 88,25 74,31" fill="none" stroke="#2563eb" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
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
    id: "torn-lined-paper",
    name: "Torn Lined Note",
    category: "Torn Papers",
    defaultWidth: 140,
    defaultHeight: 110,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 110"><path d="M6 6 H134 V94 L124 102 L112 95 L100 104 L88 96 L74 103 L60 95 L46 104 L32 95 L18 102 L6 96 Z" fill="#fdfbf3" stroke="#cbd5e1" stroke-width="1.2"/><line x1="14" y1="26" x2="126" y2="26" stroke="#cbd5e1" stroke-width="0.9"/><line x1="14" y1="44" x2="126" y2="44" stroke="#cbd5e1" stroke-width="0.9"/><line x1="14" y1="62" x2="126" y2="62" stroke="#cbd5e1" stroke-width="0.9"/><line x1="14" y1="80" x2="126" y2="80" stroke="#cbd5e1" stroke-width="0.9"/></svg>`,
  },
  {
    id: "torn-grid-paper",
    name: "Torn Grid Scrap",
    category: "Torn Papers",
    defaultWidth: 136,
    defaultHeight: 108,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 110"><path d="M8 8 H132 L128 24 L134 40 L127 58 L133 78 L129 98 L112 103 L94 96 L76 104 L54 97 L34 103 L10 98 Z" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/><path d="M24 8 V100 M44 8 V100 M64 8 V100 M84 8 V100 M104 8 V100 M124 8 V100 M8 28 H130 M8 48 H130 M8 68 H130 M8 88 H130" stroke="#e2e8f0" stroke-width="0.8"/></svg>`,
  },
  {
    id: "torn-kraft-paper",
    name: "Torn Kraft Scrap",
    category: "Torn Papers",
    defaultWidth: 132,
    defaultHeight: 96,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100"><path d="M10 10 L130 8 L134 86 L120 92 L106 84 L92 93 L74 85 L58 92 L40 84 L22 92 L8 86 Z" fill="#d6c2b0" stroke="#b0967f" stroke-width="1.2"/></svg>`,
  },
  {
    id: "callout-ribbon",
    name: "Section Banner",
    category: "Study & Callouts",
    defaultWidth: 160,
    defaultHeight: 40,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 44"><path d="M8 6 H172 L162 22 L172 38 H8 L18 22 Z" fill="#e0e7ff" stroke="#4f46e5" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  },
];

export function getStickerById(id: string): StickerDefinition | undefined {
  return BUILTIN_STICKERS.find((s) => s.id === id);
}
