/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Original sci-fi covers and the lensed black hole, as vector art on the 180 × 240
 * cover canvas, in the style of classic starship-fleet notebooks (delta insignia, laurel seals,
 * two-tone uniform colours, bridge consoles).
 */

import type { CoverStyle } from "../types/notebook";
import { escapeXml } from "../utils/sanitize";

interface Palette {
  base: string;
  dark: string;
  metal: string;
  metalDark: string;
}

const FLEET: Record<string, Palette> = {
  "ship-fleet-navy": { base: "#1b2a4a", dark: "#0f1a33", metal: "#e5e7eb", metalDark: "#9ca3af" },
  "ship-fleet-gold": { base: "#1b2a4a", dark: "#0f1a33", metal: "#f3c969", metalDark: "#b7862b" },
  "ship-fleet-midnight": { base: "#15171c", dark: "#0a0b0e", metal: "#e5e7eb", metalDark: "#9ca3af" },
};
const LOG: Record<string, string> = { "ship-log-command": "#e7b416", "ship-log-science": "#3b82c4", "ship-log-operations": "#c0392b" };
const CONSOLE: Record<string, string[]> = {
  "ship-console-amber": ["#f7a85c", "#c99adf", "#e58d74", "#f3cf8a", "#9a8fd6"],
  "ship-console-teal": ["#5fd3c6", "#7aa7f0", "#b4e88b", "#f0d27a", "#8fd6f0"],
};
const PLAN: Record<string, Palette> = {
  "ship-plan-red": { base: "#b3261e", dark: "#7f1712", metal: "#e0b252", metalDark: "#a07a2c" },
  "ship-plan-blue": { base: "#1f4e8c", dark: "#123461", metal: "#e0b252", metalDark: "#a07a2c" },
};
const ACADEMY: Record<string, Palette> = {
  "ship-academy-crimson": { base: "#1a0f10", dark: "#8f1d24", metal: "#d9a85b", metalDark: "#9b2a2f" },
  "ship-academy-navy": { base: "#0e1626", dark: "#1e3a6b", metal: "#d6dde8", metalDark: "#2f5596" },
};
const LENSED: Record<string, { hot: string; warm: string; glow: string }> = {
  "astro-lensed-gold": { hot: "#fff4e0", warm: "#d9a066", glow: "#8a5a2b" },
  "astro-lensed-blue": { hot: "#eef6ff", warm: "#7fb2ff", glow: "#2a4f8f" },
  "astro-lensed-crimson": { hot: "#fff0e8", warm: "#ff7a4d", glow: "#8f2a1a" },
};

/**
 * Delta insignia of height h with its tip at (cx, top): convex sides and the curved notch at
 * the base. `star` adds the small star inside (the classic command badge).
 */
function delta(cx: number, top: number, h: number, fill: string, opts: { star?: string; outline?: string; outlineWidth?: number } = {}): string {
  const k = h / 100;
  const P = (x: number, y: number) => `${(cx + (x - 50) * k).toFixed(1)} ${(top + y * k).toFixed(1)}`;
  const d = `M${P(50, 0)} C${P(30, 26)} ${P(12, 66)} ${P(6, 100)} C${P(24, 80)} ${P(44, 68)} ${P(60, 68)} C${P(70, 68)} ${P(82, 80)} ${P(95, 96)} C${P(88, 62)} ${P(70, 28)} ${P(50, 0)} Z`;
  const outline = opts.outline ? ` stroke="${opts.outline}" stroke-width="${opts.outlineWidth ?? 2}" stroke-linejoin="round" paint-order="stroke"` : "";
  let star = "";
  if (opts.star) {
    const sd = `M${P(51, 18)} L${P(54, 48)} L${P(66, 52)} L${P(55, 55)} L${P(57, 70)} L${P(51, 60)} L${P(44, 70)} L${P(46, 55)} L${P(35, 52)} L${P(48, 48)} Z`;
    star = `<path d="${sd}" fill="${opts.star}"/>`;
  }
  return `<path d="${d}" fill="${fill}"${outline}/>${star}`;
}

