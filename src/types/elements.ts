/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BoundingBox, Point2D, InkEffect } from "./ink";

export type ShapeKind =
  | "line"
  | "arrow"
  | "double-arrow"
  | "rectangle"
  | "rounded-rect"
  | "circle"
  | "ellipse"
  | "triangle"
  | "polygon"
  | "axes";

export interface BaseElement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // radians
  zIndex: number;
  createdAt: number;
  updatedAt: number;
  groupId?: string;
  locked?: boolean;
  audioId?: string;
  audioStartMs?: number;
  /** Collaboration: id of the device that added it */
  by?: string;
}

export interface ShapeElement extends BaseElement {
  type: "shape";
  shapeKind: ShapeKind;
  strokeColor: string;
  /** Special effect ink of the pen that drew it (rainbow, galaxy…); drawn instead of `strokeColor` */
  effect?: InkEffect;
  strokeWidth: number;
  fillColor: string; // "transparent" or hex
  opacity: number;
  dashArray?: number[];
  /** Optional custom vertices relative to (x, y) for polygons/lines/arrows */
  vertices?: Point2D[];
  /** Optional label inside shape (great for diagrams) */
  label?: string;
}

/** One styled span inside a rich text paragraph. */
export interface RichTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Hex text color; falls back to the element color. */
  color?: string;
  /** Hex highlighter color painted behind the glyphs. */
  highlight?: string;
}

export type RichParagraphStyle = "normal" | "title" | "h1" | "h2" | "h3" | "quote" | "code";

/** OneNote-style paragraph: styled runs + block formatting (lists, headings, indent). */
export interface RichTextParagraph {
  runs: RichTextRun[];
  style?: RichParagraphStyle;
  list?: "bullet" | "number" | "check";
  checked?: boolean;
  indent?: number;
  align?: "left" | "center" | "right";
}

export interface TextElement extends BaseElement {
  type: "text";
  /** Plain-text mirror of the content (used for search, export & recognition). */
  content: string;
  /** Rich formatted content; when present it is what gets rendered. */
  paragraphs?: RichTextParagraph[];
  /** Line spacing multiplier (default 1.38). */
  lineSpacing?: number;
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  bold?: boolean;
  italic?: boolean;
  align: "left" | "center" | "right";
  /** Render inline LaTeX / Markdown preview */
  isMarkdown?: boolean;
  /** Optional LaTeX representation if converted from math ink */
  latex?: string;
  /** OneNote-style container: width follows the text (up to the page edge) until resized by hand */
  autoWidth?: boolean;
}

export interface ImageElement extends BaseElement {
  type: "image";
  /** Vault-relative or notebook-relative attachment path */
  src: string;
  alt?: string;
  opacity: number;
  crop?: { x: number; y: number; width: number; height: number };
  aspectLocked?: boolean;
}

export interface StickyNoteElement extends BaseElement {
  type: "sticky-note";
  content: string;
  color: string; // pastel yellow, mint, sky, lavender, coral
  collapsed: boolean;
  title?: string;
}

export interface StickerElement extends BaseElement {
  type: "sticker";
  stickerId: string;
  /** Embedded SVG markup or vault path for custom stickers */
  svgData?: string;
  tintColor?: string;
}

export interface TapeElement extends BaseElement {
  type: "tape";
  color: string;
  pattern: "solid" | "striped" | "dots" | "stars" | "triangles";
  /** When revealed is true, user tapped the study tape to peek underneath */
  revealed: boolean;
  label?: string;
}

export interface WikilinkElement extends BaseElement {
  type: "wikilink";
  /** Obsidian target note or heading, e.g. "Astrophysics/Black Holes#Hawking Radiation" */
  target: string;
  /** Display text on the handwritten page */
  alias?: string;
  /** Visual chip color */
  color: string;
  /** Optional link to a specific page inside another LibreNotes notebook */
  targetPage?: number;
}

export interface DiagramConnectorElement extends BaseElement {
  type: "connector";
  fromElementId?: string;
  toElementId?: string;
  startPoint: Point2D;
  endPoint: Point2D;
  controlPoint?: Point2D;
  strokeColor: string;
  strokeWidth: number;
  arrowStart: boolean;
  arrowEnd: boolean;
  label?: string;
  lineStyle: "straight" | "curved" | "orthogonal";
}

export interface PdfAnnotationElement extends BaseElement {
  type: "pdf-annotation";
  annotationKind: "highlight" | "underline" | "strikeout" | "bookmark" | "link";
  color: string;
  opacity: number;
  /** Selected quads in page space */
  rects: BoundingBox[];
  note?: string;
  linkTarget?: string;
}

export type PageElement =
  | ShapeElement
  | TextElement
  | ImageElement
  | StickyNoteElement
  | StickerElement
  | TapeElement
  | WikilinkElement
  | DiagramConnectorElement
  | PdfAnnotationElement;

export type ElementType = PageElement["type"];
