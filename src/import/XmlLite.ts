/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Minimal non-validating XML parser for document formats (OpenDocument). Elements, attributes,
 * text, CDATA and the predefined/numeric entities only: DTDs and external entities are skipped,
 * never resolved, so a crafted file cannot make it read or fetch anything.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeXmlEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

/** Reads `name="value"` pairs in one forward pass (a single regex would be quadratic on junk). */
function parseAttributes(s: string, from: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  const nameRe = /[\s=/>]*([^\s=/>]+)\s*/y;
  const equalsRe = /=\s*/y;
  let i = from;
  while (i < s.length) {
    nameRe.lastIndex = i;
    const m = nameRe.exec(s);
    if (!m) break;
    i = equalsRe.lastIndex = nameRe.lastIndex;
    if (!equalsRe.test(s)) continue;
    i = equalsRe.lastIndex;
    const quote = s[i];
    if (quote !== '"' && quote !== "'") continue;
    const end = s.indexOf(quote, i + 1);
    if (end < 0) continue;
    attrs[m[1]] = decodeXmlEntities(s.slice(i + 1, end));
    i = end + 1;
  }
  return attrs;
}

/** Parses an XML document; returns the root element. Throws on badly broken input. */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { name: "#document", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  const open = new Map<string, number>(); // open elements by name, so stray end tags cost nothing
  let i = 0;
  const n = text.length;
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) {
      pushText(stack[stack.length - 1], text.slice(i));
      break;
    }
    if (lt > i) pushText(stack[stack.length - 1], text.slice(i, lt));
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      const raw = text.slice(lt + 9, end < 0 ? n : end);
      const top = stack[stack.length - 1];
      top.children.push(raw);
      i = end < 0 ? n : end + 3;
    } else if (text.startsWith("<?", lt)) {
      const end = text.indexOf("?>", lt + 2);
      i = end < 0 ? n : end + 2;
    } else if (text.startsWith("<!", lt)) {
      // DOCTYPE (possibly with an internal subset): skipped, never interpreted
      let depth = 0;
      let j = lt + 2;
      for (; j < n; j++) {
        const c = text[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
      }
      i = j + 1;
    } else if (text[lt + 1] === "/") {
      const end = text.indexOf(">", lt + 2);
      const name = text.slice(lt + 2, end < 0 ? n : end).trim();
      // Pop to the matching element (tolerates small nesting mistakes)
      if (open.get(name)) {
        for (let top = stack.pop()!; ; top = stack.pop()!) {
          open.set(top.name, open.get(top.name)! - 1);
          if (top.name === name) break;
        }
      }
      i = end < 0 ? n : end + 1;
    } else {
      // Start tag; find its end while skipping quoted attribute values
      let j = lt + 1;
      let quote = "";
      for (; j < n; j++) {
        const c = text[j];
        if (quote) {
          if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === ">") break;
      }
      const inner = text.slice(lt + 1, j);
      const selfClosing = inner.endsWith("/");
      const body = selfClosing ? inner.slice(0, -1) : inner;
      const sp = body.search(/[\s]/);
      const name = sp < 0 ? body : body.slice(0, sp);
      const attrs = sp >= 0 ? parseAttributes(body, sp) : {};
      const node: XmlNode = { name, attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) {
        stack.push(node);
        open.set(name, (open.get(name) ?? 0) + 1);
      }
      i = j + 1;
    }
  }
  const first = root.children.find((c): c is XmlNode => typeof c !== "string");
  if (!first) throw new Error("Not an XML document.");
  return first;
}

function pushText(node: XmlNode, raw: string): void {
  if (!raw) return;
  node.children.push(decodeXmlEntities(raw));
}

export function childElements(node: XmlNode, name?: string): XmlNode[] {
  return node.children.filter((c): c is XmlNode => typeof c !== "string" && (name === undefined || c.name === name));
}

export function firstChild(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((c): c is XmlNode => typeof c !== "string" && c.name === name);
}

/** Depth-first search for descendants with the given name. */
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (typeof c === "string") continue;
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}

export function findFirst(node: XmlNode, name: string): XmlNode | undefined {
  for (const c of node.children) {
    if (typeof c === "string") continue;
    if (c.name === name) return c;
    const deep = findFirst(c, name);
    if (deep) return deep;
  }
  return undefined;
}

/** All text inside a node, in document order. */
export function textContent(node: XmlNode): string {
  let s = "";
  for (const c of node.children) s += typeof c === "string" ? c : textContent(c);
  return s;
}
