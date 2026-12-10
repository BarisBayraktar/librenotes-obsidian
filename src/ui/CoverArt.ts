/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { CoverStyle, NotebookCover } from "../types/notebook";
import { escapeXml } from "../utils/sanitize";

export type CoverCategory =
  | "Astro & Cosmos"
  | "Marble"
  | "Composition"
  | "Band"
  | "Horizon"
  | "Grids & Gradients"
  | "Classic Leather"
  | "Botanical & Art"
  | "Custom";

export interface CoverCatalogItem {
  style: CoverStyle;
  label: string;
  category: CoverCategory;
  bg: string;
  spine: string;
  accent: string;
  lightText: boolean;
}

export const COVER_CATALOG: CoverCatalogItem[] = [
  // ─── Astro & Cosmos Pack (Original Astrophysics Vector Art) ───────────────
  { style: "astro-nebula", label: "Carina Nebula", category: "Astro & Cosmos", bg: "#0b1026", spine: "#1e1b4b", accent: "#c084fc", lightText: true },
  { style: "astro-constellations", label: "Star Chart & Orion", category: "Astro & Cosmos", bg: "#09152b", spine: "#0f294a", accent: "#7dd3fc", lightText: true },
  { style: "astro-blackhole", label: "Event Horizon", category: "Astro & Cosmos", bg: "#07070c", spine: "#1f1209", accent: "#fb923c", lightText: true },
  { style: "astro-saturn", label: "Ringed Saturn", category: "Astro & Cosmos", bg: "#111827", spine: "#1e3a5f", accent: "#38bdf8", lightText: true },
  { style: "astro-eclipse", label: "Total Solar Eclipse", category: "Astro & Cosmos", bg: "#090b12", spine: "#27272a", accent: "#fde047", lightText: true },
  { style: "astro-milkyway", label: "Milky Way Ridge", category: "Astro & Cosmos", bg: "#0d1326", spine: "#312e81", accent: "#818cf8", lightText: true },
  { style: "astro-cosmic-latte", label: "Cosmic Latte Stars", category: "Astro & Cosmos", bg: "#fff8e7", spine: "#a16207", accent: "#78350f", lightText: false },
  { style: "astro-hr-diagram", label: "H-R Diagram", category: "Astro & Cosmos", bg: "#0f172a", spine: "#1e293b", accent: "#f472b6", lightText: true },
  { style: "astro-lunar-phases", label: "Lunar Phases", category: "Astro & Cosmos", bg: "#0b1020", spine: "#1e293b", accent: "#e2e8f0", lightText: true },
  { style: "astro-red-giant", label: "Crimson Supernova", category: "Astro & Cosmos", bg: "#120409", spine: "#4c0519", accent: "#fb7185", lightText: true },

  // ─── Noteshelf-Style Composition Pack ─────────────────────────────────────
  { style: "composition-cobalt", label: "Cobalt Composition", category: "Composition", bg: "#4a78c2", spine: "#2e5494", accent: "#ffffff", lightText: false },
  { style: "composition-obsidian", label: "Classic Black Comp.", category: "Composition", bg: "#2b2d31", spine: "#17181c", accent: "#ffffff", lightText: false },
  { style: "composition-crimson", label: "Crimson Composition", category: "Composition", bg: "#c24b4b", spine: "#8c2b2b", accent: "#ffffff", lightText: false },
  { style: "composition-emerald", label: "Emerald Composition", category: "Composition", bg: "#3f9c60", spine: "#266e40", accent: "#ffffff", lightText: false },
  { style: "composition-gold", label: "Gold Composition", category: "Composition", bg: "#d9a528", spine: "#9c7314", accent: "#ffffff", lightText: false },
  { style: "composition-violet", label: "Royal Violet Comp.", category: "Composition", bg: "#6d4ab8", spine: "#492c8a", accent: "#ffffff", lightText: false },
  { style: "composition-teal", label: "Deep Teal Comp.", category: "Composition", bg: "#2b8a8c", spine: "#195c5e", accent: "#ffffff", lightText: false },
  { style: "composition-rose", label: "Dusty Rose Comp.", category: "Composition", bg: "#b85d7a", spine: "#823850", accent: "#ffffff", lightText: false },
  { style: "composition-midnight", label: "Midnight Navy Comp.", category: "Composition", bg: "#1e325c", spine: "#101d3b", accent: "#ffffff", lightText: false },

  // ─── Marble Wrap-Label Pack (Organic Speckled Marble + Flush-Right Paper Label) ──
  { style: "marble-coral", label: "Coral Marble", category: "Marble", bg: "#d18074", spine: "#ba6d61", accent: "#f4f2ee", lightText: false },
  { style: "marble-obsidian", label: "Classic Black Marble", category: "Marble", bg: "#26282e", spine: "#14161a", accent: "#f4f2ee", lightText: false },
  { style: "marble-sage", label: "Sage Marble", category: "Marble", bg: "#739482", spine: "#587867", accent: "#f4f2ee", lightText: false },
  { style: "marble-cobalt", label: "Cobalt Marble", category: "Marble", bg: "#4a73b8", spine: "#355894", accent: "#f4f2ee", lightText: false },
  { style: "marble-lavender", label: "Lavender Marble", category: "Marble", bg: "#9380b5", spine: "#746296", accent: "#f4f2ee", lightText: false },
  { style: "marble-maroon", label: "Maroon Marble", category: "Marble", bg: "#7d2438", spine: "#591525", accent: "#f4f2ee", lightText: false },
  { style: "marble-mustard", label: "Ochre Marble", category: "Marble", bg: "#c99738", spine: "#a37622", accent: "#f4f2ee", lightText: false },
  { style: "marble-teal", label: "Aegean Teal Marble", category: "Marble", bg: "#3b828a", spine: "#286169", accent: "#f4f2ee", lightText: false },
  { style: "marble-rose", label: "Blush Rose Marble", category: "Marble", bg: "#c47d94", spine: "#9e5c72", accent: "#f4f2ee", lightText: false },
  { style: "marble-navy", label: "Midnight Navy Marble", category: "Marble", bg: "#24375c", spine: "#162440", accent: "#f4f2ee", lightText: false },

  // ─── Band Pack (Moleskine Elastic Band) ───────────────────────────────────
  { style: "band-terracotta", label: "Terracotta Band", category: "Band", bg: "#cf7d52", spine: "#a65e38", accent: "#f4d6b0", lightText: true },
  { style: "band-slate", label: "Mauve Slate Band", category: "Band", bg: "#968da3", spine: "#736b80", accent: "#e2dce8", lightText: true },
  { style: "band-sage", label: "Sage Band", category: "Band", bg: "#5b8a82", spine: "#426962", accent: "#e8e4a8", lightText: true },
  { style: "band-plum", label: "Dusty Plum Band", category: "Band", bg: "#965d73", spine: "#704254", accent: "#d8a9bc", lightText: true },
  { style: "band-midnight", label: "Midnight Gold Band", category: "Band", bg: "#1e293b", spine: "#0f172a", accent: "#fbbf24", lightText: true },
  { style: "band-charcoal", label: "Obsidian Silver Band", category: "Band", bg: "#26282e", spine: "#14161a", accent: "#cbd5e1", lightText: true },
  { style: "band-maroon", label: "Maroon Rose Band", category: "Band", bg: "#6b182e", spine: "#420c1b", accent: "#fda4af", lightText: true },
  { style: "band-mustard", label: "Ochre Cream Band", category: "Band", bg: "#c9972e", spine: "#966d18", accent: "#fef3c7", lightText: true },
  { style: "band-forest", label: "Pine Mint Band", category: "Band", bg: "#275243", spine: "#18382d", accent: "#a7f3d0", lightText: true },
  { style: "band-ocean", label: "Aegean Sand Band", category: "Band", bg: "#2e6385", spine: "#1c435c", accent: "#e7d8c5", lightText: true },
  { style: "band-black-maroon", label: "Black & Maroon Band", category: "Band", bg: "#141519", spine: "#090a0d", accent: "#881337", lightText: true },
  { style: "band-black-red", label: "Black & Red Band", category: "Band", bg: "#141519", spine: "#090a0d", accent: "#dc2626", lightText: true },

  // ─── Horizon Pack (Layered Color Stripes) ─────────────────────────────────
  { style: "horizon-dawn", label: "Dawn Horizon", category: "Horizon", bg: "#95bdc0", spine: "#63727a", accent: "#e36d78", lightText: false },
  { style: "horizon-twilight", label: "Twilight Horizon", category: "Horizon", bg: "#ebdada", spine: "#727b94", accent: "#424a5e", lightText: false },
  { style: "horizon-ocean", label: "Sunset Ocean", category: "Horizon", bg: "#d68265", spine: "#557178", accent: "#2d6878", lightText: true },
  { style: "horizon-desert", label: "Sahara Dunes", category: "Horizon", bg: "#f3d5a5", spine: "#9c4a2d", accent: "#d97736", lightText: false },
  { style: "horizon-nordic", label: "Nordic Fjord", category: "Horizon", bg: "#cbd5e1", spine: "#1e3a5f", accent: "#475569", lightText: false },
  { style: "horizon-sakura", label: "Kyoto Blossom", category: "Horizon", bg: "#fbcfe8", spine: "#581c4f", accent: "#be185d", lightText: false },
  { style: "horizon-emerald", label: "Emerald Valley", category: "Horizon", bg: "#a7f3d0", spine: "#064e3b", accent: "#059669", lightText: false },
  { style: "horizon-crimson", label: "Crimson Dusk", category: "Horizon", bg: "#4c0519", spine: "#1f050d", accent: "#e11d48", lightText: true },

  // ─── Grids & Gradients Pack ───────────────────────────────────────────────
  { style: "grid-olive", label: "Olive Graph", category: "Grids & Gradients", bg: "#9da372", spine: "#d6d1b1", accent: "#f5f2e6", lightText: false },
  { style: "grid-indigo", label: "Indigo Red Grid", category: "Grids & Gradients", bg: "#273459", spine: "#c93b3b", accent: "#f8fafc", lightText: true },
  { style: "grid-charcoal", label: "Obsidian Graph", category: "Grids & Gradients", bg: "#1c1f26", spine: "#38bdf8", accent: "#e2e8f0", lightText: true },
  { style: "grid-blush", label: "Blush Cream Grid", category: "Grids & Gradients", bg: "#e8c4c8", spine: "#9d4459", accent: "#4a1c26", lightText: false },
  { style: "gradient-aurora", label: "Aurora Gradient", category: "Grids & Gradients", bg: "#67e8f9", spine: "#0e7490", accent: "#164e63", lightText: false },
  { style: "gradient-nebula", label: "Violet Nebula Grad.", category: "Grids & Gradients", bg: "#c084fc", spine: "#6d28d9", accent: "#ffffff", lightText: true },
  { style: "gradient-sunset", label: "Amber Rose Grad.", category: "Grids & Gradients", bg: "#fb923c", spine: "#9f1239", accent: "#ffffff", lightText: true },
  { style: "gradient-midnight", label: "Deep Ocean Grad.", category: "Grids & Gradients", bg: "#1d4ed8", spine: "#0f172a", accent: "#e0f2fe", lightText: true },
  { style: "gradient-forest", label: "Jade Mist Grad.", category: "Grids & Gradients", bg: "#34d399", spine: "#065f46", accent: "#ffffff", lightText: true },

  // ─── Classic Leather & Minimal ────────────────────────────────────────────
  { style: "leather-navy", label: "Navy Leather", category: "Classic Leather", bg: "#1e3a5f", spine: "#11223a", accent: "#38bdf8", lightText: true },
  { style: "leather-burgundy", label: "Burgundy Leather", category: "Classic Leather", bg: "#5c1a2a", spine: "#3b0e19", accent: "#fda4af", lightText: true },
  { style: "leather-forest", label: "Forest Leather", category: "Classic Leather", bg: "#1b4332", spine: "#0f291e", accent: "#6ee7b7", lightText: true },
  { style: "leather-espresso", label: "Espresso Leather", category: "Classic Leather", bg: "#432818", spine: "#26150c", accent: "#d4a373", lightText: true },
  { style: "leather-obsidian", label: "Obsidian Leather", category: "Classic Leather", bg: "#18181b", spine: "#09090b", accent: "#a1a1aa", lightText: true },
  { style: "leather-cognac", label: "Cognac Leather", category: "Classic Leather", bg: "#9c5221", spine: "#6b3412", accent: "#fde68a", lightText: true },
  { style: "blueprint-grid", label: "Blueprint Grid", category: "Classic Leather", bg: "#1d4ed8", spine: "#1e3a8a", accent: "#93c5fd", lightText: true },
  { style: "linen-sand", label: "Warm Linen", category: "Classic Leather", bg: "#d6ccc2", spine: "#a68a64", accent: "#5e4630", lightText: false },

  // ─── Botanical & Art Pack ─────────────────────────────────────────────────
  { style: "art-botanical-sage", label: "Sage Botanical", category: "Botanical & Art", bg: "#e6ece5", spine: "#3f5e4d", accent: "#2f4f3e", lightText: false },
  { style: "art-terrazzo", label: "Warm Terrazzo", category: "Botanical & Art", bg: "#f5efe6", spine: "#b5654d", accent: "#3b4252", lightText: false },
  { style: "art-bauhaus", label: "Bauhaus Geometry", category: "Botanical & Art", bg: "#f4f1ea", spine: "#1e293b", accent: "#dc2626", lightText: false },
  { style: "art-waves", label: "Seigaiha Waves", category: "Botanical & Art", bg: "#13293d", spine: "#0b1926", accent: "#7dd3fc", lightText: true },
  { style: "art-arch", label: "Terracotta Arch", category: "Botanical & Art", bg: "#efe5dc", spine: "#8c4a32", accent: "#c76d4f", lightText: false },
  { style: "art-sunburst", label: "Art Deco Sunburst", category: "Botanical & Art", bg: "#121826", spine: "#090d16", accent: "#f5c542", lightText: true },

  { style: "custom", label: "Custom Cover", category: "Custom", bg: "#1e293b", spine: "#0f172a", accent: "#38bdf8", lightText: true },
];

