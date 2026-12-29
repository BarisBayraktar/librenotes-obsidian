/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * OpenDocument (LibreOffice / OpenOffice) import:
 * - Impress / Draw (.odp, .odg): one page per slide at its real size, with positioned text boxes,
 *   pictures (including picture-filled shapes), filled shapes and the slide background colour.
 * - Writer (.odt): headings, paragraphs, lists, tables, pictures, formulas and page breaks,
 *   flowed onto A4 pages.
 * - Calc (.ods): each sheet as a table.
 */

import type { ImageElement, PageElement, RichParagraphStyle, RichTextParagraph, RichTextRun, ShapeElement, TextElement } from "../types/elements";
import { paragraphsToPlainText } from "../canvas/RichText";
import { generateId } from "../utils/id";
import { childElements, findAll, findFirst, firstChild, parseXml, textContent, type XmlNode } from "./XmlLite";
import { pictureFile, type AttachFn, type FlowBlock, type PageSpec } from "./DocumentFlow";
import { starMathToLatex } from "./StarMath";
import type { Point2D, Stroke, StrokePoint } from "../types/ink";
import { computeBBox } from "../utils/math";

type Files = Record<string, Uint8Array>;
type Props = Record<string, string>;

interface StyleDef {
  family: string;
  parent?: string;
  text: Props;
  para: Props;
  graphic: Props;
  page: Props;
  /** List styles: level → "number" | "bullet" */
  listLevels?: Map<number, "number" | "bullet">;
  displayName?: string;
}

const decoder = new TextDecoder("utf-8");

/** ODF length ("2.5cm", "12pt", "0.4in", "10px", "50%") → points; NaN when not a length. */
export function odfLength(v: string | undefined): number {
  if (!v) return NaN;
  const m = /^(-?[\d.]+(?:e-?\d+)?)\s*(cm|mm|in|pt|pc|px)?$/i.exec(v.trim());
  if (!m) return NaN;
  const n = parseFloat(m[1]);
  switch ((m[2] ?? "pt").toLowerCase()) {
    case "cm": return (n * 72) / 2.54;
    case "mm": return (n * 72) / 25.4;
    case "in": return n * 72;
    case "pc": return n * 12;
    case "px": return n * 0.75;
    default: return n;
  }
}

function hex(v: string | undefined): string | undefined {
  return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
}

class StyleSheet {
  private byName = new Map<string, StyleDef>();
  private defaults = new Map<string, StyleDef>();
  fillImages = new Map<string, string>();
  pageLayouts = new Map<string, Props>();
  masterLayout = new Map<string, string>();
  masterPageStyle = new Map<string, string>();
  masterNodes = new Map<string, XmlNode>();

  add(root: XmlNode | null): void {
    if (!root) return;
    for (const section of childElements(root)) {
      if (section.name === "office:styles" || section.name === "office:automatic-styles") {
        for (const s of childElements(section)) this.addStyle(s);
      } else if (section.name === "office:master-styles") {
        for (const mp of childElements(section, "style:master-page")) {
          const name = mp.attrs["style:name"];
          if (!name) continue;
          if (mp.attrs["style:page-layout-name"]) this.masterLayout.set(name, mp.attrs["style:page-layout-name"]);
          if (mp.attrs["draw:style-name"]) this.masterPageStyle.set(name, mp.attrs["draw:style-name"]);
          this.masterNodes.set(name, mp);
        }
      }
    }
  }

  private addStyle(s: XmlNode): void {
    if (s.name === "draw:fill-image") {
      if (s.attrs["draw:name"] && s.attrs["xlink:href"]) this.fillImages.set(s.attrs["draw:name"], s.attrs["xlink:href"]);
      return;
    }
    if (s.name === "style:page-layout") {
      const props = firstChild(s, "style:page-layout-properties");
      if (s.attrs["style:name"] && props) this.pageLayouts.set(s.attrs["style:name"], props.attrs);
      return;
    }
    if (s.name === "text:list-style") {
      const levels = new Map<number, "number" | "bullet">();
      for (const lvl of childElements(s)) {
        const n = parseInt(lvl.attrs["text:level"] ?? "1", 10);
        levels.set(n, lvl.name === "text:list-level-style-number" ? "number" : "bullet");
      }
      if (s.attrs["style:name"]) this.byName.set(`list:${s.attrs["style:name"]}`, { family: "list", text: {}, para: {}, graphic: {}, page: {}, listLevels: levels });
      return;
    }
    if (s.name !== "style:style" && s.name !== "style:default-style") return;
    const family = s.attrs["style:family"] ?? "";
    const def: StyleDef = {
      family,
      parent: s.attrs["style:parent-style-name"],
      text: { ...firstChild(s, "style:text-properties")?.attrs },
      para: { ...firstChild(s, "style:paragraph-properties")?.attrs },
      graphic: { ...firstChild(s, "style:graphic-properties")?.attrs },
      page: { ...firstChild(s, "style:drawing-page-properties")?.attrs },
      displayName: s.attrs["style:display-name"] ?? s.attrs["style:name"],
    };
    if (s.name === "style:default-style") this.defaults.set(family, def);
    else if (s.attrs["style:name"]) this.byName.set(`${family}:${s.attrs["style:name"]}`, def);
  }