function stars(seed: number, count: number, color: string, x0 = 18, y0 = 0, w = 162, h = 240, maxR = 1.1): string {
  let out = "";
  let s = seed;
  for (let i = 0; i < count; i++) {
    s = (s * 9301 + 49297) % 233280;
    const x = x0 + (s / 233280) * w;
    s = (s * 9301 + 49297) % 233280;
    const y = y0 + (s / 233280) * h;
    s = (s * 9301 + 49297) % 233280;
    const r = 0.25 + (s / 233280) * maxR;
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${color}" fill-opacity="${(0.45 + (i % 5) * 0.11).toFixed(2)}"/>`;
  }
  return out;
}

/** Fine grain that reads as a leather or linen cover. */
function grain(uid: string, color: string, opacity: number): string {
  return `<defs><pattern id="${uid}gr" width="6" height="6" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="0.6" fill="${color}" fill-opacity="${opacity}"/><circle cx="4" cy="3.5" r="0.5" fill="${color}" fill-opacity="${opacity * 0.8}"/><circle cx="2.5" cy="5" r="0.4" fill="${color}" fill-opacity="${opacity * 0.6}"/>
    </pattern></defs><rect width="180" height="240" fill="url(#${uid}gr)"/>`;
}

function elasticBand(x: number, color: string): string {
  return `<rect x="${x}" y="0" width="7" height="240" fill="${color}"/><rect x="${x}" y="0" width="1.4" height="240" fill="#ffffff" fill-opacity="0.12"/><rect x="${x + 5.6}" y="0" width="1.4" height="240" fill="#000000" fill-opacity="0.25"/>`;
}

/** Wreath of chevron-shaped leaves curving up both sides of a central disc. */
function chevronWreath(cx: number, cy: number, fill: string, edge: string): string {
  let out = "";
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      // From near the bottom (i = 0) up the side of the disc, leaves shrinking towards the top
      const a = Math.PI / 2 + side * (0.5 + i * 0.3);
      const r = 35.5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      // Each chevron's point faces outward from the disc, tilted down along the wreath
      const rot = (a * 180) / Math.PI - 90 + side * 28;
      const sz = 8.2 - i * 0.5;
      const t = sz * 0.42;
      const d = `M${-sz} ${-sz * 0.2} L0 ${sz * 0.75} L${sz} ${-sz * 0.2} L${sz * 0.78} ${-sz * 0.2 - t} L0 ${sz * 0.75 - t * 1.25} L${-sz * 0.78} ${-sz * 0.2 - t} Z`;
      out += `<path d="${d}" fill="${fill}" stroke="${edge}" stroke-width="0.35" stroke-linejoin="round" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})"/>`;
    }
  }
  return out;
}

/** Four-point sparkle star. */
function sparkle(x: number, y: number, r: number): string {
  const w = r * 0.18;
  return `<path d="M${x} ${y - r} Q${x + w} ${y - w} ${x + r} ${y} Q${x + w} ${y + w} ${x} ${y + r} Q${x - w} ${y + w} ${x - r} ${y} Q${x - w} ${y - w} ${x} ${y - r} Z" fill="#ffffff"/>`;
}

/** A scatter of star dots inside a disc of radius r. */
function clusterDots(cx: number, cy: number, r: number): string {
  let out = "";
  let s = 13;
  for (let i = 0; i < 70; i++) {
    s = (s * 9301 + 49297) % 233280;
    const a = (s / 233280) * Math.PI * 2;
    s = (s * 9301 + 49297) % 233280;
    const d = Math.sqrt(s / 233280) * r * 0.92;
    s = (s * 9301 + 49297) % 233280;
    const rr = 0.35 + (s / 233280) * 0.75;
    out += `<circle cx="${(cx + Math.cos(a) * d * 1.05).toFixed(1)}" cy="${(cy + Math.sin(a) * d * 0.8).toFixed(1)}" r="${rr.toFixed(2)}" fill="#e0ecff" fill-opacity="${(0.55 + (i % 4) * 0.12).toFixed(2)}"/>`;
  }
  return out;
}

