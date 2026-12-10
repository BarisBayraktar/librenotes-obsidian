/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { CoverStyle, NotebookCover } from "../types/notebook";
import { escapeXml } from "../utils/sanitize";
import { generateStemCoverArt } from "./StemCoverArt";
import { sciFiCoverArt, sciFiCoverLabel } from "./SciFiCoverArt";

export type CoverCategory =
  | "Astro & Cosmos"
  | "Programming"
  | "Math"
  | "Physics"
  | "Chemistry"
  | "Biology"
  | "Marble"
  | "Composition"
  | "Band"
  | "Horizon"
  | "Grids & Gradients"
  | "Classic Leather"
  | "Botanical & Art"
  | "Patterns"
  | "Sci-Fi"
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
  { style: "astro-milkyway-core", label: "Milky Way", category: "Astro & Cosmos", bg: "#060a14", spine: "#5c1024", accent: "#9f1239", lightText: true },
  { style: "astro-hubble-udf", label: "Hubble Ultra Deep Field", category: "Astro & Cosmos", bg: "#04060d", spine: "#161b2e", accent: "#fbbf24", lightText: false },
  { style: "astro-mystic-nebula", label: "Cosmic Pillars Nebula", category: "Astro & Cosmos", bg: "#130b14", spine: "#1c1218", accent: "#60a5fa", lightText: false },
  { style: "astro-chalkboard", label: "Astrophysics Chalkboard", category: "Astro & Cosmos", bg: "#181a20", spine: "#111318", accent: "#e2e8f0", lightText: true },
  { style: "astro-agn", label: "Active Galactic Nucleus", category: "Astro & Cosmos", bg: "#05060f", spine: "#312e81", accent: "#38bdf8", lightText: true },

  // ─── Programming Pack ─────────────────────────────────────────────────────
  { style: "code-gnu-linux", label: "GNU/Linux Libre", category: "Programming", bg: "#f6f1e4", spine: "#7f1d1d", accent: "#991b1b", lightText: false },
  { style: "code-terminal", label: "Linux Terminal", category: "Programming", bg: "#0d1117", spine: "#15803d", accent: "#4ade80", lightText: true },
  { style: "code-git-graph", label: "Git Branch Graph", category: "Programming", bg: "#0f172a", spine: "#c2410c", accent: "#fb923c", lightText: true },
  { style: "code-circuit", label: "PCB Circuit Board", category: "Programming", bg: "#0a3628", spine: "#b45309", accent: "#fbbf24", lightText: true },
  { style: "code-syntax-dark", label: "Syntax Highlighted", category: "Programming", bg: "#181825", spine: "#5b21b6", accent: "#c084fc", lightText: true },
  { style: "code-matrix-binary", label: "Binary Matrix", category: "Programming", bg: "#04100a", spine: "#064e3b", accent: "#10b981", lightText: true },
  { style: "code-algorithms", label: "Algorithms & Graphs", category: "Programming", bg: "#0c192c", spine: "#0369a1", accent: "#38bdf8", lightText: true },

  // ─── Math Pack ────────────────────────────────────────────────────────────
  { style: "math-calculus", label: "Calculus & Integrals", category: "Math", bg: "#111827", spine: "#3730a3", accent: "#818cf8", lightText: true },
  { style: "math-golden-spiral", label: "Golden Ratio & Fibonacci", category: "Math", bg: "#faf5e8", spine: "#92400e", accent: "#b45309", lightText: false },
  { style: "math-euler-complex", label: "Euler & Complex Plane", category: "Math", bg: "#0a1329", spine: "#9f1239", accent: "#fb7185", lightText: true },
  { style: "math-topology", label: "Topology & Torus", category: "Math", bg: "#160e24", spine: "#6d28d9", accent: "#a78bfa", lightText: true },
  { style: "math-linear-algebra", label: "Linear Algebra", category: "Math", bg: "#eef2ec", spine: "#115e59", accent: "#0f766e", lightText: false },

  // ─── Physics Pack ─────────────────────────────────────────────────────────
  { style: "phys-schrodinger-cat", label: "Schrödinger's Cat", category: "Physics", bg: "#0b0d1f", spine: "#5b21b6", accent: "#38bdf8", lightText: true },
  { style: "phys-feynman", label: "Feynman Diagram", category: "Physics", bg: "#f8f4ea", spine: "#1e3a5f", accent: "#b91c1c", lightText: false },
  { style: "phys-relativity", label: "Einstein & Relativity", category: "Physics", bg: "#0c0f1a", spine: "#b45309", accent: "#fbbf24", lightText: true },
  { style: "phys-maxwell", label: "Maxwell's Equations", category: "Physics", bg: "#0b1222", spine: "#0369a1", accent: "#fde68a", lightText: true },
  { style: "phys-quantum-atom", label: "Quantum Mechanics", category: "Physics", bg: "#090d1f", spine: "#0e7490", accent: "#22d3ee", lightText: true },
  { style: "phys-em-waves", label: "Electromagnetic Waves", category: "Physics", bg: "#0b1528", spine: "#be123c", accent: "#fb7185", lightText: true },
  { style: "phys-prism-optics", label: "Prism & Spectrum", category: "Physics", bg: "#09090d", spine: "#27272a", accent: "#e2e8f0", lightText: true },

  // ─── Chemistry Pack ───────────────────────────────────────────────────────
  { style: "chem-organic-hex", label: "Organic Benzene Ring", category: "Chemistry", bg: "#071c22", spine: "#0f766e", accent: "#2dd4bf", lightText: true },
  { style: "chem-periodic", label: "Periodic Table", category: "Chemistry", bg: "#f4f7f9", spine: "#1d4ed8", accent: "#2563eb", lightText: false },
  { style: "chem-flask-lab", label: "Analytical Lab Glass", category: "Chemistry", bg: "#0f172a", spine: "#4f46e5", accent: "#22d3ee", lightText: true },
  { style: "chem-molecular-3d", label: "Molecular Geometry", category: "Chemistry", bg: "#17141d", spine: "#9f1239", accent: "#fda4af", lightText: true },
  { style: "chem-crystal-lattice", label: "Crystal & Thermo", category: "Chemistry", bg: "#1a0b12", spine: "#7f1d1d", accent: "#fde68a", lightText: true },

  // ─── Biology Pack ─────────────────────────────────────────────────────────
  { style: "bio-dna-helix", label: "DNA Double Helix", category: "Biology", bg: "#071524", spine: "#0d9488", accent: "#22d3ee", lightText: true },
  { style: "bio-cell-microscopy", label: "Cell & Organelles", category: "Biology", bg: "#edf6f1", spine: "#15803d", accent: "#16a34a", lightText: false },
  { style: "bio-neuron-synapse", label: "Neuroscience & Synapse", category: "Biology", bg: "#0b0c1e", spine: "#7e22ce", accent: "#c084fc", lightText: true },
  { style: "bio-botany-leaf", label: "Botanical Anatomy", category: "Biology", bg: "#f4efe2", spine: "#166534", accent: "#15803d", lightText: false },
  { style: "bio-microbiome", label: "Microbiology & Phage", category: "Biology", bg: "#0a1c1c", spine: "#b45309", accent: "#2dd4bf", lightText: true },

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

  // ─── Lensed black holes (Astro) and original sci-fi covers ──────
  { style: "astro-lensed-gold", label: "Lensed Black Hole", category: "Astro & Cosmos", bg: "#05060a", spine: "#2a1a0c", accent: "#d9a066", lightText: true },
  { style: "astro-lensed-blue", label: "Blue Accretion Disk", category: "Astro & Cosmos", bg: "#05060a", spine: "#0f1e3a", accent: "#7fb2ff", lightText: true },
  { style: "astro-lensed-crimson", label: "Crimson Accretion Disk", category: "Astro & Cosmos", bg: "#05060a", spine: "#3a120c", accent: "#ff7a4d", lightText: true },
  { style: "ship-fleet-navy", label: "Fleet Navy", category: "Sci-Fi", bg: "#1b2a4a", spine: "#0f1a33", accent: "#e5e7eb", lightText: true },
  { style: "ship-fleet-gold", label: "Fleet Navy & Gold", category: "Sci-Fi", bg: "#1b2a4a", spine: "#0f1a33", accent: "#f3c969", lightText: true },
  { style: "ship-fleet-midnight", label: "Fleet Midnight", category: "Sci-Fi", bg: "#15171c", spine: "#0a0b0e", accent: "#e5e7eb", lightText: true },
  { style: "ship-log-command", label: "Captain's Log · Command", category: "Sci-Fi", bg: "#e7b416", spine: "#141414", accent: "#141414", lightText: true },
  { style: "ship-log-science", label: "Captain's Log · Science", category: "Sci-Fi", bg: "#3b82c4", spine: "#141414", accent: "#141414", lightText: true },
  { style: "ship-log-operations", label: "Captain's Log · Operations", category: "Sci-Fi", bg: "#c0392b", spine: "#141414", accent: "#141414", lightText: true },
  { style: "ship-console-amber", label: "Bridge Console · Amber", category: "Sci-Fi", bg: "#0b0b0d", spine: "#1c1c20", accent: "#f7a85c", lightText: true },
  { style: "ship-console-teal", label: "Bridge Console · Teal", category: "Sci-Fi", bg: "#0b0b0d", spine: "#1c1c20", accent: "#5fd3c6", lightText: true },
  { style: "ship-plan-red", label: "Starship Plan · Red", category: "Sci-Fi", bg: "#b3261e", spine: "#7f1712", accent: "#e0b252", lightText: true },
  { style: "ship-plan-blue", label: "Starship Plan · Blue", category: "Sci-Fi", bg: "#1f4e8c", spine: "#123461", accent: "#e0b252", lightText: true },
  { style: "ship-academy-crimson", label: "Academy Seal · Crimson", category: "Sci-Fi", bg: "#1a0f10", spine: "#5e1418", accent: "#d9a85b", lightText: true },
  { style: "ship-academy-navy", label: "Academy Seal · Navy", category: "Sci-Fi", bg: "#0e1626", spine: "#1e3a6b", accent: "#d6dde8", lightText: true },

  // ─── Pattern × Colour covers (white line art over any chosen colour) ────────
  { style: "pattern-topo", label: "Topography", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-cells", label: "Cells", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-graph", label: "Graph", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-botanical", label: "Botanical", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-flow", label: "Flow", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-ripple", label: "Ripples", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-function", label: "Function", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },
  { style: "pattern-leaf", label: "Leaf", category: "Patterns", bg: "#22c55e", spine: "#15803d", accent: "#ffffff", lightText: true },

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
  const isPattern = cover.style.startsWith("pattern-");
  const tinted = cover.style === "custom" || isPattern;
  const bg = tinted && cover.customColor ? cover.customColor : item.bg;
  const spine =
    cover.style === "custom" && cover.customSpineColor
      ? cover.customSpineColor
      : isPattern
        ? shadeHex(bg, -0.28)
        : item.spine;
  const accent = cover.accentColor || item.accent;
  const uid = `cv_${cover.style.replace(/[^a-z0-9]/gi, "")}`;

  let art: string;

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

    case "astro-milkyway-core":
      art = milkyWayCoreSvg(uid, bg);
      break;

    case "astro-hubble-udf":
      art = hubbleDeepFieldSvg(uid, bg);
      break;

    case "astro-mystic-nebula":
      art = mysticNebulaSvg(uid, bg);
      break;

    case "astro-chalkboard":
      art = astroChalkboardSvg(uid, bg);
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

    case "pattern-topo":
    case "pattern-cells":
    case "pattern-graph":
    case "pattern-botanical":
    case "pattern-flow":
    case "pattern-ripple":
    case "pattern-function":
    case "pattern-leaf":
      // Colour is part of the id: inline SVGs share one document, so ids must be unique per colour
      art = patternCoverArt(cover.style, `${uid}_${bg.replace(/[^0-9a-z]/gi, "")}`, bg);
      break;

    default: {
      const stemArt = sciFiCoverArt(cover.style, uid) ?? generateStemCoverArt(cover.style, uid, bg);
      art =
        stemArt ??
        `
        <rect width="180" height="240" fill="${bg}"/>
        ${cover.style === "blueprint-grid" ? coverGridLinesSvg("#93c5fd", 0.25) : ""}
      `;
      break;
    }
  }

  const isMarbleWrap = cover.style.startsWith("marble-");
  const isSpiralCover =
    cover.style === "astro-hubble-udf" ||
    cover.style === "astro-mystic-nebula" ||
    cover.style === "astro-chalkboard";

  let labelBlock = "";
  const sciFiLabel = title ? sciFiCoverLabel(cover.style, title) : null;
  if (sciFiLabel) {
    labelBlock = sciFiLabel;
  } else if (title) {
    if (isPattern) {
      labelBlock = `<text x="26" y="222" font-family="sans-serif" font-weight="700" font-size="13" fill="#ffffff" fill-opacity="0.96" stroke="#000000" stroke-opacity="0.18" stroke-width="0.6" paint-order="stroke">${escapeXml(title.slice(0, 20))}</text>`;
    } else if (isMarbleWrap) {
      labelBlock = `<text x="118" y="102" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11.5" fill="#1e293b">${escapeXml(title.slice(0, 18))}</text>`;
    } else if (cover.style === "astro-hubble-udf") {
      labelBlock = `<text x="102" y="67" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="#090d16">${escapeXml(title.slice(0, 18))}</text>`;
    } else if (cover.style === "astro-mystic-nebula") {
      labelBlock = `<text x="102" y="177" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="#090d16">${escapeXml(title.slice(0, 18))}</text>`;
    } else if (cover.style === "astro-chalkboard") {
      labelBlock = `<text x="102" y="34" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="#f1f5f9">${escapeXml(title.slice(0, 18))}</text>`;
    } else {
      labelBlock = `<text x="98" y="34" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="11" fill="${item.lightText ? "#f8fafc" : "#1e293b"}">${escapeXml(title.slice(0, 18))}</text>`;
    }
  }

  const bindingMarkup = isSpiralCover
    ? spiralBindingSvg()
    : `<rect x="0" y="0" width="16" height="240" fill="${spine}"/>
    <line x1="16" y1="0" x2="16" y2="240" stroke="#000000" stroke-opacity="0.22" stroke-width="1.5"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 180 240" width="180" height="240">
    ${art}
    ${bindingMarkup}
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

function milkyWayCoreSvg(uid: string, bg: string): string {
  // Deterministic PRNG for realistic astrophotographic star & dust distribution
  let seed = 133791;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Spine of the Milky Way sweeping diagonally from bottom-left (24, 232) to top-right (166, 8)
  const spinePoint = (t: number): { x: number; y: number } => {
    const x = 24 + t * 142 + Math.sin(t * Math.PI * 1.45) * 6;
    const y = 234 - t * 226 + Math.cos(t * Math.PI * 1.15) * 3.5;
    return { x, y };
  };

  // 1. Soft, feather-edged outer galactic haze (no hard-edged paths)
  const outerHaze: string[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const p = spinePoint(t);
    const rx = (34 + Math.sin(t * Math.PI) * 18 + (t > 0.55 ? 10 : 0)).toFixed(1);
    const ry = (18 + Math.sin(t * Math.PI) * 10 + (t > 0.55 ? 6 : 0)).toFixed(1);
    const grad = t > 0.58 && t < 0.9 ? `${uid}dustWarm` : `${uid}outerBlue`;
    const op = (0.38 + Math.sin(t * Math.PI) * 0.2).toFixed(2);
    outerHaze.push(
      `<ellipse cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" rx="${rx}" ry="${ry}" fill="url(#${grad})" fill-opacity="${op}" transform="rotate(-56 ${p.x.toFixed(1)} ${p.y.toFixed(1)})"/>`,
    );
  }

  // 2. Sculpted luminous star clouds & warm golden-amber Sagittarius core
  const clouds: string[] = [];
  const cloudNodes: Array<{ t: number; offX: number; offY: number; rx: number; ry: number; rot: number; grad: string; op: number }> = [
    // Lower-left Carina / Vela silver-violet star clouds
    { t: 0.07, offX: -3, offY: 2, rx: 24, ry: 12, rot: -55, grad: `${uid}silver`, op: 0.42 },
    { t: 0.16, offX: 2, offY: -2, rx: 30, ry: 14, rot: -57, grad: `${uid}silver`, op: 0.48 },
    { t: 0.24, offX: -4, offY: 4, rx: 28, ry: 15, rot: -52, grad: `${uid}dustWarm`, op: 0.4 },
    { t: 0.34, offX: 3, offY: -2, rx: 32, ry: 14, rot: -56, grad: `${uid}silver`, op: 0.46 },
    // Mid-band Scutum / Norma star clouds
    { t: 0.46, offX: -5, offY: 1, rx: 34, ry: 15, rot: -55, grad: `${uid}silver`, op: 0.54 },
    { t: 0.55, offX: 7, offY: 5, rx: 32, ry: 16, rot: -53, grad: `${uid}dustWarm`, op: 0.52 },
    // Upper-right Sagittarius Galactic Core (warm golden-amber-bronze clouds)
    { t: 0.67, offX: -7, offY: -3, rx: 38, ry: 18, rot: -56, grad: `${uid}coreGold`, op: 0.8 },
    { t: 0.75, offX: -6, offY: -5, rx: 28, ry: 13, rot: -53, grad: `${uid}coreBright`, op: 0.9 },
    { t: 0.72, offX: 16, offY: 9, rx: 32, ry: 16, rot: -48, grad: `${uid}coreBronze`, op: 0.78 },
    { t: 0.83, offX: 10, offY: 6, rx: 34, ry: 16, rot: -52, grad: `${uid}coreBronze`, op: 0.66 },
    { t: 0.87, offX: -6, offY: -3, rx: 26, ry: 12, rot: -56, grad: `${uid}silver`, op: 0.55 },
    { t: 0.96, offX: 3, offY: 2, rx: 26, ry: 13, rot: -55, grad: `${uid}dustWarm`, op: 0.44 },
  ];

  for (const c of cloudNodes) {
    const p = spinePoint(c.t);
    const cx = (p.x + c.offX).toFixed(1);
    const cy = (p.y + c.offY).toFixed(1);
    clouds.push(
      `<ellipse cx="${cx}" cy="${cy}" rx="${c.rx}" ry="${c.ry}" fill="url(#${c.grad})" fill-opacity="${c.op}" transform="rotate(${c.rot} ${cx} ${cy})"/>`,
    );
  }

  // 3. Organic dark Great Rift dust lanes weaving irregularly through the bright core
  const riftBlobs: Array<[number, number, number, number, number, number]> = [
    [156, 40, 22, 8.5, -48, 0.56],
    [144, 58, 24, 9.0, -45, 0.64],
    [136, 76, 20, 8.2, -56, 0.62],
    [122, 92, 22, 7.8, -58, 0.54],
    [104, 114, 21, 7.0, -52, 0.48],
    [88, 138, 19, 6.4, -56, 0.44],
    [70, 166, 18, 5.8, -54, 0.4],
    [54, 192, 16, 5.2, -55, 0.36],
    // Side branching dark dust filaments flanking the Sagittarius core
    [152, 72, 16, 6.8, -36, 0.58],
    [128, 84, 13, 5.6, -66, 0.46],
    [114, 62, 11, 4.4, -44, 0.38],
  ];
  const darkRift = riftBlobs
    .map(
      ([cx, cy, rx, ry, rot, op]) =>
        `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${uid}rift)" fill-opacity="${op}" transform="rotate(${rot} ${cx} ${cy})"/>`,
    )
    .join("");

  // 4. Fine astrophotography starfield: crisp micro-stars across sky + dense Milky Way star clouds
  const stars: string[] = [];
  const skyStarPalette = ["#ffffff", "#e2e8f0", "#bfdbfe", "#fef3c7", "#cbd5e1", "#fde68a"];

  // Full-sky pinprick stars
  for (let i = 0; i < 310; i++) {
    const x = 20 + rand() * 158;
    const y = 3 + rand() * 234;
    const r = 0.2 + Math.pow(rand(), 3.6) * 0.68;
    const op = (0.2 + rand() * 0.72).toFixed(2);
    const col = skyStarPalette[Math.floor(rand() * skyStarPalette.length)];
    stars.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${col}" fill-opacity="${op}"/>`);
  }

  // Dense Milky Way band star-cloud dust & clusters
  const bandStarPalette = ["#ffffff", "#fffbeb", "#fde68a", "#fed7aa", "#e0f2fe", "#dbeafe", "#fda4af"];
  for (let i = 0; i < 280; i++) {
    const t = rand();
    const p = spinePoint(t);
    const spread = ((rand() + rand() + rand()) / 3 - 0.5) * (t > 0.56 && t < 0.9 ? 66 : 48);
    const x = p.x + spread * 0.84;
    const y = p.y + spread * 0.54;
    if (x < 20 || x > 178 || y < 2 || y > 238) continue;

    const inRift = Math.abs(spread - 6) < 5 && t > 0.52 && t < 0.86;
    const r = 0.2 + Math.pow(rand(), 3.1) * 0.66;
    const op = ((inRift ? 0.12 : 0.28) + rand() * (inRift ? 0.22 : 0.64)).toFixed(2);
    const col =
      t > 0.6 && t < 0.9 && rand() < 0.58
        ? rand() < 0.52
          ? "#fde68a"
          : "#fed7aa"
        : bandStarPalette[Math.floor(rand() * bandStarPalette.length)];
    stars.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${col}" fill-opacity="${op}"/>`);
  }

  // Crisp brighter astrophotography guide stars with soft radial glow
  const brightStars: Array<[number, number, number, string]> = [
    [130, 62, 1.05, "#fffbeb"],
    [146, 108, 1.0, "#fbbf24"],
    [98, 180, 0.95, "#f8fafc"],
    [48, 88, 0.95, "#bfdbfe"],
    [160, 152, 0.9, "#e2e8f0"],
    [72, 154, 0.95, "#fef3c7"],
    [46, 206, 0.9, "#e0f2fe"],
    [118, 42, 0.9, "#ffffff"],
  ];
  for (const [bx, by, br, bc] of brightStars) {
    stars.push(
      `<circle cx="${bx}" cy="${by}" r="${(br * 2.8).toFixed(1)}" fill="url(#${uid}starGlow)" fill-opacity="0.55"/>`,
      `<circle cx="${bx}" cy="${by}" r="${br}" fill="${bc}" fill-opacity="0.96"/>`,
    );
  }

  return `
    <defs>
      <radialGradient id="${uid}sky" cx="62%" cy="38%" r="78%">
        <stop offset="0%" stop-color="#132036" stop-opacity="1"/>
        <stop offset="48%" stop-color="#0a1222" stop-opacity="1"/>
        <stop offset="82%" stop-color="${bg}" stop-opacity="1"/>
        <stop offset="100%" stop-color="#03050a" stop-opacity="1"/>
      </radialGradient>
      <radialGradient id="${uid}outerBlue" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#64748b" stop-opacity="0.34"/>
        <stop offset="50%" stop-color="#334155" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}silver" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e2e8f0" stop-opacity="0.52"/>
        <stop offset="45%" stop-color="#94a3b8" stop-opacity="0.24"/>
        <stop offset="80%" stop-color="#475569" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}dustWarm" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fed7aa" stop-opacity="0.38"/>
        <stop offset="45%" stop-color="#9a6b54" stop-opacity="0.22"/>
        <stop offset="80%" stop-color="#43302b" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}coreGold" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.78"/>
        <stop offset="35%" stop-color="#d97706" stop-opacity="0.46"/>
        <stop offset="70%" stop-color="#78350f" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}coreBright" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fffbeb" stop-opacity="0.9"/>
        <stop offset="38%" stop-color="#fde68a" stop-opacity="0.56"/>
        <stop offset="72%" stop-color="#b45309" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}coreBronze" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fdba74" stop-opacity="0.54"/>
        <stop offset="48%" stop-color="#92400e" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}rift" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#05060c" stop-opacity="0.9"/>
        <stop offset="52%" stop-color="#090a12" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#090a12" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}maroonHaze" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#9f1239" stop-opacity="0.42"/>
        <stop offset="48%" stop-color="#5c1024" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#060a14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}nebMaroon" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fda4af" stop-opacity="0.62"/>
        <stop offset="42%" stop-color="#be123c" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="#4c0519" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}starGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.8"/>
        <stop offset="45%" stop-color="#fde68a" stop-opacity="0.25"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}sky)"/>
    ${outerHaze.join("")}
    <!-- Subtle maroon cosmic dust & H-alpha nebula accents woven along the galactic band -->
    <ellipse cx="144" cy="58" rx="36" ry="19" fill="url(#${uid}maroonHaze)" transform="rotate(-52 144 58)"/>
    <ellipse cx="96" cy="128" rx="30" ry="15" fill="url(#${uid}maroonHaze)" fill-opacity="0.72" transform="rotate(-54 96 128)"/>
    <ellipse cx="44" cy="206" rx="28" ry="14" fill="url(#${uid}maroonHaze)" fill-opacity="0.82" transform="rotate(-55 44 206)"/>
    ${clouds.join("")}
    ${darkRift}
    <!-- Delicate maroon-crimson Lagoon/Trifid & Carina H-alpha emission nebulae -->
    <ellipse cx="136" cy="54" rx="8.5" ry="5.5" fill="url(#${uid}nebMaroon)" transform="rotate(-48 136 54)"/>
    <ellipse cx="38" cy="214" rx="9.5" ry="6.2" fill="url(#${uid}nebMaroon)" fill-opacity="0.82" transform="rotate(-52 38 214)"/>
    <ellipse cx="114" cy="108" rx="7.2" ry="4.5" fill="url(#${uid}nebMaroon)" fill-opacity="0.48" transform="rotate(-54 114 108)"/>
    ${stars.join("")}
    <!-- Sleek maroon accent bar alongside spine -->
    <rect x="16" y="0" width="3.5" height="240" fill="#881337" fill-opacity="0.92"/>
    <line x1="19.5" y1="0" x2="19.5" y2="240" stroke="#fb7185" stroke-opacity="0.34" stroke-width="0.75"/>
  `;
}