  /** Style with its parents and the family default merged in (nearest wins). */
  resolve(name: string | undefined, family: string): StyleDef {
    const chain: StyleDef[] = [];
    const seen = new Set<string>();
    let cur = name;
    while (cur && !seen.has(cur) && chain.length < 20) {
      seen.add(cur);
      const d = this.byName.get(`${family}:${cur}`);
      if (!d) break;
      chain.push(d);
      cur = d.parent;
    }
    const base = this.defaults.get(family);
    if (base) chain.push(base);
    const out: StyleDef = { family, text: {}, para: {}, graphic: {}, page: {} };
    for (let i = chain.length - 1; i >= 0; i--) {
      Object.assign(out.text, chain[i].text);
      Object.assign(out.para, chain[i].para);
      Object.assign(out.graphic, chain[i].graphic);
      Object.assign(out.page, chain[i].page);
    }
    out.displayName = chain[0]?.displayName ?? name;
    // Names along the chain (for heading detection)
    out.parent = chain.map((c) => c.displayName ?? "").join("|");
    return out;
  }

  listKind(styleName: string | undefined, level: number): "number" | "bullet" {
    const def = styleName ? this.byName.get(`list:${styleName}`) : undefined;
    return def?.listLevels?.get(level) ?? def?.listLevels?.get(1) ?? "bullet";
  }
}

interface TextStyle {
  run: Omit<RichTextRun, "text">;
  size?: number;
  family?: string;
}

function textStyle(p: Props): TextStyle {
  const run: Omit<RichTextRun, "text"> = {};
  const w = p["fo:font-weight"];
  if (w === "bold" || (w && parseInt(w, 10) >= 600)) run.bold = true;
  if (p["fo:font-style"] === "italic" || p["fo:font-style"] === "oblique") run.italic = true;
  if (p["style:text-underline-style"] && p["style:text-underline-style"] !== "none") run.underline = true;
  if (p["style:text-line-through-style"] && p["style:text-line-through-style"] !== "none") run.strike = true;
  const color = hex(p["fo:color"]);
  if (color) run.color = color;
  const bg = hex(p["fo:background-color"]);
  if (bg) run.highlight = bg;
  const size = odfLength(p["fo:font-size"]);
  const family = p["style:font-name"] ?? p["fo:font-family"];
  return { run, size: Number.isFinite(size) ? size : undefined, family: family?.replace(/^'|'$/g, "") };
}

function headingStyle(level: number): RichParagraphStyle {
  return level <= 1 ? "h1" : level === 2 ? "h2" : "h3";
}

/** Collects paragraphs from text containers (text:p, text:h, text:list …). */
class ParagraphReader {
  sizeVotes = new Map<number, number>();
  familyVotes = new Map<string, number>();
  colorVotes = new Map<string, number>();
  frames: XmlNode[] = [];
  constructor(private readonly styles: StyleSheet, private readonly baseSize: number) {}

  private vote(size: number | undefined, family: string | undefined, color: string | undefined, n: number): void {
    const s = size ?? this.baseSize;
    this.sizeVotes.set(s, (this.sizeVotes.get(s) ?? 0) + n);
    if (family) this.familyVotes.set(family, (this.familyVotes.get(family) ?? 0) + n);
    if (color) this.colorVotes.set(color, (this.colorVotes.get(color) ?? 0) + n);
  }

  dominant<T>(m: Map<T, number>): T | undefined {
    let best: T | undefined;
    let bv = -1;
    for (const [k, v] of m) if (v > bv) [best, bv] = [k, v];
    return best;
  }

  paragraph(node: XmlNode, template: Partial<RichTextParagraph>, inherited?: TextStyle): RichTextParagraph[] {
    const pStyle = this.styles.resolve(node.attrs["text:style-name"], "paragraph");
    const base = textStyle(pStyle.text);
    const para: RichTextParagraph = { ...template, runs: [] };
    const align = pStyle.para["fo:text-align"];
    if (align === "center") para.align = "center";
    else if (align === "end" || align === "right") para.align = "right";
    const chain = (pStyle.parent ?? "").toLowerCase();
    if (node.name === "text:h") para.style = headingStyle(parseInt(node.attrs["text:outline-level"] ?? "1", 10));
    else if (/(^|\|)title($|\|)/.test(chain)) para.style = "title";
    else if (/heading[ _]?(?:_20_)?1\b/.test(chain)) para.style = "h1";
    else if (/heading[ _]?(?:_20_)?2\b/.test(chain)) para.style = "h2";
    else if (/heading[ _]?(?:_20_)?[3-9]\b/.test(chain)) para.style = "h3";
    else if (/quot/.test(chain)) para.style = "quote";
    else if (/preformatted|source[ _]text/.test(chain)) para.style = "code";
    const out: RichTextParagraph[] = [para];
    let cur = para;
    const merged: TextStyle = {
      run: { ...inherited?.run, ...base.run },
      size: base.size ?? inherited?.size,
      family: base.family ?? inherited?.family,
    };
    const walk = (n: XmlNode, st: TextStyle) => {
      for (const c of n.children) {
        if (typeof c === "string") {
          const t = c.replace(/[\n\r\t]+/g, " ");
          if (!t) continue;
          this.push(cur, t, st);
          continue;
        }
        switch (c.name) {
          case "text:span": {
            const s = textStyle(this.styles.resolve(c.attrs["text:style-name"], "text").text);
            walk(c, { run: { ...st.run, ...s.run }, size: s.size ?? st.size, family: s.family ?? st.family });
            break;
          }
          case "text:a":
            walk(c, { ...st, run: { ...st.run, underline: true, color: st.run.color ?? "#2563eb" } });
            break;
          case "text:s":
            this.push(cur, " ".repeat(Math.min(40, parseInt(c.attrs["text:c"] ?? "1", 10) || 1)), st);
            break;
          case "text:tab":
            this.push(cur, "\t", st);
            break;
          case "text:line-break":
            cur = { ...template, runs: [], list: undefined, align: para.align, style: para.style };
            out.push(cur);
            break;
          case "text:note": {
            const body = firstChild(c, "text:note-body");
            const t = body ? textContent(body).trim() : "";
            if (t) this.push(cur, ` (${t})`, { ...st, run: { ...st.run, color: "#6b7280" } });
            break;
          }
          case "draw:frame":
          case "draw:custom-shape":
          case "draw:g":
            this.frames.push(c);
            break;
          case "text:bookmark":
          case "text:bookmark-start":
          case "text:bookmark-end":
          case "text:soft-page-break":
          case "office:annotation":
          case "office:annotation-end":
          case "text:reference-mark":
          case "text:sequence-decls":
            break;
          default:
            walk(c, st);
        }
      }
    };
    walk(node, merged);
    for (const p of out) {
      if (p.runs.length) {
        p.runs[0].text = p.runs[0].text.replace(/^ +/, "");
        p.runs[p.runs.length - 1].text = p.runs[p.runs.length - 1].text.replace(/ +$/, "");
        p.runs = p.runs.filter((r) => r.text);
      }
    }
    return out;
  }

