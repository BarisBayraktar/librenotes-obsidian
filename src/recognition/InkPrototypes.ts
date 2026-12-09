/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Point2D } from "../types/ink";

export interface StrokePrototype {
  label: string;
  /** Optional LaTeX output when recognized in math mode */
  latex?: string;
  category: "digit" | "letter" | "math" | "punctuation";
  /** One or more strokes in normalized [0..100] x [0..100] coordinates */
  strokes: Point2D[][];
  /** True if learned from the user's own handwriting */
  userTrained?: boolean;
}

function p(coords: [number, number][]): Point2D[] {
  return coords.map(([x, y]) => ({ x, y }));
}

function circlePoints(cx: number, cy: number, rx: number, ry: number, steps = 16, startDeg = -90, sweepDeg = 360): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const rad = ((startDeg + (sweepDeg * i) / steps) * Math.PI) / 180;
    pts.push({ x: cx + Math.cos(rad) * rx, y: cy + Math.sin(rad) * ry });
  }
  return pts;
}

/**
 * Built-in 100% offline prototype library for Latin letters, digits, punctuation,
 * and STEM / Astrophysics math symbols.
 */
export const BUILTIN_PROTOTYPES: StrokePrototype[] = [
  // Digits 0-9
  { label: "0", category: "digit", strokes: [circlePoints(50, 50, 30, 44)] },
  { label: "1", category: "digit", strokes: [p([[50, 10], [50, 90]])] },
  { label: "1", category: "digit", strokes: [p([[35, 25], [50, 10], [50, 90]])] },
  { label: "2", category: "digit", strokes: [p([[22, 30], [45, 10], [72, 20], [76, 42], [20, 88], [82, 88]])] },
  { label: "3", category: "digit", strokes: [p([[24, 18], [68, 12], [74, 34], [46, 48], [76, 62], [68, 88], [22, 84]])] },
  { label: "4", category: "digit", strokes: [p([[62, 12], [20, 62], [82, 62]]), p([[64, 14], [64, 90]])] },
  { label: "5", category: "digit", strokes: [p([[76, 12], [26, 12], [24, 46], [66, 46], [78, 66], [64, 88], [24, 84]])] },
  { label: "6", category: "digit", strokes: [p([[68, 14], [32, 36], [22, 68], [44, 88], [76, 74], [68, 52], [32, 54]])] },
  { label: "7", category: "digit", strokes: [p([[20, 14], [80, 14], [42, 90]])] },
  { label: "8", category: "digit", strokes: [p([[50, 48], [26, 26], [50, 10], [74, 26], [50, 48], [24, 72], [50, 90], [76, 72], [50, 48]])] },
  { label: "9", category: "digit", strokes: [p([[74, 34], [52, 12], [26, 28], [46, 52], [74, 36], [68, 90]])] },

  // Math & STEM symbols
  { label: "+", latex: "+", category: "math", strokes: [p([[50, 15], [50, 85]]), p([[15, 50], [85, 50]])] },
  { label: "-", latex: "-", category: "math", strokes: [p([[12, 50], [88, 50]])] },
  { label: "=", latex: "=", category: "math", strokes: [p([[14, 36], [86, 36]]), p([[14, 64], [86, 64]])] },
  { label: "×", latex: "\\times", category: "math", strokes: [p([[18, 18], [82, 82]]), p([[82, 18], [18, 82]])] },
  { label: "√", latex: "\\sqrt", category: "math", strokes: [p([[12, 56], [28, 86], [48, 14], [92, 14]])] },
  { label: "∫", latex: "\\int", category: "math", strokes: [p([[68, 10], [52, 14], [48, 50], [44, 86], [28, 90]])] },
  { label: "∑", latex: "\\sum", category: "math", strokes: [p([[80, 14], [20, 14], [54, 50], [20, 86], [80, 86]])] },
  { label: "π", latex: "\\pi", category: "math", strokes: [p([[14, 26], [86, 26]]), p([[34, 26], [30, 86]]), p([[66, 26], [68, 86]])] },
  { label: "Δ", latex: "\\Delta", category: "math", strokes: [p([[50, 12], [14, 86], [86, 86], [50, 12]])] },
  { label: "α", latex: "\\alpha", category: "math", strokes: [p([[84, 26], [52, 76], [24, 72], [18, 44], [44, 28], [84, 78]])] },
  { label: "θ", latex: "\\theta", category: "math", strokes: [circlePoints(50, 50, 28, 42), p([[22, 50], [78, 50]])] },
  { label: "λ", latex: "\\lambda", category: "math", strokes: [p([[24, 14], [78, 88]]), p([[48, 48], [22, 88]])] },
  { label: "∞", latex: "\\infty", category: "math", strokes: [p([[50, 50], [24, 24], [10, 50], [24, 76], [50, 50], [76, 24], [90, 50], [76, 76], [50, 50]])] },
  { label: "→", latex: "\\rightarrow", category: "math", strokes: [p([[10, 50], [88, 50]]), p([[66, 30], [88, 50], [66, 70]])] },
  { label: "(", latex: "(", category: "punctuation", strokes: [p([[65, 10], [36, 36], [36, 64], [65, 90]])] },
  { label: ")", latex: ")", category: "punctuation", strokes: [p([[35, 10], [64, 36], [64, 64], [35, 90]])] },
  { label: "[", latex: "[", category: "punctuation", strokes: [p([[64, 12], [36, 12], [36, 88], [64, 88]])] },
  { label: "]", latex: "]", category: "punctuation", strokes: [p([[36, 12], [64, 12], [64, 88], [36, 88]])] },

  // Latin letters (common uppercase & lowercase forms for offline words & variables)
  { label: "A", category: "letter", strokes: [p([[16, 88], [50, 12], [84, 88]]), p([[28, 60], [72, 60]])] },
  { label: "B", category: "letter", strokes: [p([[24, 12], [24, 88]]), p([[24, 12], [68, 18], [66, 44], [24, 50], [74, 62], [68, 86], [24, 88]])] },
  { label: "C", category: "letter", strokes: [circlePoints(56, 50, 34, 38, 12, -45, -270)] },
  { label: "D", category: "letter", strokes: [p([[24, 12], [24, 88]]), p([[24, 12], [72, 24], [78, 50], [72, 76], [24, 88]])] },
  { label: "E", category: "letter", strokes: [p([[74, 14], [24, 14], [24, 86], [76, 86]]), p([[24, 50], [64, 50]])] },
  { label: "F", category: "letter", strokes: [p([[76, 14], [24, 14], [24, 88]]), p([[24, 50], [64, 50]])] },
  { label: "G", category: "letter", strokes: [p([[76, 24], [46, 12], [18, 34], [20, 74], [52, 88], [80, 74], [80, 52], [52, 52]])] },
  { label: "H", category: "letter", strokes: [p([[22, 12], [22, 88]]), p([[78, 12], [78, 88]]), p([[22, 50], [78, 50]])] },
  { label: "I", category: "letter", strokes: [p([[30, 14], [70, 14]]), p([[50, 14], [50, 86]]), p([[30, 86], [70, 86]])] },
  { label: "J", category: "letter", strokes: [p([[68, 14], [68, 72], [48, 88], [24, 76]])] },
  { label: "K", category: "letter", strokes: [p([[24, 12], [24, 88]]), p([[76, 14], [24, 52], [78, 88]])] },
  { label: "L", category: "letter", strokes: [p([[24, 12], [24, 86], [78, 86]])] },
  { label: "M", category: "letter", strokes: [p([[16, 88], [16, 14], [50, 56], [84, 14], [84, 88]])] },
  { label: "N", category: "letter", strokes: [p([[20, 88], [20, 14], [80, 88], [80, 14]])] },
  { label: "O", category: "letter", strokes: [circlePoints(50, 50, 36, 38)] },
  { label: "P", category: "letter", strokes: [p([[24, 88], [24, 14], [68, 16], [76, 36], [64, 54], [24, 54]])] },
  { label: "R", category: "letter", strokes: [p([[24, 88], [24, 14], [68, 16], [74, 36], [60, 52], [24, 52], [78, 88]])] },
  { label: "S", category: "letter", strokes: [p([[76, 22], [48, 10], [22, 26], [34, 48], [72, 58], [74, 78], [46, 88], [20, 76]])] },
  { label: "T", category: "letter", strokes: [p([[16, 14], [84, 14]]), p([[50, 14], [50, 88]])] },
  { label: "U", category: "letter", strokes: [p([[20, 14], [22, 72], [50, 88], [78, 72], [80, 14]])] },
  { label: "V", category: "letter", strokes: [p([[18, 14], [50, 88], [82, 14]])] },
  { label: "W", category: "letter", strokes: [p([[12, 14], [30, 86], [50, 44], [70, 86], [88, 14]])] },
  { label: "X", category: "letter", strokes: [p([[20, 14], [80, 86]]), p([[80, 14], [20, 86]])] },
  { label: "Y", category: "letter", strokes: [p([[18, 14], [50, 50], [82, 14]]), p([[50, 50], [50, 88]])] },
  { label: "Z", category: "letter", strokes: [p([[18, 14], [82, 14], [18, 86], [82, 86]])] },

  // Common lowercase STEM variables (x, y, t, n, e, c, m, r, v, k)
  { label: "a", category: "letter", strokes: [p([[72, 34], [42, 26], [22, 52], [38, 82], [70, 70], [74, 34], [76, 86]])] },
  { label: "c", category: "letter", strokes: [circlePoints(54, 54, 28, 28, 10, -40, -280)] },
  { label: "e", category: "letter", strokes: [p([[24, 52], [78, 50], [70, 26], [40, 22], [20, 50], [34, 82], [74, 78]])] },
  { label: "m", category: "letter", strokes: [p([[14, 84], [16, 30], [44, 36], [48, 84], [52, 34], [80, 36], [84, 84]])] },
  { label: "n", category: "letter", strokes: [p([[22, 84], [24, 28], [56, 26], [76, 42], [78, 84]])] },
  { label: "o", category: "letter", strokes: [circlePoints(50, 54, 28, 28)] },
  { label: "r", category: "letter", strokes: [p([[28, 84], [28, 28], [48, 30], [76, 26]])] },
  { label: "t", category: "letter", strokes: [p([[48, 14], [48, 82], [68, 86]]), p([[26, 36], [74, 36]])] },
  { label: "v", category: "letter", strokes: [p([[22, 30], [50, 84], [78, 30]])] },
  { label: "x", category: "letter", strokes: [p([[22, 28], [78, 84]]), p([[78, 28], [22, 84]])] },
  { label: "y", category: "letter", strokes: [p([[22, 26], [50, 62]]), p([[78, 26], [34, 92]])] },
  { label: "#", category: "punctuation", strokes: [p([[34, 14], [28, 86]]), p([[68, 14], [62, 86]]), p([[14, 36], [86, 36]]), p([[14, 64], [86, 64]])] },
];
