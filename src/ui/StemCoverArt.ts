/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { CoverStyle } from "../types/notebook";

/**
 * Generates original 100% offline procedural SVG cover artwork for the
 * Programming, Math, Physics, Chemistry, and Biology cover packs.
 * Returns null if `style` is not handled here.
 */
export function generateStemCoverArt(style: CoverStyle, uid: string, bg: string): string | null {
  switch (style) {
    // ─── Programming Pack ──────────────────────────────────────────────────
    case "code-gnu-linux":
      return gnuLinuxCoverSvg(uid, bg);
    case "code-terminal":
      return terminalCoverSvg(uid, bg);
    case "code-git-graph":
      return gitGraphCoverSvg(uid, bg);
    case "code-circuit":
      return pcbCircuitCoverSvg(uid, bg);
    case "code-syntax-dark":
      return syntaxDarkCoverSvg(uid, bg);
    case "code-matrix-binary":
      return matrixBinaryCoverSvg(uid, bg);
    case "code-algorithms":
      return algorithmsCoverSvg(uid, bg);

    // ─── Math Pack ─────────────────────────────────────────────────────────
    case "math-calculus":
      return calculusCoverSvg(uid, bg);
    case "math-golden-spiral":
      return goldenSpiralCoverSvg(uid, bg);
    case "math-euler-complex":
      return eulerComplexCoverSvg(uid, bg);
    case "math-topology":
      return topologyTorusCoverSvg(uid, bg);
    case "math-linear-algebra":
      return linearAlgebraCoverSvg(uid, bg);

    // ─── Astro AGN ─────────────────────────────────────────────────────────
    case "astro-agn":
      return agnCoverSvg(uid, bg);

    // ─── Physics Pack ──────────────────────────────────────────────────────
    case "phys-quantum-atom":
      return quantumAtomCoverSvg(uid, bg);
    case "phys-schrodinger-cat":
      return schrodingerCatCoverSvg(uid, bg);
    case "phys-relativity":
      return relativityCoverSvg(uid, bg);
    case "phys-maxwell":
      return maxwellEquationsCoverSvg(uid, bg);
    case "phys-em-waves":
      return emWavesCoverSvg(uid, bg);
    case "phys-prism-optics":
      return prismOpticsCoverSvg(uid, bg);
    case "phys-feynman":
      return feynmanCoverSvg(uid, bg);

    // ─── Chemistry Pack ────────────────────────────────────────────────────
    case "chem-organic-hex":
      return organicHexCoverSvg(uid, bg);
    case "chem-periodic":
      return periodicCoverSvg(uid, bg);
    case "chem-flask-lab":
      return labFlaskCoverSvg(uid, bg);
    case "chem-molecular-3d":
      return molecular3dCoverSvg(uid, bg);
    case "chem-crystal-lattice":
      return crystalLatticeCoverSvg(uid, bg);

    // ─── Biology Pack ──────────────────────────────────────────────────────
    case "bio-dna-helix":
      return dnaHelixCoverSvg(uid, bg);
    case "bio-cell-microscopy":
      return cellMicroscopyCoverSvg(uid, bg);
    case "bio-neuron-synapse":
      return neuronSynapseCoverSvg(uid, bg);
    case "bio-botany-leaf":
      return botanyLeafCoverSvg(uid, bg);
    case "bio-microbiome":
      return microbiomeCoverSvg(uid, bg);

    default:
      return null;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// PROGRAMMING PACK
// ═════════════════════════════════════════════════════════════════════════════

function gnuLinuxCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}med" cx="46%" cy="42%" r="58%">
        <stop offset="0%" stop-color="#a82020"/>
        <stop offset="100%" stop-color="#6e1111"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Subtle double editorial frame -->
    <rect x="24" y="12" width="148" height="216" rx="4" fill="none" stroke="#8b1a1a" stroke-opacity="0.24" stroke-width="1"/>
    <!-- GNU/LINUX top header badge -->
    <text x="98" y="64" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="16" letter-spacing="1.4" fill="#2b2b2b">GNU/LINUX</text>
    <!-- Crimson-Maroon Libre Medallion -->
    <circle cx="98" cy="130" r="52" fill="#1c1917"/>
    <circle cx="98" cy="130" r="49.5" fill="#f6f1e4"/>
    <circle cx="98" cy="130" r="47" fill="url(#${uid}med)"/>

    <!-- Stylized GNU Crest (left side of medallion: sweeping curved horns + bearded profile) -->
    <g transform="translate(74 128)" stroke="#1c1917" stroke-linejoin="round" stroke-linecap="round">
      <!-- Sweeping curved GNU horns -->
      <path d="M-2 -18 C-18 -38 -40 -30 -36 -10 C-33 1 -22 2 -19 -6 C-17 -13 -26 -16 -24 -22 C-20 -29 -9 -24 -2 -13 Z" fill="#f6f1e4" stroke-width="2"/>
      <path d="M4 -18 C16 -36 32 -30 28 -14 C25 -6 17 -7 16 -13 C15 -18 20 -21 16 -24 C11 -27 6 -21 2 -13 Z" fill="#f6f1e4" stroke-width="2"/>
      <!-- Horn dark contour bands -->
      <path d="M-28 -22 L-24 -17 M-31 -15 L-26 -12 M-28 -8 L-23 -7 M21 -22 L17 -18 M23 -15 L19 -13" stroke="#1c1917" stroke-width="1.4"/>
      <!-- Drooping ears -->
      <path d="M-15 -5 C-25 -3 -27 5 -20 9 C-16 10 -12 5 -11 1 Z" fill="#f6f1e4" stroke-width="1.8"/>
      <!-- Head & muzzle -->
      <path d="M-14 -14 C-9 -23 6 -23 11 -13 C14 -5 12 10 9 19 C5 27 -5 29 -11 23 C-16 17 -18 3 -14 -14 Z" fill="#f6f1e4" stroke-width="2"/>
      <!-- Shaggy dark forehead mane & beard -->
      <path d="M-13 -13 Q-3 -23 9 -13 Q2 -10 -7 -12 Z" fill="#1c1917" stroke="none"/>
      <path d="M-11 21 L-9 31 L-4 27 L0 33 L4 26 L9 29 L10 19 C4 24 -4 25 -11 21 Z" fill="#1c1917" stroke-width="1.2"/>
      <!-- Expressive eyes, nostrils & friendly grin -->
      <ellipse cx="-6.5" cy="-4.5" rx="2.6" ry="2.2" fill="#ffffff" stroke-width="1.1"/>
      <ellipse cx="3" cy="-4.5" rx="2.6" ry="2.2" fill="#ffffff" stroke-width="1.1"/>
      <circle cx="-6" cy="-4.2" r="1.35" fill="#1c1917" stroke="none"/>
      <circle cx="3.4" cy="-4.2" r="1.35" fill="#1c1917" stroke="none"/>
      <path d="M-5 8 Q-1 10.5 3.5 8" fill="none" stroke-width="1.4"/>
      <path d="M-7 14 Q0 20.5 7 14.5" fill="none" stroke-width="1.6"/>
    </g>

    <!-- Stylized Tux-Inspired Penguin (right side of medallion) -->
    <g transform="translate(122 134)" stroke="#1c1917" stroke-linejoin="round" stroke-linecap="round">
      <!-- Body & flippers -->
      <path d="M-17 4 C-20 -14 -12 -32 0 -32 C12 -32 19 -14 17 4 C22 16 24 26 18 32 L-18 32 C-24 26 -22 16 -17 4 Z" fill="#18181b" stroke-width="2"/>
      <!-- Left & right raised flippers -->
      <path d="M-16 -2 C-24 8 -26 18 -20 22 C-16 23 -13 16 -12 8" fill="#18181b" stroke-width="1.8"/>
      <path d="M16 -2 C24 8 26 18 20 22 C16 23 13 16 12 8" fill="#18181b" stroke-width="1.8"/>
      <!-- Cream belly -->
      <ellipse cx="0" cy="11" rx="12.5" ry="18.5" fill="#fbf8f0" stroke="none"/>
      <!-- Eyes -->
      <ellipse cx="-4.8" cy="-16.5" rx="3.1" ry="4.1" fill="#ffffff" stroke-width="1.2"/>
      <ellipse cx="4.8" cy="-16.5" rx="3.1" ry="4.1" fill="#ffffff" stroke-width="1.2"/>
      <circle cx="-4.2" cy="-16" r="1.6" fill="#18181b" stroke="none"/>
      <circle cx="4.2" cy="-16" r="1.6" fill="#18181b" stroke="none"/>
      <circle cx="-4.7" cy="-16.8" r="0.6" fill="#ffffff" stroke="none"/>
      <circle cx="3.7" cy="-16.8" r="0.6" fill="#ffffff" stroke="none"/>
      <!-- Golden beak -->
      <path d="M-9 -9.5 Q0 -15 9 -9.5 Q0 -3.5 -9 -9.5 Z" fill="#f59e0b" stroke-width="1.5"/>
      <path d="M-7 -9.2 Q0 -6.5 7 -9.2" fill="none" stroke-width="1.1"/>
      <!-- Golden webbed feet -->
      <path d="M-18 26 L-24 34 L-16 36 L-12 38 L-4 34 L-8 25 Z" fill="#f59e0b" stroke-width="1.6"/>
      <path d="M18 26 L24 34 L16 36 L12 38 L4 34 L8 25 Z" fill="#f59e0b" stroke-width="1.6"/>
    </g>

    <!-- Bottom Free Software banner -->
    <line x1="42" y1="194" x2="154" y2="194" stroke="#8b1a1a" stroke-opacity="0.4" stroke-width="1"/>
    <text x="98" y="209" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="8.6" letter-spacing="1.6" fill="#7f1d1d">FREE SOFTWARE</text>
    <text x="98" y="220" text-anchor="middle" font-family="monospace" font-size="6.4" letter-spacing="2.2" fill="#44403c">LIBRE · OPEN SOURCE</text>
  `;
}

function terminalCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}glow" cx="55%" cy="52%" r="60%">
        <stop offset="0%" stop-color="#22c55e" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}glow)"/>
    <!-- Terminal window frame -->
    <rect x="28" y="54" width="138" height="156" rx="8" fill="#161b22" stroke="#30363d" stroke-width="1.3"/>
    <rect x="28" y="54" width="138" height="20" rx="8" fill="#21262d"/>
    <rect x="28" y="66" width="138" height="8" fill="#21262d"/>
    <circle cx="40" cy="64" r="3" fill="#f87171"/>
    <circle cx="50" cy="64" r="3" fill="#fbbf24"/>
    <circle cx="60" cy="64" r="3" fill="#4ade80"/>
    <text x="104" y="67" text-anchor="middle" font-family="monospace" font-size="6.5" fill="#8b949e">bash — ~/dev</text>
    <!-- Hero shell prompt emblem -->
    <path d="M44 96 L58 106 L44 116" fill="none" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="65" y1="116" x2="82" y2="116" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
    <!-- Terminal code lines -->
    <g font-family="monospace" font-size="7.4">
      <text x="40" y="140" fill="#4ade80">$ <tspan fill="#e6edf3">uname -sr</tspan></text>
      <text x="40" y="153" fill="#7ee787">Linux 6.12-libre</text>
      <text x="40" y="170" fill="#4ade80">$ <tspan fill="#e6edf3">git status</tspan></text>
      <text x="40" y="183" fill="#79c0ff">On branch main</text>
      <text x="40" y="198" fill="#4ade80">$ <tspan fill="#e6edf3">vim</tspan></text>
      <rect x="65" y="191" width="5.5" height="9" fill="#4ade80" fill-opacity="0.88"/>
    </g>
  `;
}

function gitGraphCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}g" cx="55%" cy="50%" r="60%">
        <stop offset="0%" stop-color="#f97316" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}g)"/>
    <!-- Subtle horizontal commit guide lines -->
    <g stroke="#334155" stroke-opacity="0.35" stroke-width="0.7" stroke-dasharray="2 3">
      <line x1="32" y1="68" x2="164" y2="68"/>
      <line x1="32" y1="104" x2="164" y2="104"/>
      <line x1="32" y1="140" x2="164" y2="140"/>
      <line x1="32" y1="176" x2="164" y2="176"/>
      <line x1="32" y1="210" x2="164" y2="210"/>
    </g>
    <!-- Git branch paths -->
    <g fill="none" stroke-width="3.2" stroke-linecap="round">
      <!-- main branch (cyan) -->
      <line x1="56" y1="54" x2="56" y2="218" stroke="#38bdf8"/>
      <!-- feature branch (orange) -->
      <path d="M56 176 C56 156 96 156 96 140 L96 104 C96 86 56 86 56 68" stroke="#f97316"/>
      <!-- experiment branch (violet) -->
      <path d="M96 140 C96 124 132 124 132 110 L132 88" stroke="#a855f7"/>
      <!-- hotfix branch (emerald) -->
      <path d="M56 210 C56 196 116 196 116 176" stroke="#34d399"/>
    </g>
    <!-- Commit nodes -->
    <g stroke="#0f172a" stroke-width="2">
      <circle cx="56" cy="68" r="6" fill="#38bdf8"/>
      <circle cx="56" cy="104" r="5.5" fill="#38bdf8"/>
      <circle cx="56" cy="176" r="5.5" fill="#38bdf8"/>
      <circle cx="56" cy="210" r="5.5" fill="#38bdf8"/>
      <circle cx="96" cy="104" r="5.5" fill="#f97316"/>
      <circle cx="96" cy="140" r="5.5" fill="#f97316"/>
      <circle cx="132" cy="88" r="5.5" fill="#a855f7"/>
      <circle cx="116" cy="176" r="5.5" fill="#34d399"/>
    </g>
    <!-- Commit pills & hashes -->
    <rect x="68" y="61" width="44" height="14" rx="4" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8" stroke-width="0.9"/>
    <text x="90" y="70.5" text-anchor="middle" font-family="monospace" font-weight="700" font-size="6.8" fill="#bae6fd">main</text>
    <rect x="108" y="133" width="48" height="14" rx="4" fill="#f97316" fill-opacity="0.22" stroke="#fb923c" stroke-width="0.9"/>
    <text x="132" y="142.5" text-anchor="middle" font-family="monospace" font-weight="700" font-size="6.5" fill="#fed7aa">feat/ui</text>
    <text x="128" y="179" font-family="monospace" font-size="6.6" fill="#6ee7b7">v1.0</text>
    <text x="70" y="213" font-family="monospace" font-size="6.4" fill="#94a3b8">a1f3c9e</text>
  `;
}

function pcbCircuitCoverSvg(uid: string, bg: string): string {
  const pins: string[] = [];
  for (let i = 0; i < 6; i++) {
    const off = -20 + i * 8;
    pins.push(
      `<line x1="${98 + off}" y1="90" x2="${98 + off}" y2="98" stroke="#fbbf24" stroke-width="2.2"/>`,
      `<line x1="${98 + off}" y1="158" x2="${98 + off}" y2="166" stroke="#fbbf24" stroke-width="2.2"/>`,
      `<line x1="60" y1="${128 + off}" x2="68" y2="${128 + off}" stroke="#fbbf24" stroke-width="2.2"/>`,
      `<line x1="128" y1="${128 + off}" x2="136" y2="${128 + off}" stroke="#fbbf24" stroke-width="2.2"/>`,
    );
  }
  return `
    <defs>
      <radialGradient id="${uid}pcb" cx="55%" cy="52%" r="68%">
        <stop offset="0%" stop-color="#115e46"/>
        <stop offset="100%" stop-color="${bg}"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}pcb)"/>
    <!-- Copper/gold 45-degree PCB traces -->
    <g fill="none" stroke="#fbbf24" stroke-opacity="0.58" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="78,90 78,66 56,44 26,44"/>
      <polyline points="94,90 94,58 112,40 162,40"/>
      <polyline points="110,90 110,72 134,48 134,18"/>
      <polyline points="60,112 38,112 24,98"/>
      <polyline points="60,128 36,128 24,140"/>
      <polyline points="60,144 42,144 28,158 28,214"/>
      <polyline points="136,112 156,112 170,98"/>
      <polyline points="136,128 162,128 172,138"/>
      <polyline points="136,144 154,144 166,156 166,210"/>
      <polyline points="78,166 78,194 58,214 38,214"/>
      <polyline points="98,166 98,206 116,224"/>
      <polyline points="118,166 118,192 142,216 162,216"/>
    </g>
    <!-- Solder vias -->
    <g fill="${bg}" stroke="#fbbf24" stroke-width="1.8">
      <circle cx="42" cy="64" r="3.4"/>
      <circle cx="152" cy="68" r="3.4"/>
      <circle cx="38" cy="186" r="3.4"/>
      <circle cx="152" cy="188" r="3.4"/>
      <circle cx="134" cy="24" r="2.8"/>
      <circle cx="116" cy="224" r="2.8"/>
    </g>
    <!-- Central QFP Microchip IC -->
    ${pins.join("")}
    <rect x="68" y="98" width="60" height="60" rx="5" fill="#111827" stroke="#fbbf24" stroke-width="1.6"/>
    <rect x="76" y="106" width="44" height="44" rx="3" fill="none" stroke="#34d399" stroke-opacity="0.35" stroke-width="1"/>
    <circle cx="77" cy="107" r="2.5" fill="#fbbf24"/>
    <text x="98" y="127" text-anchor="middle" font-family="monospace" font-weight="700" font-size="8.5" fill="#fde68a">RISC-V</text>
    <text x="98" y="139" text-anchor="middle" font-family="monospace" font-size="6.4" fill="#6ee7b7">64-BIT</text>
  `;
}

function syntaxDarkCoverSvg(uid: string, bg: string): string {
  const rows: Array<{ y: number; segs: Array<[number, number, string]> }> = [
    { y: 66, segs: [[46, 22, "#c084fc"], [72, 34, "#38bdf8"], [110, 16, "#94a3b8"]] },
    { y: 80, segs: [[54, 18, "#f472b6"], [76, 44, "#34d399"]] },
    { y: 94, segs: [[54, 28, "#fb923c"], [86, 24, "#e2e8f0"], [114, 30, "#38bdf8"]] },
    { y: 108, segs: [[62, 16, "#c084fc"], [82, 38, "#fde68a"]] },
    { y: 122, segs: [[62, 48, "#34d399"], [114, 22, "#fb923c"]] },
    { y: 136, segs: [[54, 14, "#c084fc"], [72, 26, "#f472b6"], [102, 34, "#38bdf8"]] },
    { y: 150, segs: [[46, 12, "#94a3b8"]] },
    { y: 168, segs: [[46, 24, "#c084fc"], [74, 30, "#38bdf8"], [108, 28, "#fb923c"]] },
    { y: 182, segs: [[54, 36, "#34d399"], [94, 40, "#e2e8f0"]] },
    { y: 196, segs: [[54, 20, "#f472b6"], [78, 30, "#fde68a"]] },
  ];
  const codeBlocks = rows
    .map((row, idx) => {
      const ln = `<text x="34" y="${row.y + 4.5}" text-anchor="end" font-family="monospace" font-size="6.4" fill="#585b70">${idx + 1}</text>`;
      const bars = row.segs
        .map(([x, w, col]) => `<rect x="${x}" y="${row.y}" width="${w}" height="5" rx="2.5" fill="${col}" fill-opacity="0.88"/>`)
        .join("");
      return ln + bars;
    })
    .join("");

  return `
    <defs>
      <radialGradient id="${uid}syn" cx="65%" cy="40%" r="65%">
        <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}syn)"/>
    <!-- Active line highlight & gutter -->
    <rect x="24" y="104" width="146" height="13" fill="#313244" fill-opacity="0.65"/>
    <line x1="40" y1="54" x2="40" y2="214" stroke="#313244" stroke-width="1"/>
    <!-- Large decorative curly braces watermark -->
    <text x="148" y="176" text-anchor="middle" font-family="monospace" font-weight="700" font-size="56" fill="#c084fc" fill-opacity="0.12">{}</text>
    ${codeBlocks}
  `;
}

function matrixBinaryCoverSvg(uid: string, bg: string): string {
  const cols: string[] = [];
  const xCoords = [26, 40, 54, 68, 82, 96, 110, 124, 138, 152, 166];
  for (let c = 0; c < xCoords.length; c++) {
    const x = xCoords[c];
    const startY = 46 + ((c * 29) % 44);
    const len = 7 + ((c * 5) % 6);
    for (let r = 0; r < len; r++) {
      const y = startY + r * 14;
      if (y > 228) break;
      const bit = (((c * 17 + r * 31 + ((c * r) >> 1)) & 1) === 1 ? "1" : "0");
      const isHead = r === len - 1 || y + 14 > 228;
      const op = isHead ? "0.95" : (0.18 + (r / len) * 0.62).toFixed(2);
      const fill = isHead ? "#d1fae5" : "#10b981";
      cols.push(`<text x="${x}" y="${y}" text-anchor="middle" font-family="monospace" font-weight="${isHead ? "700" : "500"}" font-size="9.5" fill="${fill}" fill-opacity="${op}">${bit}</text>`);
    }
  }
  return `
    <defs>
      <radialGradient id="${uid}mx" cx="55%" cy="55%" r="65%">
        <stop offset="0%" stop-color="#10b981" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}mx)"/>
    ${cols.join("")}
  `;
}

function algorithmsCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}alg" cx="54%" cy="50%" r="64%">
        <stop offset="0%" stop-color="#0284c7" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}alg)"/>
    <!-- Graph / Binary Tree Edges -->
    <g stroke="#38bdf8" stroke-opacity="0.48" stroke-width="1.6">
      <line x1="98" y1="68" x2="62" y2="108"/>
      <line x1="98" y1="68" x2="134" y2="108"/>
      <line x1="62" y1="108" x2="42" y2="152"/>
      <line x1="62" y1="108" x2="82" y2="152"/>
      <line x1="134" y1="108" x2="114" y2="152"/>
      <line x1="134" y1="108" x2="154" y2="152"/>
      <line x1="82" y1="152" x2="114" y2="152" stroke-dasharray="3 2.5"/>
    </g>
    <!-- Highlighted shortest path in gold -->
    <polyline points="98,68 62,108 82,152 114,152" fill="none" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- Tree / Graph Nodes -->
    <g stroke-width="2">
      <circle cx="98" cy="68" r="9.5" fill="#0c192c" stroke="#fbbf24"/>
      <circle cx="62" cy="108" r="8.5" fill="#0c192c" stroke="#fbbf24"/>
      <circle cx="134" cy="108" r="8.5" fill="#0c192c" stroke="#38bdf8"/>
      <circle cx="42" cy="152" r="7.5" fill="#0c192c" stroke="#38bdf8"/>
      <circle cx="82" cy="152" r="8.5" fill="#0c192c" stroke="#fbbf24"/>
      <circle cx="114" cy="152" r="8.5" fill="#fbbf24" stroke="#fef3c7"/>
      <circle cx="154" cy="152" r="7.5" fill="#0c192c" stroke="#38bdf8"/>
    </g>
    <!-- Node labels & Big-O footer -->
    <g font-family="monospace" font-weight="700" font-size="7.5" text-anchor="middle" fill="#e0f2fe">
      <text x="98" y="70.5">8</text>
      <text x="62" y="110.5">3</text>
      <text x="134" y="110.5">12</text>
      <text x="42" y="154.5">1</text>
      <text x="82" y="154.5">6</text>
      <text x="114" y="154.5" fill="#0c192c">9</text>
      <text x="154" y="154.5">15</text>
    </g>
    <text x="98" y="196" text-anchor="middle" font-family="monospace" font-weight="700" font-size="11" fill="#7dd3fc">O(n log n)</text>
    <text x="98" y="212" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="8.5" fill="#fde68a" fill-opacity="0.82">λx. f(x)</text>
  `;
}