/** Returns the art for a sci-fi or lensed black hole style, or null for other styles. */
export function sciFiCoverArt(style: CoverStyle, uid: string): string | null {
  if (style in FLEET) {
    const p = FLEET[style];
    const cx = 96;
    const cy = 118;
    return `<rect width="180" height="240" fill="${p.base}"/>
      <defs>
        <linearGradient id="${uid}sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.07"/><stop offset="1" stop-color="#000000" stop-opacity="0.28"/></linearGradient>
        <radialGradient id="${uid}sea" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#4f86e8"/><stop offset="0.55" stop-color="#1d3f9a"/><stop offset="1" stop-color="#0b1c52"/></radialGradient>
        <linearGradient id="${uid}met" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="0.35" stop-color="${p.metal}"/><stop offset="0.7" stop-color="${p.metalDark}"/><stop offset="1" stop-color="${p.metal}"/></linearGradient>
      </defs>
      <rect width="180" height="240" fill="url(#${uid}sh)"/>
      ${grain(uid, "#000000", 0.2)}
      <g transform="translate(${cx} ${cy}) scale(1.28) translate(${-cx} ${-cy})">
      ${chevronWreath(cx, cy, `url(#${uid}met)`, p.metalDark)}
      <circle cx="${cx}" cy="${cy}" r="27" fill="${p.metalDark}"/>
      <circle cx="${cx}" cy="${cy}" r="25.6" fill="url(#${uid}met)"/>
      <circle cx="${cx}" cy="${cy}" r="23.4" fill="#0b1020"/>
      <circle cx="${cx}" cy="${cy}" r="22.4" fill="url(#${uid}sea)"/>
      ${clusterDots(cx, cy, 20)}
      ${sparkle(cx - 7, cy - 1, 6.5)}${sparkle(cx + 4, cy - 7, 5)}${sparkle(cx + 6, cy + 5, 5)}
      <path d="M${cx - 26} ${cy + 40} C${cx - 14} ${cy + 33} ${cx - 6} ${cy + 33} ${cx + 4} ${cy + 39} L${cx + 1} ${cy + 42} C${cx - 8} ${cy + 37} ${cx - 15} ${cy + 37} ${cx - 25} ${cy + 43} Z" fill="url(#${uid}met)"/>
      <path d="M${cx + 26} ${cy + 40} C${cx + 14} ${cy + 33} ${cx + 6} ${cy + 33} ${cx - 4} ${cy + 39} L${cx - 1} ${cy + 42} C${cx + 8} ${cy + 37} ${cx + 15} ${cy + 37} ${cx + 25} ${cy + 43} Z" fill="url(#${uid}met)"/>
      </g>
      ${elasticBand(152, p.dark)}`;
  }
  if (style in LOG) {
    const c = LOG[style];
    const letters = "CAPTAIN'S LOG".split("");
    return `<rect width="180" height="240" fill="${c}"/>
      <rect width="180" height="86" fill="#141414"/>
      ${grain(uid, "#ffffff", 0.05)}
      <rect y="86" width="180" height="3" fill="#000000" fill-opacity="0.35"/>
      ${letters
        .map((ch, i) => `<text x="34" y="${110 + i * 9.4}" text-anchor="middle" font-family="sans-serif" font-size="8.4" font-weight="600" letter-spacing="1" fill="#141414">${ch === " " ? "" : escapeXml(ch)}</text>`)
        .join("")}
      ${delta(134, 96, 54, "#141414", { star: c })}`;
  }
  if (style in CONSOLE) {
    const pal = CONSOLE[style];
    const block = (x: number, y: number, w: number, h: number, k: number, r = 4) =>
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${pal[k % pal.length]}"/>`;
    const num = (x: number, y: number, t: string, k: number, size = 7) =>
      `<text x="${x}" y="${y}" font-family="monospace" font-size="${size}" font-weight="700" fill="${pal[k % pal.length]}">${t}</text>`;
    return `<rect width="180" height="240" fill="#0b0b0d"/>
      ${block(26, 18, 12, 6, 0)}${num(42, 24, "72001", 3, 8)}
      ${block(26, 28, 12, 6, 1)}${num(42, 34, "020", 3, 8)}
      ${block(26, 38, 12, 6, 2)}${num(42, 44, "51906", 0, 8)}
      ${block(92, 16, 26, 34, 1, 3)}${block(122, 16, 44, 34, 0, 3)}
      <path d="M26 66 h56 a10 10 0 0 1 10 10 v28 h-12 v-24 a4 4 0 0 0 -4 -4 h-50 z" fill="${pal[0]}"/>
      ${block(98, 66, 22, 7, 2)}${block(98, 77, 22, 7, 4)}${block(98, 88, 22, 7, 1)}${block(124, 66, 42, 7, 3)}
      ${num(126, 86, "3451", 3)}${num(126, 96, "0686", 1)}
      ${block(30, 82, 8, 26, 4, 3)}${block(42, 84, 18, 5, 3)}${block(42, 92, 18, 5, 2)}${block(42, 100, 18, 5, 0)}
      ${block(26, 124, 70, 6, 1, 3)}
      ${num(26, 146, "20", 0, 11)}${num(26, 162, "008", 3, 11)}${num(26, 178, "72", 0, 11)}${num(26, 194, "358", 2, 11)}${num(26, 210, "451", 0, 11)}
      ${block(58, 138, 10, 8, 4)}${block(58, 154, 10, 8, 1)}${block(58, 186, 10, 8, 3)}${block(58, 202, 10, 8, 0)}
      ${block(80, 140, 86, 4, 2, 2)}
      ${Array.from({ length: 6 }, (_, i) => num(80, 156 + i * 9, ["181921 21 0888", "000 11 41241", "50715 12 5241", "78 89 74887", "67161 81 5211", "00903 40 3378"][i], i % 2 ? 1 : 2, 6.2)).join("")}
      ${block(80, 214, 86, 4, 0, 2)}`;
  }
  if (style in PLAN) {
    const p = PLAN[style];
    const emboss = `stroke="${p.dark}" stroke-opacity="0.75" fill="none"`;
    const hi = `stroke="#ffffff" stroke-opacity="0.12" fill="none"`;
    const rings = [16, 30, 44, 58, 70].map((r) => `<circle cx="92" cy="92" r="${r}" ${emboss} stroke-width="1.6"/><circle cx="92" cy="93" r="${r}" ${hi} stroke-width="0.8"/>`).join("");
    const spokes = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return `<line x1="${(92 + Math.cos(a) * 16).toFixed(1)}" y1="${(92 + Math.sin(a) * 16).toFixed(1)}" x2="${(92 + Math.cos(a) * 70).toFixed(1)}" y2="${(92 + Math.sin(a) * 70).toFixed(1)}" ${emboss} stroke-width="1.2"/>`;
    }).join("");
    return `<rect width="180" height="240" fill="${p.base}"/>
      ${grain(uid, "#000000", 0.2)}
      ${rings}${spokes}
      <rect x="60" y="170" width="64" height="26" rx="6" ${emboss} stroke-width="1.6"/>
      <rect x="70" y="200" width="44" height="22" rx="5" ${emboss} stroke-width="1.6"/>
      <line x1="92" y1="162" x2="92" y2="170" ${emboss} stroke-width="1.6"/>
      <rect x="176" y="0" width="4" height="240" fill="${p.metal}"/><rect x="176" y="0" width="1" height="240" fill="${p.metalDark}"/>
      ${elasticBand(140, "#111111")}
      <path d="M140 196 l3.5 -12 3.5 12 z" fill="${p.metal}"/>`;
  }
  if (style in ACADEMY) {
    const p = ACADEMY[style];
    // Seal: coloured outer ring, thin metal line, dark lettering band, metal disc with dark rings,
    // and a large delta crossed by an orbit swoosh breaking out of the disc
    const cx = 98;
    const cy = 118;
    const font = `font-family="'Arial Black', 'Helvetica Neue', Arial, sans-serif" font-weight="900"`;
    return `<g><rect width="180" height="240" fill="${p.base}"/>
      ${grain(uid, "#ffffff", 0.035)}
      <defs>
        <path id="${uid}top" d="M${cx - 55} ${cy} A55 55 0 0 1 ${cx + 55} ${cy}"/>
        <path id="${uid}bot" d="M${cx - 65} ${cy} A65 65 0 0 0 ${cx + 65} ${cy}"/>
        <radialGradient id="${uid}disc" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="${p.metal}"/><stop offset="1" stop-color="${p.metal}" stop-opacity="0.82"/></radialGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="76" fill="${p.dark}"/>
      <circle cx="${cx}" cy="${cy}" r="71.5" fill="none" stroke="${p.metal}" stroke-width="1.8"/>
      <circle cx="${cx}" cy="${cy}" r="69.5" fill="${p.base}"/>
      <text ${font} font-size="10.6" letter-spacing="2.2" fill="${p.metal}"><textPath href="#${uid}top" xlink:href="#${uid}top" startOffset="50%" text-anchor="middle">ACADEMY OF THE STARS</textPath></text>
      <text ${font} font-size="8.4" letter-spacing="1.8" fill="${p.metal}"><textPath href="#${uid}bot" xlink:href="#${uid}bot" startOffset="50%" text-anchor="middle">AD ASTRA, SCIENTIA</textPath></text>
      <circle cx="${cx}" cy="${cy}" r="44" fill="url(#${uid}disc)"/>
      <circle cx="${cx}" cy="${cy}" r="35" fill="none" stroke="${p.base}" stroke-width="5.5"/>
      <circle cx="${cx}" cy="${cy}" r="23" fill="none" stroke="${p.base}" stroke-width="4.5"/>
      ${delta(cx + 2, cy - 60, 104, p.metalDark, { outline: p.base, outlineWidth: 2.6 })}
      <path d="M${cx - 62} ${cy + 26} C${cx - 30} ${cy + 4} ${cx + 18} ${cy - 18} ${cx + 66} ${cy - 30} C${cx + 26} ${cy - 10} ${cx - 18} ${cy + 14} ${cx - 54} ${cy + 32} Z"
        fill="${p.metalDark}" stroke="${p.base}" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke"/></g>`;
  }
  if (style in LENSED) {
    const c = LENSED[style];
    // Interstellar-style view: shadow and photon ring to the right, the disk sweeping up from the
    // lower left in front of it, and its far side lensed up and over the shadow.
    const hx = 150;
    const hy = 118;
    let streaks = "";
    let sd = 5;
    for (let i = 0; i < 44; i++) {
      sd = (sd * 9301 + 49297) % 233280;
      const off = (sd / 233280 - 0.5) * 26;
      sd = (sd * 9301 + 49297) % 233280;
      const op = 0.12 + (sd / 233280) * 0.4;
      const col = i % 3 === 0 ? c.hot : c.warm;
      streaks += `<path d="M-10 ${(214 + off * 1.6).toFixed(1)} C40 ${(196 + off * 1.2).toFixed(1)} 100 ${(160 + off * 0.6).toFixed(1)} 190 ${(122 + off * 0.25).toFixed(1)}" fill="none" stroke="${col}" stroke-opacity="${op.toFixed(2)}" stroke-width="${(0.6 + (i % 4) * 0.6).toFixed(1)}"/>`;
    }
    let hump = "";
    for (let i = 0; i < 30; i++) {
      const k = i / 29;
      // Fan of streaks leaving the disk and bending up into the top-left of the ring
      hump += `<path d="M${(40 + k * 56).toFixed(1)} ${(196 - k * 22).toFixed(1)} C${(80 + k * 22).toFixed(1)} ${(168 - k * 14).toFixed(1)} ${(92 + k * 6).toFixed(1)} ${(104 - k * 12).toFixed(1)} ${(hx - 46 + k * 10).toFixed(1)} ${(hy - 22 - k * 26).toFixed(1)}" fill="none" stroke="${i % 3 ? c.warm : c.hot}" stroke-opacity="${(0.16 + (i % 5) * 0.07).toFixed(2)}" stroke-width="${(0.8 + (i % 3) * 0.8).toFixed(1)}"/>`;
    }
    return `<defs>
        <filter id="${uid}blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3"/></filter>
        <filter id="${uid}soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="0.9"/></filter>
        <radialGradient id="${uid}shadow" cx="50%" cy="50%" r="50%"><stop offset="0.8" stop-color="#1a2230"/><stop offset="1" stop-color="#3b4658"/></radialGradient>
      </defs>
      <rect width="180" height="240" fill="#05070b"/>
      ${stars(11, 22, "#ffffff", 18, 0, 120, 240, 0.6)}
      <!-- Photon ring: the far side of the disk bent all the way around the shadow -->
      <circle cx="${hx}" cy="${hy}" r="58" fill="none" stroke="${c.warm}" stroke-width="22" stroke-opacity="0.35" filter="url(#${uid}blur)"/>
      <circle cx="${hx}" cy="${hy}" r="52" fill="none" stroke="${c.hot}" stroke-width="10" stroke-opacity="0.85" filter="url(#${uid}soft)"/>
      <path d="M${hx - 52} ${hy + 10} A52 52 0 0 1 ${hx + 10} ${hy - 52}" fill="none" stroke="${c.hot}" stroke-width="16" stroke-linecap="round" stroke-opacity="0.75" filter="url(#${uid}blur)"/>
      <circle cx="${hx}" cy="${hy}" r="46" fill="url(#${uid}shadow)"/>
      <!-- Far side lensed up and over the shadow -->
      <g filter="url(#${uid}soft)">${hump}</g>
      <!-- Near side of the disk in front of everything -->
      <path d="M-10 192 C40 176 100 146 190 110 L190 136 C100 172 40 214 -10 244 Z" fill="${c.glow}" fill-opacity="0.6" filter="url(#${uid}blur)"/>
      <g filter="url(#${uid}soft)">${streaks}</g>
      <path d="M20 205 C70 182 120 153 190 124" fill="none" stroke="${c.hot}" stroke-width="2.4" stroke-opacity="0.9" filter="url(#${uid}soft)"/>
      <path d="M10 218 C60 196 116 166 190 133" fill="none" stroke="#000000" stroke-width="2.2" stroke-opacity="0.35"/>`;
  }
  return null;
}

/** Title placement for these covers (null = the default top label). */
export function sciFiCoverLabel(style: CoverStyle, title: string): string | null {
  const t = escapeXml(title.slice(0, 18));
  if (style in LOG) return `<text x="134" y="164" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="#141414">${t}</text>`;
  if (style in ACADEMY) return `<text x="98" y="222" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="${ACADEMY[style].metal}">${t}</text>`;
  if (style in FLEET) return `<text x="96" y="200" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" letter-spacing="1" fill="${FLEET[style].metal}">${t}</text>`;
  if (style in PLAN) return `<text x="92" y="186" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.5" fill="${PLAN[style].metal}">${t}</text>`;
  if (style in CONSOLE) return `<text x="166" y="233" text-anchor="end" font-family="monospace" font-weight="700" font-size="9" fill="${CONSOLE[style][0]}">${t}</text>`;
  if (style in LENSED) return `<text x="24" y="34" font-family="sans-serif" font-weight="700" font-size="11" fill="#f8fafc">${t}</text>`;
  return null;
}