  private push(p: RichTextParagraph, text: string, st: TextStyle): void {
    const last = p.runs[p.runs.length - 1];
    const style = st.run;
    this.vote(st.size, st.family, style.color, text.length);
    if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...style, text: "" })) last.text += text;
    else p.runs.push({ text, ...style });
  }

  /** Reads a block container (text box, list item, cell) into paragraphs. */
  blocks(node: XmlNode, level = 0, listStyle?: string): RichTextParagraph[] {
    const out: RichTextParagraph[] = [];
    for (const c of childElements(node)) {
      if (c.name === "text:p" || c.name === "text:h") out.push(...this.paragraph(c, {}));
      else if (c.name === "text:list") out.push(...this.list(c, level + 1, c.attrs["text:style-name"] ?? listStyle));
      else if (c.name === "text:section" || c.name === "text:index-body" || c.name === "text:table-of-content") out.push(...this.blocks(c, level, listStyle));
      else if (c.name === "table:table") out.push(...this.table(c));
    }
    return out;
  }

  list(node: XmlNode, level: number, listStyle?: string): RichTextParagraph[] {
    const out: RichTextParagraph[] = [];
    const kind = this.styles.listKind(listStyle, level);
    for (const item of childElements(node)) {
      if (item.name !== "text:list-item" && item.name !== "text:list-header") continue;
      let first = item.name === "text:list-item";
      for (const c of childElements(item)) {
        if (c.name === "text:p" || c.name === "text:h") {
          const paras = this.paragraph(c, first ? { list: kind, ...(level > 1 ? { indent: level - 1 } : {}) } : { indent: level });
          out.push(...paras);
          first = false;
        } else if (c.name === "text:list") out.push(...this.list(c, level + 1, c.attrs["text:style-name"] ?? listStyle));
      }
    }
    return out;
  }

  table(node: XmlNode): RichTextParagraph[] {
    const out: RichTextParagraph[] = [];
    const rows: XmlNode[] = [];
    const collect = (n: XmlNode) => {
      for (const c of childElements(n)) {
        if (c.name === "table:table-row") rows.push(c);
        else if (c.name === "table:table-header-rows" || c.name === "table:table-rows" || c.name === "table:table-row-group") collect(c);
      }
    };
    collect(node);
    rows.forEach((row, ri) => {
      const cells = childElements(row).filter((c) => c.name === "table:table-cell" || c.name === "table:covered-table-cell");
      const texts = cells.map((c) => textContent(c).replace(/\s+/g, " ").trim());
      // Pictures and formulas in cells follow the table (text boxes are already part of the cell text)
      for (const cell of cells) {
        this.frames.push(...findAll(cell, "draw:frame").filter((f) => firstChild(f, "draw:image") || firstChild(f, "draw:object")));
      }
      if (texts.every((t) => !t)) return;
      out.push({ runs: [{ text: texts.join("\t"), ...(ri === 0 ? { bold: true } : {}) }] });
    });
    return out;
  }
}

/** ODF draw:transform → affine matrix [a, b, c, d, e, f] (points: x' = a x + c y + e). */
function parseTransform(v: string | undefined): [number, number, number, number, number, number] {
  let m: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  if (!v) return m;
  const mul = (n: [number, number, number, number, number, number]) => {
    // Apply n after m (ODF transforms apply left to right)
    m = [
      n[0] * m[0] + n[2] * m[1],
      n[1] * m[0] + n[3] * m[1],
      n[0] * m[2] + n[2] * m[3],
      n[1] * m[2] + n[3] * m[3],
      n[0] * m[4] + n[2] * m[5] + n[4],
      n[1] * m[4] + n[3] * m[5] + n[5],
    ];
  };
  const re = /(translate|rotate|scale|skewX|skewY|matrix)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(v)) !== null) {
    const args = t[2].trim().split(/[\s,]+/).filter(Boolean);
    const L = (s: string | undefined) => (s === undefined ? 0 : Number.isFinite(odfLength(s)) ? odfLength(s) : 0);
    if (t[1] === "translate") mul([1, 0, 0, 1, L(args[0]), L(args[1])]);
    else if (t[1] === "rotate") {
      // LibreOffice writes mathematically positive angles: counter-clockwise on screen (y down).
      // Picture fills turn with their shape, as in PowerPoint (LibreOffice itself leaves them unrotated).
      const a = parseFloat(args[0]) || 0;
      mul([Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a), 0, 0]);
    } else if (t[1] === "scale") {
      const sx = parseFloat(args[0]) || 1;
      mul([sx, 0, 0, args[1] !== undefined ? parseFloat(args[1]) || 1 : sx, 0, 0]);
    } else if (t[1] === "skewX") mul([1, 0, Math.tan(parseFloat(args[0]) || 0), 1, 0, 0]);
    else if (t[1] === "skewY") mul([1, Math.tan(parseFloat(args[0]) || 0), 0, 1, 0, 0]);
    else if (t[1] === "matrix" && args.length === 6) mul([+args[0], +args[1], +args[2], +args[3], L(args[4]), L(args[5])]);
  }
  return m;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** Position, size and rotation of a drawing object. */