// ═════════════════════════════════════════════════════════════════════════════
// MATH PACK
// ═════════════════════════════════════════════════════════════════════════════

function calculusCoverSvg(uid: string, bg: string): string {
  // Shaded Riemann sum bars under a smooth curve
  const bars = [
    [48, 148, 12, 34],
    [62, 124, 12, 58],
    [76, 102, 12, 80],
    [90, 96, 12, 86],
    [104, 112, 12, 70],
    [118, 134, 12, 48],
    [132, 150, 12, 32],
  ]
    .map(
      ([x, y, w, h]) =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#818cf8" fill-opacity="0.24" stroke="#a5b4fc" stroke-opacity="0.52" stroke-width="0.8"/>`,
    )
    .join("");
  return `
    <defs>
      <linearGradient id="${uid}area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#6366f1" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#6366f1" stop-opacity="0.04"/>
      </linearGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Axes -->
    <line x1="36" y1="182" x2="162" y2="182" stroke="#64748b" stroke-width="1.2"/>
    <line x1="42" y1="68" x2="42" y2="192" stroke="#64748b" stroke-width="1.2"/>
    <!-- Area & Riemann bars -->
    <path d="M46 164 C66 136 78 90 96 92 C114 94 128 148 152 154 L152 182 L46 182 Z" fill="url(#${uid}area)"/>
    ${bars}
    <!-- Smooth f(x) curve & tangent -->
    <path d="M42 168 C66 138 78 90 96 92 C114 94 128 148 158 152" fill="none" stroke="#c7d2fe" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="62" y1="126" x2="108" y2="76" stroke="#fbbf24" stroke-width="1.3" stroke-dasharray="3 2.5"/>
    <circle cx="82" cy="104" r="3.4" fill="#fbbf24"/>
    <!-- Classic Calculus notation -->
    <text x="102" y="212" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="13" fill="#e0e7ff">∫ f(x) dx</text>
    <text x="132" y="78" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="9.5" fill="#94a3b8">∂f / ∂x</text>
  `;
}

function goldenSpiralCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}gold" cx="55%" cy="55%" r="55%">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}gold)"/>
    <!-- Golden Ratio Fibonacci Rectangles (vertical proportion) -->
    <g fill="none" stroke="#b45309" stroke-opacity="0.48" stroke-width="1.1">
      <rect x="38" y="56" width="118" height="148"/>
      <line x1="38" y1="130" x2="156" y2="130"/>
      <line x1="110" y1="130" x2="110" y2="204"/>
      <line x1="110" y1="158" x2="156" y2="158"/>
      <line x1="128" y1="130" x2="128" y2="158"/>
      <line x1="110" y1="147" x2="128" y2="147"/>
    </g>
    <!-- Golden Spiral Arc -->
    <path d="M38 130 A74 74 0 0 1 112 56 A44 44 0 0 1 156 100 L156 130 A46 46 0 0 1 110 176 A28 28 0 0 1 82 148 A17 17 0 0 1 99 131 A11 11 0 0 1 110 142" fill="none" stroke="#92400e" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="110" cy="142" r="2.8" fill="#d97706"/>
    <!-- Phi formula -->
    <text x="98" y="224" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="11.5" fill="#78350f">φ = (1 + √5) / 2</text>
  `;
}

function eulerComplexCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}ec" cx="55%" cy="50%" r="55%">
        <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}ec)"/>
    <!-- Complex plane Re / Im axes -->
    <line x1="32" y1="126" x2="164" y2="126" stroke="#64748b" stroke-width="1.1"/>
    <line x1="98" y1="62" x2="98" y2="190" stroke="#64748b" stroke-width="1.1"/>
    <text x="158" y="121" font-family="Georgia, serif" font-style="italic" font-size="8" fill="#94a3b8">Re</text>
    <text x="103" y="68" font-family="Georgia, serif" font-style="italic" font-size="8" fill="#94a3b8">Im</text>
    <!-- Unit circle -->
    <circle cx="98" cy="126" r="46" fill="none" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.6"/>
    <!-- Right triangle projection & phase vector e^(iθ) -->
    <line x1="98" y1="126" x2="132" y2="95" stroke="#fb7185" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="132" y1="95" x2="132" y2="126" stroke="#fde68a" stroke-opacity="0.7" stroke-width="1.1" stroke-dasharray="2.5 2"/>
    <path d="M114 126 A16 16 0 0 0 110 115" fill="none" stroke="#fde68a" stroke-width="1.4"/>
    <circle cx="132" cy="95" r="3.6" fill="#fb7185"/>
    <circle cx="52" cy="126" r="3.2" fill="#38bdf8"/>
    <text x="118" y="120" font-family="Georgia, serif" font-style="italic" font-size="8.2" fill="#fde68a">θ</text>
    <text x="138" y="90" font-family="Georgia, serif" font-style="italic" font-size="8.5" fill="#fecdd3">e^(iθ)</text>
    <!-- Euler's Identity -->
    <text x="98" y="212" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="12.5" fill="#f8fafc">e^(iπ) + 1 = 0</text>
  `;
}

function topologyTorusCoverSvg(uid: string, bg: string): string {
  // Parametric wireframe torus projection
  const rings: string[] = [];
  const count = 16;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2;
    const cx = 98 + Math.cos(ang) * 32;
    const cy = 128 + Math.sin(ang) * 20;
    const col = i % 2 === 0 ? "#a78bfa" : "#38bdf8";
    const op = (0.28 + 0.32 * (0.5 + 0.5 * Math.sin(ang))).toFixed(2);
    rings.push(
      `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="20" ry="18" fill="none" stroke="${col}" stroke-opacity="${op}" stroke-width="1.1"/>`,
    );
  }
  return `
    <defs>
      <radialGradient id="${uid}tor" cx="55%" cy="52%" r="58%">
        <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}tor)"/>
    ${rings.join("")}
    <ellipse cx="98" cy="128" rx="52" ry="38" fill="none" stroke="#c4b5fd" stroke-opacity="0.38" stroke-width="1.2"/>
    <ellipse cx="98" cy="128" rx="14" ry="8" fill="${bg}" stroke="#7dd3fc" stroke-opacity="0.55" stroke-width="1.2"/>
    <text x="98" y="206" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="10.5" fill="#ddd6fe">T² = S¹ × S¹</text>
  `;
}

function linearAlgebraCoverSvg(uid: string, bg: string): string {
  const grid: string[] = [];
  // Sheared linear-transformation grid lines
  for (let i = -3; i <= 3; i++) {
    const x0 = 98 + i * 20;
    grid.push(
      `<line x1="${x0 - 22}" y1="62" x2="${x0 + 22}" y2="188" stroke="#0f766e" stroke-opacity="0.22" stroke-width="0.9"/>`,
    );
    const y0 = 126 + i * 18;
    grid.push(
      `<line x1="34" y1="${y0 + 12}" x2="162" y2="${y0 - 12}" stroke="#0f766e" stroke-opacity="0.22" stroke-width="0.9"/>`,
    );
  }
  return `
    <rect width="180" height="240" fill="${bg}"/>
    ${grid.join("")}
    <!-- Transformed unit parallelogram -->
    <polygon points="98,126 138,118 150,82 110,90" fill="#14b8a6" fill-opacity="0.18" stroke="#0f766e" stroke-width="1.1"/>
    <!-- Basis eigenvectors î and ĵ -->
    <line x1="98" y1="126" x2="138" y2="118" stroke="#dc2626" stroke-width="2.6" stroke-linecap="round"/>
    <polygon points="142,117 134,114 135,122" fill="#dc2626"/>
    <line x1="98" y1="126" x2="110" y2="90" stroke="#1d4ed8" stroke-width="2.6" stroke-linecap="round"/>
    <polygon points="111,86 106,93 114,95" fill="#1d4ed8"/>
    <circle cx="98" cy="126" r="3.2" fill="#0f172a"/>
    <text x="145" y="128" font-family="Georgia, serif" font-weight="700" font-size="9" fill="#b91c1c">î</text>
    <text x="115" y="86" font-family="Georgia, serif" font-weight="700" font-size="9" fill="#1d4ed8">ĵ</text>
    <!-- Eigenvalue equation -->
    <text x="98" y="210" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-weight="700" font-size="12" fill="#134e4a">Av = λv</text>
  `;
}

// ═════════════════════════════════════════════════════════════════════════════
// PHYSICS PACK
// ═════════════════════════════════════════════════════════════════════════════

function quantumAtomCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}nuc" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="45%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}lobe" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#0891b2" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Quantum p-orbital probability lobes -->
    <ellipse cx="98" cy="96" rx="22" ry="30" fill="url(#${uid}lobe)"/>
    <ellipse cx="98" cy="156" rx="22" ry="30" fill="url(#${uid}lobe)"/>
    <!-- Atomic orbitals -->
    <g fill="none" stroke-width="1.5">
      <ellipse cx="98" cy="126" rx="54" ry="20" stroke="#38bdf8" stroke-opacity="0.72" transform="rotate(-32 98 126)"/>
      <ellipse cx="98" cy="126" rx="54" ry="20" stroke="#818cf8" stroke-opacity="0.72" transform="rotate(32 98 126)"/>
      <ellipse cx="98" cy="126" rx="54" ry="20" stroke="#2dd4bf" stroke-opacity="0.55" transform="rotate(90 98 126)"/>
    </g>
    <!-- Electrons -->
    <circle cx="144" cy="98" r="3.4" fill="#7dd3fc"/>
    <circle cx="52" cy="154" r="3.4" fill="#c4b5fd"/>
    <circle cx="98" cy="72" r="3.2" fill="#5eead4"/>
    <!-- Glowing Nucleus -->
    <circle cx="98" cy="126" r="14" fill="url(#${uid}nuc)"/>
    <circle cx="98" cy="126" r="5" fill="#ffffff"/>
    <!-- Schrödinger Equation & Canonical Commutator -->
    <text x="98" y="204" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="11" fill="#bae6fd">iℏ ∂ψ/∂t = Ĥψ</text>
    <text x="98" y="220" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="8.6" fill="#7dd3fc" fill-opacity="0.78">[x̂, p̂] = iℏ</text>
  `;
}

function schrodingerCatCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}qglow" cx="54%" cy="50%" r="54%">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.32"/>
        <stop offset="55%" stop-color="#7c3aed" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="${uid}leftHalf">
        <rect x="0" y="0" width="98" height="240"/>
      </clipPath>
      <clipPath id="${uid}rightHalf">
        <rect x="98" y="0" width="82" height="240"/>
      </clipPath>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}qglow)"/>
    <!-- Isometric Quantum Superposition Box -->
    <g fill="none" stroke-linejoin="round">
      <polygon points="98,66 150,92 98,118 46,92" fill="#1e1b4b" fill-opacity="0.4" stroke="#818cf8" stroke-opacity="0.55" stroke-width="1.3"/>
      <polyline points="46,92 46,158 98,184 150,158 150,92" stroke="#818cf8" stroke-opacity="0.6" stroke-width="1.4"/>
      <line x1="98" y1="118" x2="98" y2="184" stroke="#38bdf8" stroke-opacity="0.32" stroke-width="1" stroke-dasharray="3 2.5"/>
    </g>
    <!-- Cat silhouette — LEFT HALF: |alive⟩ solid glowing cyan-white -->
    <g clip-path="url(#${uid}leftHalf)">
      <path d="M78 102 L82 86 L92 96 C95 95 101 95 104 96 L114 86 L118 102 C122 108 122 118 116 125 C121 134 120 150 112 158 L84 158 C76 150 75 134 80 125 C74 118 74 108 78 102 Z" fill="#e0f2fe" fill-opacity="0.92" stroke="#38bdf8" stroke-width="1.6"/>
      <!-- Alive bright eye, nose & whiskers -->
      <ellipse cx="89" cy="111" rx="3.2" ry="3.8" fill="#0f172a"/>
      <circle cx="88.3" cy="110" r="1.2" fill="#38bdf8"/>
      <polygon points="95.5,117 98,117 98,119.5" fill="#fb7185"/>
      <path d="M92 121.5 Q95 123.5 98 121" fill="none" stroke="#0f172a" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M76 116 L66 114 M76 120 L66 122" stroke="#7dd3fc" stroke-width="1.1" stroke-linecap="round"/>
    </g>
    <!-- Cat silhouette — RIGHT HALF: |dead⟩ ghosted dashed quantum wave-state -->
    <g clip-path="url(#${uid}rightHalf)">
      <path d="M78 102 L82 86 L92 96 C95 95 101 95 104 96 L114 86 L118 102 C122 108 122 118 116 125 C121 134 120 150 112 158 L84 158 C76 150 75 134 80 125 C74 118 74 108 78 102 Z" fill="#c084fc" fill-opacity="0.16" stroke="#c084fc" stroke-width="1.6" stroke-dasharray="3 2.5"/>
      <!-- X eye for |dead⟩ eigenstate + wavy whiskers -->
      <path d="M104 108 L110 114 M110 108 L104 114" stroke="#f472b6" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M120 116 L130 114 M120 120 L130 122" stroke="#c084fc" stroke-opacity="0.65" stroke-width="1.1" stroke-dasharray="2 2" stroke-linecap="round"/>
    </g>
    <!-- Center quantum wave superposition divider -->
    <path d="M98 76 Q102 88 98 100 Q94 112 98 124 Q102 136 98 148 Q94 160 98 172" fill="none" stroke="#fde047" stroke-opacity="0.72" stroke-width="1.2"/>
    <!-- Quantum superposition ket notation -->
    <text x="98" y="204" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="9.5" fill="#e0f2fe">|ψ⟩ = (|alive⟩ + |dead⟩)/√2</text>
    <text x="98" y="219" text-anchor="middle" font-family="monospace" font-size="7.2" fill="#c4b5fd" fill-opacity="0.8">SUPERPOSITION</text>
  `;
}

