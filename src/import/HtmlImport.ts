/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** (X)HTML → document flow blocks, and EPUB books (their chapters in reading order). */

import type { RichParagraphStyle, RichTextParagraph, RichTextRun } from "../types/elements";
import { childElements, findFirst, parseXml, textContent, type XmlNode } from "./XmlLite";
import type { FlowBlock } from "./DocumentFlow";

type RunStyle = Omit<RichTextRun, "text">;
type Files = Record<string, Uint8Array>;

const decoder = new TextDecoder("utf-8");
const SKIP = new Set(["head", "script", "style", "nav", "noscript", "template", "svg:title", "title", "meta", "link"]);
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "aside", "figure", "figcaption", "center", "address", "dd", "dt", "body", "html"]);
const HEADINGS: Record<string, RichParagraphStyle> = { h1: "h1", h2: "h2", h3: "h3", h4: "h3", h5: "h3", h6: "h3" };

function localName(name: string): string {
  const i = name.indexOf(":");
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}

function joinPath(base: string, rel: string): string {
  if (/^[a-z]+:/i.test(rel) || rel.startsWith("/")) return rel.replace(/^\//, "");
  const parts = base.split("/").slice(0, -1);
  for (const seg of rel.split("#")[0].split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") {
      try {
        parts.push(decodeURIComponent(seg));
      } catch {
        parts.push(seg); // a literal "%" in a file name
      }
    }
  }
  return parts.join("/");
}

/** What a document held that could not be brought over. */
export interface HtmlLosses {
  pictures: number;
  drawings: number;
}

