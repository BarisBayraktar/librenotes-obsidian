/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Word (.docx, Office Open XML) → document flow blocks: headings, paragraphs with bold/italic/
 * underline/colour, numbered and bulleted lists, tables, pictures, equations and page breaks.
 */

import type { RichParagraphStyle, RichTextParagraph, RichTextRun } from "../types/elements";
import { childElements, findAll, findFirst, firstChild, parseXml, textContent, type XmlNode } from "./XmlLite";
import type { FlowBlock } from "./DocumentFlow";
import { ommlToLatex } from "./OmmlMath";
import { formatLatexForCanvas } from "../tools/ScientificCalculator";

type Files = Record<string, Uint8Array>;
type RunStyle = Omit<RichTextRun, "text">;

const decoder = new TextDecoder("utf-8");
const HIGHLIGHT: Record<string, string> = {
  yellow: "#fef08a", green: "#bbf7d0", cyan: "#a5f3fc", magenta: "#f5d0fe", blue: "#bfdbfe", red: "#fecaca",
  darkYellow: "#fde68a", lightGray: "#e5e7eb", darkGray: "#9ca3af",
};

export function isDocx(files: Files): boolean {
  return !!files["word/document.xml"];
}

function read(files: Files, name: string): XmlNode | null {
  const d = files[name];
  return d ? parseXml(decoder.decode(d)) : null;
}

function val(n: XmlNode | undefined): string | undefined {
  return n?.attrs["w:val"];
}

function on(n: XmlNode | undefined): boolean {
  if (!n) return false;
  const v = val(n);
  return v === undefined || (v !== "0" && v !== "false" && v !== "none");
}

interface StyleInfo {
  heading?: RichParagraphStyle;
  run: RunStyle;
  size?: number;
  basedOn?: string;
  align?: RichTextParagraph["align"];
}

function runProps(rPr: XmlNode | undefined): { run: RunStyle; size?: number } {
  const run: RunStyle = {};
  if (!rPr) return { run };
  if (firstChild(rPr, "w:b")) run.bold = on(firstChild(rPr, "w:b"));
  if (firstChild(rPr, "w:i")) run.italic = on(firstChild(rPr, "w:i"));
  const u = firstChild(rPr, "w:u");
  if (u) run.underline = val(u) !== "none";
  if (firstChild(rPr, "w:strike") || firstChild(rPr, "w:dstrike")) run.strike = on(firstChild(rPr, "w:strike") ?? firstChild(rPr, "w:dstrike"));
  const color = val(firstChild(rPr, "w:color"));
  if (color && /^[0-9a-f]{6}$/i.test(color) && color !== "000000") run.color = `#${color.toLowerCase()}`;
  const hl = val(firstChild(rPr, "w:highlight"));
  if (hl && HIGHLIGHT[hl]) run.highlight = HIGHLIGHT[hl];
  const shd = firstChild(rPr, "w:shd")?.attrs["w:fill"];
  if (!run.highlight && shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toLowerCase() !== "ffffff") run.highlight = `#${shd.toLowerCase()}`;
  const sz = parseInt(val(firstChild(rPr, "w:sz")) ?? "", 10);
  for (const k of Object.keys(run) as (keyof RunStyle)[]) if (run[k] === false) delete run[k];
  return { run, size: Number.isFinite(sz) ? sz / 2 : undefined };
}

function jc(pPr: XmlNode | undefined): RichTextParagraph["align"] | undefined {
  const v = val(firstChild(pPr ?? { name: "", attrs: {}, children: [] }, "w:jc"));
  return v === "center" ? "center" : v === "right" || v === "end" ? "right" : undefined;
}

