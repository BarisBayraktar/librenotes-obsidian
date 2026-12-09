/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { CoverStyle, NotebookCover } from "../types/notebook";
import { escapeXml } from "../utils/sanitize";

export type CoverCategory =
  | "Astro & Cosmos"
  | "Composition"
  | "Band"
  | "Horizon"
  | "Grids & Gradients"
  | "Classic Leather"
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

  // ─── Noteshelf-Style Composition Pack ─────────────────────────────────────
  { style: "composition-cobalt", label: "Cobalt Composition", category: "Composition", bg: "#4a78c2", spine: "#2e5494", accent: "#ffffff", lightText: false },
  { style: "composition-obsidian", label: "Classic Black Comp.", category: "Composition", bg: "#2b2d31", spine: "#17181c", accent: "#ffffff", lightText: false },
  { style: "composition-crimson", label: "Crimson Composition", category: "Composition", bg: "#c24b4b", spine: "#8c2b2b", accent: "#ffffff", lightText: false },
  { style: "composition-emerald", label: "Emerald Composition", category: "Composition", bg: "#3f9c60", spine: "#266e40", accent: "#ffffff", lightText: false },
  { style: "composition-gold", label: "Gold Composition", category: "Composition", bg: "#d9a528", spine: "#9c7314", accent: "#ffffff", lightText: false },

  // ─── Band Pack (Moleskine Elastic Band) ───────────────────────────────────
  { style: "band-terracotta", label: "Terracotta Band", category: "Band", bg: "#cf7d52", spine: "#a65e38", accent: "#f4d6b0", lightText: true },
  { style: "band-slate", label: "Mauve Slate Band", category: "Band", bg: "#968da3", spine: "#736b80", accent: "#e2dce8", lightText: true },
  { style: "band-sage", label: "Sage Band", category: "Band", bg: "#5b8a82", spine: "#426962", accent: "#e8e4a8", lightText: true },
  { style: "band-plum", label: "Dusty Plum Band", category: "Band", bg: "#965d73", spine: "#704254", accent: "#d8a9bc", lightText: true },

  // ─── Horizon Pack (Layered Color Stripes) ─────────────────────────────────
  { style: "horizon-dawn", label: "Dawn Horizon", category: "Horizon", bg: "#95bdc0", spine: "#63727a", accent: "#e36d78", lightText: false },
  { style: "horizon-twilight", label: "Twilight Horizon", category: "Horizon", bg: "#ebdada", spine: "#727b94", accent: "#424a5e", lightText: false },
  { style: "horizon-ocean", label: "Sunset Ocean", category: "Horizon", bg: "#d68265", spine: "#557178", accent: "#2d6878", lightText: true },

  // ─── Grids & Gradients Pack ───────────────────────────────────────────────
  { style: "grid-olive", label: "Olive Graph", category: "Grids & Gradients", bg: "#9da372", spine: "#d6d1b1", accent: "#f5f2e6", lightText: false },
  { style: "grid-indigo", label: "Indigo Red Grid", category: "Grids & Gradients", bg: "#273459", spine: "#c93b3b", accent: "#f8fafc", lightText: true },
  { style: "gradient-aurora", label: "Aurora Gradient", category: "Grids & Gradients", bg: "#67e8f9", spine: "#0e7490", accent: "#164e63", lightText: false },
  { style: "gradient-nebula", label: "Violet Nebula Grad.", category: "Grids & Gradients", bg: "#c084fc", spine: "#6d28d9", accent: "#ffffff", lightText: true },

  // ─── Classic Leather & Minimal ────────────────────────────────────────────
  { style: "leather-navy", label: "Navy Leather", category: "Classic Leather", bg: "#1e3a5f", spine: "#11223a", accent: "#38bdf8", lightText: true },
  { style: "leather-burgundy", label: "Burgundy Leather", category: "Classic Leather", bg: "#5c1a2a", spine: "#3b0e19", accent: "#fda4af", lightText: true },
  { style: "leather-forest", label: "Forest Leather", category: "Classic Leather", bg: "#1b4332", spine: "#0f291e", accent: "#6ee7b7", lightText: true },
  { style: "blueprint-grid", label: "Blueprint Grid", category: "Classic Leather", bg: "#1d4ed8", spine: "#1e3a8a", accent: "#93c5fd", lightText: true },
  { style: "linen-sand", label: "Warm Linen", category: "Classic Leather", bg: "#d6ccc2", spine: "#a68a64", accent: "#5e4630", lightText: false },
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

    case "composition-cobalt":
    case "composition-obsidian":
    case "composition-crimson":
    case "composition-emerald":
    case "composition-gold":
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
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        <rect x="148" y="0" width="12" height="240" fill="${accent}"/>
      `;
      break;

    case "horizon-dawn":
    case "horizon-twilight":
    case "horizon-ocean":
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
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${coverGridLinesSvg(cover.style === "grid-indigo" ? "#ef4444" : "#ffffff", 0.35)}
        <rect x="64" y="48" width="66" height="32" rx="3" fill="#f8f5eb" stroke="${spine}" stroke-width="1.2"/>
      `;
      break;

    case "gradient-aurora":
    case "gradient-nebula":
      art = `
        <defs>
          <linearGradient id="${uid}gr" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${cover.style === "gradient-aurora" ? "#a7f3d0" : "#e879f9"}"/>
            <stop offset="100%" stop-color="${cover.style === "gradient-aurora" ? "#38bdf8" : "#6366f1"}"/>
          </linearGradient>
        </defs>
        <rect width="180" height="240" fill="url(#${uid}gr)"/>
      `;
      break;

    default:
      art = `
        <rect width="180" height="240" fill="${bg}"/>
        ${cover.style === "blueprint-grid" ? coverGridLinesSvg("#93c5fd", 0.25) : ""}
      `;
      break;
  }

  const labelBlock = title
    ? `<text x="98" y="34" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="${item.lightText ? "#f8fafc" : "#1e293b"}">${escapeXml(title.slice(0, 18))}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 240" width="180" height="240">
    ${art}
    <rect x="0" y="0" width="16" height="240" fill="${spine}"/>
    <line x1="16" y1="0" x2="16" y2="240" stroke="#000000" stroke-opacity="0.22" stroke-width="1.5"/>
    ${labelBlock}
  </svg>`;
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