function hubbleDeepFieldSvg(uid: string, bg: string): string {
  // Deterministic PRNG for natural, isotropic deep-field galaxy scattering
  let seed = 424289;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const miniSpiral = (
    cx: number,
    cy: number,
    scale: number,
    rotDeg: number,
    tiltY: number,
    armColor: string,
    outerColor: string,
    haloGradId: string,
    coreGradId: string,
    armCount = 2,
  ): string => {
    const arms: string[] = [];
    for (let a = 0; a < armCount; a++) {
      const offset = (a * Math.PI * 2) / armCount;
      const allPts: string[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = (i / 24) * 4.85;
        const r = 1.45 * Math.exp(0.4 * t) * scale;
        const x = (r * Math.cos(t + offset)).toFixed(1);
        const y = (r * Math.sin(t + offset) * tiltY).toFixed(1);
        allPts.push(`${x},${y}`);
      }
      const segInner = allPts.slice(0, 12).join(" ");
      const segMid = allPts.slice(9, 19).join(" ");
      const segOuter = allPts.slice(16).join(" ");
      arms.push(
        `<polyline points="${segInner}" fill="none" stroke="${outerColor}" stroke-opacity="0.32" stroke-width="${(2.6 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="${segMid}" fill="none" stroke="${outerColor}" stroke-opacity="0.22" stroke-width="${(1.8 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="${segOuter}" fill="none" stroke="${armColor}" stroke-opacity="0.26" stroke-width="${(0.95 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="${segInner}" fill="none" stroke="${armColor}" stroke-opacity="0.62" stroke-width="${(1.25 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="${segMid}" fill="none" stroke="${armColor}" stroke-opacity="0.46" stroke-width="${(0.85 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="${segInner}" fill="none" stroke="#f8fafc" stroke-opacity="0.56" stroke-width="${(0.55 * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }
    return `
      <g transform="translate(${cx} ${cy}) rotate(${rotDeg})">
        <ellipse cx="0" cy="0" rx="${(15.5 * scale).toFixed(1)}" ry="${(15.5 * scale * tiltY).toFixed(1)}" fill="url(#${haloGradId})"/>
        ${arms.join("")}
        <ellipse cx="0" cy="0" rx="${(6.2 * scale).toFixed(1)}" ry="${(4.6 * scale * tiltY + 1.0).toFixed(1)}" fill="url(#${coreGradId})"/>
        <circle cx="0" cy="0" r="${(1.35 * scale).toFixed(1)}" fill="#ffffff" fill-opacity="0.96"/>
      </g>
    `;
  };

  const diffractionStar = (
    cx: number,
    cy: number,
    spikeLen: number,
    coreR: number,
    tint: string,
    glowGradId: string,
    rotDeg: number,
  ): string => {
    const w = Math.max(0.55, coreR * 0.36).toFixed(2);
    const l = spikeLen.toFixed(1);
    return `
      <g transform="translate(${cx} ${cy}) rotate(${rotDeg})">
        <circle cx="0" cy="0" r="${(coreR * 4.2).toFixed(1)}" fill="url(#${glowGradId})"/>
        <polygon points="0,-${l} ${w},0 0,${l} -${w},0" fill="${tint}" fill-opacity="0.82"/>
        <polygon points="-${l},0 0,${w} ${l},0 0,-${w}" fill="${tint}" fill-opacity="0.82"/>
        <circle cx="0" cy="0" r="${coreR.toFixed(1)}" fill="${tint}" fill-opacity="0.94"/>
        <circle cx="0" cy="0" r="${(coreR * 0.56).toFixed(1)}" fill="#ffffff"/>
      </g>
    `;
  };

  // Hero galaxies & Hubble foreground stars (keep clear buffer for procedural galaxies)
  const heroCenters: Array<[number, number, number]> = [
    [60, 168, 22],
    [138, 114, 19],
    [50, 114, 17],
    [98, 144, 15],
    [140, 192, 16],
    [52, 60, 12],
    [96, 212, 14],
    [128, 156, 14],
    [82, 112, 11],
  ];

  // Radial-gradient palette IDs for soft, realistic distant galaxies (no flat hard edges)
  const gradIds = [
    `${uid}gBlue`,
    `${uid}gGold`,
    `${uid}gAmber`,
    `${uid}gCoral`,
    `${uid}gViolet`,
    `${uid}gCrimson`,
    `${uid}gCyan`,
  ];

  const distantGalaxies: string[] = [];
  for (let i = 0; i < 104; i++) {
    const x = 21 + rand() * 154;
    const y = 8 + rand() * 224;
    const inTitleBand = y >= 18 && y <= 44 && x >= 36 && x <= 162;
    const tooClose = heroCenters.some(([hx, hy, hr]) => {
      const dx = x - hx;
      const dy = y - hy;
      return dx * dx + dy * dy < hr * hr;
    });
    if (tooClose) continue;

    const gradId = gradIds[Math.floor(rand() * gradIds.length)];
    const rx = inTitleBand ? 1.4 + rand() * 1.4 : 1.8 + Math.pow(rand(), 1.6) * 5.2;
    const aspect = 0.28 + rand() * 0.62;
    const ry = Math.max(0.85, rx * aspect);
    const rot = Math.floor(rand() * 180);
    const op = inTitleBand ? 0.36 + rand() * 0.2 : 0.62 + rand() * 0.36;

    distantGalaxies.push(
      `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="url(#${gradId})" fill-opacity="${op.toFixed(2)}" transform="rotate(${rot} ${x.toFixed(1)} ${y.toFixed(1)})"/>`,
    );
  }

  // Ultra-faint high-redshift galaxy specks filling the 13-billion-year cosmic void
  const faintSpecks: string[] = [];
  const speckColors = ["#93c5fd", "#fde68a", "#fb923c", "#f87171", "#e2e8f0", "#c4b5fd", "#fdba74"];
  for (let i = 0; i < 110; i++) {
    const x = 19 + rand() * 158;
    const y = 6 + rand() * 228;
    const r = (0.32 + Math.pow(rand(), 2.2) * 0.68).toFixed(2);
    const color = speckColors[Math.floor(rand() * speckColors.length)];
    const op = (0.24 + rand() * 0.56).toFixed(2);
    faintSpecks.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${color}" fill-opacity="${op}"/>`);
  }

  return `
    <defs>
      <radialGradient id="${uid}void" cx="55%" cy="52%" r="74%">
        <stop offset="0%" stop-color="#090d1b" stop-opacity="1"/>
        <stop offset="65%" stop-color="#05070f" stop-opacity="1"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="1"/>
      </radialGradient>
      <radialGradient id="${uid}gBlue" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f0f9ff" stop-opacity="0.96"/>
        <stop offset="32%" stop-color="#60a5fa" stop-opacity="0.72"/>
        <stop offset="68%" stop-color="#2563eb" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#1e3a8a" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gGold" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.96"/>
        <stop offset="30%" stop-color="#fde68a" stop-opacity="0.82"/>
        <stop offset="66%" stop-color="#d97706" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#78350f" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gAmber" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fff7ed" stop-opacity="0.94"/>
        <stop offset="34%" stop-color="#fb923c" stop-opacity="0.76"/>
        <stop offset="70%" stop-color="#c2410c" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#7c2d12" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gCoral" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fff1f2" stop-opacity="0.92"/>
        <stop offset="36%" stop-color="#fb7185" stop-opacity="0.74"/>
        <stop offset="72%" stop-color="#be123c" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#881337" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gViolet" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f5f3ff" stop-opacity="0.94"/>
        <stop offset="34%" stop-color="#a78bfa" stop-opacity="0.72"/>
        <stop offset="70%" stop-color="#5b21b6" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#2e1065" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gCrimson" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fee2e2" stop-opacity="0.9"/>
        <stop offset="38%" stop-color="#ef4444" stop-opacity="0.7"/>
        <stop offset="74%" stop-color="#991b1b" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#450a0a" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}gCyan" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f0fdfa" stop-opacity="0.94"/>
        <stop offset="34%" stop-color="#38bdf8" stop-opacity="0.72"/>
        <stop offset="70%" stop-color="#0369a1" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#0c4a6e" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}spGoldHalo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.34"/>
        <stop offset="55%" stop-color="#92400e" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}spBlueHalo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#60a5fa" stop-opacity="0.34"/>
        <stop offset="55%" stop-color="#1d4ed8" stop-opacity="0.15"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}spVioletHalo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#818cf8" stop-opacity="0.32"/>
        <stop offset="55%" stop-color="#3730a3" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}starGoldGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.7"/>
        <stop offset="38%" stop-color="#f59e0b" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}starBlueGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.68"/>
        <stop offset="38%" stop-color="#38bdf8" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}spindleGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.88"/>
        <stop offset="45%" stop-color="#f59e0b" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="#04060d" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}void)"/>
    ${faintSpecks.join("")}
    ${distantGalaxies.join("")}

    <!-- Hero 1: Golden-Blue Grand-Design Spiral (lower-left) -->
    ${miniSpiral(60, 168, 1.38, 26, 0.62, "#bae6fd", "#f59e0b", `${uid}spGoldHalo`, `${uid}gGold`, 2)}
    <circle cx="52" cy="161" r="0.95" fill="#f472b6" fill-opacity="0.75"/>
    <circle cx="69" cy="174" r="0.85" fill="#7dd3fc" fill-opacity="0.82"/>

    <!-- Hero 2: Sapphire Spiral Galaxy (mid-right below frosted plaque) -->
    ${miniSpiral(138, 114, 1.12, -24, 0.64, "#93c5fd", "#3b82f6", `${uid}spBlueHalo`, `${uid}gGold`, 2)}
    <circle cx="146" cy="108" r="0.8" fill="#e0f2fe" fill-opacity="0.86"/>

    <!-- Hero 3: Edge-On Dusty Spindle Galaxy (mid-left) -->
    <g transform="translate(50 114) rotate(-40)">
      <ellipse cx="0" cy="0" rx="19" ry="4.5" fill="url(#${uid}spindleGlow)"/>
      <ellipse cx="0" cy="0" rx="13.5" ry="1.5" fill="#fef3c7" fill-opacity="0.85"/>
      <ellipse cx="0" cy="0" rx="5.2" ry="3.8" fill="url(#${uid}gGold)"/>
      <line x1="-11" y1="0.25" x2="11" y2="0.25" stroke="#1c1917" stroke-opacity="0.58" stroke-width="0.85"/>
      <circle cx="0" cy="0" r="1.4" fill="#ffffff"/>
    </g>

    <!-- Hero 4: Compact Face-On Lavender-Cyan Spiral (center) -->
    ${miniSpiral(98, 144, 0.85, 14, 0.86, "#c4b5fd", "#6366f1", `${uid}spVioletHalo`, `${uid}gViolet`, 2)}

    <!-- Hero 5: Luminous Golden Elliptical Galaxy (lower-right) -->
    <g transform="translate(140 192) rotate(18)">
      <ellipse cx="0" cy="0" rx="15" ry="10.5" fill="url(#${uid}gGold)"/>
      <circle cx="0" cy="0" r="2.0" fill="#ffffff" fill-opacity="0.95"/>
    </g>

    <!-- Hero 6: High-Redshift Coral Lenticular Galaxy (upper-left) -->
    <g transform="translate(52 60) rotate(-16)">
      <ellipse cx="0" cy="0" rx="10" ry="6.5" fill="url(#${uid}gAmber)"/>
      <circle cx="0" cy="0" r="1.2" fill="#fff7ed" fill-opacity="0.92"/>
    </g>

    <!-- Hero 7: Interacting Blue Starburst / Tadpole Galaxy (bottom-center) -->
    <g transform="translate(96 212) rotate(-12)">
      <path d="M-4 0 Q6 -2 15 4" fill="none" stroke="#60a5fa" stroke-opacity="0.38" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M-3 0 Q5 -1.5 13 3.2" fill="none" stroke="#bae6fd" stroke-opacity="0.62" stroke-width="0.9" stroke-linecap="round"/>
      <ellipse cx="-4" cy="0" rx="6.8" ry="4.8" fill="url(#${uid}gCyan)"/>
      <circle cx="-4" cy="0" r="1.8" fill="#ffffff" fill-opacity="0.92"/>
      <circle cx="14" cy="4" r="1.0" fill="#93c5fd" fill-opacity="0.82"/>
    </g>

    <!-- Iconic Hubble Foreground Stars with 4-Point Diffraction Spikes -->
    ${diffractionStar(128, 156, 17, 2.0, "#fde68a", `${uid}starGoldGlow`, 8)}
    ${diffractionStar(82, 112, 11, 1.4, "#bae6fd", `${uid}starBlueGlow`, 8)}

    <!-- Frosted Translucent Title Plaque (inspired by astrophysics course notebooks) -->
    <rect x="40" y="34" width="124" height="58" rx="12" fill="#e2e8f0" fill-opacity="0.6" stroke="#ffffff" stroke-opacity="0.22" stroke-width="0.7"/>
  `;
}

function spiralBindingSvg(): string {
  const rings: string[] = [];
  for (let y = 14; y <= 226; y += 16) {
    rings.push(
      // Punched ring hole with subtle inner edge highlight
      `<circle cx="15" cy="${y}" r="3.1" fill="#06070a"/>` +
        `<circle cx="15" cy="${y}" r="3.1" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="0.5"/>` +
        // Soft shadow under twin wire loops
        `<line x1="0.8" y1="${y - 0.8}" x2="15.4" y2="${y - 0.8}" stroke="#000000" stroke-opacity="0.62" stroke-width="1.9" stroke-linecap="round"/>` +
        `<line x1="0.8" y1="${y + 2.2}" x2="15.4" y2="${y + 2.2}" stroke="#000000" stroke-opacity="0.62" stroke-width="1.9" stroke-linecap="round"/>` +
        // Twin-wire matte black metal loops
        `<line x1="0.8" y1="${y - 1.4}" x2="15.2" y2="${y - 1.4}" stroke="#14171f" stroke-width="1.7" stroke-linecap="round"/>` +
        `<line x1="0.8" y1="${y + 1.5}" x2="15.2" y2="${y + 1.5}" stroke="#14171f" stroke-width="1.7" stroke-linecap="round"/>` +
        // Specular metallic sheen along top edge of each wire
        `<line x1="2.2" y1="${y - 1.9}" x2="13.6" y2="${y - 1.9}" stroke="#94a3b8" stroke-opacity="0.46" stroke-width="0.48" stroke-linecap="round"/>` +
        `<line x1="2.2" y1="${y + 1.0}" x2="13.6" y2="${y + 1.0}" stroke="#94a3b8" stroke-opacity="0.46" stroke-width="0.48" stroke-linecap="round"/>`,
    );
  }
  return `
    <!-- Left spine margin & vertical cover hinge crease -->
    <rect x="0" y="0" width="4" height="240" fill="#050609" fill-opacity="0.55"/>
    <line x1="22.5" y1="0" x2="22.5" y2="240" stroke="#000000" stroke-opacity="0.58" stroke-width="1.3"/>
    <line x1="23.8" y1="0" x2="23.8" y2="240" stroke="#ffffff" stroke-opacity="0.1" stroke-width="0.6"/>
    ${rings.join("")}
  `;
}

function mysticNebulaSvg(uid: string, bg: string): string {
  let seed = 883241;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Sculpted glowing nebula cloud layers inspired by Carina / Mystic Mountain pillars
  const nebulaPuffs: Array<[number, number, number, number, number, string, number]> = [
    // Deep warm crimson/rust-red outer ionized fringes
    [32, 32, 48, 34, -22, `${uid}rust`, 0.72],
    [156, 26, 42, 28, 18, `${uid}rust`, 0.74],
    [28, 148, 38, 30, 12, `${uid}rust`, 0.45],
    [34, 212, 42, 28, -15, `${uid}rust`, 0.52],
    // Rich royal indigo & violet pillars sweeping upward
    [98, 72, 58, 44, -18, `${uid}violet`, 0.8],
    [138, 96, 52, 42, 24, `${uid}violet`, 0.78],
    [66, 132, 54, 40, -14, `${uid}violet`, 0.74],
    [146, 152, 46, 36, 15, `${uid}violet`, 0.76],
    [102, 188, 56, 40, -10, `${uid}violet`, 0.68],
    // Electric cobalt & luminous cyan star-forming heart
    [108, 114, 42, 34, -20, `${uid}cobalt`, 0.86],
    [92, 144, 44, 32, 12, `${uid}cyan`, 0.88],
    [122, 134, 34, 24, -15, `${uid}cobalt`, 0.8],
    // Warm golden-amber backlit pillar crests & rims
    [104, 72, 26, 18, -16, `${uid}amber`, 0.78],
    [134, 54, 22, 13, 28, `${uid}amber`, 0.64],
    [64, 124, 28, 14, -22, `${uid}goldRim`, 0.82],
    [88, 108, 22, 16, 10, `${uid}amber`, 0.56],
    // Dark Bok globules & dust pillar silhouettes for crisp contrast
    [164, 96, 28, 44, 8, `${uid}darkDust`, 0.82],
    [166, 198, 30, 42, -10, `${uid}darkDust`, 0.84],
    [76, 98, 15, 9, -28, `${uid}darkDust`, 0.58],
    [126, 86, 12, 7, 32, `${uid}darkDust`, 0.62],
  ];

  const clouds = nebulaPuffs
    .map(
      ([cx, cy, rx, ry, rot, grad, op]) =>
        `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${grad})" fill-opacity="${op}" transform="rotate(${rot} ${cx} ${cy})"/>`,
    )
    .join("");

  // Fine star cluster embedded inside the nebula
  const stars: string[] = [];
  const starPalette = ["#ffffff", "#e0f2fe", "#fde68a", "#fed7aa", "#c4b5fd", "#fbcfe8"];
  for (let i = 0; i < 160; i++) {
    const x = 18 + rand() * 158;
    const y = 4 + rand() * 232;
    const r = 0.24 + Math.pow(rand(), 3.2) * 0.95;
    const col = starPalette[Math.floor(rand() * starPalette.length)];
    const op = (0.28 + rand() * 0.68).toFixed(2);
    stars.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${col}" fill-opacity="${op}"/>`);
  }

  // Bright young cluster stars near the ionized nebula core
  const clusterStars: Array<[number, number, number, string]> = [
    [108, 124, 1.35, "#ffffff"],
    [134, 138, 1.25, "#f5d0fe"],
    [142, 144, 1.15, "#e0f2fe"],
    [54, 106, 1.2, "#fffbeb"],
    [82, 158, 1.15, "#ffffff"],
    [126, 178, 1.1, "#fde68a"],
  ];
  for (const [sx, sy, sr, sc] of clusterStars) {
    stars.push(
      `<circle cx="${sx}" cy="${sy}" r="${(sr * 2.8).toFixed(1)}" fill="url(#${uid}stGlow)" fill-opacity="0.65"/>`,
      `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="${sc}" fill-opacity="0.96"/>`,
    );
  }

  return `
    <defs>
      <radialGradient id="${uid}bg" cx="55%" cy="52%" r="76%">
        <stop offset="0%" stop-color="#22193c" stop-opacity="1"/>
        <stop offset="56%" stop-color="#191021" stop-opacity="1"/>
        <stop offset="100%" stop-color="${bg}" stop-opacity="1"/>
      </radialGradient>
      <radialGradient id="${uid}rust" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#b91c1c" stop-opacity="0.62"/>
        <stop offset="48%" stop-color="#7f1d1d" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}violet" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.62"/>
        <stop offset="48%" stop-color="#4c1d95" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}cobalt" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#93c5fd" stop-opacity="0.82"/>
        <stop offset="42%" stop-color="#3b82f6" stop-opacity="0.54"/>
        <stop offset="78%" stop-color="#4338ca" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}cyan" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.86"/>
        <stop offset="38%" stop-color="#38bdf8" stop-opacity="0.58"/>
        <stop offset="76%" stop-color="#2563eb" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}amber" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fde68a" stop-opacity="0.82"/>
        <stop offset="42%" stop-color="#ea580c" stop-opacity="0.5"/>
        <stop offset="78%" stop-color="#9a3412" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}goldRim" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef9c3" stop-opacity="0.9"/>
        <stop offset="42%" stop-color="#f59e0b" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#130b14" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}darkDust" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#09070d" stop-opacity="0.92"/>
        <stop offset="56%" stop-color="#120d16" stop-opacity="0.52"/>
        <stop offset="100%" stop-color="#120d16" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}stGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.85"/>
        <stop offset="45%" stop-color="#bae6fd" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}bg)"/>
    ${clouds}
    <!-- Soft backlit golden & ionized blue cloud crests (organic feathered wisps) -->
    <ellipse cx="76" cy="120" rx="18" ry="6.5" fill="url(#${uid}goldRim)" fill-opacity="0.72" transform="rotate(-14 76 120)"/>
    <ellipse cx="106" cy="68" rx="16" ry="7" fill="url(#${uid}amber)" fill-opacity="0.64" transform="rotate(-8 106 68)"/>
    <ellipse cx="142" cy="54" rx="15" ry="5.5" fill="url(#${uid}amber)" fill-opacity="0.54" transform="rotate(16 142 54)"/>
    <ellipse cx="102" cy="134" rx="22" ry="12" fill="url(#${uid}cyan)" fill-opacity="0.58" transform="rotate(-18 102 134)"/>
    ${stars.join("")}
    <!-- Lower Frosted Translucent Title Plaque (matching Astro Notebook cover style) -->
    <rect x="40" y="142" width="124" height="62" rx="12" fill="#e2e8f0" fill-opacity="0.6" stroke="#ffffff" stroke-opacity="0.24" stroke-width="0.7"/>
  `;
}

function astroChalkboardSvg(uid: string, bg: string): string {
  return `
    <defs>
      <radialGradient id="${uid}board" cx="56%" cy="48%" r="72%">
        <stop offset="0%" stop-color="#242730" stop-opacity="1"/>
        <stop offset="68%" stop-color="${bg}" stop-opacity="1"/>
        <stop offset="100%" stop-color="#111318" stop-opacity="1"/>
      </radialGradient>
      <radialGradient id="${uid}smudge" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#cbd5e1" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#181a20" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}board)"/>
    <!-- Subtle chalk dust smudges -->
    <ellipse cx="104" cy="126" rx="64" ry="52" fill="url(#${uid}smudge)" transform="rotate(-18 104 126)"/>
    <ellipse cx="66" cy="74" rx="34" ry="26" fill="url(#${uid}smudge)"/>
    <ellipse cx="136" cy="192" rx="38" ry="24" fill="url(#${uid}smudge)"/>

    <!-- Chalk astrophysics geometry & equations -->
    <g stroke="#e2e8f0" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <!-- Top-left: Parallax / Eclipse Ray-Cone Geometry -->
      <circle cx="60" cy="64" r="14" stroke-opacity="0.58" stroke-width="0.9"/>
      <circle cx="60" cy="64" r="2.6" fill="#e2e8f0" fill-opacity="0.75" stroke="none"/>
      <line x1="46" y1="64" x2="74" y2="64" stroke-opacity="0.32" stroke-width="0.6" stroke-dasharray="2 2"/>
      <line x1="46" y1="64" x2="60" y2="108" stroke-opacity="0.46" stroke-width="0.75"/>
      <line x1="74" y1="64" x2="60" y2="108" stroke-opacity="0.46" stroke-width="0.75"/>
      <circle cx="60" cy="108" r="1.8" fill="#e2e8f0" fill-opacity="0.7" stroke="none"/>

      <!-- Center: Concentric Keplerian Planetary Orbits -->
      <g transform="translate(106 132) rotate(-24)">
        <ellipse cx="0" cy="0" rx="52" ry="20" stroke-opacity="0.42" stroke-width="0.85"/>
        <ellipse cx="0" cy="0" rx="40" ry="15" stroke-opacity="0.52" stroke-width="0.85"/>
        <ellipse cx="0" cy="0" rx="28" ry="10.5" stroke-opacity="0.58" stroke-width="0.85"/>
        <ellipse cx="0" cy="0" rx="17" ry="6.5" stroke-opacity="0.62" stroke-width="0.85"/>
        <!-- Eccentric comet orbit -->
        <ellipse cx="6" cy="0" rx="56" ry="12" stroke-opacity="0.34" stroke-width="0.75" stroke-dasharray="3 2.5" transform="rotate(14)"/>
        <!-- Central star & orbiting planets -->
        <circle cx="0" cy="0" r="3.6" fill="#f8fafc" fill-opacity="0.85" stroke="none"/>
        <circle cx="-16" cy="2.2" r="1.5" fill="#e2e8f0" fill-opacity="0.8" stroke="none"/>
        <circle cx="24" cy="-5.2" r="2.1" fill="#e2e8f0" fill-opacity="0.85" stroke="none"/>
        <circle cx="-35" cy="7.5" r="2.4" fill="#e2e8f0" fill-opacity="0.82" stroke="none"/>
        <circle cx="48" cy="7.2" r="1.8" fill="#e2e8f0" fill-opacity="0.78" stroke="none"/>
      </g>

      <!-- Bottom-left: Spacetime / Gravitational Potential Well Funnel -->
      <g transform="translate(62 192)" stroke-opacity="0.5" stroke-width="0.8">
        <ellipse cx="0" cy="-8" rx="22" ry="6.5"/>
        <ellipse cx="0" cy="2" rx="13" ry="4"/>
        <ellipse cx="0" cy="11" rx="6.5" ry="2.2"/>
        <path d="M-22 -8 Q-12 2 -6.5 11"/>
        <path d="M22 -8 Q12 2 6.5 11"/>
      </g>
    </g>

    <!-- Handwritten-style chalk astrophysics formulas -->
    <g fill="#e2e8f0" fill-opacity="0.68" font-family="Georgia, serif" font-style="italic">
      <text x="102" y="64" font-size="8.0">F = G m₁m₂ / r²</text>
      <text x="98" y="84" font-size="7.1" fill-opacity="0.56">t′ = t / √(1 − v²/c²)</text>
      <text x="108" y="192" font-size="8.2">c = 1 / √(μ₀ε₀)</text>
      <text x="120" y="212" font-size="8.0" fill-opacity="0.58">E = mc²</text>
      <text x="42" y="169" font-size="7.2" fill-opacity="0.54">z = Δλ / λ₀</text>
    </g>

    <!-- Subtle decorative corner chalk stars -->
    <circle cx="154" cy="48" r="1.1" fill="#f1f5f9" fill-opacity="0.55"/>
    <circle cx="42" cy="162" r="0.9" fill="#f1f5f9" fill-opacity="0.45"/>
    <circle cx="158" cy="164" r="1.0" fill="#f1f5f9" fill-opacity="0.5"/>
  `;
}

/** Lightens (amount > 0) or darkens (amount < 0) a #rrggbb color. */
export function shadeHex(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => {
    const t = amount >= 0 ? v + (255 - v) * amount : v * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(t))).toString(16).padStart(2, "0");
  };
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** White line-art patterns over a soft gradient of the chosen base colour. */
function patternCoverArt(style: CoverStyle, uid: string, base: string): string {
  const light = shadeHex(base, 0.28);
  const dark = shadeHex(base, -0.22);
  const ink = `stroke="#ffffff" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  let motif = "";
  switch (style) {
    case "pattern-topo":
      motif = `<g ${ink} stroke-opacity="0.32" stroke-width="1.1">
        <path d="M20 40 C60 20 110 50 150 30 S190 60 200 50"/>
        <path d="M10 70 C50 52 100 84 140 62 S185 92 205 80"/>
        <path d="M30 112 C70 92 96 132 128 112 S168 96 196 120 S176 160 140 150 S80 170 56 150 S10 132 30 112 Z"/>
        <path d="M58 122 C80 110 98 136 118 124 S150 116 160 130 S140 146 116 142 S74 152 62 140 Z"/>
        <path d="M86 128 C96 122 106 134 116 130 S128 136 120 140 S96 144 86 128 Z"/>
        <path d="M0 196 C40 176 90 210 130 188 S180 206 200 196"/>
      </g>`;
      break;
    case "pattern-cells":
      motif = `<g ${ink} stroke-opacity="0.3" stroke-width="1.2">
        <circle cx="48" cy="56" r="18"/><circle cx="48" cy="56" r="8"/>
        <circle cx="112" cy="40" r="12"/><circle cx="150" cy="84" r="22"/><circle cx="150" cy="84" r="10"/>
        <circle cx="76" cy="110" r="16"/><circle cx="76" cy="110" r="5"/>
        <circle cx="128" cy="140" r="11"/><circle cx="44" cy="160" r="20"/><circle cx="44" cy="160" r="9"/>
        <circle cx="110" cy="184" r="15"/><circle cx="160" cy="174" r="8"/><circle cx="96" cy="72" r="6"/>
      </g>`;
      break;
    case "pattern-graph":
      motif = `<g stroke="#ffffff" stroke-opacity="0.13" stroke-width="0.6">
        ${Array.from({ length: 9 }, (_, i) => `<line x1="${20 + i * 20}" y1="0" x2="${20 + i * 20}" y2="240"/>`).join("")}
        ${Array.from({ length: 12 }, (_, i) => `<line x1="0" y1="${20 + i * 20}" x2="180" y2="${20 + i * 20}"/>`).join("")}
      </g>
      <g ${ink} stroke-opacity="0.45" stroke-width="1.4">
        <path d="M24 186 H170 M30 194 V40"/>
        <path d="M34 184 C70 182 80 70 104 68 S140 182 168 184"/>
      </g>`;
      break;
    case "pattern-botanical":
      motif = `<g ${ink} stroke-opacity="0.34" stroke-width="1.2">
        <path d="M96 222 C96 170 92 120 100 60"/>
        <path d="M98 170 C76 160 64 140 62 120 C82 126 94 146 98 170 Z"/>
        <path d="M97 140 C118 130 132 110 134 90 C114 96 100 116 97 140 Z"/>
        <path d="M99 110 C80 100 72 84 72 66 C88 72 98 90 99 110 Z"/>
        <circle cx="100" cy="54" r="7"/><circle cx="100" cy="54" r="2.5"/>
        <path d="M100 47 V38 M107 50 L113 44 M93 50 L87 44"/>
      </g>`;
      break;
    case "pattern-flow":
      motif = `<g ${ink} stroke-opacity="0.28" stroke-width="1.1">
        ${Array.from({ length: 10 }, (_, i) => {
          const x = 24 + i * 16;
          return `<path d="M${x} 0 C${x + 14} 50 ${x - 14} 100 ${x} 150 S${x + 12} 210 ${x - 4} 240"/>`;
        }).join("")}
      </g>`;
      break;
    case "pattern-ripple":
      motif = `<g ${ink} stroke-opacity="0.3" stroke-width="1.1">
        ${[12, 26, 42, 60, 80, 102].map((r) => `<ellipse cx="96" cy="150" rx="${r}" ry="${r * 0.42}"/>`).join("")}
      </g>`;
      break;
    case "pattern-function":
      motif = `<g stroke="#ffffff" stroke-opacity="0.12" stroke-width="0.6">
        ${Array.from({ length: 9 }, (_, i) => `<line x1="${20 + i * 20}" y1="0" x2="${20 + i * 20}" y2="240"/>`).join("")}
      </g>
      <g ${ink} stroke-opacity="0.45" stroke-width="1.4">
        <path d="M26 190 H172 M40 200 V30"/>
        <path d="M44 186 C90 184 110 160 126 110 S150 40 166 34"/>
      </g>
      <g fill="#ffffff" fill-opacity="0.55">
        <circle cx="80" cy="181" r="2.2"/><circle cx="112" cy="150" r="2.2"/><circle cx="130" cy="100" r="2.2"/><circle cx="150" cy="56" r="2.2"/>
      </g>`;
      break;
    case "pattern-leaf":
      motif = `<g ${ink} stroke-opacity="0.32" stroke-width="1.2">
        <path d="M40 200 C40 110 90 50 160 40 C156 120 110 190 40 200 Z"/>
        <path d="M40 200 L150 50"/>
        <path d="M70 160 L60 120 M90 134 L80 92 M110 108 L104 70 M80 148 L120 150 M100 122 L138 118 M120 96 L150 88"/>
      </g>`;
      break;
  }
  return `
    <defs>
      <linearGradient id="${uid}_g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${light}"/>
        <stop offset="0.55" stop-color="${base}"/>
        <stop offset="1" stop-color="${dark}"/>
      </linearGradient>
    </defs>
    <rect width="180" height="240" fill="url(#${uid}_g)"/>
    <path d="M0 150 C40 132 80 168 120 150 S170 140 180 146 V240 H0 Z" fill="#ffffff" fill-opacity="0.07"/>
    <path d="M0 180 C50 164 90 196 140 178 S176 172 180 174 V240 H0 Z" fill="#000000" fill-opacity="0.06"/>
    ${motif}
  `;
}