/** Reads a Word document. */
export function readDocx(files: Files): { title: string | null; blocks: FlowBlock[]; notes: string[] } {
  const doc = read(files, "word/document.xml");
  if (!doc) throw new Error("This Word file has no document body.");
  const body = findFirst(doc, "w:body");
  if (!body) throw new Error("This Word file has no document body.");

  // Styles: headings and their run formatting
  const styles = new Map<string, StyleInfo>();
  const stylesXml = read(files, "word/styles.xml");
  let defaultSize = 11;
  if (stylesXml) {
    const docDefault = findFirst(stylesXml, "w:rPrDefault");
    const ds = runProps(docDefault ? findFirst(docDefault, "w:rPr") : undefined).size;
    if (ds) defaultSize = ds;
    for (const s of findAll(stylesXml, "w:style")) {
      const id = s.attrs["w:styleId"];
      if (!id) continue;
      const name = (val(firstChild(s, "w:name")) ?? id).toLowerCase();
      const m = /^heading\s*(\d)/.exec(name);
      const outline = parseInt(val(findFirst(s, "w:outlineLvl")) ?? "", 10);
      const heading: RichParagraphStyle | undefined =
        name === "title" ? "title" : m ? (m[1] === "1" ? "h1" : m[1] === "2" ? "h2" : "h3") : Number.isFinite(outline) ? (outline === 0 ? "h1" : outline === 1 ? "h2" : "h3") : name === "subtitle" ? "h2" : /quote/.test(name) ? "quote" : undefined;
      const rp = runProps(firstChild(s, "w:rPr"));
      styles.set(id, { heading, run: heading ? {} : rp.run, size: rp.size, basedOn: val(firstChild(s, "w:basedOn")), align: jc(firstChild(s, "w:pPr")) });
    }
  }
  const styleOf = (id: string | undefined): StyleInfo => {
    const out: StyleInfo = { run: {} };
    const chain: StyleInfo[] = [];
    for (let cur = id, n = 0; cur && n < 15; n++) {
      const s = styles.get(cur);
      if (!s) break;
      chain.push(s);
      cur = s.basedOn;
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      Object.assign(out.run, chain[i].run);
      out.heading = chain[i].heading ?? out.heading;
      out.size = chain[i].size ?? out.size;
      out.align = chain[i].align ?? out.align;
    }
    return out;
  };

  // Numbering: numId → level → bullet/number
  const numbering = new Map<string, Map<number, "bullet" | "number">>();
  const numXml = read(files, "word/numbering.xml");
  if (numXml) {
    const abstract = new Map<string, Map<number, "bullet" | "number">>();
    for (const a of findAll(numXml, "w:abstractNum")) {
      const levels = new Map<number, "bullet" | "number">();
      for (const lvl of childElements(a, "w:lvl")) {
        levels.set(parseInt(lvl.attrs["w:ilvl"] ?? "0", 10), val(firstChild(lvl, "w:numFmt")) === "bullet" ? "bullet" : "number");
      }
      if (a.attrs["w:abstractNumId"]) abstract.set(a.attrs["w:abstractNumId"], levels);
    }
    for (const n of findAll(numXml, "w:num")) {
      const lv = abstract.get(val(firstChild(n, "w:abstractNumId")) ?? "");
      if (n.attrs["w:numId"] && lv) numbering.set(n.attrs["w:numId"], lv);
    }
  }

  // Relationships (pictures, hyperlinks); footnotes and endnotes have their own
  const relationships = (part: string): Map<string, string> => {
    const out = new Map<string, string>();
    const xml = read(files, `word/_rels/${part}.xml.rels`);
    if (xml) for (const r of findAll(xml, "Relationship")) if (r.attrs.Id && r.attrs.Target) out.set(r.attrs.Id, r.attrs.Target);
    return out;
  };
  let rels = relationships("document");

  // Footnotes and endnotes, listed after the body in the order they are referred to
  type NoteKind = "footnote" | "endnote";
  const noteNodes = (kind: NoteKind): Map<string, XmlNode> => {
    const xml = read(files, `word/${kind}s.xml`);
    const nodes = xml ? findAll(xml, `w:${kind}`).filter((n) => !n.attrs["w:type"] || n.attrs["w:type"] === "normal") : [];
    return new Map(nodes.map((n) => [n.attrs["w:id"], n]));
  };
  const noteParts = { footnote: noteNodes("footnote"), endnote: noteNodes("endnote") };
  const referred: Record<NoteKind, XmlNode[]> = { footnote: [], endnote: [] };
  /** The mark shown where the note is referred to: [1] for footnotes, [e1] for endnotes */
  const noteMark = (ref: XmlNode): string => {
    const kind: NoteKind = ref.name === "w:endnoteReference" ? "endnote" : "footnote";
    const node = noteParts[kind].get(ref.attrs["w:id"]);
    if (!node) return "";
    let at = referred[kind].indexOf(node);
    if (at < 0) at = referred[kind].push(node) - 1;
    return `[${kind === "endnote" ? "e" : ""}${at + 1}]`;
  };
  /** Mark still to be written in front of the note being read */
  let pendingMark = "";
  let drawings = 0;

  const blocks: FlowBlock[] = [];
  let paras: RichTextParagraph[] = [];
  const sizeVotes = new Map<number, number>();
  const flush = () => {
    if (paras.length) blocks.push({ kind: "text", paras });
    paras = [];
  };
  const pageBreak = () => {
    flush();
    blocks.push({ kind: "pagebreak" });
  };

  let flattenedMath = 0;
  const latexOf = (m: XmlNode): string => {
    const r = ommlToLatex(m);
    if (r.flattened) flattenedMath++;
    return r.latex;
  };
  const picture = (blip: XmlNode, extent: XmlNode | undefined): FlowBlock | null => {
    const id = blip.attrs["r:embed"] ?? blip.attrs["r:id"];
    const target = id ? rels.get(id) : undefined;
    const data = target ? files[target.startsWith("/") ? target.slice(1) : `word/${target}`] : undefined;
    if (!data) return null;
    const cx = parseInt(extent?.attrs.cx ?? "", 10);
    const cy = parseInt(extent?.attrs.cy ?? "", 10);
    return { kind: "image", data, name: target!.split("/").pop() ?? "image", ...(cx > 0 && cy > 0 ? { width: cx / 12700, height: cy / 12700 } : {}) };
  };

  /** The pictures and text boxes of a drawing; of alternative renditions only one is read. */
  const drawing = (k: XmlNode): { images: FlowBlock[]; boxes: XmlNode[] } => {
    const blips: XmlNode[] = [];
    const boxes: XmlNode[] = [];
    let missing = 0;
    let other = 0;
    const visit = (n: XmlNode) => {
      if (n.name === "w:txbxContent") boxes.push(n);
      else if (n.name === "a:blip" || n.name === "v:imagedata") blips.push(n);
      else if (n.name === "c:chart" || n.name === "dgm:relIds") other++;
      else if (n.name === "mc:AlternateContent") {
        // The fallback is read only when the preferred rendition holds nothing that can be taken
        const taken = blips.length + boxes.length;
        const before = other;
        const choice = firstChild(n, "mc:Choice");
        if (choice) visit(choice);
        const fallback = firstChild(n, "mc:Fallback");
        if (fallback && blips.length + boxes.length === taken) {
          const counted = other;
          other = before;
          visit(fallback);
          if (blips.length + boxes.length === taken) other = counted;
        }
      } else for (const c of childElements(n)) visit(c);
    };
    visit(k);
    // The frame's size belongs to a single picture; a group's pictures keep their own
    const extent = blips.length === 1 ? findFirst(k, "wp:extent") : undefined;
    const images: FlowBlock[] = [];
    for (const blip of blips) {
      const image = picture(blip, extent);
      if (image) images.push(image);
      else missing++;
    }
    drawings += missing + other;
    return { images, boxes };
  };

  const paragraph = (p: XmlNode) => {
    const pPr = firstChild(p, "w:pPr");
    const st = styleOf(val(firstChild(pPr ?? p, "w:pStyle")));
    if (pPr && on(firstChild(pPr, "w:pageBreakBefore"))) pageBreak();
    const para: RichTextParagraph = { runs: [] };
    if (st.heading) para.style = st.heading;
    const a = jc(pPr) ?? st.align;
    if (a) para.align = a;
    const numPr = pPr ? firstChild(pPr, "w:numPr") : undefined;
    if (numPr) {
      const lvl = parseInt(val(firstChild(numPr, "w:ilvl")) ?? "0", 10) || 0;
      const kind = numbering.get(val(firstChild(numPr, "w:numId")) ?? "")?.get(lvl);
      if (kind && val(firstChild(numPr, "w:numId")) !== "0") {
        para.list = kind;
        if (lvl > 0) para.indent = Math.min(6, lvl);
      }
    }
    const out: RichTextParagraph[] = [para];
    let cur = para;
    const after: FlowBlock[] = [];
    const boxes: XmlNode[] = [];
    const push = (text: string, style: RunStyle, size?: number) => {
      if (!text) return;
      if (pendingMark) {
        cur.runs.push({ text: `${pendingMark} ` });
        pendingMark = "";
        text = text.trimStart();
        if (!text) return;
      }
      const sz = size ?? st.size ?? defaultSize;
      sizeVotes.set(sz, (sizeVotes.get(sz) ?? 0) + text.length);
      const last = cur.runs[cur.runs.length - 1];
      if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...style, text: "" })) last.text += text;
      else cur.runs.push({ text, ...style });
    };
    const runs = (n: XmlNode, extra: RunStyle) => {
      for (const c of childElements(n)) {
        if (c.name === "w:r") {
          const rp = runProps(firstChild(c, "w:rPr"));
          const style: RunStyle = { ...st.run, ...extra, ...rp.run };
          for (const k of childElements(c)) {
            if (k.name === "w:t" || k.name === "w:delText") {
              if (k.name === "w:t") push(textContent(k), style, rp.size);
            } else if (k.name === "w:tab") push("\t", style, rp.size);
            else if (k.name === "w:noBreakHyphen") push("-", style, rp.size);
            else if (k.name === "w:footnoteReference" || k.name === "w:endnoteReference") push(noteMark(k), style, rp.size);
            else if (k.name === "w:br" || k.name === "w:cr") {
              if (k.attrs["w:type"] === "page") {
                after.push({ kind: "pagebreak" });
              } else {
                cur = { runs: [], style: para.style, align: para.align };
                out.push(cur);
              }
            } else if (k.name === "w:drawing" || k.name === "w:pict" || k.name === "w:object" || k.name === "mc:AlternateContent") {
              const found = drawing(k);
              after.push(...found.images);
              boxes.push(...found.boxes);
              // Also how newer emoji are written: the plain character is in the fallback
              if (k.name === "mc:AlternateContent" && found.images.length + found.boxes.length === 0) {
                const fallback = firstChild(k, "mc:Fallback");
                if (fallback) for (const t of childElements(fallback, "w:t")) push(textContent(t), style, rp.size);
              }
            } else if (k.name === "w:sym") push(String.fromCharCode(parseInt(k.attrs["w:char"] ?? "20", 16)), style, rp.size);
          }
        } else if (c.name === "w:hyperlink") runs(c, { ...extra, underline: true, color: "#2563eb" });
        else if (c.name === "w:ins" || c.name === "w:moveTo" || c.name === "w:smartTag" || c.name === "w:customXml" || c.name === "w:fldSimple" || c.name === "w:sdt" || c.name === "w:sdtContent") runs(c, extra);
        else if (c.name === "m:oMath") push(formatLatexForCanvas(latexOf(c)), { ...st.run, ...extra, italic: true });
        else if (c.name === "m:oMathPara") {
          for (const m of findAll(c, "m:oMath")) after.push({ kind: "math", latex: latexOf(m) });
        }
      }
    };
    runs(p, {});
    for (const q of out) {
      if (q.runs.length) {
        q.runs[0].text = q.runs[0].text.replace(/^ +/, "");
        q.runs = q.runs.filter((r) => r.text);
      }
    }
    paras.push(...out);
    if (after.length) {
      flush();
      blocks.push(...after);
    }
    // Text boxes follow the paragraph they are anchored to
    for (const box of boxes) walk(box);
  };

  /** Visible text of a table cell: no deleted text, field codes or fallback copies. */
  const cellText = (n: XmlNode, images: FlowBlock[]): string => {
    let s = "";
    for (const c of childElements(n)) {
      if (c.name === "w:t") s += textContent(c);
      else if (c.name === "w:tab" || c.name === "w:br" || c.name === "w:cr") s += " ";
      else if (c.name === "w:noBreakHyphen") s += "-";
      else if (c.name === "w:footnoteReference" || c.name === "w:endnoteReference") s += noteMark(c);
      else if (c.name === "w:sym") s += String.fromCharCode(parseInt(c.attrs["w:char"] ?? "20", 16));
      else if (c.name === "m:oMath") s += formatLatexForCanvas(latexOf(c));
      else if (c.name === "w:drawing" || c.name === "w:pict" || c.name === "w:object" || c.name === "mc:AlternateContent") {
        const branch = firstChild(c, "mc:Choice") ?? c;
        images.push(...drawing(c).images);
        s += cellText(branch, []);
      } else if (c.name === "w:p") {
        const text = cellText(c, images).replace(/\s+/g, " ").trim();
        if (text) s += `${s.trim() ? " / " : ""}${text}`;
      } else if (c.name === "w:tc") s += ` ${cellText(c, images)}`;
      else if (!/Pr$/.test(c.name) && c.name !== "w:del" && c.name !== "w:moveFrom") s += cellText(c, images);
    }
    return s;
  };

  const table = (t: XmlNode) => {
    const images: FlowBlock[] = [];
    // Rows and cells can be wrapped in content controls (repeating sections)
    const members = (n: XmlNode, name: string): XmlNode[] =>
      childElements(n).flatMap((c) => (c.name === name ? [c] : c.name === "w:sdt" || c.name === "w:sdtContent" || c.name === "w:customXml" ? members(c, name) : []));
    members(t, "w:tr").forEach((tr, ri) => {
      const cells = members(tr, "w:tc").map((tc) => cellText(tc, images).replace(/\s+/g, " ").trim());
      if (cells.some(Boolean)) paras.push({ runs: [{ text: cells.join("\t"), ...(ri === 0 ? { bold: true } : {}) }] });
    });
    if (images.length) {
      flush();
      blocks.push(...images);
    }
  };

  const walk = (n: XmlNode) => {
    for (const c of childElements(n)) {
      if (c.name === "w:p") paragraph(c);
      else if (c.name === "w:tbl") table(c);
      else if (c.name === "w:sdt") {
        const content = firstChild(c, "w:sdtContent");
        if (content) walk(content);
      } else if (c.name === "w:customXml") walk(c);
    }
  };
  walk(body);
  for (const kind of ["footnote", "endnote"] as const) {
    if (referred[kind].length === 0) continue;
    paras.push({ runs: [{ text: kind === "footnote" ? "Footnotes" : "Endnotes", bold: true }] });
    rels = relationships(`${kind}s`);
    // A note can refer to another, which then joins the end of the list
    for (let i = 0; i < referred[kind].length; i++) {
      pendingMark = `[${kind === "endnote" ? "e" : ""}${i + 1}]`;
      walk(referred[kind][i]);
      pendingMark = "";
    }
  }
  flush();
  let bodySize = defaultSize;
  let best = -1;
  for (const [s, v] of sizeVotes) if (v > best) [bodySize, best] = [s, v];
  for (const b of blocks) if (b.kind === "text") b.fontSize = Math.max(9, Math.min(16, bodySize));

  const core = read(files, "docProps/core.xml");
  const titleNode = core ? findFirst(core, "dc:title") : undefined;
  const notes = flattenedMath > 0 ? [`${flattenedMath} equation(s) used layouts LibreNotes can't convert; check them against the original.`] : [];
  if (drawings > 0) notes.push(`${drawings} chart(s), diagram(s) or linked picture(s) were not imported.`);
  const comments = read(files, "word/comments.xml");
  const commentCount = comments ? findAll(comments, "w:comment").length : 0;
  if (commentCount > 0) notes.push(`${commentCount} comment(s) were not imported.`);
  const hasHeaderText = Object.keys(files).some((name) => /^word\/(header|footer)\d*\.xml$/.test(name) && findAll(read(files, name)!, "w:t").some((t) => textContent(t).trim()));
  if (hasHeaderText) notes.push("Page headers and footers were not imported.");
  return { title: titleNode ? textContent(titleNode).trim() || null : null, blocks, notes };
}