/** The bytes of a base64 `data:image/…` link. */
function dataPicture(src: string): Uint8Array | undefined {
  const comma = src.indexOf(",");
  if (comma < 0 || !/^data:image\/[\w.+-]+;base64$/i.test(src.slice(0, comma))) return undefined;
  try {
    return Uint8Array.from(atob(src.slice(comma + 1).replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

/** Converts one HTML/XHTML document (already parsed) to blocks. `path` resolves image links. */
export function htmlToBlocks(root: XmlNode, path: string, files: Files, lost: HtmlLosses = { pictures: 0, drawings: 0 }): FlowBlock[] {
  const blocks: FlowBlock[] = [];
  let paras: RichTextParagraph[] = [];
  let cur: RichTextParagraph | null = null;
  const flushParas = () => {
    if (cur && cur.runs.length) paras.push(cur);
    cur = null;
    if (paras.length) blocks.push({ kind: "text", paras });
    paras = [];
  };
  const endPara = () => {
    if (cur && cur.runs.some((r) => r.text.trim())) {
      cur.runs[0].text = cur.runs[0].text.trimStart();
      const last = cur.runs[cur.runs.length - 1];
      last.text = last.text.trimEnd();
      paras.push(cur);
    }
    cur = null;
  };
  const startPara = (template: Partial<RichTextParagraph>) => {
    endPara();
    cur = { ...template, runs: [] };
  };
  const push = (text: string, style: RunStyle, template: Partial<RichTextParagraph>) => {
    if (!cur) {
      if (!text.trim()) return;
      cur = { ...template, runs: [] };
    }
    const t = text.replace(/\s+/g, " ");
    const last = cur.runs[cur.runs.length - 1];
    if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...style, text: "" })) last.text += t;
    else cur.runs.push({ text: t, ...style });
  };
  const image = (src: string | undefined, alt: string | undefined) => {
    if (!src) return;
    const inline = /^data:/i.test(src);
    const data = inline ? dataPicture(src) : files[joinPath(path, src)];
    if (!data) {
      lost.pictures++;
      return;
    }
    endPara();
    flushParas();
    blocks.push({ kind: "image", data, name: (!inline && src.split("/").pop()) || alt || "image" });
  };
  const align = (n: XmlNode): RichTextParagraph["align"] | undefined => {
    const a = (n.attrs.align ?? /text-align:\s*(\w+)/i.exec(n.attrs.style ?? "")?.[1] ?? "").toLowerCase();
    return a === "center" ? "center" : a === "right" || a === "end" ? "right" : undefined;
  };

  const walk = (n: XmlNode, style: RunStyle, template: Partial<RichTextParagraph>, listDepth: number) => {
    for (const c of n.children) {
      if (typeof c === "string") {
        push(c, style, template);
        continue;
      }
      const name = localName(c.name);
      if (SKIP.has(name) || c.attrs.hidden !== undefined || /display:\s*none/i.test(c.attrs.style ?? "")) continue;
      if (name in HEADINGS) {
        startPara({ style: HEADINGS[name], align: align(c) });
        walk(c, style, { style: HEADINGS[name] }, listDepth);
        endPara();
      } else if (name === "ul" || name === "ol") {
        endPara();
        for (const li of childElements(c)) {
          if (localName(li.name) !== "li") {
            // Plain HTML often nests a list directly in a list; whatever else is here is kept too
            const nested = ["ul", "ol"].includes(localName(li.name));
            walk({ name: "", attrs: {}, children: [li] }, style, template, nested ? listDepth + 1 : listDepth);
            continue;
          }
          startPara({ list: name === "ol" ? "number" : "bullet", ...(listDepth > 0 ? { indent: listDepth } : {}) });
          walk(li, style, { indent: listDepth + 1 }, listDepth + 1);
          endPara();
        }
      } else if (name === "blockquote") {
        startPara({ style: "quote" });
        walk(c, style, { style: "quote" }, listDepth);
        endPara();
      } else if (name === "pre") {
        endPara();
        for (const line of textContent(c).replace(/\n$/, "").split("\n")) paras.push({ style: "code", runs: line ? [{ text: line }] : [] });
      } else if (name === "table") {
        endPara();
        for (const tr of findAllLocal(c, "tr")) {
          const cells = childElements(tr).filter((x) => ["td", "th"].includes(localName(x.name)));
          const text = cells.map((x) => textContent(x).replace(/\s+/g, " ").trim()).join("\t");
          if (text.trim()) paras.push({ runs: [{ text, ...(cells.some((x) => localName(x.name) === "th") ? { bold: true } : {}) }] });
        }
        // The rows are text lines, so the pictures of the cells follow the table
        for (const img of findAllLocal(c, "img")) image(img.attrs.src, img.attrs.alt);
      } else if (name === "br") {
        const keep = cur ? { ...template, style: cur.style, align: cur.align } : template;
        endPara();
        cur = { ...keep, runs: [] };
      } else if (name === "hr") {
        endPara();
        flushParas();
        blocks.push({ kind: "rule" });
      } else if (name === "img") {
        image(c.attrs.src, c.attrs.alt);
      } else if (name === "image") {
        image(c.attrs["xlink:href"] ?? c.attrs.href, undefined);
      } else if (name === "math") {
        const ann = findFirst(c, "annotation");
        push(ann ? textContent(ann) : textContent(c), { ...style, italic: true }, template);
      } else if (BLOCK.has(name) || name === "li") {
        const a = align(c);
        // <li><p>…</p></li>: the item's first block keeps the bullet or number
        const pending: RichTextParagraph | null = cur;
        if (pending?.list && !pending.runs.some((r) => r.text.trim())) cur = { ...pending, runs: [], ...(a ? { align: a } : {}) };
        else startPara({ ...template, ...(a ? { align: a } : {}) });
        walk(c, style, template, listDepth);
        endPara();
      } else {
        if (name === "svg" && findAllLocal(c, "image").length === 0) lost.drawings++;
        let s = style;
        if (name === "b" || name === "strong") s = { ...s, bold: true };
        else if (name === "i" || name === "em" || name === "cite" || name === "var" || name === "dfn") s = { ...s, italic: true };
        else if (name === "u" || name === "ins") s = { ...s, underline: true };
        else if (name === "s" || name === "del" || name === "strike") s = { ...s, strike: true };
        else if (name === "mark") s = { ...s, highlight: "#fef08a" };
        else if (name === "code" || name === "kbd" || name === "samp") s = { ...s, color: s.color ?? "#be185d" };
        else if (name === "a" && c.attrs.href && !c.attrs.href.startsWith("#")) s = { ...s, underline: true, color: "#2563eb" };
        else if (name === "sup" && /^\d+$/.test(textContent(c).trim()) && c.children.some((x) => typeof x !== "string")) continue; // footnote markers
        const weight = /font-weight:\s*(bold|[6-9]00)/i.test(c.attrs.style ?? "");
        const italic = /font-style:\s*italic/i.test(c.attrs.style ?? "");
        if (weight) s = { ...s, bold: true };
        if (italic) s = { ...s, italic: true };
        walk(c, s, template, listDepth);
      }
    }
  };
  const body = findFirstLocal(root, "body") ?? root;
  walk(body, {}, {}, 0);
  endPara();
  flushParas();
  return blocks;
}

function findAllLocal(n: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of childElements(n)) {
    if (localName(c.name) === name) out.push(c);
    findAllLocal(c, name, out);
  }
  return out;
}

function findFirstLocal(n: XmlNode, name: string): XmlNode | undefined {
  for (const c of childElements(n)) {
    if (localName(c.name) === name) return c;
    const d = findFirstLocal(c, name);
    if (d) return d;
  }
  return undefined;
}

