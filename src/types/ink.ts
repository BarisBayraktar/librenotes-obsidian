/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type BrushType =
  | "fountain"
  | "ballpoint"
  | "felt"
  | "brush"
  | "pencil"
  | "highlighter-chisel"
  | "highlighter-round"
  | "highlighter-straight";

export type EraserMode = "stroke" | "precision" | "highlighter-only";

export type PointerInputKind = "pen" | "touch" | "mouse";

export interface StrokePoint {
  /** World X coordinate in page points (1 pt = 1/72 inch, or canvas units) */
  x: number;
  /** World Y coordinate in page points */
  y: number;
  /** Normalized pressure in [0, 1] */
  pressure: number;
  /** Stylus tilt along X axis in degrees [-90, 90] */
  tiltX: number;
  /** Stylus tilt along Y axis in degrees [-90, 90] */
  tiltY: number;
  /** Stylus barrel rotation / twist in degrees [0, 360) */
  twist?: number;
  /** Unix epoch timestamp in milliseconds when the point was captured */
  timestamp: number;
  /** Optional synchronized audio offset in milliseconds relative to recording start */
  audioTimeMs?: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type InkEffect =
  | "solid"
  | "rainbow"
  | "galaxy"
  | "maroon-black"
  | "nova"
  | "lava"
  | "ocean"
  | "gold"
  | "silver"
  | "bronze";

export interface StrokeStyle {
  brush: BrushType;
  /** Base stroke width in page points */
  width: number;
  /** CSS hex color (#RRGGBB) */
  color: string;
  /** Optional OneNote-style special effect ink (rainbow, galaxy, lava, ocean, metallic gold/silver/bronze) */
  effect?: InkEffect;
  /** Opacity in (0, 1] */
  opacity: number;
  /** Smoothing factor in [0, 1] */
  smoothing: number;
  /** Pressure sensitivity in [0, 1] (0 = constant width) */
  pressureSensitivity: number;
  /** Tilt sensitivity in [0, 1] (calligraphy nib / pencil shading) */
  tiltSensitivity: number;
  /** Nib angle in degrees for fountain / chisel highlighter */
  nibAngle?: number;
  /** Taper ends on pen lift */
  taperEnds?: boolean;
}

export interface Stroke {
  id: string;
  points: StrokePoint[];
  style: StrokeStyle;
  /** Cached world-space bounding box */
  bbox: BoundingBox;
  /** Creation timestamp (ms) */
  createdAt: number;
  /** Optional ID of linked synchronized audio recording */
  audioId?: string;
  /** Audio offset (ms) when stroke began */
  audioStartMs?: number;
  /** Audio offset (ms) when stroke ended */
  audioEndMs?: number;
  /** Optional group ID for lasso-grouped objects */
  groupId?: string;
  /** Layer ordering: highlighters default to 'under-ink' */
  layer: "under-ink" | "ink";
  /** Optional pointer type that produced this stroke */
  inputKind?: PointerInputKind;
  /** Collaboration: id of the device that wrote it */
  by?: string;
}

export interface PenPreset {
  id: string;
  name: string;
  style: StrokeStyle;
  isFavorite?: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Transform2D {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // radians
  pivotX: number;
  pivotY: number;
}
