/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Minimal, dependency-free Apple property list reader (XML and binary "bplist00"),
 * used to read Noteshelf 3 notebook manifests. Untrusted input: depth- and size-limited,
 * no entity expansion, no external references.
 */

export type PlistValue =
  | string
  | number
  | boolean
  | null
  | Date
  | Uint8Array
  | PlistValue[]
  | { [key: string]: PlistValue };

const MAX_DEPTH = 64;
const MAX_OBJECTS = 2_000_000;

export function parsePlist(bytes: Uint8Array): PlistValue {
  if (bytes.length >= 8 && String.fromCharCode(...bytes.subarray(0, 8)) === "bplist00") {
    return parseBinaryPlist(bytes);
  }
  return parseXmlPlist(new TextDecoder("utf-8").decode(bytes));
}

// ─── XML ─────────────────────────────────────────────────────────────────────

function decodeEntities(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e: string) => {
    switch (e) {
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "amp":
        return "&";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        const code = e.startsWith("#x") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
    }
  });
}

function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | alphabet.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export function parseXmlPlist(xml: string): PlistValue {
  // Attributes stop at the next "<": a tag that never closes must not scan the rest of the file
  const tokenRe = /<(\/?)([a-zA-Z]+)(\s[^<>]*)?(\/?)>|([^<]+)/g;
  type Frame = { kind: "dict"; obj: { [k: string]: PlistValue }; key: string | null } | { kind: "array"; arr: PlistValue[] };
  const stack: Frame[] = [];
  let root: PlistValue | undefined;
  let textTag: string | null = null;
  let textBuf = "";
  let count = 0;

  const push = (value: PlistValue) => {
    if (++count > MAX_OBJECTS) throw new Error("Property list is too large.");
    const top = stack[stack.length - 1];
    if (!top) {
      root = value;
      return;
    }
    if (top.kind === "array") top.arr.push(value);
    else {
      if (top.key === null) throw new Error("Malformed property list: value without key.");
      top.obj[top.key] = value;
      top.key = null;
    }
  };

  for (const m of xml.matchAll(tokenRe)) {
    if (m[5] !== undefined) {
      if (textTag) textBuf += m[5];
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2];
    const selfClosing = m[4] === "/";
    if (tag === "plist" || tag === "xml" || tag === "DOCTYPE") continue;

    if (!closing && (tag === "dict" || tag === "array")) {
      if (selfClosing) {
        push(tag === "dict" ? {} : []);
        continue;
      }
      if (stack.length >= MAX_DEPTH) throw new Error("Property list nesting is too deep.");
      const value: PlistValue = tag === "dict" ? {} : [];
      push(value);
      stack.push(tag === "dict" ? { kind: "dict", obj: value as { [k: string]: PlistValue }, key: null } : { kind: "array", arr: value as PlistValue[] });
      continue;
    }
    if (closing && (tag === "dict" || tag === "array")) {
      stack.pop();
      continue;
    }
    if (!closing && (tag === "true" || tag === "false")) {
      push(tag === "true");
      continue;
    }
    if (!closing && selfClosing) {
      // <string/>, <data/>, <key/> …
      if (tag === "key") {
        const top = stack[stack.length - 1];
        if (top?.kind === "dict") top.key = "";
      } else push(tag === "string" ? "" : tag === "data" ? new Uint8Array() : 0);
      continue;
    }
    if (!closing) {
      textTag = tag;
      textBuf = "";
      continue;
    }
    // closing scalar tag
    const raw = decodeEntities(textBuf);
    textTag = null;
    switch (tag) {
      case "key": {
        const top = stack[stack.length - 1];
        if (top?.kind !== "dict") throw new Error("Malformed property list: key outside dict.");
        top.key = raw;
        break;
      }
      case "string":
        push(raw);
        break;
      case "integer":
        push(parseInt(raw.trim(), 10));
        break;
      case "real":
        push(parseFloat(raw.trim()));
        break;
      case "date":
        push(new Date(raw.trim()));
        break;
      case "data":
        push(decodeBase64(raw));
        break;
      default:
        push(raw);
    }
  }
  if (root === undefined) throw new Error("Empty property list.");
  return root;
}