function maxwellEquationsCoverSvg(uid: string, bg: string): string {
  // Subtle glowing electromagnetic wave backdrop across bottom
  const wPts: string[] = [];
  const wPts2: string[] = [];
  for (let i = 0; i <= 32; i++) {
    const x = 24 + (i / 32) * 148;
    const p = (i / 32) * Math.PI * 4;
    wPts.push(`${x.toFixed(1)},${(196 + Math.sin(p) * 12).toFixed(1)}`);
    wPts2.push(`${x.toFixed(1)},${(196 + Math.cos(p) * 8).toFixed(1)}`);
  }
  return `
    <defs>
      <radialGradient id="${uid}mxw" cx="55%" cy="46%" r="64%">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.2"/>
        <stop offset="55%" stop-color="#38bdf8" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}mxw)"/>
    <rect x="26" y="48" width="144" height="122" rx="8" fill="#0f172a" fill-opacity="0.55" stroke="#38bdf8" stroke-opacity="0.3" stroke-width="1"/>
    <!-- All 4 Maxwell's Equations -->
    <g font-family="Georgia, serif" font-style="italic" font-size="11.2">
      <text x="38" y="74" fill="#fde68a">∇ · E = ρ / ε₀</text>
      <text x="38" y="102" fill="#7dd3fc">∇ · B = 0</text>
      <text x="38" y="130" fill="#fda4af">∇ × E = −∂B / ∂t</text>
      <text x="38" y="156" fill="#6ee7b7" font-size="10.2">∇ × B = μ₀J + μ₀ε₀∂E/∂t</text>
    </g>
    <!-- Propagating EM waves -->
    <line x1="24" y1="196" x2="172" y2="196" stroke="#475569" stroke-width="0.9"/>
    <polyline points="${wPts.join(" ")}" fill="none" stroke="#fb7185" stroke-opacity="0.8" stroke-width="1.8"/>
    <polyline points="${wPts2.join(" ")}" fill="none" stroke="#38bdf8" stroke-opacity="0.75" stroke-width="1.6"/>
    <text x="98" y="224" text-anchor="middle" font-family="monospace" font-size="7.2" letter-spacing="1.4" fill="#cbd5e1">c = 1 / √(μ₀ε₀)</text>
  `;
}

function agnCoverSvg(uid: string, bg: string): string {
  // Deterministic deep-space starfield around the Active Galactic Nucleus
  const stars: string[] = [];
  for (let i = 0; i < 42; i++) {
    const x = 20 + ((i * 53 + 17) % 154);
    const y = 10 + ((i * 79 + 29) % 218);
    const r = i % 6 === 0 ? 1.3 : i % 3 === 0 ? 0.85 : 0.5;
    const op = (0.3 + ((i * 19) % 60) / 100).toFixed(2);
    stars.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#e0e7ff" fill-opacity="${op}"/>`);
  }
  return `
    <defs>
      <radialGradient id="${uid}core" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
        <stop offset="28%" stop-color="#fef08a" stop-opacity="0.92"/>
        <stop offset="56%" stop-color="#f97316" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#05060f" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${uid}jetUp" x1="0.5" y1="1" x2="0.5" y2="0">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
        <stop offset="22%" stop-color="#38bdf8" stop-opacity="0.88"/>
        <stop offset="62%" stop-color="#818cf8" stop-opacity="0.48"/>
        <stop offset="100%" stop-color="#c084fc" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${uid}jetDn" x1="0.5" y1="0" x2="0.5" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
        <stop offset="22%" stop-color="#38bdf8" stop-opacity="0.88"/>
        <stop offset="62%" stop-color="#818cf8" stop-opacity="0.48"/>
        <stop offset="100%" stop-color="#c084fc" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="${uid}torus" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fb923c" stop-opacity="0.82"/>
        <stop offset="48%" stop-color="#9a3412" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#05060f" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    ${stars.join("")}
    <!-- Active Galactic Nucleus tilted diagonally so twin relativistic jets span the cover -->
    <g transform="translate(98 128) rotate(28)">
      <!-- Wide synchrotron plasma jet aura -->
      <polygon points="-2,0 -18,-108 18,-108 2,0" fill="url(#${uid}jetUp)" fill-opacity="0.42"/>
      <polygon points="-2,0 -18,108 18,108 2,0" fill="url(#${uid}jetDn)" fill-opacity="0.42"/>
      <!-- Collimated relativistic jet beam core -->
      <polygon points="-1.2,0 -6.5,-102 6.5,-102 1.2,0" fill="url(#${uid}jetUp)"/>
      <polygon points="-1.2,0 -6.5,102 6.5,102 1.2,0" fill="url(#${uid}jetDn)"/>
      <!-- Helical magnetic field lines & jet shock knots -->
      <circle cx="0" cy="-36" r="3.2" fill="#e0f2fe" fill-opacity="0.82"/>
      <circle cx="0" cy="-64" r="2.6" fill="#bae6fd" fill-opacity="0.62"/>
      <circle cx="0" cy="38" r="3.2" fill="#e0f2fe" fill-opacity="0.82"/>
      <circle cx="0" cy="66" r="2.6" fill="#bae6fd" fill-opacity="0.62"/>
      <!-- Dusty Molecular Torus & Blazing Accretion Disk -->
      <ellipse cx="0" cy="0" rx="64" ry="22" fill="url(#${uid}torus)"/>
      <ellipse cx="0" cy="0" rx="54" ry="13" fill="none" stroke="#fb923c" stroke-opacity="0.82" stroke-width="3.6"/>
      <ellipse cx="0" cy="0" rx="40" ry="9" fill="none" stroke="#fef08a" stroke-opacity="0.92" stroke-width="2.2"/>
      <ellipse cx="0" cy="0" rx="28" ry="6" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.3"/>
      <!-- Supermassive Black Hole Shadow & Blazar Core -->
      <circle cx="0" cy="0" r="22" fill="url(#${uid}core)"/>
      <circle cx="0" cy="0" r="8.5" fill="#03040a" stroke="#fde047" stroke-width="1.3"/>
      <!-- Foreground jet beam emerging in front of disk -->
      <polygon points="-1.4,-4 -4,-44 4,-44 1.4,-4" fill="url(#${uid}jetUp)" fill-opacity="0.9"/>
    </g>
  `;
}

