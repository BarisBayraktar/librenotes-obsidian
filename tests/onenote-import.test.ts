import { describe, expect, it } from "vitest";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { ArchiveImporter } from "../src/import/ArchiveImporter";
import { ByteReader, PACKAGE_STORE_FORMAT_GUID, readExGuid } from "../src/import/onenote/OneStore";
import { decodeInkPath, readOneNoteSection } from "../src/import/onenote/OneNoteSection";

// ─── Minimal [MS-FSSHTTPB] / [MS-ONESTORE] encoder for synthetic test sections ──────────

class W {
  bytes: number[] = [];
  u8(v: number) {
    this.bytes.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    return this.u8(v).u8(v >> 8);
  }
  u32(v: number) {
    return this.u16(v & 0xffff).u16(v >>> 16);
  }
  f32(v: number) {
    const dv = new DataView(new ArrayBuffer(4));
    dv.setFloat32(0, v, true);
    return this.u32(dv.getUint32(0, true));
  }
  raw(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.bytes.push(b[i]);
    return this;
  }
  guid(g: string) {
    const h = g.replace(/-/g, "");
    const b = (i: number) => parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return this.raw([b(3), b(2), b(1), b(0), b(5), b(4), b(7), b(6), b(8), b(9), b(10), b(11), b(12), b(13), b(14), b(15)]);
  }
  cu64(n: number) {
    if (n === 0) return this.u8(0);
    if (n < 0x80) return this.u8((n << 1) | 1);
    if (n < 0x4000) return this.u16((n << 2) | 2);
    return this.u32(n * 16 + 8);
  }
  exg(e: Ex | null) {
    if (!e) return this.u8(0);
    return this.u8(0x80).u32(e.v).guid(e.g);
  }
  cell(c: Cell) {
    return this.exg(c[0]).exg(c[1]);
  }
  h16(type: number, compound = false) {
    return this.u16((compound ? 4 : 0) | (type << 3));
  }
  h32(type: number, compound = false) {
    return this.u32(2 | (compound ? 4 : 0) | (type << 3));
  }
  end8(type: number) {
    return this.u8((type << 2) | 1);
  }
  end16(type: number) {
    return this.u16((type << 2) | 3);
  }
}
type Ex = { g: string; v: number };
type Cell = [Ex, Ex];
const G = (n: number) => `00000000-0000-0000-0000-${n.toString(16).padStart(12, "0")}`;
const ex = (n: number, v = 1): Ex => ({ g: G(n), v });

type Val =
  | { t: "oids"; refs: Ex[] }
  | { t: "osids"; cells: Cell[] }
  | { t: "u32"; v: number }
  | { t: "f32"; v: number }
  | { t: "bytes"; v: number[] }
  | { t: "bool"; v: boolean };

interface Obj {
  id: Ex;
  jcid: number;
  props: [number, Val][];
  blob?: number[];
}

function utf16le(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out.push(c & 0xff, c >> 8);
  }
  return out;
}

function encodePropSet(o: Obj, spaceCell: Cell): { data: number[]; refs: Ex[]; cells: Cell[] } {
  const refs: Ex[] = [];
  const cells: Cell[] = [];
  for (const [, v] of o.props) {
    if (v.t === "oids") refs.push(...v.refs);
    if (v.t === "osids") cells.push(...v.cells);
  }
  const w = new W();
  w.u32(refs.length | (cells.length === 0 ? 0x80000000 : 0));
  refs.forEach((_, i) => w.u32((i + 1) << 8));
  if (cells.length > 0) {
    w.u32(cells.length);
    cells.forEach((_, i) => w.u32((i + 1) << 8));
  }
  w.u16(o.props.length);
  const typeOf = (v: Val) => ({ oids: 0x9, osids: 0xb, u32: 0x5, f32: 0x5, bytes: 0x7, bool: 0x2 })[v.t];
  for (const [id, v] of o.props) w.u32((id | (typeOf(v) << 26) | (v.t === "bool" && v.v ? 0x80000000 : 0)) >>> 0);
  for (const [, v] of o.props) {
    if (v.t === "oids") w.u32(v.refs.length);
    else if (v.t === "osids") w.u32(v.cells.length);
    else if (v.t === "u32") w.u32(v.v);
    else if (v.t === "f32") w.f32(v.v);
    else if (v.t === "bytes") w.u32(v.v.length).raw(v.v);
  }
  void spaceCell;
  return { data: w.bytes, refs, cells };
}