export function getCoverCatalogItem(style: CoverStyle): CoverCatalogItem {
  return (
    COVER_CATALOG.find((c) => c.style === style) ??
    COVER_CATALOG.find((c) => c.style === "astro-constellations")!
  );
}

/**
 * Generates crisp, 100% offline procedural vector SVG artwork for any notebook cover
 * (including Astro & Cosmos, Composition, Band, Horizon, Grids, Gradients, and Custom covers).
 */
export function generateCoverSvg(cover: NotebookCover, title?: string): string {
  const item = getCoverCatalogItem(cover.style);
  const bg = cover.style === "custom" && cover.customColor ? cover.customColor : item.bg;
  const spine = cover.style === "custom" && cover.customSpineColor ? cover.customSpineColor : item.spine;
  const accent = cover.accentColor || item.accent;
  const uid = `cv_${cover.style.replace(/[^a-z0-9]/gi, "")}`;

  let art = "";

  switch (cover.style) {
    case "astro-nebula":
      art = `
        <defs>
          <radialGradient id="${uid}g1" cx="65%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#c084fc" stop-opacity="0.72"/>
            <stop offset="45%" stop-color="#4f46e5" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#0b1026" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="${uid}g2" cx="35%" cy="72%" r="55%">
            <stop offset="0%" stop-color="#f472b6" stop-opacity="0.55"/>
            <stop offset="60%" stop-color="#0ea5e9" stop-opacity="0.25"/>
            <stop offset="100%" stop-color="#0b1026" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="180" height="240" fill="${bg}"/>
        <rect width="180" height="240" fill="url(#${uid}g1)"/>
        <rect width="180" height="240" fill="url(#${uid}g2)"/>
        ${starfieldSvg("#ffffff", 28)}
      `;
      break;

    case "astro-constellations":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <circle cx="96" cy="126" r="68" fill="none" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="0.9" stroke-dasharray="3 3"/>
        <circle cx="96" cy="126" r="42" fill="none" stroke="#38bdf8" stroke-opacity="0.18" stroke-width="0.8"/>
        <!-- Orion Constellation -->
        <polyline points="62,62 128,74 106,120 88,125 72,130 62,62" fill="none" stroke="#7dd3fc" stroke-opacity="0.65" stroke-width="1.1"/>
        <polyline points="106,120 132,178 66,184 72,130" fill="none" stroke="#7dd3fc" stroke-opacity="0.65" stroke-width="1.1"/>
        <circle cx="62" cy="62" r="3.4" fill="#fb923c"/>
        <circle cx="128" cy="74" r="2.6" fill="#bae6fd"/>
        <circle cx="72" cy="130" r="2.4" fill="#ffffff"/>
        <circle cx="88" cy="125" r="2.4" fill="#ffffff"/>
        <circle cx="106" cy="120" r="2.4" fill="#ffffff"/>
        <circle cx="66" cy="184" r="3.2" fill="#93c5fd"/>
        <circle cx="132" cy="178" r="2.5" fill="#e0f2fe"/>
        ${starfieldSvg("#e0f2fe", 22)}
      `;
      break;

    case "astro-blackhole":
      art = `
        <defs>
          <radialGradient id="${uid}bh" cx="54%" cy="54%" r="48%">
            <stop offset="22%" stop-color="#000000" stop-opacity="1"/>
            <stop offset="30%" stop-color="#f97316" stop-opacity="0.95"/>
            <stop offset="48%" stop-color="#ea580c" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#07070c" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="180" height="240" fill="${bg}"/>
        ${starfieldSvg("#fed7aa", 18)}
        <circle cx="98" cy="128" r="64" fill="url(#${uid}bh)"/>
        <ellipse cx="98" cy="128" rx="68" ry="15" fill="none" stroke="#fb923c" stroke-width="4" stroke-opacity="0.85" transform="rotate(-14 98 128)"/>
        <ellipse cx="98" cy="128" rx="58" ry="11" fill="none" stroke="#fef08a" stroke-width="2" stroke-opacity="0.9" transform="rotate(-14 98 128)"/>
        <circle cx="98" cy="128" r="22" fill="#000000" stroke="#fdba74" stroke-width="1.4"/>
      `;
      break;

    case "astro-saturn":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${starfieldSvg("#e2e8f0", 24)}
        <ellipse cx="98" cy="134" rx="64" ry="18" fill="none" stroke="#7dd3fc" stroke-width="6" stroke-opacity="0.55" transform="rotate(-20 98 134)"/>
        <circle cx="98" cy="130" r="30" fill="#3b82f6"/>
        <path d="M68 126 Q98 136 128 124" fill="none" stroke="#93c5fd" stroke-width="3" stroke-opacity="0.7"/>
        <path d="M70 138 Q98 148 126 136" fill="none" stroke="#1d4ed8" stroke-width="3" stroke-opacity="0.7"/>
        <path d="M40 154 Q98 164 156 114" fill="none" stroke="#bae6fd" stroke-width="4.5" stroke-linecap="round"/>
      `;
      break;

    case "astro-eclipse":
      art = `
        <defs>
          <radialGradient id="${uid}cor" cx="54%" cy="50%" r="44%">
            <stop offset="32%" stop-color="#fef08a" stop-opacity="0.95"/>
            <stop offset="52%" stop-color="#f59e0b" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="#090b12" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="180" height="240" fill="${bg}"/>
        ${starfieldSvg("#fef9c3", 20)}
        <circle cx="98" cy="120" r="62" fill="url(#${uid}cor)"/>
        <circle cx="98" cy="120" r="28" fill="#090b12" stroke="#fef08a" stroke-width="2"/>
        <circle cx="118" cy="100" r="4.5" fill="#ffffff"/>
      `;
      break;

    case "astro-milkyway":
      art = `
        <defs>
          <linearGradient id="${uid}mw" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#090d1f"/>
            <stop offset="50%" stop-color="#312e81"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
        </defs>
        <rect width="180" height="240" fill="url(#${uid}mw)"/>
        <path d="M20 20 Q95 100 165 200" fill="none" stroke="#c4b5fd" stroke-opacity="0.22" stroke-width="42" stroke-linecap="round"/>
        <path d="M24 26 Q98 104 162 198" fill="none" stroke="#e0e7ff" stroke-opacity="0.16" stroke-width="18" stroke-linecap="round"/>
        ${starfieldSvg("#ffffff", 34)}
        <path d="M16 240 L55 188 L88 208 L132 174 L180 218 L180 240 Z" fill="#050814"/>
      `;
      break;

    case "astro-cosmic-latte":
      art = `
        <rect width="180" height="240" fill="#fff8e7"/>
        <circle cx="98" cy="124" r="56" fill="none" stroke="#b45309" stroke-opacity="0.25" stroke-width="1"/>
        <circle cx="98" cy="124" r="36" fill="none" stroke="#b45309" stroke-opacity="0.2" stroke-width="0.9" stroke-dasharray="4 3"/>
        <circle cx="98" cy="124" r="7" fill="#d97706"/>
        <circle cx="134" cy="124" r="3.5" fill="#78350f"/>
        <circle cx="62" cy="84" r="4.5" fill="#b45309"/>
        ${starfieldSvg("#92400e", 16)}
      `;
      break;

    case "astro-hr-diagram":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <line x1="34" y1="54" x2="34" y2="206" stroke="#64748b" stroke-width="1.2"/>
        <line x1="34" y1="206" x2="162" y2="206" stroke="#64748b" stroke-width="1.2"/>
        <!-- Main Sequence diagonal -->
        <path d="M46 66 C74 108 112 146 150 192" fill="none" stroke="#38bdf8" stroke-width="12" stroke-opacity="0.24" stroke-linecap="round"/>
        <circle cx="52" cy="74" r="5" fill="#93c5fd"/>
        <circle cx="72" cy="102" r="4.5" fill="#e0f2fe"/>
        <circle cx="96" cy="130" r="4" fill="#fef08a"/>
        <circle cx="122" cy="158" r="3.6" fill="#fdba74"/>
        <circle cx="144" cy="184" r="3.2" fill="#f87171"/>
        <!-- Red Giants -->
        <circle cx="132" cy="96" r="8" fill="#ef4444" fill-opacity="0.8"/>
        <circle cx="148" cy="82" r="6" fill="#fb923c" fill-opacity="0.75"/>
        <!-- White Dwarfs -->
        <circle cx="64" cy="182" r="2.8" fill="#ffffff"/>
        <circle cx="76" cy="188" r="2.4" fill="#bae6fd"/>
      `;
      break;

    case "astro-lunar-phases":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${starfieldSvg("#cbd5e1", 22)}
        <line x1="98" y1="48" x2="98" y2="210" stroke="#94a3b8" stroke-opacity="0.24" stroke-width="0.9"/>
        <circle cx="98" cy="64" r="10" fill="none" stroke="#e2e8f0" stroke-width="1.4"/>
        <path d="M98 86 A10 10 0 1 1 98 106 A6 10 0 1 0 98 86 Z" fill="#e2e8f0"/>
        <circle cx="98" cy="128" r="11" fill="#f8fafc"/>
        <path d="M98 150 A10 10 0 1 0 98 170 A6 10 0 1 1 98 150 Z" fill="#e2e8f0"/>
        <circle cx="98" cy="192" r="10" fill="#1e293b" stroke="#94a3b8" stroke-width="1.2"/>
      `;
      break;

    case "astro-red-giant":
      art = `
        <defs>
          <radialGradient id="${uid}rg" cx="56%" cy="52%" r="54%">
            <stop offset="0%" stop-color="#fda4af" stop-opacity="0.95"/>
            <stop offset="32%" stop-color="#9f1239" stop-opacity="0.88"/>
            <stop offset="68%" stop-color="#4c0519" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#090306" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="180" height="240" fill="${bg}"/>
        <rect width="180" height="240" fill="url(#${uid}rg)"/>
        <circle cx="100" cy="126" r="46" fill="none" stroke="#fda4af" stroke-opacity="0.25" stroke-width="1" stroke-dasharray="3 4"/>
        <circle cx="100" cy="126" r="24" fill="#881337" stroke="#fecdd3" stroke-width="1.5"/>
        ${starfieldSvg("#fecdd3", 24)}
      `;
      break;

    case "marble-coral":
    case "marble-obsidian":
    case "marble-sage":
    case "marble-cobalt":
    case "marble-lavender":
    case "marble-maroon":
    case "marble-mustard":
    case "marble-teal":
    case "marble-rose":
    case "marble-navy":
      art = `
        <defs>
          ${marbleWrapPatternDef(`${uid}mb`)}
          <pattern id="${uid}paper" width="6" height="6" patternUnits="userSpaceOnUse">
            <path d="M0 3 H6 M3 0 V6" stroke="#000000" stroke-opacity="0.035" stroke-width="0.6"/>
          </pattern>
        </defs>
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="16" y="0" width="164" height="240" fill="url(#${uid}mb)"/>
        <rect x="55" y="55" width="125" height="88" fill="#000000" fill-opacity="0.06"/>
        <rect x="56" y="54" width="124" height="88" fill="#f3f2ef"/>
        <rect x="56" y="54" width="124" height="88" fill="url(#${uid}paper)"/>
      `;
      break;

    case "composition-cobalt":
    case "composition-obsidian":
    case "composition-crimson":
    case "composition-emerald":
    case "composition-gold":
    case "composition-violet":
    case "composition-teal":
    case "composition-rose":
    case "composition-midnight":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${marbleSpecklesSvg()}
        <rect x="44" y="48" width="106" height="58" rx="14" fill="#ffffff" stroke="${spine}" stroke-width="2"/>
        <line x1="58" y1="74" x2="136" y2="74" stroke="#cbd5e1" stroke-width="1"/>
        <line x1="58" y1="88" x2="136" y2="88" stroke="#cbd5e1" stroke-width="1"/>
      `;
      break;

    case "band-terracotta":
    case "band-slate":
    case "band-sage":
    case "band-plum":
    case "band-midnight":
    case "band-charcoal":
    case "band-maroon":
    case "band-mustard":
    case "band-forest":
    case "band-ocean":
    case "band-black-maroon":
    case "band-black-red":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="148" y="0" width="12" height="240" fill="${accent}"/>
      `;
      break;

    case "horizon-dawn":
    case "horizon-twilight":
    case "horizon-ocean":
    case "horizon-desert":
    case "horizon-nordic":
    case "horizon-sakura":
    case "horizon-emerald":
    case "horizon-crimson":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="16" y="138" width="164" height="14" fill="#f8f4e3"/>
        <rect x="16" y="152" width="164" height="16" fill="${accent}"/>
        <rect x="16" y="168" width="164" height="14" fill="${spine}" fill-opacity="0.75"/>
        <rect x="16" y="182" width="164" height="58" fill="${spine}"/>
      `;
      break;

    case "grid-olive":
    case "grid-indigo":
    case "grid-charcoal":
    case "grid-blush":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${coverGridLinesSvg(
          cover.style === "grid-indigo"
            ? "#ef4444"
            : cover.style === "grid-charcoal"
              ? "#38bdf8"
              : cover.style === "grid-blush"
                ? "#9d4459"
                : "#ffffff",
          0.32,
        )}
        <rect x="64" y="48" width="66" height="32" rx="3" fill="#f8f5eb" stroke="${spine}" stroke-width="1.2"/>
      `;
      break;

    case "gradient-aurora":
    case "gradient-nebula":
    case "gradient-sunset":
    case "gradient-midnight":
    case "gradient-forest": {
      const gradStops: Record<string, [string, string]> = {
        "gradient-aurora": ["#a7f3d0", "#38bdf8"],
        "gradient-nebula": ["#e879f9", "#6366f1"],
        "gradient-sunset": ["#fde68a", "#e11d48"],
        "gradient-midnight": ["#38bdf8", "#1e1b4b"],
        "gradient-forest": ["#6ee7b7", "#064e3b"],
      };
      const [c0, c1] = gradStops[cover.style] ?? ["#a7f3d0", "#38bdf8"];
      art = `
        <defs>
          <linearGradient id="${uid}gr" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${c0}"/>
            <stop offset="100%" stop-color="${c1}"/>
          </linearGradient>
        </defs>
        <rect width="180" height="240" fill="url(#${uid}gr)"/>
      `;
      break;
    }

    case "leather-espresso":
    case "leather-obsidian":
    case "leather-cognac":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="28" y="18" width="138" height="204" rx="6" fill="none" stroke="${accent}" stroke-opacity="0.38" stroke-width="1.2" stroke-dasharray="4 3"/>
        <rect x="52" y="54" width="90" height="40" rx="4" fill="none" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2"/>
      `;
      break;

    case "art-botanical-sage":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <path d="M98 228 C98 175 104 128 118 68" fill="none" stroke="#3f5e4d" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M104 166 C76 156 64 132 72 114 C90 120 102 142 104 166 Z" fill="#52796f" fill-opacity="0.85"/>
        <path d="M109 138 C138 128 152 104 144 86 C126 92 112 114 109 138 Z" fill="#3f5e4d" fill-opacity="0.82"/>
        <path d="M113 106 C86 96 76 74 86 58 C102 66 112 86 113 106 Z" fill="#6b9080" fill-opacity="0.85"/>
        <path d="M100 194 C128 184 142 162 134 146 C116 152 104 172 100 194 Z" fill="#6b9080" fill-opacity="0.72"/>
      `;
      break;

    case "art-terrazzo":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <polygon points="36,54 58,46 66,68 42,74" fill="#c97b63" fill-opacity="0.88"/>
        <polygon points="108,42 142,52 130,78 102,66" fill="#3b4252" fill-opacity="0.85"/>
        <polygon points="62,102 96,94 102,126 70,134" fill="#d9a05b" fill-opacity="0.85"/>
        <polygon points="124,114 156,104 162,136 132,142" fill="#6b8e78" fill-opacity="0.85"/>
        <polygon points="34,148 64,142 56,178 28,170" fill="#4c566a" fill-opacity="0.82"/>
        <polygon points="88,164 122,156 128,192 94,198" fill="#c97b63" fill-opacity="0.84"/>
        <polygon points="44,198 76,192 72,222 38,218" fill="#d9a05b" fill-opacity="0.82"/>
        <polygon points="136,184 164,178 160,212 132,208" fill="#8f5d6b" fill-opacity="0.84"/>
      `;
      break;

    case "art-bauhaus":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <circle cx="116" cy="96" r="42" fill="#dc2626"/>
        <rect x="34" y="128" width="64" height="64" fill="#1d4ed8"/>
        <polygon points="98,192 162,192 130,136" fill="#eab308"/>
        <line x1="34" y1="68" x2="162" y2="68" stroke="#1e293b" stroke-width="3"/>
        <circle cx="58" cy="96" r="14" fill="#1e293b"/>
      `;
      break;

    case "art-waves":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <g fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.3">
          <circle cx="52" cy="150" r="24"/><circle cx="52" cy="150" r="16"/><circle cx="52" cy="150" r="8"/>
          <circle cx="100" cy="150" r="24"/><circle cx="100" cy="150" r="16"/><circle cx="100" cy="150" r="8"/>
          <circle cx="148" cy="150" r="24"/><circle cx="148" cy="150" r="16"/><circle cx="148" cy="150" r="8"/>
          <circle cx="76" cy="186" r="24"/><circle cx="76" cy="186" r="16"/><circle cx="76" cy="186" r="8"/>
          <circle cx="124" cy="186" r="24"/><circle cx="124" cy="186" r="16"/><circle cx="124" cy="186" r="8"/>
          <circle cx="52" cy="222" r="24"/><circle cx="52" cy="222" r="16"/><circle cx="52" cy="222" r="8"/>
          <circle cx="100" cy="222" r="24"/><circle cx="100" cy="222" r="16"/><circle cx="100" cy="222" r="8"/>
          <circle cx="148" cy="222" r="24"/><circle cx="148" cy="222" r="16"/><circle cx="148" cy="222" r="8"/>
        </g>
        <circle cx="132" cy="72" r="18" fill="#fef3c7" fill-opacity="0.9"/>
      `;
      break;

    case "art-arch":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <path d="M50 218 L50 118 A48 48 0 0 1 146 118 L146 218 Z" fill="#c76d4f"/>
        <path d="M68 218 L68 128 A30 30 0 0 1 128 128 L128 218 Z" fill="#e6b89c"/>
        <circle cx="98" cy="76" r="12" fill="#8c4a32"/>
      `;
      break;

    case "art-sunburst":
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="26" y="18" width="142" height="204" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.2"/>
        <g stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2">
          <line x1="97" y1="120" x2="97" y2="48"/>
          <line x1="97" y1="120" x2="97" y2="192"/>
          <line x1="97" y1="120" x2="38" y2="120"/>
          <line x1="97" y1="120" x2="156" y2="120"/>
          <line x1="97" y1="120" x2="54" y2="70"/>
          <line x1="97" y1="120" x2="140" y2="70"/>
          <line x1="97" y1="120" x2="54" y2="170"/>
          <line x1="97" y1="120" x2="140" y2="170"/>
        </g>
        <circle cx="97" cy="120" r="22" fill="${bg}" stroke="${accent}" stroke-width="1.6"/>
        <circle cx="97" cy="120" r="8" fill="${accent}"/>
      `;
      break;

    default:
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${cover.style === "blueprint-grid" ? coverGridLinesSvg("#93c5fd", 0.25) : ""}
      `;
      break;
  }

  const isMarbleWrap = cover.style.startsWith("marble-");
  const labelBlock = title
    ? isMarbleWrap
      ? `<text x="118" y="102" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11.5" fill="#1e293b">${escapeXml(title.slice(0, 18))}</text>`
      : `<text x="98" y="34" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="${item.lightText ? "#f8fafc" : "#1e293b"}">${escapeXml(title.slice(0, 18))}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 240" width="180" height="240">
    ${art}
    <rect x="0" y="0" width="16" height="240" fill="${spine}"/>
    <line x1="16" y1="0" x2="16" y2="240" stroke="#000000" stroke-opacity="0.22" stroke-width="1.5"/>
    ${labelBlock}
  </svg>`;
}