function relativityCoverSvg(uid: string, bg: string): string {
  // Warped 3D spacetime gravity-well funnel grid
  const curves: string[] = [];
  for (let i = -4; i <= 4; i++) {
    const offset = i * 15;
    const dip = Math.max(0, 48 - Math.abs(i) * 11);
    curves.push(
      `<path d="M26 ${132 + offset * 0.45} Q98 ${132 + offset * 0.45 + dip} 170 ${132 + offset * 0.45}" fill="none" stroke="#f59e0b" stroke-opacity="${(0.24 + (4 - Math.abs(i)) * 0.08).toFixed(2)}" stroke-width="1"/>`,
    );
  }
  for (let j = -3; j <= 3; j++) {
    const x = 98 + j * 20;
    const pull = j * 6;
    curves.push(
      `<path d="M${x} 96 Q${x - pull} 148 ${x} 192" fill="none" stroke="#fbbf24" stroke-opacity="0.28" stroke-width="0.9"/>`,
    );
  }
  return `
    <defs>
      <radialGradient id="${uid}mass" cx="42%" cy="38%" r="58%">
        <stop offset="0%" stop-color="#fef3c7"/>
        <stop offset="45%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#78350f"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    ${curves.join("")}
    <!-- Concentric gravity well rings -->
    <ellipse cx="98" cy="154" rx="28" ry="9" fill="none" stroke="#fde68a" stroke-opacity="0.45" stroke-width="1"/>
    <ellipse cx="98" cy="168" rx="16" ry="5" fill="none" stroke="#fde68a" stroke-opacity="0.38" stroke-width="0.9"/>
    <!-- Massive gravitating sphere -->
    <circle cx="98" cy="116" r="18" fill="url(#${uid}mass)"/>
    <!-- Einstein field equation & mass-energy equivalence -->
    <text x="98" y="204" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="10.2" fill="#fde68a">Gμν + Λgμν = (8πG/c⁴)Tμν</text>
    <text x="98" y="220" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-weight="700" font-size="10" fill="#fef3c7">E = mc²</text>
  `;
}

function emWavesCoverSvg(uid: string, bg: string): string {
  // Perpendicular Electric (vertical, coral-red) and Magnetic (tilted horizontal, cyan) sine waves
  const ePts: string[] = [];
  const bPts: string[] = [];
  const vectors: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const frac = i / 40;
    const x = 30 + frac * 136;
    const phase = frac * Math.PI * 3.5;
    const amp = Math.sin(phase);
    const ey = 126 - amp * 34;
    const bx = x + amp * 12;
    const by = 126 + amp * 18;
    ePts.push(`${x.toFixed(1)},${ey.toFixed(1)}`);
    bPts.push(`${bx.toFixed(1)},${by.toFixed(1)}`);
    if (i % 4 === 0 && Math.abs(amp) > 0.25) {
      vectors.push(
        `<line x1="${x.toFixed(1)}" y1="126" x2="${x.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#fb7185" stroke-opacity="0.52" stroke-width="1"/>`,
        `<line x1="${x.toFixed(1)}" y1="126" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="#38bdf8" stroke-opacity="0.52" stroke-width="1"/>`,
      );
    }
  }
  return `
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Propagation axis k -->
    <line x1="26" y1="126" x2="168" y2="126" stroke="#94a3b8" stroke-width="1.2"/>
    <polygon points="170,126 164,123 164,129" fill="#94a3b8"/>
    ${vectors.join("")}
    <polyline points="${bPts.join(" ")}" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round"/>
    <polyline points="${ePts.join(" ")}" fill="none" stroke="#fb7185" stroke-width="2.4" stroke-linecap="round"/>
    <text x="48" y="84" font-family="Georgia, serif" font-weight="700" font-size="10" fill="#fb7185">E</text>
    <text x="58" y="162" font-family="Georgia, serif" font-weight="700" font-size="10" fill="#38bdf8">B</text>
    <text x="98" y="208" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="10.5" fill="#e2e8f0">∇ × E = −∂B / ∂t</text>
  `;
}

function prismOpticsCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <linearGradient id="${uid}prism" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#94a3b8" stop-opacity="0.06"/>
      </linearGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Incoming white light ray -->
    <line x1="16" y1="146" x2="77" y2="128" stroke="#ffffff" stroke-width="2.8" stroke-opacity="0.92"/>
    <!-- Internal refracted white dispersion fan -->
    <polygon points="77,128 118,118 126,136" fill="#ffffff" fill-opacity="0.22"/>
    <!-- Dispersed 6-band rainbow spectrum -->
    <polygon points="118,118 180,104 180,111 119.5,121" fill="#ef4444" fill-opacity="0.88"/>
    <polygon points="119.5,121 180,111 180,118 121,124" fill="#f97316" fill-opacity="0.88"/>
    <polygon points="121,124 180,118 180,125 122.5,127" fill="#eab308" fill-opacity="0.88"/>
    <polygon points="122.5,127 180,125 180,132 124,130" fill="#22c55e" fill-opacity="0.88"/>
    <polygon points="124,130 180,132 180,139 125.2,133" fill="#3b82f6" fill-opacity="0.88"/>
    <polygon points="125.2,133 180,139 180,146 126.5,136" fill="#a855f7" fill-opacity="0.88"/>
    <!-- Equilateral glass prism -->
    <polygon points="98,74 56,154 140,154" fill="url(#${uid}prism)" stroke="#e2e8f0" stroke-width="2" stroke-linejoin="round"/>
    <line x1="98" y1="78" x2="64" y2="148" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1"/>
    <text x="98" y="206" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="10.5" fill="#cbd5e1">n₁ sin θ₁ = n₂ sin θ₂</text>
  `;
}

function feynmanCoverSvg(_uid: string, bg: string): string {
  // Wavy virtual photon propagator path
  const photonPts: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const x = 68 + (i / 24) * 60;
    const y = 128 + Math.sin((i / 24) * Math.PI * 8) * 5;
    photonPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `
    <rect width="180" height="240" fill="${bg}"/>
    <rect x="26" y="16" width="144" height="208" rx="4" fill="none" stroke="#1e3a5f" stroke-opacity="0.2" stroke-width="1"/>
    <!-- QED Electron-Positron Scattering Feynman Diagram -->
    <g stroke="#1e293b" stroke-width="2.2" stroke-linecap="round">
      <line x1="38" y1="84" x2="68" y2="128"/>
      <line x1="38" y1="172" x2="68" y2="128"/>
      <line x1="128" y1="128" x2="158" y2="84"/>
      <line x1="128" y1="128" x2="158" y2="172"/>
    </g>
    <!-- Fermion directional arrows -->
    <polygon points="55,109 48,105 53,100" fill="#1e293b"/>
    <polygon points="51,152 57,149 53,143" fill="#1e293b"/>
    <polygon points="145,103 139,106 143,112" fill="#1e293b"/>
    <polygon points="141,147 148,151 143,156" fill="#1e293b"/>
    <!-- Virtual photon propagator -->
    <polyline points="${photonPts.join(" ")}" fill="none" stroke="#b91c1c" stroke-width="2" stroke-linecap="round"/>
    <!-- Vertices -->
    <circle cx="68" cy="128" r="3.4" fill="#b91c1c"/>
    <circle cx="128" cy="128" r="3.4" fill="#b91c1c"/>
    <!-- Labels -->
    <g font-family="Georgia, serif" font-style="italic" font-size="10.5" fill="#1e293b">
      <text x="36" y="78">e⁻</text>
      <text x="36" y="186">e⁺</text>
      <text x="150" y="78">μ⁻</text>
      <text x="150" y="186">μ⁺</text>
      <text x="98" y="114" text-anchor="middle" fill="#b91c1c" font-size="12">γ</text>
      <text x="98" y="210" text-anchor="middle" font-size="10" fill="#1e3a5f">ℒ = ψ̄(iγμDμ − m)ψ</text>
    </g>
  `;
}

// ═════════════════════════════════════════════════════════════════════════════
// CHEMISTRY PACK
// ═════════════════════════════════════════════════════════════════════════════

function organicHexCoverSvg(uid: string, bg: string): string {
  const hex = (cx: number, cy: number, r: number): string => {
    const pts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
    }
    return pts.join(" ");
  };
  return `
    <defs>
      <radialGradient id="${uid}chem" cx="55%" cy="50%" r="62%">
        <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}chem)"/>
    <!-- Fused polycyclic aromatic benzene rings (exact shared-edge geometry) -->
    <g fill="none" stroke="#2dd4bf" stroke-width="2" stroke-linejoin="round">
      <polygon points="${hex(77.2, 114, 24)}"/>
      <polygon points="${hex(118.8, 114, 24)}"/>
      <polygon points="${hex(98, 150, 24)}" stroke-opacity="0.72"/>
    </g>
    <!-- Aromatic resonance circles -->
    <circle cx="77.2" cy="114" r="14" fill="none" stroke="#5eead4" stroke-opacity="0.7" stroke-width="1.3" stroke-dasharray="4 2.5"/>
    <circle cx="118.8" cy="114" r="14" fill="none" stroke="#5eead4" stroke-opacity="0.7" stroke-width="1.3"/>
    <circle cx="98" cy="150" r="14" fill="none" stroke="#5eead4" stroke-opacity="0.45" stroke-width="1.2" stroke-dasharray="4 2.5"/>
    <!-- Functional group branches -->
    <line x1="77.2" y1="90" x2="77.2" y2="72" stroke="#2dd4bf" stroke-width="2"/>
    <line x1="139.6" y1="102" x2="152" y2="95" stroke="#2dd4bf" stroke-width="2"/>
    <line x1="98" y1="174" x2="98" y2="192" stroke="#2dd4bf" stroke-width="2"/>
    <text x="77.2" y="66" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.5" fill="#fb7185">OH</text>
    <text x="159" y="96" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.5" fill="#fde68a">O</text>
    <text x="98" y="205" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.2" fill="#93c5fd">NH₂</text>
  `;
}

function periodicCoverSvg(_uid: string, bg: string): string {
  // Subtle miniature periodic table silhouette strip
  const tiles: string[] = [];
  const colors = ["#ef4444", "#f97316", "#3b82f6", "#10b981", "#8b5cf6", "#0ea5e9"];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      if (row === 0 && col > 0 && col < 9) continue;
      if (row === 1 && col > 1 && col < 6) continue;
      const x = 32 + col * 13.5;
      const y = 166 + row * 13.5;
      const c = colors[(col + row) % colors.length];
      tiles.push(`<rect x="${x.toFixed(1)}" y="${y}" width="11" height="11" rx="2" fill="${c}" fill-opacity="0.22" stroke="${c}" stroke-opacity="0.45" stroke-width="0.7"/>`);
    }
  }
  return `
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Featured Hero Element Card (Carbon) -->
    <rect x="52" y="54" width="92" height="96" rx="8" fill="#ffffff" stroke="#1d4ed8" stroke-width="2.4"/>
    <rect x="52" y="54" width="92" height="18" rx="6" fill="#1d4ed8" fill-opacity="0.1"/>
    <text x="61" y="67" font-family="monospace" font-weight="700" font-size="10" fill="#1d4ed8">6</text>
    <text x="135" y="67" text-anchor="end" font-family="monospace" font-size="7.5" fill="#475569">12.011</text>
    <text x="98" y="114" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="40" fill="#0f172a">C</text>
    <text x="98" y="136" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="9.5" letter-spacing="1" fill="#334155">CARBON</text>
    ${tiles.join("")}
  `;
}

function labFlaskCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <linearGradient id="${uid}liq" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#10b981" stop-opacity="0.82"/>
      </linearGradient>
      <radialGradient id="${uid}gl" cx="54%" cy="62%" r="48%">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}gl)"/>
    <!-- Glowing liquid inside Erlenmeyer flask -->
    <path d="M68 144 Q98 138 128 144 L144 184 Q146 194 136 194 L60 194 Q50 194 52 184 Z" fill="url(#${uid}liq)"/>
    <!-- Reaction bubbles -->
    <circle cx="88" cy="172" r="4" fill="#ecfeff" fill-opacity="0.65"/>
    <circle cx="106" cy="160" r="3" fill="#ecfeff" fill-opacity="0.72"/>
    <circle cx="96" cy="132" r="2.6" fill="#67e8f9" fill-opacity="0.75"/>
    <circle cx="103" cy="116" r="2" fill="#a5f3fc" fill-opacity="0.68"/>
    <circle cx="94" cy="96" r="2.4" fill="#67e8f9" fill-opacity="0.6"/>
    <!-- Glass Erlenmeyer Flask silhouette -->
    <path d="M84 68 L112 68 M88 68 L88 106 L52 184 Q49 194 60 194 L136 194 Q147 194 144 184 L108 106 L108 68" fill="none" stroke="#e2e8f0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- Graduation marks -->
    <g stroke="#e2e8f0" stroke-opacity="0.55" stroke-width="1.1">
      <line x1="112" y1="154" x2="122" y2="154"/>
      <line x1="116" y1="166" x2="126" y2="166"/>
      <line x1="120" y1="178" x2="130" y2="178"/>
    </g>
  `;
}