function boxOf(n: XmlNode): Box | null {
  const w = odfLength(n.attrs["svg:width"]);
  const h = odfLength(n.attrs["svg:height"]);
  if (!(w > 0 || h > 0)) return null;
  const width = Math.max(1, w || 1);
  const height = Math.max(1, h || 1);
  const x = odfLength(n.attrs["svg:x"]) || 0;
  const y = odfLength(n.attrs["svg:y"]) || 0;
  if (!n.attrs["draw:transform"]) return { x, y, width, height, rotation: 0 };
  const m = parseTransform(n.attrs["draw:transform"]);
  // The shape is drawn at (x, y) in its own space, then transformed
  const cx = m[0] * (x + width / 2) + m[2] * (y + height / 2) + m[4];
  const cy = m[1] * (x + width / 2) + m[3] * (y + height / 2) + m[5];
  return { x: cx - width / 2, y: cy - height / 2, width, height, rotation: Math.atan2(m[1], m[0]) };
}

function imageName(href: string): string {
  return href.replace(/^\.\//, "").split("/").pop() || "image.png";
}

class DrawingReader {
  elements: PageElement[] = [];
  strokes: Stroke[] = [];
  /** Objects with nothing that can be imported, and shapes that lose their outline or fill */
  skipped = 0;
  approximated = 0;
  images = 0;
  texts = 0;
  shapes = 0;
  private z = 0;
  constructor(
    private readonly styles: StyleSheet,
    private readonly files: Files,
    private readonly attach: AttachFn,
    private readonly defaultSize: number,
  ) {}

  private file(href: string | undefined): Uint8Array | undefined {
    if (!href || /^[a-z]+:/i.test(href)) return undefined;
    return this.files[href.replace(/^\.\//, "")];
  }

  private async image(data: Uint8Array, name: string, b: Box): Promise<void> {
    const src = await this.attach(data, name);
    if (src === null) return;
    const now = Date.now();
    const el: ImageElement = {
      id: generateId("img"),
      type: "image",
      src,
      alt: name,
      opacity: 1,
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      rotation: b.rotation,
      zIndex: this.z++,
      createdAt: now,
      updatedAt: now,
    };
    this.elements.push(el);
    this.images++;
  }

  private text(paras: RichTextParagraph[], reader: ParagraphReader, b: Box, align?: "center"): void {
    const visible = paras.filter((p, i) => p.runs.length > 0 || (i > 0 && i < paras.length - 1));
    if (!visible.some((p) => p.runs.length > 0)) return;
    if (align) for (const p of visible) p.align ??= align;
    const size = reader.dominant(reader.sizeVotes) ?? this.defaultSize;
    const family = reader.dominant(reader.familyVotes);
    const color = reader.dominant(reader.colorVotes) ?? "#111827";
    // Runs in the dominant colour need no colour of their own
    for (const p of visible) for (const r of p.runs) if (r.color === color) delete r.color;
    const now = Date.now();
    const el: TextElement = {
      id: generateId("txt"),
      type: "text",
      content: paragraphsToPlainText(visible),
      paragraphs: visible,
      fontFamily: family ? `"${family.replace(/"/g, "")}", sans-serif` : "sans-serif",
      fontSize: Math.max(4, Math.min(400, size)),
      color,
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: false,
      x: b.x,
      y: b.y,
      width: Math.max(20, b.width),
      height: Math.max(12, b.height),
      rotation: b.rotation,
      zIndex: this.z++,
      createdAt: now,
      updatedAt: now,
    };
    this.elements.push(el);
    this.texts++;
  }

  private shape(kind: ShapeElement["shapeKind"], g: Props, b: Box, vertices?: Point2D[]): void {
    const strokeNone = g["draw:stroke"] === "none";
    const fill = g["draw:fill"] === "solid" ? hex(g["draw:fill-color"]) ?? "#729fcf" : "transparent";
    if (strokeNone && fill === "transparent") return;
    const now = Date.now();
    const el: ShapeElement = {
      id: generateId("shp"),
      type: "shape",
      shapeKind: kind,
      strokeColor: strokeNone ? "transparent" : hex(g["svg:stroke-color"]) ?? "#3465a4",
      strokeWidth: strokeNone ? 0 : Math.max(0.75, odfLength(g["svg:stroke-width"]) || 0.75),
      fillColor: fill,
      opacity: g["draw:opacity"] ? Math.max(0.05, Math.min(1, parseFloat(g["draw:opacity"]) / 100)) : 1,
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      rotation: b.rotation,
      zIndex: this.z++,
      createdAt: now,
      updatedAt: now,
      ...(vertices ? { vertices } : {}),
    };
    this.elements.push(el);
    this.shapes++;
  }

  private reader(): ParagraphReader {
    return new ParagraphReader(this.styles, this.defaultSize);
  }

  async node(n: XmlNode): Promise<void> {
    if (n.attrs["presentation:placeholder"] === "true") return;
    const g = this.styles.resolve(n.attrs["draw:style-name"] ?? n.attrs["presentation:style-name"], n.attrs["presentation:style-name"] && !n.attrs["draw:style-name"] ? "presentation" : "graphic");
    switch (n.name) {
      case "draw:g":
      case "draw:a":
        for (const c of childElements(n)) await this.node(c);
        return;
      case "draw:frame": {
        const b = boxOf(n);
        if (!b) return;
        const tb = firstChild(n, "draw:text-box");
        // A frame may offer one picture in several formats: take one that can be shown
        const img = this.picture(n);
        const table = firstChild(n, "table:table");
        if (tb) {
          const r = this.reader();
          this.text(r.blocks(tb), r, b);
          for (const f of r.frames) await this.node(f);
        } else if (table) {
          const r = this.reader();
          this.text(r.table(table), r, b);
          this.skipped += r.frames.length;
        } else if (img) {
          const data = this.imageData(img);
          if (data) await this.image(data, imageName(img.attrs["xlink:href"] ?? "image.png"), b);
          else this.skipped++;
        } else this.skipped++;
        return;
      }
      case "draw:rect":
      case "draw:ellipse":
      case "draw:circle":
      case "draw:custom-shape":
      case "draw:polygon":
      case "draw:polyline":
      case "draw:path":
      case "draw:regular-polygon": {
        const b = boxOf(n);
        if (!b) return;
        const geom = firstChild(n, "draw:enhanced-geometry");
        const type = geom?.attrs["draw:type"] ?? "";
        // Picture fill: draw the picture in the shape's box
        if (n.name === "draw:path") this.path(n, g.graphic, b);
        else if (g.graphic["draw:fill"] === "bitmap") {
          const data = this.file(this.styles.fillImages.get(g.graphic["draw:fill-image-name"] ?? ""));
          if (data) await this.image(data, imageName(this.styles.fillImages.get(g.graphic["draw:fill-image-name"] ?? "") ?? "fill.png"), b);
        } else if (n.name === "draw:ellipse" || n.name === "draw:circle" || /ellipse|circle/.test(type)) this.shape("ellipse", g.graphic, b);
        else if (/round-rectangle|round-quadrat/.test(type)) this.shape("rounded-rect", g.graphic, b);
        else if (/triangle/.test(type)) this.shape("triangle", g.graphic, b);
        else if (n.name === "draw:polygon" || n.name === "draw:polyline") {
          const vb = (n.attrs["svg:viewBox"] ?? "").split(/\s+/).map(Number);
          const pts = (n.attrs["draw:points"] ?? "").trim().split(/\s+/).map((p) => p.split(",").map(Number));
          if (vb.length === 4 && vb[2] > 0 && vb[3] > 0 && pts.length > 1) {
            const verts = pts.map(([px, py]) => ({ x: ((px - vb[0]) / vb[2]) * b.width, y: ((py - vb[1]) / vb[3]) * b.height }));
            this.shape("polygon", n.name === "draw:polyline" ? { ...g.graphic, "draw:fill": "none" } : g.graphic, b, verts);
          }
        } else {
          const before = this.shapes;
          this.shape("rectangle", g.graphic, b);
          // Only a shape that shows loses anything by becoming a rectangle
          if (this.shapes > before && (n.name === "draw:regular-polygon" || (type && !/rect|quadrat|non-primitive|mso-spt202/.test(type)))) this.approximated++;
        }
        // Text inside the shape
        if (childElements(n).some((c) => c.name === "text:p" || c.name === "text:list")) {
          const r = this.reader();
          this.text(r.blocks(n), r, b, "center");
        }
        return;
      }
      case "draw:line": {
        const x1 = odfLength(n.attrs["svg:x1"]) || 0;
        const y1 = odfLength(n.attrs["svg:y1"]) || 0;
        const x2 = odfLength(n.attrs["svg:x2"]) || 0;
        const y2 = odfLength(n.attrs["svg:y2"]) || 0;
        const b = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.max(1, Math.abs(x2 - x1)), height: Math.max(1, Math.abs(y2 - y1)), rotation: 0 };
        const arrow = !!(g.graphic["draw:marker-end"] || g.graphic["draw:marker-start"]);
        this.shape(arrow ? "arrow" : "line", { ...g.graphic, "draw:fill": "none" }, b, [
          { x: x1 - b.x, y: y1 - b.y },
          { x: x2 - b.x, y: y2 - b.y },
        ]);
        return;
      }
      case "draw:connector": {
        const x1 = odfLength(n.attrs["svg:x1"]) || 0;
        const y1 = odfLength(n.attrs["svg:y1"]) || 0;
        const x2 = odfLength(n.attrs["svg:x2"]) || 0;
        const y2 = odfLength(n.attrs["svg:y2"]) || 0;
        const b = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.max(1, Math.abs(x2 - x1)), height: Math.max(1, Math.abs(y2 - y1)), rotation: 0 };
        this.shape("line", { ...g.graphic, "draw:fill": "none" }, b, [{ x: x1 - b.x, y: y1 - b.y }, { x: x2 - b.x, y: y2 - b.y }]);
        return;
      }
      case "draw:caption": {
        const b = boxOf(n);
        if (!b) return;
        this.shape("rectangle", g.graphic, b);
        const r = this.reader();
        this.text(r.blocks(n), r, b);
        return;
      }
      default:
        if (/^(draw|dr3d):/.test(n.name) && n.name !== "draw:page-thumbnail" && n.name !== "draw:layer-set") this.skipped++;
        return;
    }
  }

  private imageData(img: XmlNode): Uint8Array | undefined {
    const bin = firstChild(img, "office:binary-data");
    return this.file(img.attrs["xlink:href"]) ?? (bin ? base64Bytes(textContent(bin)) : undefined);
  }

  private picture(frame: XmlNode): XmlNode | undefined {
    return showable(childElements(frame, "draw:image"), (img) => this.imageData(img));
  }

  /** A free-form line or curve becomes editable ink that follows its path. */
  private path(n: XmlNode, g: Props, b: Box): void {
    const view = (n.attrs["svg:viewBox"] ?? "").trim().split(/\s+/).map(Number);
    const lines = flattenPath(n.attrs["svg:d"] ?? "");
    if (view.length !== 4 || !(view[2] > 0) || !(view[3] > 0) || !lines) {
      this.skipped++;
      return;
    }
    const filled = g["draw:fill"] !== undefined && g["draw:fill"] !== "none";
    if (g["draw:stroke"] === "none" && !filled) return; // invisible in the original too
    const color = g["draw:stroke"] === "none" ? hex(g["draw:fill-color"]) ?? "#3465a4" : hex(g["svg:stroke-color"]) ?? "#3465a4";
    const width = Math.max(0.75, odfLength(g["svg:stroke-width"]) || 0.75);
    if (filled) this.approximated++;
    const cos = Math.cos(b.rotation);
    const sin = Math.sin(b.rotation);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const now = Date.now();
    for (const line of lines) {
      const points: StrokePoint[] = line.map((p, i) => {
        const dx = ((p.x - view[0]) / view[2]) * b.width - b.width / 2;
        const dy = ((p.y - view[1]) / view[3]) * b.height - b.height / 2;
        return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: now + i };
      });
      if (points.length < 2) continue;
      this.strokes.push({
        id: generateId("str"),
        points,
        style: { brush: "ballpoint", width, color, opacity: 1, smoothing: 0, pressureSensitivity: 0, tiltSensitivity: 0 },
        bbox: computeBBox(points, width * 1.5),
        createdAt: now,
        layer: "ink",
      });
    }
  }
}