/**
 * Self-closes the void elements of plain HTML. One forward pass: a regular expression rescans the
 * rest of the file for every tag that never closes.
 */
function closeVoidTags(text: string): string {
  const tag = /<(?:br|hr|img|meta|link|input|col|area|base|wbr|source)\b/gi;
  let out = "";
  let copied = 0;
  while (tag.exec(text)) {
    let i = tag.lastIndex;
    for (; i < text.length && text[i] !== ">" && text[i] !== "<"; i++) {
      if (text[i] !== '"' && text[i] !== "'") continue;
      const end = text.indexOf(text[i], i + 1);
      if (end >= 0) i = end; // a ">" inside a quoted value does not end the tag
    }
    if (text[i] === ">" && text[i - 1] !== "/") {
      out += `${text.slice(copied, i)}/`;
      copied = i;
    }
    tag.lastIndex = i;
  }
  return out + text.slice(copied);
}

/** Parses HTML leniently: XHTML parses directly; void tags in plain HTML are self-closed first. */
export function parseHtml(text: string): XmlNode {
  const fixed = closeVoidTags(text)
    .replace(/&nbsp;/g, " ")
    .replace(/&(mdash|ndash|hellip|lsquo|rsquo|ldquo|rdquo|copy|reg|trade|laquo|raquo|middot|bull);/g, (_m, e: string) =>
      ({ mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™", laquo: "«", raquo: "»", middot: "·", bull: "•" })[e] ?? "",
    );
  return parseXml(fixed);
}

export function isEpub(files: Files): boolean {
  const mt = files["mimetype"];
  return (!!mt && decoder.decode(mt.subarray(0, 40)).trim() === "application/epub+zip") || !!files["META-INF/container.xml"];
}

/** EPUB → title and blocks (each chapter starts on a new page). */
export function readEpub(files: Files): { title: string | null; author: string | null; blocks: FlowBlock[]; chapters: number; notes: string[] } {
  const container = files["META-INF/container.xml"];
  if (!container) throw new Error("This EPUB has no META-INF/container.xml.");
  const rootfile = findFirst(parseXml(decoder.decode(container)), "rootfile");
  const opfPath = rootfile?.attrs["full-path"];
  if (!opfPath || !files[opfPath]) throw new Error("This EPUB does not say where its book contents are.");
  const opf = parseXml(decoder.decode(files[opfPath]));
  const meta = findFirstLocal(opf, "metadata");
  const titleNode = meta ? findFirstLocal(meta, "title") : undefined;
  const authorNode = meta ? findFirstLocal(meta, "creator") : undefined;
  const manifest = new Map<string, { href: string; type: string; props: string }>();
  const man = findFirstLocal(opf, "manifest");
  if (man) {
    for (const item of childElements(man)) {
      if (item.attrs.id && item.attrs.href) manifest.set(item.attrs.id, { href: joinPath(opfPath, item.attrs.href), type: item.attrs["media-type"] ?? "", props: item.attrs.properties ?? "" });
    }
  }
  const spine = findFirstLocal(opf, "spine");
  const blocks: FlowBlock[] = [];
  let chapters = 0;
  let unreadable = 0;
  const lost: HtmlLosses = { pictures: 0, drawings: 0 };
  for (const ref of spine ? childElements(spine) : []) {
    const item = manifest.get(ref.attrs.idref ?? "");
    if (!item || ref.attrs.linear === "no" || item.props.includes("nav")) continue;
    if (!/x?html/.test(item.type) && !/\.x?html?$/i.test(item.href)) continue;
    const data = files[item.href];
    if (!data) {
      unreadable++;
      continue;
    }
    let doc: XmlNode;
    try {
      doc = parseHtml(decoder.decode(data));
    } catch {
      unreadable++;
      continue;
    }
    const chapter = htmlToBlocks(doc, item.href, files, lost);
    if (chapter.length === 0) continue;
    if (blocks.length > 0) blocks.push({ kind: "pagebreak" });
    blocks.push(...chapter);
    chapters++;
  }
  if (blocks.length === 0) throw new Error("This EPUB has no readable chapters (it may be DRM-protected).");
  return {
    title: titleNode ? textContent(titleNode).trim() || null : null,
    author: authorNode ? textContent(authorNode).trim() || null : null,
    blocks,
    chapters,
    notes: [
      ...(unreadable > 0 ? [`${unreadable} chapter(s) were missing or unreadable.`] : []),
      ...(lost.pictures > 0 ? [`${lost.pictures} picture(s) linked from outside the book, or missing from it, were not imported.`] : []),
      ...(lost.drawings > 0 ? [`${lost.drawings} inline drawing(s) (SVG) were not imported.`] : []),
    ],
  };
}