function molecular3dCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}atomC" cx="35%" cy="32%" r="65%">
        <stop offset="0%" stop-color="#94a3b8"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </radialGradient>
      <radialGradient id="${uid}atomO" cx="35%" cy="32%" r="65%">
        <stop offset="0%" stop-color="#fda4af"/>
        <stop offset="55%" stop-color="#e11d48"/>
        <stop offset="100%" stop-color="#881337"/>
      </radialGradient>
      <radialGradient id="${uid}atomN" cx="35%" cy="32%" r="65%">
        <stop offset="0%" stop-color="#93c5fd"/>
        <stop offset="55%" stop-color="#2563eb"/>
        <stop offset="100%" stop-color="#1e3a8a"/>
      </radialGradient>
      <radialGradient id="${uid}atomH" cx="35%" cy="32%" r="65%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="#94a3b8"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Covalent bonds -->
    <g stroke="#cbd5e1" stroke-linecap="round">
      <line x1="98" y1="126" x2="98" y2="74" stroke-width="4.2"/>
      <line x1="98" y1="126" x2="54" y2="152" stroke-width="4.2"/>
      <line x1="98" y1="126" x2="142" y2="152" stroke-width="4.2"/>
      <line x1="98" y1="126" x2="112" y2="178" stroke-width="4.2"/>
      <line x1="142" y1="152" x2="156" y2="122" stroke-width="3"/>
      <line x1="54" y1="152" x2="40" y2="124" stroke-width="3"/>
    </g>
    <!-- 3D shaded spheres -->
    <circle cx="98" cy="74" r="14" fill="url(#${uid}atomO)"/>
    <circle cx="54" cy="152" r="13" fill="url(#${uid}atomN)"/>
    <circle cx="142" cy="152" r="13" fill="url(#${uid}atomO)"/>
    <circle cx="40" cy="124" r="8.5" fill="url(#${uid}atomH)"/>
    <circle cx="156" cy="122" r="8.5" fill="url(#${uid}atomH)"/>
    <circle cx="98" cy="126" r="17" fill="url(#${uid}atomC)"/>
    <circle cx="112" cy="178" r="10.5" fill="url(#${uid}atomH)"/>
  `;
}

function crystalLatticeCoverSvg(_uid: string, bg: string): string {
  // Isometric cubic unit cell (FCC crystal)
  return `
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Back dashed unit-cell edges -->
    <g stroke="#fda4af" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="3 3">
      <line x1="98" y1="74" x2="98" y2="140"/>
      <line x1="98" y1="140" x2="52" y2="164"/>
      <line x1="98" y1="140" x2="144" y2="164"/>
    </g>
    <!-- Front solid isometric cube edges -->
    <g fill="none" stroke="#fbbf24" stroke-opacity="0.72" stroke-width="1.6" stroke-linejoin="round">
      <polygon points="98,74 144,98 98,122 52,98"/>
      <polyline points="52,98 52,164 98,188 144,164 144,98"/>
      <line x1="98" y1="122" x2="98" y2="188"/>
    </g>
    <!-- Lattice vertices & face-centered nodes -->
    <g>
      <circle cx="98" cy="74" r="5" fill="#fde68a"/>
      <circle cx="52" cy="98" r="5" fill="#fde68a"/>
      <circle cx="144" cy="98" r="5" fill="#fde68a"/>
      <circle cx="98" cy="122" r="5.5" fill="#fde68a"/>
      <circle cx="52" cy="164" r="5" fill="#fde68a"/>
      <circle cx="144" cy="164" r="5" fill="#fde68a"/>
      <circle cx="98" cy="188" r="5.5" fill="#fde68a"/>
      <circle cx="98" cy="140" r="4.2" fill="#fda4af" fill-opacity="0.65"/>
      <!-- Face centers -->
      <circle cx="98" cy="98" r="4" fill="#fb7185"/>
      <circle cx="75" cy="143" r="4" fill="#fb7185"/>
      <circle cx="121" cy="143" r="4" fill="#fb7185"/>
    </g>
    <text x="98" y="214" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="10.5" fill="#fecdd3">ΔG = ΔH − TΔS</text>
  `;
}

// ═════════════════════════════════════════════════════════════════════════════
// BIOLOGY PACK
// ═════════════════════════════════════════════════════════════════════════════

function dnaHelixCoverSvg(uid: string, bg: string): string {
  const s1: string[] = [];
  const s2: string[] = [];
  const rungs: string[] = [];
  const pairColors: Array<[string, string]> = [
    ["#38bdf8", "#f472b6"], // A-T
    ["#34d399", "#fbbf24"], // G-C
  ];
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const y = 50 + frac * 172;
    const phase = frac * Math.PI * 3.2;
    const dx = Math.sin(phase) * 32;
    const x1 = 98 + dx;
    const x2 = 98 - dx;
    s1.push(`${x1.toFixed(1)},${y.toFixed(1)}`);
    s2.push(`${x2.toFixed(1)},${y.toFixed(1)}`);
    if (i > 0 && i < steps && i % 2 === 0 && Math.abs(dx) > 6) {
      const [cA, cB] = pairColors[(i >> 1) % 2];
      rungs.push(
        `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="98" y2="${y.toFixed(1)}" stroke="${cA}" stroke-width="2.4" stroke-linecap="round"/>`,
        `<line x1="98" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${cB}" stroke-width="2.4" stroke-linecap="round"/>`,
      );
    }
  }
  return `
    <defs>
      <radialGradient id="${uid}dna" cx="55%" cy="52%" r="62%">
        <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <rect width="180" height="240" fill="url(#${uid}dna)"/>
    ${rungs.join("")}
    <polyline points="${s1.join(" ")}" fill="none" stroke="#22d3ee" stroke-width="3.6" stroke-linecap="round"/>
    <polyline points="${s2.join(" ")}" fill="none" stroke="#34d399" stroke-width="3.6" stroke-linecap="round"/>
  `;
}

function cellMicroscopyCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}cyto" cx="46%" cy="44%" r="56%">
        <stop offset="0%" stop-color="#d1fae5"/>
        <stop offset="100%" stop-color="#a7f3d0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Eukaryotic Cell Plasma Membrane -->
    <path d="M98 62 C136 62 156 90 154 128 C152 168 128 198 96 196 C62 194 42 166 44 126 C46 88 64 62 98 62 Z" fill="url(#${uid}cyto)" stroke="#15803d" stroke-width="3"/>
    <path d="M98 68 C132 68 150 94 148 128 C146 164 124 191 96 190 C66 188 48 162 50 126 C52 92 68 68 98 68 Z" fill="none" stroke="#15803d" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 2"/>
    <!-- Nucleus & Nucleolus -->
    <circle cx="96" cy="122" r="24" fill="#c084fc" fill-opacity="0.45" stroke="#7e22ce" stroke-width="2"/>
    <circle cx="92" cy="118" r="8.5" fill="#6b21a8" fill-opacity="0.82"/>
    <!-- Endoplasmic Reticulum folds -->
    <path d="M72 138 Q62 126 70 112 M122 108 Q130 122 122 136" fill="none" stroke="#7e22ce" stroke-opacity="0.65" stroke-width="1.8" stroke-linecap="round"/>
    <!-- Mitochondria -->
    <g transform="translate(124 162) rotate(-28)">
      <ellipse cx="0" cy="0" rx="13" ry="6.5" fill="#fb7185" fill-opacity="0.82" stroke="#be123c" stroke-width="1.3"/>
      <path d="M-8 0 Q-4 -4 0 0 Q4 4 8 0" fill="none" stroke="#fff1f2" stroke-width="1.1"/>
    </g>
    <g transform="translate(70 162) rotate(24)">
      <ellipse cx="0" cy="0" rx="11" ry="5.5" fill="#fb7185" fill-opacity="0.82" stroke="#be123c" stroke-width="1.3"/>
      <path d="M-6 0 Q-3 -3 0 0 Q3 3 6 0" fill="none" stroke="#fff1f2" stroke-width="1.1"/>
    </g>
    <!-- Golgi apparatus & vesicles -->
    <path d="M78 86 Q98 78 116 86 M82 92 Q98 85 112 92" fill="none" stroke="#d97706" stroke-width="2" stroke-linecap="round"/>
    <circle cx="132" cy="96" r="3" fill="#0d9488"/>
    <circle cx="64" cy="98" r="2.6" fill="#0d9488"/>
    <circle cx="98" cy="176" r="3.2" fill="#0d9488" fill-opacity="0.7"/>
  `;
}

function neuronSynapseCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}soma" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f5d0fe"/>
        <stop offset="45%" stop-color="#c084fc" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#7e22ce" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Dendritic branches & axon -->
    <g fill="none" stroke="#a855f7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M98 106 L72 78 L52 68 M72 78 L66 56" stroke-width="2"/>
      <path d="M98 106 L124 76 L146 66 M124 76 L134 56" stroke-width="2"/>
      <path d="M98 106 L58 108 L36 98 M58 108 L44 124" stroke-width="1.8"/>
      <path d="M98 106 L138 110 L160 102 M138 110 L152 126" stroke-width="1.8"/>
      <!-- Axon trunk -->
      <path d="M98 118 Q94 152 100 186" stroke="#38bdf8" stroke-width="2.6"/>
      <!-- Axon terminals -->
      <path d="M100 186 L76 208 M100 186 L100 214 M100 186 L124 208" stroke="#38bdf8" stroke-width="1.8"/>
    </g>
    <!-- Myelin sheath segments -->
    <rect x="92" y="132" width="11" height="14" rx="4.5" fill="#7e22ce" stroke="#e9d5ff" stroke-width="1"/>
    <rect x="92" y="152" width="11" height="14" rx="4.5" fill="#7e22ce" stroke="#e9d5ff" stroke-width="1"/>
    <!-- Glowing Soma & Nucleus -->
    <circle cx="98" cy="106" r="22" fill="url(#${uid}soma)"/>
    <circle cx="98" cy="106" r="9.5" fill="#e9d5ff"/>
    <circle cx="98" cy="106" r="4" fill="#581c87"/>
    <!-- Firing synaptic sparks -->
    <circle cx="76" cy="208" r="3.4" fill="#fde047"/>
    <circle cx="100" cy="214" r="3.4" fill="#38bdf8"/>
    <circle cx="124" cy="208" r="3.4" fill="#fde047"/>
    <circle cx="52" cy="68" r="2.6" fill="#38bdf8"/>
    <circle cx="146" cy="66" r="2.6" fill="#fde047"/>
  `;
}

function botanyLeafCoverSvg(_uid: string, bg: string): string {
  const veins: string[] = [];
  for (let i = 0; i < 6; i++) {
    const y = 178 - i * 18;
    const span = 30 - Math.abs(i - 2.3) * 7.5;
    veins.push(
      `<path d="M98 ${y} Q${(98 - span * 0.5).toFixed(1)} ${y - 6} ${(98 - span).toFixed(1)} ${y - 16}" fill="none" stroke="#166534" stroke-opacity="0.65" stroke-width="1.2" stroke-linecap="round"/>`,
      `<path d="M98 ${y} Q${(98 + span * 0.5).toFixed(1)} ${y - 6} ${(98 + span).toFixed(1)} ${y - 16}" fill="none" stroke="#166534" stroke-opacity="0.65" stroke-width="1.2" stroke-linecap="round"/>`,
    );
  }
  return `
    <rect width="180" height="240" fill="${bg}"/>
    <rect x="26" y="14" width="144" height="212" rx="3" fill="none" stroke="#166534" stroke-opacity="0.24" stroke-width="1"/>
    <!-- Botanical leaf blade -->
    <path d="M98 58 C134 86 142 144 98 194 C54 144 62 86 98 58 Z" fill="#86efac" fill-opacity="0.32" stroke="#166534" stroke-width="2"/>
    <!-- Central midrib & petiole stem -->
    <line x1="98" y1="62" x2="98" y2="214" stroke="#166534" stroke-width="2" stroke-linecap="round"/>
    ${veins.join("")}
  `;
}

function microbiomeCoverSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}dish" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#134e4a" stop-opacity="0.72"/>
        <stop offset="82%" stop-color="#0f2f2f" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="${bg}"/>
    <!-- Circular fluorescence microscope field & reticle -->
    <circle cx="98" cy="130" r="58" fill="url(#${uid}dish)" stroke="#2dd4bf" stroke-opacity="0.45" stroke-width="1.6"/>
    <circle cx="98" cy="130" r="52" fill="none" stroke="#2dd4bf" stroke-opacity="0.2" stroke-width="0.8" stroke-dasharray="3 3"/>
    <!-- Stylized Bacteriophage centerpiece -->
    <g transform="translate(98 118)" stroke="#fde68a" fill="none" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
      <polygon points="0,-16 12,-9 12,5 0,12 -12,5 -12,-9" fill="#fbbf24" fill-opacity="0.25"/>
      <line x1="0" y1="12" x2="0" y2="30" stroke-width="2.6"/>
      <line x1="-6" y1="30" x2="6" y2="30"/>
      <!-- Tail fibers -->
      <polyline points="-4,30 -16,38 -20,46"/>
      <polyline points="-2,30 -9,40 -10,48"/>
      <polyline points="4,30 16,38 20,46"/>
      <polyline points="2,30 9,40 10,48"/>
    </g>
    <!-- Glowing bacilli & cocci flora -->
    <rect x="58" y="102" width="16" height="6.5" rx="3.2" fill="#34d399" fill-opacity="0.75" transform="rotate(-24 66 105)"/>
    <rect x="124" y="142" width="15" height="6" rx="3" fill="#38bdf8" fill-opacity="0.75" transform="rotate(32 131 145)"/>
    <circle cx="68" cy="154" r="4" fill="#fb7185" fill-opacity="0.78"/>
    <circle cx="74" cy="159" r="3.5" fill="#fb7185" fill-opacity="0.68"/>
    <circle cx="128" cy="96" r="3.8" fill="#a78bfa" fill-opacity="0.78"/>
    <circle cx="134" cy="101" r="3.2" fill="#a78bfa" fill-opacity="0.68"/>
  `;
}
