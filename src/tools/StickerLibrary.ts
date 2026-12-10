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