/** The shapes and frames of a drawing group, through nested groups. */
function groupMembers(group: XmlNode): XmlNode[] {
  return childElements(group).flatMap((c) => (c.name === "draw:g" || c.name === "draw:a" ? groupMembers(c) : [c]));
}

/** The first of several renditions whose bytes a browser can draw, else the first one. */
function showable(images: XmlNode[], data: (img: XmlNode) => Uint8Array | undefined): XmlNode | undefined {
  return (
    images.find((img) => {
      const bytes = data(img);
      return bytes !== undefined && pictureFile(bytes, img.attrs["xlink:href"] ?? "").drawable;
    }) ?? images[0]
  );
}

/** SVG path data (the commands LibreOffice writes) → polylines; null when it cannot be read. */
function flattenPath(d: string): Point2D[][] | null {
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const sizes: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const lines: Point2D[][] = [];
  let line: Point2D[] = [];
  let at: Point2D = { x: 0, y: 0 };
  let start = at;
  let control: Point2D | null = null;
  let command = "";
  let i = 0;
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
    const upper = command.toUpperCase();
    const size = sizes[upper];
    if (size === undefined) return null;
    if (upper === "Z") {
      if (line.length) line.push(start);
      at = start;
      command = "";
      continue;
    }
    const v = tokens.slice(i, i + size).map(Number);
    if (v.length < size || v.some((x) => !Number.isFinite(x))) return null;
    i += size;
    const rel = command !== upper;
    const point = (k: number): Point2D => ({ x: v[k] + (rel ? at.x : 0), y: v[k + 1] + (rel ? at.y : 0) });
    if (upper === "M") {
      if (line.length > 1) lines.push(line);
      at = start = point(0);
      line = [at];
      command = rel ? "l" : "L"; // further pairs are lines
      control = null;
      continue;
    }
    if (line.length === 0) line = [at];
    const mirrored: Point2D = control ? { x: 2 * at.x - control.x, y: 2 * at.y - control.y } : at;
    let to: Point2D;
    if (upper === "C" || upper === "S" || upper === "Q" || upper === "T") {
      const quadratic = upper === "Q" || upper === "T";
      const c1 = upper === "C" || upper === "Q" ? point(0) : mirrored;
      const c2 = upper === "C" ? point(2) : upper === "S" ? point(0) : c1;
      to = point(size - 2);
      for (let step = 1; step <= 16; step++) {
        const t = step / 16;
        const u = 1 - t;
        line.push(
          quadratic
            ? { x: u * u * at.x + 2 * u * t * c1.x + t * t * to.x, y: u * u * at.y + 2 * u * t * c1.y + t * t * to.y }
            : {
                x: u * u * u * at.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
                y: u * u * u * at.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
              },
        );
      }
      control = quadratic ? c1 : c2;
    } else {
      if (upper === "A") return null;
      to = upper === "H" ? { x: v[0] + (rel ? at.x : 0), y: at.y } : upper === "V" ? { x: at.x, y: v[0] + (rel ? at.y : 0) } : point(0);
      line.push(to);
      control = null;
    }
    at = to;
  }
  if (line.length > 1) lines.push(line);
  return lines;
}