function marbleWrapPatternDef(patternId: string): string {
  return `<pattern id="${patternId}" width="44" height="44" patternUnits="userSpaceOnUse">
    <g fill="#f7f5f2" fill-opacity="0.9">
      <path d="M2 5 C4 2 8 3 9 6 C10 8 7 11 5 9 C3 8 1 7 2 5 Z"/>
      <path d="M15 2 C18 1 22 4 20 7 C18 9 16 7 14 9 C12 10 11 6 13 4 Z"/>
      <path d="M28 4 C31 2 35 3 34 7 C33 10 37 11 35 14 C32 15 30 11 28 9 C26 7 26 5 28 4 Z"/>
      <path d="M40 2 C43 3 44 8 41 10 C38 11 38 6 40 2 Z"/>
      <path d="M4 16 C7 13 11 15 12 18 C13 21 9 22 7 20 C5 19 2 18 4 16 Z"/>
      <path d="M19 14 C22 12 26 15 24 19 C22 22 18 23 17 20 C16 17 17 15 19 14 Z"/>
      <path d="M31 18 C34 17 38 19 37 23 C36 25 33 24 31 26 C29 27 28 21 31 18 Z"/>
      <path d="M1 27 C4 25 8 27 7 31 C6 33 3 32 1 30 Z"/>
      <path d="M12 26 C15 24 19 27 18 31 C17 34 21 35 19 38 C16 39 14 35 12 32 C10 30 10 28 12 26 Z"/>
      <path d="M24 28 C27 26 30 29 28 33 C26 35 23 34 22 31 Z"/>
      <path d="M35 29 C38 27 43 29 42 33 C41 36 37 37 35 34 C33 32 33 30 35 29 Z"/>
      <path d="M5 37 C8 35 12 37 11 41 C10 43 6 42 4 40 Z"/>
      <path d="M23 38 C26 36 31 38 30 42 C29 44 25 43 23 41 Z"/>
      <path d="M37 39 C40 38 43 40 42 43 C40 44 36 42 37 39 Z"/>
    </g>
    <g fill="none" stroke="#f7f5f2" stroke-opacity="0.88" stroke-width="1.65" stroke-linecap="round">
      <path d="M11 11 Q14 13 12 16"/>
      <path d="M24 9 Q27 12 25 15"/>
      <path d="M39 14 Q42 17 39 20"/>
      <path d="M3 22 Q7 24 5 26"/>
      <path d="M16 22 Q20 24 22 21"/>
      <path d="M29 14 Q32 16 34 15"/>
      <path d="M9 34 Q11 36 8 38"/>
      <path d="M21 35 Q24 37 27 35"/>
      <path d="M33 36 Q35 39 32 41"/>
      <path d="M40 24 Q43 26 41 28"/>
      <path d="M1 12 Q4 11 6 13"/>
      <path d="M19 41 Q21 43 18 44"/>
    </g>
    <g fill="#f7f5f2" fill-opacity="0.85">
      <circle cx="10" cy="3" r="1.1"/>
      <circle cx="24" cy="4" r="1.2"/>
      <circle cx="37" cy="6" r="1"/>
      <circle cx="16" cy="12" r="1.1"/>
      <circle cx="2" cy="20" r="1.2"/>
      <circle cx="28" cy="22" r="1.1"/>
      <circle cx="42" cy="18" r="1"/>
      <circle cx="9" cy="24" r="1.1"/>
      <circle cx="21" cy="27" r="1"/>
      <circle cx="33" cy="28" r="1.2"/>
      <circle cx="3" cy="35" r="1.1"/>
      <circle cx="15" cy="41" r="1.2"/>
      <circle cx="35" cy="42" r="1"/>
    </g>
  </pattern>`;
}