function buildSection(spaces: { cell: Cell; content: Ex; metadata?: Ex; objects: Obj[] }[], dataRootCell: Cell): Uint8Array {
  const w = new W();
  w.guid("7B5C52E4-D88C-4DA7-AEB1-5378D02996D3").guid(G(900)).guid(G(900)).guid(PACKAGE_STORE_FORMAT_GUID).u32(0);
  w.h32(0x7a, true).exg(ex(901)).guid("1F937CB4-B26F-445F-B9F8-17E20160E461");
  w.h16(0x15, true).u8(0);
  let next = 1000;
  const element = (type: number, body: (w: W) => void) => {
    const id = ex(next++);
    w.h16(0x01, true).exg(id).u8(0).cu64(type);
    body(w);
    return id;
  };
  const blobIds = new Map<Obj, Ex>();
  for (const s of spaces) for (const o of s.objects) if (o.blob) {
    const data = o.blob;
    blobIds.set(o, element(0x0a, (w) => w.h16(0x02).cu64(data.length).raw(data).end8(0x01)));
  }
  const cellManifests: { cell: Cell; manifest: Ex }[] = [];
  for (const s of spaces) {
    const group = element(0x05, (w) => {
      w.h16(0x1d, true);
      for (const o of s.objects) {
        w.h16(0x18).exg(o.id).cu64(4).cu64(4).cu64(0).cu64(0);
        w.h16(0x18).exg(o.id).cu64(1).cu64(0).cu64(0).cu64(0);
        if (o.blob) w.h16(0x05).exg(o.id).exg(blobIds.get(o)!).cu64(2).cu64(0).cu64(0);
      }
      w.end8(0x1d).h16(0x1e, true);
      for (const o of s.objects) {
        w.h16(0x16).cu64(0).cu64(0).cu64(4).u32(o.jcid);
        const ps = encodePropSet(o, s.cell);
        w.h16(0x16).cu64(ps.refs.length);
        ps.refs.forEach((r) => w.exg(r));
        w.cu64(ps.cells.length);
        ps.cells.forEach((c) => w.cell(c));
        w.cu64(ps.data.length).raw(ps.data);
        if (o.blob) w.h16(0x1c).cu64(0).cu64(0).exg(blobIds.get(o)!);
      }
      w.end8(0x1e).end8(0x01);
    });
    const rev = element(0x04, (w) => {
      w.h16(0x1a).exg(ex(next + 500)).exg(null);
      w.h16(0x0a).exg({ g: "4A3717F8-1C14-49E7-9526-81D942DE1741", v: 1 }).exg(s.content);
      if (s.metadata) w.h16(0x0a).exg({ g: "4A3717F8-1C14-49E7-9526-81D942DE1741", v: 2 }).exg(s.metadata);
      w.h16(0x19).exg(group).end8(0x01);
    });
    const cm = element(0x03, (w) => w.h16(0x0b).exg(rev).end8(0x01));
    cellManifests.push({ cell: s.cell, manifest: cm });
  }
  w.h16(0x01, true).exg(ex(901)).u8(0).cu64(0x01);
  for (const c of cellManifests) w.h16(0x0e).cell(c.cell).exg(c.manifest).u8(0);
  w.end8(0x01);
  element(0x02, (w) => {
    w.h16(0x0c, true).guid("1F937CB4-B26F-445F-B9F8-17E20160E461");
    w.h16(0x07).exg({ g: "84DEFAB9-AAA3-4A0D-A3A8-520C77AC7073", v: 2 }).cell(dataRootCell).end8(0x01);
  });
  w.end8(0x15).end16(0x7a);
  return new Uint8Array(w.bytes);
}

