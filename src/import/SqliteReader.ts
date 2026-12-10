/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Minimal read-only SQLite 3 table reader (https://www.sqlite.org/fileformat.html), enough
 * to read the per-page annotation databases inside Noteshelf 3 archives. Untrusted input:
 * every page access is bounds-checked and page visits are bounded by the page count.
 */

export type SqlValue = null | number | string | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

export class SqliteFormatError extends Error {}

const MAGIC = "SQLite format 3\u0000";

class Db {
  readonly pageSize: number;
  readonly usable: number;
  readonly pageCount: number;
  readonly textEncoding: number;
  private readonly view: DataView;

  constructor(readonly bytes: Uint8Array) {
    if (bytes.length < 100 || String.fromCharCode(...bytes.subarray(0, 16)) !== MAGIC) {
      throw new SqliteFormatError("Not an SQLite database.");
    }
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const raw = this.view.getUint16(16);
    this.pageSize = raw === 1 ? 65536 : raw;
    if (this.pageSize < 512 || (this.pageSize & (this.pageSize - 1)) !== 0) throw new SqliteFormatError("Invalid SQLite page size.");
    this.usable = this.pageSize - bytes[20];
    this.pageCount = Math.floor(bytes.length / this.pageSize);
    this.textEncoding = this.view.getUint32(56) || 1;
  }

  page(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > this.pageCount) throw new SqliteFormatError(`Invalid SQLite page ${n}.`);
    return (n - 1) * this.pageSize;
  }
  u8(off: number): number {
    if (off < 0 || off >= this.bytes.length) throw new SqliteFormatError("SQLite read out of bounds.");
    return this.bytes[off];
  }
  u16(off: number): number {
    if (off < 0 || off + 2 > this.bytes.length) throw new SqliteFormatError("SQLite read out of bounds.");
    return this.view.getUint16(off);
  }
  u32(off: number): number {
    if (off < 0 || off + 4 > this.bytes.length) throw new SqliteFormatError("SQLite read out of bounds.");
    return this.view.getUint32(off);
  }
  varint(off: number): [number, number] {
    let v = 0;
    for (let i = 0; i < 9; i++) {
      const b = this.u8(off + i);
      if (i === 8) return [v * 256 + b, 9];
      v = v * 128 + (b & 0x7f);
      if (!(b & 0x80)) return [v, i + 1];
    }
    return [v, 9];
  }

  /** Full payload of a table-leaf cell, following overflow pages. */
  payload(cellOff: number): Uint8Array {
    let off = cellOff;
    const [size, n1] = this.varint(off);
    off += n1;
    const [, n2] = this.varint(off); // rowid
    off += n2;
    const U = this.usable;
    const X = U - 35;
    let local = size;
    if (size > X) {
      const M = Math.floor(((U - 12) * 32) / 255) - 23;
      const K = M + ((size - M) % (U - 4));
      local = K <= X ? K : M;
    }
    if (off + local > this.bytes.length) throw new SqliteFormatError("SQLite cell out of bounds.");
    if (local === size) return this.bytes.subarray(off, off + size);
    const out = new Uint8Array(size);
    out.set(this.bytes.subarray(off, off + local), 0);
    let written = local;
    let next = this.u32(off + local);
    let guard = 0;
    while (written < size && next !== 0) {
      if (++guard > this.pageCount) throw new SqliteFormatError("SQLite overflow chain loops.");
      const p = this.page(next);
      const chunk = Math.min(U - 4, size - written);
      out.set(this.bytes.subarray(p + 4, p + 4 + chunk), written);
      written += chunk;
      next = this.u32(p);
    }
    if (written < size) throw new SqliteFormatError("Truncated SQLite overflow chain.");
    return out;
  }

  /** Visits every row payload of the table B-tree rooted at `root`. */
  walkTable(root: number, visit: (payload: Uint8Array) => void): void {
    const stack = [root];
    let visited = 0;
    while (stack.length > 0) {
      if (++visited > this.pageCount) throw new SqliteFormatError("SQLite B-tree loops.");
      const pageNo = stack.pop()!;
      const base = this.page(pageNo);
      const hdr = base + (pageNo === 1 ? 100 : 0);
      const type = this.u8(hdr);
      const cells = this.u16(hdr + 3);
      if (type === 0x0d) {
        for (let i = 0; i < cells; i++) visit(this.payload(base + this.u16(hdr + 8 + i * 2)));
      } else if (type === 0x05) {
        stack.push(this.u32(hdr + 8));
        for (let i = cells - 1; i >= 0; i--) stack.push(this.u32(base + this.u16(hdr + 12 + i * 2)));
      } else {
        throw new SqliteFormatError(`Unexpected SQLite page type 0x${type.toString(16)}.`);
      }
    }
  }

  record(payload: Uint8Array): SqlValue[] {
    const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const readVar = (off: number): [number, number] => {
      let v = 0;
      for (let i = 0; i < 9; i++) {
        if (off + i >= payload.length) throw new SqliteFormatError("Truncated SQLite record.");
        const b = payload[off + i];
        if (i === 8) return [v * 256 + b, 9];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return [v, i + 1];
      }
      return [v, 9];
    };
    const [headerSize, hn] = readVar(0);
    let hp = hn;
    let bp = headerSize;
    const out: SqlValue[] = [];
    while (hp < headerSize) {
      const [t, n] = readVar(hp);
      hp += n;
      const need = (k: number) => {
        if (bp + k > payload.length) throw new SqliteFormatError("Truncated SQLite value.");
      };
      if (t === 0) out.push(null);
      else if (t >= 1 && t <= 6) {
        const len = [0, 1, 2, 3, 4, 6, 8][t];
        need(len);
        let v = 0;
        for (let i = 0; i < len; i++) v = v * 256 + payload[bp + i];
        if (payload[bp] & 0x80) v -= 2 ** (len * 8);
        out.push(v);
        bp += len;
      } else if (t === 7) {
        need(8);
        out.push(dv.getFloat64(bp));
        bp += 8;
      } else if (t === 8 || t === 9) out.push(t - 8);
      else if (t >= 12) {
        const len = t % 2 === 0 ? (t - 12) / 2 : (t - 13) / 2;
        need(len);
        const slice = payload.subarray(bp, bp + len);
        bp += len;
        if (t % 2 === 0) out.push(slice);
        else out.push(this.decodeText(slice));
      } else {
        throw new SqliteFormatError(`Unsupported SQLite serial type ${t}.`);
      }
    }
    return out;
  }

  decodeText(b: Uint8Array): string {
    if (this.textEncoding === 1) return new TextDecoder("utf-8").decode(b);
    return new TextDecoder(this.textEncoding === 2 ? "utf-16le" : "utf-16be").decode(b);
  }
}

/** Splits "a TEXT DEFAULT null, b INTEGER, …" at top-level commas and returns column names. */
function columnNames(createSql: string): string[] {
  const open = createSql.indexOf("(");
  const close = createSql.lastIndexOf(")");
  if (open < 0 || close <= open) return [];
  const body = createSql.slice(open + 1, close);
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(p))
    .map((p) => p.split(/\s+/)[0].replace(/^["`[]|["`\]]$/g, ""));
}

/** Reads every row of `table` as objects keyed by column name. */
export function readSqliteTable(bytes: Uint8Array, table: string): SqlRow[] {
  const db = new Db(bytes);
  let root = 0;
  let columns: string[] = [];
  db.walkTable(1, (payload) => {
    const [type, name, , rootPage, sql] = db.record(payload);
    if (type === "table" && name === table && typeof rootPage === "number" && typeof sql === "string") {
      root = rootPage;
      columns = columnNames(sql);
    }
  });
  if (!root) return [];
  const rows: SqlRow[] = [];
  db.walkTable(root, (payload) => {
    const values = db.record(payload);
    const row: SqlRow = {};
    columns.forEach((c, i) => (row[c] = i < values.length ? values[i] : null));
    rows.push(row);
  });
  return rows;
}