function starfieldSvg(color: string, count: number): string {
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = 22 + ((i * 53 + 17) % 150);
    const y = 14 + ((i * 79 + 29) % 212);
    const r = i % 5 === 0 ? 1.8 : i % 3 === 0 ? 1.2 : 0.75;
    const op = (0.35 + ((i * 19) % 60) / 100).toFixed(2);
    parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" fill-opacity="${op}"/>`);
  }
  return parts.join("");
}

function marbleSpecklesSvg(): string {
  const parts: string[] = [];
  for (let i = 0; i < 65; i++) {
    const x = 20 + ((i * 37 + 11) % 154);
    const y = 6 + ((i * 61 + 19) % 226);
    const rx = 2.5 + (i % 5);
    const ry = 1.5 + ((i * 3) % 4);
    const rot = (i * 41) % 180;
    parts.push(
      `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#ffffff" fill-opacity="0.52" transform="rotate(${rot} ${x} ${y})"/>`,
    );
  }
  return parts.join("");
}

function coverGridLinesSvg(color: string, opacity: number): string {
  const lines: string[] = [];
  for (let x = 24; x < 180; x += 14) {
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="240" stroke="${color}" stroke-opacity="${opacity}" stroke-width="0.7"/>`);
  }
  for (let y = 14; y < 240; y += 14) {
    lines.push(`<line x1="16" y1="${y}" x2="180" y2="${y}" stroke="${color}" stroke-opacity="${opacity}" stroke-width="0.7"/>`);
  }
  return lines.join("");
}