function base64Bytes(b64: string): Uint8Array | undefined {
  try {
    const bin = atob(b64.replace(/\s+/g, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return undefined;
  }
}

function readXml(files: Files, name: string): XmlNode | null {
  const data = files[name];
  if (!data) return null;
  return parseXml(decoder.decode(data));
}

export interface OdfResult {
  kind: "slides" | "text" | "sheet";
  title: string | null;
  /** Positioned pages (slides/drawings) */
  pages?: (attach: AttachFn) => Promise<PageSpec[]>;
  /** Flowing document (text/sheets) */
  blocks?: (attach: AttachFn) => Promise<FlowBlock[]>;
  notes: string[];
}

export function isOpenDocument(files: Files): boolean {
  const mt = files["mimetype"];
  return !!mt && decoder.decode(mt.subarray(0, 120)).startsWith("application/vnd.oasis.opendocument.");
}

/** Reads an OpenDocument package. */
export function readOpenDocument(files: Files): OdfResult {
  const content = readXml(files, "content.xml");
  if (!content) throw new Error("This OpenDocument file has no content.xml.");
  const styles = new StyleSheet();
  styles.add(readXml(files, "styles.xml"));
  styles.add(content);
  const meta = readXml(files, "meta.xml");
  const titleNode = meta ? findFirst(meta, "dc:title") : undefined;
  const title = titleNode ? textContent(titleNode).trim() || null : null;
  const body = firstChild(content, "office:body");
  const doc = body ? childElements(body)[0] : undefined;
  if (!doc) throw new Error("This OpenDocument file is empty.");

  const notes: string[] = [];
  if (doc.name === "office:presentation" || doc.name === "office:drawing") {
    return {
      kind: "slides",
      title,
      notes,
      pages: async (attach) => {
        const specs: PageSpec[] = [];
        let skipped = 0;
        let approximated = 0;
        let spoken = 0;
        for (const page of childElements(doc, "draw:page")) {
          const master = page.attrs["draw:master-page-name"] ?? "";
          const layout = styles.pageLayouts.get(styles.masterLayout.get(master) ?? "") ?? [...styles.pageLayouts.values()][0] ?? {};
          const width = odfLength(layout["fo:page-width"]) || 792;
          const height = odfLength(layout["fo:page-height"]) || 612;
          const pageStyle = styles.resolve(page.attrs["draw:style-name"] ?? styles.masterPageStyle.get(master), "drawing-page");
          const paper = pageStyle.page["draw:fill"] === "solid" ? hex(pageStyle.page["draw:fill-color"]) : undefined;
          const r = new DrawingReader(styles, files, attach, doc.name === "office:presentation" ? 18 : 12);
          // Master-page artwork (logos, backgrounds) first, without layout placeholders
          const masterNode = styles.masterNodes.get(master);
          if (masterNode) {
            for (const c of childElements(masterNode)) {
              if (c.attrs["presentation:class"]) continue;
              await r.node(c);
            }
          }
          for (const c of childElements(page)) if (c.name !== "presentation:notes") await r.node(c);
          if (findAll(page, "presentation:notes").some((n) => findAll(n, "draw:text-box").some((t) => textContent(t).trim()))) spoken++;
          skipped += r.skipped;
          approximated += r.approximated;
          specs.push({
            width: Math.min(30000, width),
            height: Math.min(30000, height),
            elements: r.elements,
            strokes: r.strokes,
            paperColor: paper && paper !== "#ffffff" ? paper : undefined,
            bookmark: page.attrs["draw:name"] && !/^(page|slide)\s*\d+$/i.test(page.attrs["draw:name"])
              ? { id: generateId("bm"), title: page.attrs["draw:name"].slice(0, 80), color: "#7c3aed", createdAt: Date.now() }
              : undefined,
          });
        }
        if (skipped > 0) notes.push(`${skipped} object(s) (such as embedded media, 3D scenes or unreadable drawings) could not be imported.`);
        if (approximated > 0) notes.push(`${approximated} shape(s) were simplified: special outlines are rectangles, and free-form shapes keep only their line.`);
        if (spoken > 0) notes.push(`Speaker notes on ${spoken} slide(s) were not imported.`);
        return specs;
      },
    };
  }

  if (doc.name === "office:spreadsheet") {
    return {
      kind: "sheet",
      title,
      notes,
      blocks: async () => {
        const blocks: FlowBlock[] = [];
        let cutRows = 0;
        let cutCells = 0;
        for (const table of childElements(doc, "table:table")) {
          const paras: RichTextParagraph[] = [{ style: "h2", runs: [{ text: table.attrs["table:name"] ?? "Sheet" }] }];
          let emptyRun = 0;
          const rows: XmlNode[] = [];
          const collect = (n: XmlNode) => {
            for (const c of childElements(n)) {
              if (c.name === "table:table-row") {
                const repeated = parseInt(c.attrs["table:number-rows-repeated"] ?? "1", 10) || 1;
                // Rows past the limits are only counted when they hold something
                const rep = Math.max(0, Math.min(500, repeated, 5000 - rows.length));
                for (let k = 0; k < rep; k++) rows.push(c);
                if (repeated > rep && textContent(c).trim()) cutRows += repeated - rep;
              } else if (/table:table-(header-)?rows|table:table-row-group/.test(c.name)) collect(c);
            }
          };
          collect(table);
          for (const row of rows) {
            const cells: string[] = [];
            for (const cell of childElements(row)) {
              if (cell.name !== "table:table-cell" && cell.name !== "table:covered-table-cell") continue;
              const repeated = parseInt(cell.attrs["table:number-columns-repeated"] ?? "1", 10) || 1;
              const rep = Math.min(64, repeated);
              const t = textContent(cell).replace(/\s+/g, " ").trim();
              if (repeated > rep && t) cutCells += repeated - rep;
              for (let k = 0; k < rep; k++) cells.push(t);
            }
            while (cells.length && !cells[cells.length - 1]) cells.pop();
            if (cells.length === 0) {
              emptyRun++;
              continue;
            }
            for (; emptyRun > 0; emptyRun--) paras.push({ style: "code", runs: [] });
            paras.push({ style: "code", runs: [{ text: cells.join("\t") }] });
          }
          blocks.push({ kind: "text", paras, fontSize: 10 }, { kind: "pagebreak" });
        }
        if (cutRows > 0) notes.push(`${cutRows} row(s) past the limit of 5000 per sheet (500 for one repeated row) were not imported.`);
        if (cutCells > 0) notes.push(`${cutCells} repeated cell(s) past the limit of 64 in a row were not imported.`);
        const drawings = findAll(doc, "draw:frame").length;
        if (drawings > 0) notes.push(`${drawings} chart(s) or picture(s) on the sheets were not imported.`);
        return blocks;
      },
    };
  }

  // Text document
  return {
    kind: "text",
    title,
    notes,
    blocks: async () => {
      const blocks: FlowBlock[] = [];
      const reader = new ParagraphReader(styles, 12);
      let paras: RichTextParagraph[] = [];
      const flush = () => {
        if (paras.length) blocks.push({ kind: "text", paras });
        paras = [];
      };
      let sourceFormulas = 0;
      let objects = 0;
      const data = (img: XmlNode): Uint8Array | undefined => {
        const href = img.attrs["xlink:href"];
        const bin = firstChild(img, "office:binary-data");
        const file = href && !/^[a-z]+:/i.test(href) ? files[href.replace(/^\.\//, "")] : undefined;
        return file ?? (bin ? base64Bytes(textContent(bin)) : undefined);
      };
      /** A formula object as a math block or, when it cannot be converted, as its source text. */
      const formula = (object: XmlNode): boolean => {
        const href = (object.attrs["xlink:href"] ?? "").replace(/^\.\//, "");
        let root: XmlNode | null;
        try {
          root = readXml(files, `${href}/content.xml`);
        } catch {
          return false;
        }
        if (!root || !/(^|:)math$/.test(root.name)) return false; // a chart or another embedded document
        const annotation = findFirst(root, "annotation") ?? findFirst(root, "math:annotation");
        const source = textContent(annotation ?? root).trim();
        if (!source) return false;
        const encoding = annotation?.attrs.encoding ?? annotation?.attrs["math:encoding"] ?? "";
        const latex = !annotation ? null : /tex/i.test(encoding) ? source : starMathToLatex(source);
        if (latex !== null) {
          flush();
          blocks.push({ kind: "math", latex });
        } else {
          sourceFormulas++;
          paras.push({ style: "code", runs: [{ text: source.replace(/\s+/g, " ") }] });
        }
        return true;
      };
      const emitFrames = () => {
        // A queue: a text box can hold further frames, which join the end
        for (let i = 0; i < reader.frames.length; i++) {
          const f = reader.frames[i];
          const grouped = f.name !== "draw:frame";
          if (grouped) paras.push(...reader.blocks(f)); // text written directly in a shape
          const inside = grouped ? groupMembers(f) : [];
          for (const shape of inside.filter((n) => n.name === "draw:custom-shape")) paras.push(...reader.blocks(shape));
          for (const frame of grouped ? inside.filter((n) => n.name === "draw:frame") : [f]) {
            const object = firstChild(frame, "draw:object");
            if (object && formula(object)) continue;
            const img = showable(childElements(frame, "draw:image"), data);
            const bytes = img ? data(img) : undefined;
            if (bytes) {
              flush();
              const w = odfLength(frame.attrs["svg:width"]);
              const h = odfLength(frame.attrs["svg:height"]);
              blocks.push({ kind: "image", data: bytes, name: imageName(img!.attrs["xlink:href"] ?? "image.png"), width: w > 0 ? w : undefined, height: h > 0 ? h : undefined });
            }
            const tb = firstChild(frame, "draw:text-box");
            if (tb) paras.push(...reader.blocks(tb));
            else if (!bytes) objects++;
          }
        }
        reader.frames.length = 0;
      };
      const walk = (container: XmlNode) => {
        for (const c of childElements(container)) {
          if (c.name === "text:p" || c.name === "text:h") {
            const ps = styles.resolve(c.attrs["text:style-name"], "paragraph");
            if (ps.para["fo:break-before"] === "page") {
              flush();
              blocks.push({ kind: "pagebreak" });
            }
            paras.push(...reader.paragraph(c, {}));
            emitFrames();
            if (ps.para["fo:break-after"] === "page") {
              flush();
              blocks.push({ kind: "pagebreak" });
            }
          } else if (c.name === "text:list") {
            paras.push(...reader.list(c, 1, c.attrs["text:style-name"]));
            emitFrames();
          } else if (c.name === "table:table") {
            paras.push(...reader.table(c));
            emitFrames();
          } else if (c.name === "text:section" || c.name === "text:table-of-content" || c.name === "text:index-body" || c.name === "text:illustration-index" || c.name === "text:alphabetical-index" || c.name === "text:bibliography") {
            walk(c);
          } else if (c.name === "draw:frame" || c.name === "draw:custom-shape" || c.name === "draw:g") {
            reader.frames.push(c);
            emitFrames();
          }
        }
      };
      walk(doc);
      flush();
      if (sourceFormulas > 0) notes.push(`${sourceFormulas} formula(s) use features that can't be converted; their source text was kept.`);
      if (objects > 0) notes.push(`${objects} embedded object(s) (such as charts or spreadsheets) could not be imported.`);
      const body = reader.dominant(reader.sizeVotes);
      const fontSize = body ? Math.max(9, Math.min(16, body)) : 12;
      for (const b of blocks) if (b.kind === "text") b.fontSize = fontSize;
      return blocks;
    },
  };
}