// ─── Binary (bplist00) ───────────────────────────────────────────────────────

function parseBinaryPlist(bytes: Uint8Array): PlistValue {
  if (bytes.length < 40) throw new Error("Truncated binary property list.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const trailer = bytes.length - 32;
  const offsetSize = bytes[trailer + 6];
  const refSize = bytes[trailer + 7];
  const numObjects = Number(view.getBigUint64(trailer + 8));
  const topObject = Number(view.getBigUint64(trailer + 16));
  const tableOffset = Number(view.getBigUint64(trailer + 24));
  if (numObjects > MAX_OBJECTS || tableOffset + numObjects * offsetSize > trailer || offsetSize < 1 || refSize < 1) {
    throw new Error("Invalid binary property list.");
  }

  const readUInt = (pos: number, size: number): number => {
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + bytes[pos + i];
    return v;
  };
  const offsets: number[] = [];
  for (let i = 0; i < numObjects; i++) offsets.push(readUInt(tableOffset + i * offsetSize, offsetSize));

  /** [length, start] of a variable-length object whose items take `itemSize` bytes each */
  const readLength = (pos: number, info: number, itemSize: number): [number, number] => {
    let len = info;
    let start = pos + 1;
    if (info === 0x0f) {
      const size = 1 << (bytes[pos + 1] & 0x0f);
      len = readUInt(pos + 2, size);
      start = pos + 2 + size;
    }
    if (!(start + len * itemSize <= trailer)) throw new Error("Truncated binary property list.");
    return [len, start];
  };

  // Each object is decoded once: files may share objects, and nested sharing would otherwise
  // multiply without limit
  const cache = new Map<number, PlistValue>();
  const read = (ref: number, depth: number): PlistValue => {
    const hit = cache.get(ref);
    if (hit !== undefined) return hit;
    const value = decode(ref, depth);
    cache.set(ref, value);
    return value;
  };
  const decode = (ref: number, depth: number): PlistValue => {
    if (depth > MAX_DEPTH) throw new Error("Property list nesting is too deep.");
    const pos = offsets[ref];
    if (pos === undefined || pos >= trailer) throw new Error("Invalid object reference in property list.");
    const marker = bytes[pos];
    const type = marker >> 4;
    const info = marker & 0x0f;
    switch (type) {
      case 0x0:
        return info === 0x8 ? false : info === 0x9 ? true : null;
      case 0x1: {
        const size = 1 << info;
        if (size === 8) return Number(view.getBigInt64(pos + 1));
        return readUInt(pos + 1, size);
      }
      case 0x2:
        return info === 2 ? view.getFloat32(pos + 1) : view.getFloat64(pos + 1);
      case 0x3:
        return new Date((view.getFloat64(pos + 1) + 978307200) * 1000);
      case 0x4: {
        const [len, start] = readLength(pos, info, 1);
        return bytes.slice(start, start + len);
      }
      case 0x5: {
        const [len, start] = readLength(pos, info, 1);
        let s = "";
        for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[start + i]);
        return s;
      }
      case 0x6: {
        const [len, start] = readLength(pos, info, 2);
        let s = "";
        for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint16(start + i * 2));
        return s;
      }
      case 0x8:
        return readUInt(pos + 1, info + 1); // UID
      case 0xa: {
        const [len, start] = readLength(pos, info, refSize);
        const arr: PlistValue[] = [];
        for (let i = 0; i < len; i++) arr.push(read(readUInt(start + i * refSize, refSize), depth + 1));
        return arr;
      }
      case 0xd: {
        const [len, start] = readLength(pos, info, 2 * refSize);
        const obj: { [k: string]: PlistValue } = {};
        for (let i = 0; i < len; i++) {
          const key = read(readUInt(start + i * refSize, refSize), depth + 1);
          if (typeof key !== "string" && typeof key !== "number") throw new Error("Invalid dictionary key in property list.");
          obj[String(key)] = read(readUInt(start + (len + i) * refSize, refSize), depth + 1);
        }
        return obj;
      }
      default:
        throw new Error(`Unsupported binary property list object type 0x${type.toString(16)}.`);
    }
  };
  return read(topObject, 0);
}