function inkPath(points: [number, number][]): number[] {
  const values: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  points.forEach(([x, y], i) => {
    xs.push(i === 0 ? x : x - points[i - 1][0]);
    ys.push(i === 0 ? y : y - points[i - 1][1]);
  });
  values.push(...xs, ...ys);
  const out: number[] = [];
  const uint = (v: number) => {
    do {
      let b = v & 0x7f;
      v = Math.floor(v / 128);
      if (v > 0) b |= 0x80;
      out.push(b);
    } while (v > 0);
  };
  uint(values.length * 2);
  for (const v of values) uint(v < 0 ? -v * 2 + 1 : v * 2);
  return out;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];

function sampleSection(): Uint8Array {
  const dataRoot: Cell = [ex(1), ex(2)];
  const pageCell: Cell = [ex(1), ex(3)];
  const dims = [
    ...new W().guid("598A6A8F-52C0-4BA0-93AF-AF357411A561").u32(0).u32(100000).raw(new Array(8).fill(0)).bytes,
    ...new W().guid("B53F9F75-04E0-4498-A7EE-C30DBB5A9011").u32(0).u32(100000).raw(new Array(8).fill(0)).bytes,
  ];
  const rootObjects: Obj[] = [
    { id: ex(10), jcid: 0x00060007, props: [[0x1c20, { t: "oids", refs: [ex(11)] }]] },
    { id: ex(11), jcid: 0x00060008, props: [[0x1d63, { t: "osids", cells: [pageCell] }]] },
  ];
  const pageObjects: Obj[] = [
    { id: ex(20), jcid: 0x00060037, props: [[0x1c1f, { t: "oids", refs: [ex(21)] }]] },
    {
      id: ex(21),
      jcid: 0x0006000b,
      props: [
        [0x1c01, { t: "f32", v: 17 }],
        [0x1c02, { t: "f32", v: 22 }],
        [0x1c20, { t: "oids", refs: [ex(30), ex(40)] }],
        [0x1d5f, { t: "oids", refs: [ex(25)] }],
      ],
    },
    { id: ex(22), jcid: 0x00020030, props: [[0x1cf3, { t: "bytes", v: utf16le("Lecture 1") }], [0x1dff, { t: "u32", v: 1 }]] },
    { id: ex(25), jcid: 0x0006002c, props: [[0x1c20, { t: "oids", refs: [ex(26)] }]] },
    { id: ex(26), jcid: 0x0006000c, props: [[0x1c20, { t: "oids", refs: [ex(27)] }]] },
    { id: ex(27), jcid: 0x0006000d, props: [[0x1c1f, { t: "oids", refs: [ex(28)] }]] },
    { id: ex(28), jcid: 0x0006000e, props: [[0x1c22, { t: "bytes", v: utf16le("Lecture 1") }]] },
    {
      id: ex(30),
      jcid: 0x0006000c,
      props: [
        [0x1c14, { t: "f32", v: 1 }],
        [0x1c15, { t: "f32", v: 3 }],
        [0x1c1b, { t: "f32", v: 12 }],
        [0x1c20, { t: "oids", refs: [ex(31)] }],
      ],
    },
    { id: ex(31), jcid: 0x0006000d, props: [[0x1c1f, { t: "oids", refs: [ex(32), ex(33)] }]] },
    { id: ex(32), jcid: 0x0006000e, props: [[0x1c22, { t: "bytes", v: utf16le("Gas laws\u000bPV = nRT") }]] },
    { id: ex(33), jcid: 0x00060011, props: [[0x1c3f, { t: "oids", refs: [ex(34)] }], [0x34cd, { t: "f32", v: 4 }], [0x34ce, { t: "f32", v: 2 }]] },
    { id: ex(34), jcid: 0x00080039, props: [], blob: PNG },
    { id: ex(40), jcid: 0x00060014, props: [[0x3415, { t: "oids", refs: [ex(41)] }]] },
    { id: ex(41), jcid: 0x0002003b, props: [[0x3416, { t: "oids", refs: [ex(42)] }]] },
    { id: ex(42), jcid: 0x00020047, props: [[0x340b, { t: "bytes", v: inkPath([[2540, 5080], [2540, 5080], [3810, 5080], [3810, 6350]]) }], [0x3409, { t: "oids", refs: [ex(43)] }]] },
    { id: ex(43), jcid: 0x00120048, props: [[0x340a, { t: "bytes", v: dims }], [0x340d, { t: "f32", v: 50 }], [0x340f, { t: "u32", v: 0x000000ff }]] },
  ];
  return buildSection(
    [
      { cell: dataRoot, content: ex(10), objects: rootObjects },
      { cell: pageCell, content: ex(20), metadata: ex(22), objects: pageObjects },
    ],
    dataRoot,
  );
}

describe("OneNote primitives", () => {
  it("decodes compact integers and extended GUIDs in all encodings", () => {
    const r = new ByteReader(new Uint8Array([0x00, 0x0b, 0xfe, 0x01, 0x00]));
    expect(r.compactU64()).toBe(0);
    expect(r.compactU64()).toBe(5);
    expect(r.compactU64()).toBe(127); // 2-byte form: 0x01fe >> 2
    const g = new W().u8(0x04 | (3 << 3)).guid(G(7)).u8(0x80).u32(70000).guid(G(8)).bytes;
    const r2 = new ByteReader(new Uint8Array(g));
    expect(readExGuid(r2)).toBe(`${G(7).toUpperCase()}|3`);
    expect(readExGuid(r2)).toBe(`${G(8).toUpperCase()}|70000`);
  });

  it("decodes multi-byte signed ink path arrays", () => {
    expect(decodeInkPath(new Uint8Array(inkPath([[300, -5], [301, -7]])))).toEqual([300, 1, -5, -2]);
  });
});

describe("OneNote section import", () => {
  it("reads pages, titles, text, images and delta-encoded ink from a packaged section", () => {
    const section = readOneNoteSection(sampleSection());
    expect(section.pages).toHaveLength(1);
    const page = section.pages[0];
    expect(page.title).toBe("Lecture 1");
    expect(page.level).toBe(1);
    expect([page.width, page.height]).toEqual([17, 22]);
    expect(page.titleOutline?.blocks[0]).toMatchObject({ kind: "text" });
    const outline = page.outlines[0];
    expect([outline.x, outline.y, outline.width]).toEqual([1, 3, 12]);
    expect(outline.blocks.map((b) => b.kind)).toEqual(["text", "image"]);
    const stroke = page.ink[0].strokes[0];
    expect(stroke.color).toBe("#ff0000");
    // Deltas are accumulated into absolute HIMETRIC positions
    expect(stroke.points.map((p) => [p.x, p.y])).toEqual([
      [2540, 5080],
      [2540, 5080],
      [3810, 5080],
      [3810, 6350],
    ]);
  });

  it("imports a .one file as a notebook with editable ink, text and images", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const report = await new ArchiveImporter().importFile(store, fs, "CHEM.one", sampleSection());
    expect(report.detectedFormat).toBe("onenote-section");
    expect(report.importedEditableStrokeCount).toBe(1);
    const page = report.notebook.pages[0];
    const texts = page.elements.filter((e) => e.type === "text");
    expect(texts.map((t) => (t.type === "text" ? t.content : ""))).toEqual(["Lecture 1", "Gas laws\nPV = nRT"]);
    const image = page.elements.find((e) => e.type === "image");
    expect(image && image.type === "image" ? [image.width, image.height] : null).toEqual([144, 72]);
    // 2540 HIMETRIC = 1 inch = 72 pt
    expect(page.strokes[0].points[0]).toMatchObject({ x: 72, y: 144 });
    expect(page.strokes[0].style.color).toBe("#ff0000");
    expect(page.bookmark?.title).toBe("Lecture 1");
    const reloaded = await store.loadNotebook(report.notebook.handle.dirPath);
    expect(reloaded.pages[0].strokes).toHaveLength(1);
  });

  it("rejects non-OneNote data and desktop-format sections with a clear message", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const desktop = new W().guid("7B5C52E4-D88C-4DA7-AEB1-5378D02996D3").guid(G(1)).guid(G(0)).guid("109ADD3F-911B-49F5-A5D0-1791EDC8AED8").raw(new Array(64).fill(0)).bytes;
    await expect(new ArchiveImporter().importFile(store, fs, "Desk.one", new Uint8Array(desktop))).rejects.toThrow(/desktop-format OneNote section/);
    await expect(new ArchiveImporter().importFile(store, fs, "Junk.one", new Uint8Array(200))).rejects.toThrow(/Not a OneNote section/);
  });
});
