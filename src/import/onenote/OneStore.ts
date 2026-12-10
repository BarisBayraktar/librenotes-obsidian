/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Reader for OneNote sections stored with the "alternative packaging" ([MS-ONESTORE] 2.8):
 * a OneNote revision store carried inside an [MS-FSSHTTPB] data element package. This is the
 * format OneNote for the web / OneDrive produce when a section is downloaded as `.one`.
 *
 * Written from the public Microsoft Open Specifications. Untrusted input: every read is
 * bounds-checked and all loops are bounded by the input size.
 */

export const PACKAGE_STORE_FORMAT_GUID = "638DE92F-A6D4-4BC1-9A36-B3FC2511A5B7";
export const ONE_SECTION_FILE_TYPE_GUID = "7B5C52E4-D88C-4DA7-AEB1-5378D02996D3";
const HEADER_CELL_ROOT = "1A5A319C-C26B-41AA-B9C5-9BD8C44E07D4|1";
const DATA_ROOT_CELL_ROOT = "84DEFAB9-AAA3-4A0D-A3A8-520C77AC7073|2";
const REVISION_ROLE_GUID = "4A3717F8-1C14-49E7-9526-81D942DE1741";

export class OneNoteFormatError extends Error {}

// ─── Primitives ──────────────────────────────────────────────────────────────

export class ByteReader {
  pos = 0;
  constructor(
    readonly buf: Uint8Array,
    private readonly view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength),
  ) {}

  get remaining(): number {
    return this.buf.length - this.pos;
  }
  private need(n: number): void {
    if (n < 0 || this.pos + n > this.buf.length) throw new OneNoteFormatError("Unexpected end of OneNote data.");
  }
  peek(): number {
    this.need(1);
    return this.buf[this.pos];
  }
  u8(): number {
    this.need(1);
    return this.buf[this.pos++];
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  u64(): number {
    this.need(8);
    const lo = this.view.getUint32(this.pos, true);
    const hi = this.view.getUint32(this.pos + 4, true);
    this.pos += 8;
    return hi * 2 ** 32 + lo;
  }
  f32(): number {
    this.need(4);
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  skip(n: number): void {
    this.need(n);
    this.pos += n;
  }
  /** GUID in Microsoft mixed-endian layout, returned upper-case without braces. */
  guid(): string {
    const b = this.bytes(16);
    const h = (i: number) => b[i].toString(16).padStart(2, "0");
    return (
      h(3) + h(2) + h(1) + h(0) + "-" + h(5) + h(4) + "-" + h(7) + h(6) + "-" + h(8) + h(9) + "-" +
      h(10) + h(11) + h(12) + h(13) + h(14) + h(15)
    ).toUpperCase();
  }
  /** [MS-FSSHTTPB] 2.2.1.1 compact unsigned 64-bit integer. */
  compactU64(): number {
    const first = this.peek();
    if (first === 0) {
      this.pos++;
      return 0;
    }
    for (let n = 1; n <= 7; n++) {
      if (first & (1 << (n - 1))) {
        const b = this.bytes(n);
        let v = 0;
        for (let i = n - 1; i >= 0; i--) v = v * 256 + b[i];
        return Math.floor(v / 2 ** n);
      }
    }
    this.pos++;
    return this.u64();
  }
}

/** Extended GUID ([MS-FSSHTTPB] 2.2.1.7) rendered as "GUID|value" ("|0" with empty GUID = nil). */
export type ExGuid = string;
export const NIL_EXGUID: ExGuid = "|0";

export function readExGuid(r: ByteReader): ExGuid {
  const d = r.u8();
  if (d === 0) return NIL_EXGUID;
  if ((d & 0b111) === 4) return `${r.guid()}|${d >> 3}`;
  if ((d & 0b111111) === 32) {
    const v = (r.u8() << 2) | (d >> 6);
    return `${r.guid()}|${v}`;
  }
  if ((d & 0b1111111) === 64) {
    const v = (r.u16() << 1) | (d >> 7);
    return `${r.guid()}|${v}`;
  }
  if (d === 128) {
    const v = r.u32();
    return `${r.guid()}|${v}`;
  }
  throw new OneNoteFormatError(`Invalid extended GUID marker 0x${d.toString(16)}.`);
}

function readExGuidArray(r: ByteReader): ExGuid[] {
  const count = r.compactU64();
  if (count > r.remaining) throw new OneNoteFormatError("Invalid extended GUID array length.");
  const out: ExGuid[] = [];
  for (let i = 0; i < count; i++) out.push(readExGuid(r));
  return out;
}

/** Cell ID = pair of extended GUIDs, rendered "a#b". */
export type CellId = string;
function readCellId(r: ByteReader): CellId {
  return `${readExGuid(r)}#${readExGuid(r)}`;
}
function readCellIdArray(r: ByteReader): CellId[] {
  const count = r.compactU64();
  if (count > r.remaining) throw new OneNoteFormatError("Invalid cell ID array length.");
  const out: CellId[] = [];
  for (let i = 0; i < count; i++) out.push(readCellId(r));
  return out;
}
function cellParts(id: CellId): [ExGuid, ExGuid] {
  const i = id.indexOf("#");
  return [id.slice(0, i), id.slice(i + 1)];
}

function readSerial(r: ByteReader): string {
  const t = r.u8();
  if (t === 0) return "";
  const g = r.guid();
  return `${g}:${r.u64()}`;
}

// ─── Stream object headers ([MS-FSSHTTPB] 2.2.1.5) ──────────────────────────

const T = {
  CellManifest: 0x0b,
  DataElement: 0x01,
  DataElementFragment: 0x06a,
  DataElementPackage: 0x15,
  ObjectDataBlob: 0x02,
  ObjectGroupBlobReference: 0x1c,
  ObjectGroupData: 0x1e,
  ObjectGroupDataBlob: 0x05,
  ObjectGroupDataExcluded: 0x03,
  ObjectGroupDataObject: 0x16,
  ObjectGroupDeclaration: 0x1d,
  ObjectGroupMetadata: 0x078,
  ObjectGroupMetadataBlock: 0x79,
  ObjectGroupObject: 0x18,
  OneNotePackaging: 0x7a,
  RevisionManifest: 0x1a,
  RevisionManifestGroupReference: 0x19,
  RevisionManifestRoot: 0x0a,
  StorageIndexCellMapping: 0x0e,
  StorageIndexManifestMapping: 0x11,
  StorageIndexRevisionMapping: 0x0d,
  StorageManifest: 0x0c,
  StorageManifestRoot: 0x07,
} as const;

function readHeader(r: ByteReader): { type: number; length: number } {
  const h = r.peek();
  if ((h & 0b11) === 0) {
    const d = r.u16();
    return { type: (d >> 3) & 0x3f, length: d >> 9 };
  }
  if ((h & 0b11) === 2) {
    const d = r.u32();
    let length = d >>> 17;
    if (length === 0x7fff) length = r.compactU64();
    return { type: (d >>> 3) & 0x3fff, length };
  }
  throw new OneNoteFormatError(`Unexpected stream object header 0x${h.toString(16)}.`);
}
function expectHeader(r: ByteReader, type: number): { type: number; length: number } {
  const hdr = readHeader(r);
  if (hdr.type !== type) throw new OneNoteFormatError(`Expected stream object 0x${type.toString(16)}, found 0x${hdr.type.toString(16)}.`);
  return hdr;
}
function hasEnd8(r: ByteReader, type: number): boolean {
  const d = r.peek();
  return (d & 0b11) === 1 && d >> 2 === type;
}
function expectEnd8(r: ByteReader, type: number): void {
  const d = r.u8();
  if ((d & 0b11) !== 1 || d >> 2 !== type) throw new OneNoteFormatError(`Expected end of stream object 0x${type.toString(16)}.`);
}
function expectEnd16(r: ByteReader, type: number): void {
  const d = r.u16();
  if ((d & 0b11) !== 3 || d >> 2 !== type) throw new OneNoteFormatError(`Expected 16-bit end of stream object 0x${type.toString(16)}.`);
}

// ─── Data element package ────────────────────────────────────────────────────

interface StorageIndex {
  cellMappings: Map<CellId, { cellId: CellId; id: ExGuid; serial: string }>;
  revisionMappings: Map<ExGuid, { revision: ExGuid; serial: string }>;
}
interface RevisionManifest {
  revId: ExGuid;
  baseRevId: ExGuid;
  roots: { rootId: ExGuid; objectId: ExGuid }[];
  groups: ExGuid[];
}
type GroupDeclaration = { objectId: ExGuid; partition: number; blobId?: ExGuid };
type GroupData =
  | { kind: "object"; refs: ExGuid[]; cells: CellId[]; data: Uint8Array }
  | { kind: "excluded" }
  | { kind: "blob"; refs: ExGuid[]; cells: CellId[]; blob: ExGuid };
interface ObjectGroup {
  declarations: GroupDeclaration[];
  data: GroupData[];
}

export interface DataElementPackage {
  storageIndexes: Map<ExGuid, StorageIndex>;
  storageManifests: Map<ExGuid, { schema: string; roots: Map<ExGuid, CellId> }>;
  cellManifests: Map<ExGuid, ExGuid>;
  revisionManifests: Map<ExGuid, RevisionManifest>;
  objectGroups: Map<ExGuid, ObjectGroup>;
  blobs: Map<ExGuid, Uint8Array>;
  fragmentCount: number;
}

function parseDataElementPackage(r: ByteReader): DataElementPackage {
  expectHeader(r, T.DataElementPackage);
  if (r.u8() !== 0) throw new OneNoteFormatError("Invalid data element package padding.");
  const pkg: DataElementPackage = {
    storageIndexes: new Map(),
    storageManifests: new Map(),
    cellManifests: new Map(),
    revisionManifests: new Map(),
    objectGroups: new Map(),
    blobs: new Map(),
    fragmentCount: 0,
  };
  while (!hasEnd8(r, T.DataElementPackage)) {
    expectHeader(r, T.DataElement);
    const id = readExGuid(r);
    readSerial(r);
    const type = r.compactU64();
    switch (type) {
      case 0x01:
        pkg.storageIndexes.set(id, parseStorageIndex(r));
        break;
      case 0x02: {
        expectHeader(r, T.StorageManifest);
        const schema = r.guid();
        const roots = new Map<ExGuid, CellId>();
        while (!hasEnd8(r, T.DataElement)) {
          expectHeader(r, T.StorageManifestRoot);
          const root = readExGuid(r);
          roots.set(root, readCellId(r));
        }
        expectEnd8(r, T.DataElement);
        pkg.storageManifests.set(id, { schema, roots });
        break;
      }
      case 0x03:
        expectHeader(r, T.CellManifest);
        pkg.cellManifests.set(id, readExGuid(r));
        expectEnd8(r, T.DataElement);
        break;
      case 0x04:
        pkg.revisionManifests.set(id, parseRevisionManifest(r));
        break;
      case 0x05:
        pkg.objectGroups.set(id, parseObjectGroup(r));
        break;
      case 0x06: {
        // Data element fragments: skip their payload (fragmented elements are not reassembled)
        expectHeader(r, T.DataElementFragment);
        readExGuid(r);
        const size = r.compactU64();
        r.compactU64();
        r.compactU64();
        r.skip(size);
        pkg.fragmentCount++;
        break;
      }
      case 0x0a: {
        expectHeader(r, T.ObjectDataBlob);
        const size = r.compactU64();
        pkg.blobs.set(id, r.bytes(size));
        expectEnd8(r, T.DataElement);
        break;
      }
      default:
        throw new OneNoteFormatError(`Unknown data element type 0x${type.toString(16)}.`);
    }
  }
  expectEnd8(r, T.DataElementPackage);
  return pkg;
}

function parseStorageIndex(r: ByteReader): StorageIndex {
  const idx: StorageIndex = { cellMappings: new Map(), revisionMappings: new Map() };
  while (!hasEnd8(r, T.DataElement)) {
    const hdr = readHeader(r);
    if (hdr.type === T.StorageIndexManifestMapping) {
      readExGuid(r);
      readSerial(r);
    } else if (hdr.type === T.StorageIndexCellMapping) {
      const cellId = readCellId(r);
      const id = readExGuid(r);
      const serial = readSerial(r);
      idx.cellMappings.set(cellId, { cellId, id, serial });
    } else if (hdr.type === T.StorageIndexRevisionMapping) {
      const id = readExGuid(r);
      const revision = readExGuid(r);
      const serial = readSerial(r);
      idx.revisionMappings.set(id, { revision, serial });
    } else {
      throw new OneNoteFormatError(`Unexpected storage index entry 0x${hdr.type.toString(16)}.`);
    }
  }
  expectEnd8(r, T.DataElement);
  return idx;
}

function parseRevisionManifest(r: ByteReader): RevisionManifest {
  expectHeader(r, T.RevisionManifest);
  const m: RevisionManifest = { revId: readExGuid(r), baseRevId: readExGuid(r), roots: [], groups: [] };
  while (!hasEnd8(r, T.DataElement)) {
    const hdr = readHeader(r);
    if (hdr.type === T.RevisionManifestRoot) m.roots.push({ rootId: readExGuid(r), objectId: readExGuid(r) });
    else if (hdr.type === T.RevisionManifestGroupReference) m.groups.push(readExGuid(r));
    else throw new OneNoteFormatError(`Unexpected revision manifest entry 0x${hdr.type.toString(16)}.`);
  }
  expectEnd8(r, T.DataElement);
  return m;
}

function parseObjectGroup(r: ByteReader): ObjectGroup {
  expectHeader(r, T.ObjectGroupDeclaration);
  const declarations: GroupDeclaration[] = [];
  while (!hasEnd8(r, T.ObjectGroupDeclaration)) {
    const hdr = readHeader(r);
    if (hdr.type === T.ObjectGroupObject) {
      const objectId = readExGuid(r);
      const partition = r.compactU64();
      r.compactU64(); // data size
      r.compactU64(); // object reference count
      r.compactU64(); // cell reference count
      declarations.push({ objectId, partition });
    } else if (hdr.type === T.ObjectGroupDataBlob) {
      const objectId = readExGuid(r);
      const blobId = readExGuid(r);
      const partition = r.compactU64();
      r.compactU64();
      r.compactU64();
      declarations.push({ objectId, partition, blobId });
    } else {
      throw new OneNoteFormatError(`Unexpected object group declaration 0x${hdr.type.toString(16)}.`);
    }
  }
  expectEnd8(r, T.ObjectGroupDeclaration);

  let hdr = readHeader(r);
  if (hdr.type === T.ObjectGroupMetadataBlock) {
    while (!hasEnd8(r, T.ObjectGroupMetadataBlock)) {
      expectHeader(r, T.ObjectGroupMetadata);
      r.compactU64();
    }
    expectEnd8(r, T.ObjectGroupMetadataBlock);
    hdr = readHeader(r);
  }
  if (hdr.type !== T.ObjectGroupData) throw new OneNoteFormatError("Object group data is missing.");
  const data: GroupData[] = [];
  while (!hasEnd8(r, T.ObjectGroupData)) {
    const h = readHeader(r);
    if (h.type === T.ObjectGroupDataExcluded) {
      readExGuidArray(r);
      readCellIdArray(r);
      r.compactU64();
      data.push({ kind: "excluded" });
    } else if (h.type === T.ObjectGroupDataObject) {
      const refs = readExGuidArray(r);
      const cells = readCellIdArray(r);
      const size = r.compactU64();
      data.push({ kind: "object", refs, cells, data: r.bytes(size) });
    } else if (h.type === T.ObjectGroupBlobReference) {
      const refs = readExGuidArray(r);
      const cells = readCellIdArray(r);
      data.push({ kind: "blob", refs, cells, blob: readExGuid(r) });
    } else {
      throw new OneNoteFormatError(`Unexpected object group data 0x${h.type.toString(16)}.`);
    }
  }
  expectEnd8(r, T.ObjectGroupData);
  expectEnd8(r, T.DataElement);
  return { declarations, data };
}

// ─── Property sets ([MS-ONESTORE] 2.6) ───────────────────────────────────────

export type PropValue =
  | { t: "empty" }
  | { t: "bool"; v: boolean }
  | { t: "u8" | "u16" | "u32" | "u64"; v: number }
  | { t: "bytes"; v: Uint8Array }
  | { t: "oid" }
  | { t: "oids"; n: number }
  | { t: "osid" }
  | { t: "osids"; n: number }
  | { t: "ctx" }
  | { t: "ctxs"; n: number }
  | { t: "values"; id: number; sets: PropertySet[] }
  | { t: "set"; v: PropertySet };

export interface PropertySet {
  /** Property id (low 26 bits) → value, in file order. */
  entries: [number, PropValue][];
}

const MAX_PROP_DEPTH = 32;

function parsePropertySet(r: ByteReader, depth = 0): PropertySet {
  if (depth > MAX_PROP_DEPTH) throw new OneNoteFormatError("Property set nesting is too deep.");
  const count = r.u16();
  const ids: number[] = [];
  for (let i = 0; i < count; i++) ids.push(r.u32());
  const entries: [number, PropValue][] = [];
  for (const raw of ids) {
    const type = (raw >>> 26) & 0x1f;
    const id = raw & 0x3ffffff;
    let v: PropValue;
    switch (type) {
      case 0x1:
        v = { t: "empty" };
        break;
      case 0x2:
        v = { t: "bool", v: raw >>> 31 === 1 };
        break;
      case 0x3:
        v = { t: "u8", v: r.u8() };
        break;
      case 0x4:
        v = { t: "u16", v: r.u16() };
        break;
      case 0x5:
        v = { t: "u32", v: r.u32() };
        break;
      case 0x6:
        v = { t: "u64", v: r.u64() };
        break;
      case 0x7:
        v = { t: "bytes", v: r.bytes(r.u32()) };
        break;
      case 0x8:
        v = { t: "oid" };
        break;
      case 0x9:
        v = { t: "oids", n: r.u32() };
        break;
      case 0xa:
        v = { t: "osid" };
        break;
      case 0xb:
        v = { t: "osids", n: r.u32() };
        break;
      case 0xc:
        v = { t: "ctx" };
        break;
      case 0xd:
        v = { t: "ctxs", n: r.u32() };
        break;
      case 0x10: {
        const n = r.u32();
        if (n > r.remaining) throw new OneNoteFormatError("Invalid property value array length.");
        const innerId = r.u32() & 0x3ffffff;
        const sets: PropertySet[] = [];
        for (let i = 0; i < n; i++) sets.push(parsePropertySet(r, depth + 1));
        v = { t: "values", id: innerId, sets };
        break;
      }
      case 0x11:
        v = { t: "set", v: parsePropertySet(r, depth + 1) };
        break;
      default:
        throw new OneNoteFormatError(`Unknown property type 0x${type.toString(16)}.`);
    }
    entries.push([id, v]);
  }
  return { entries };
}

function countObjectRefs(values: Iterable<PropValue>): number {
  let n = 0;
  for (const v of values) {
    if (v.t === "oid") n += 1;
    else if (v.t === "oids") n += v.n;
    else if (v.t === "values") for (const s of v.sets) n += countObjectRefs(s.entries.map((e) => e[1]));
  }
  return n;
}

// ─── Object spaces, revisions, objects ([MS-ONESTORE] 2.7 / 2.8) ─────────────

export interface OneObject {
  id: ExGuid;
  jcid: number;
  props: PropertySet;
  /** Compact IDs of the object reference stream, resolved to extended GUIDs (same order). */
  objectRefs: (ExGuid | null)[];
  /** Referenced object spaces (other cells), in stream order. */
  spaceRefs: CellId[];
  fileData: Uint8Array | null;
}

export interface ObjectSpace {
  cellId: CellId;
  contentRoot: ExGuid | null;
  metadataRoot: ExGuid | null;
  objects: Map<ExGuid, OneObject>;
}

export interface OneStore {
  schema: string;
  dataRoot: ObjectSpace;
  spaces: Map<CellId, ObjectSpace>;
  fragmentCount: number;
}

function readObjectPropSet(data: Uint8Array): {
  oids: number[];
  osids: number[];
  ctxids: number[];
  props: PropertySet;
} {
  const r = new ByteReader(data);
  const readCompactIds = (count: number) => {
    if (count * 4 > r.remaining) throw new OneNoteFormatError("Invalid compact ID stream length.");
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(r.u32());
    return out;
  };
  const h1 = r.u32();
  const oids = readCompactIds(h1 & 0xffffff);
  let osids: number[] = [];
  let ctxids: number[] = [];
  if (!(h1 >>> 31)) {
    const h2 = r.u32();
    osids = readCompactIds(h2 & 0xffffff);
    if ((h2 >>> 30) & 1) {
      const h3 = r.u32();
      ctxids = readCompactIds(h3 & 0xffffff);
    }
  }
  return { oids, osids, ctxids, props: parsePropertySet(r) };
}

function buildObject(
  id: ExGuid,
  spaceId: ExGuid,
  partitions: Map<number, GroupData>,
  pkg: DataElementPackage,
): OneObject | null {
  const meta = partitions.get(4);
  const body = partitions.get(1);
  if (!meta || meta.kind !== "object" || !body || body.kind !== "object") return null;
  const jcid = new ByteReader(meta.data).u32();
  const ps = readObjectPropSet(body.data);
  // FSSHTTPB carries the referenced object IDs positionally: the i-th compact ID maps to refs[i]
  const objectRefs = ps.oids.map((_, i) => body.refs[i] ?? null);
  const spaceRefs = body.cells.filter((c) => cellParts(c)[1] !== spaceId);
  const filePart = partitions.get(2);
  const fileData = filePart && filePart.kind === "blob" ? pkg.blobs.get(filePart.blob) ?? null : null;
  return { id, jcid, props: ps.props, objectRefs, spaceRefs, fileData };
}

function resolveRevisionManifestId(pkg: DataElementPackage, idx: StorageIndex, id: ExGuid): ExGuid | null {
  const mapped = idx.revisionMappings.get(id)?.revision;
  if (mapped) return mapped;
  return pkg.revisionManifests.has(id) ? id : null;
}

function parseObjectSpace(pkg: DataElementPackage, idx: StorageIndex, cellId: CellId): ObjectSpace {
  const mapping = idx.cellMappings.get(cellId);
  const space: ObjectSpace = { cellId, contentRoot: null, metadataRoot: null, objects: new Map() };
  if (!mapping) return space;
  const [, spaceId] = cellParts(cellId);
  const cellRevision = pkg.cellManifests.get(mapping.id);
  let revId =
    (cellRevision ? resolveRevisionManifestId(pkg, idx, cellRevision) : null) ??
    resolveRevisionManifestId(pkg, idx, mapping.id) ??
    [...idx.revisionMappings.values()].find((m) => m.serial && m.serial === mapping.serial)?.revision ??
    null;
  const visited = new Set<ExGuid>();
  // Newest revision first; base revisions only fill in what newer ones did not define
  while (revId && !visited.has(revId)) {
    visited.add(revId);
    const manifest = pkg.revisionManifests.get(revId);
    if (!manifest) break;
    for (const root of manifest.roots) {
      const [g, v] = root.rootId.split("|");
      if (g !== REVISION_ROLE_GUID) continue;
      if (v === "1" && !space.contentRoot) space.contentRoot = root.objectId;
      if (v === "2" && !space.metadataRoot) space.metadataRoot = root.objectId;
    }
    for (const groupId of manifest.groups) {
      const group = pkg.objectGroups.get(groupId);
      if (!group || group.declarations.length !== group.data.length) continue;
      const byObject = new Map<ExGuid, Map<number, GroupData>>();
      group.declarations.forEach((d, i) => {
        if (!byObject.has(d.objectId)) byObject.set(d.objectId, new Map());
        byObject.get(d.objectId)!.set(d.partition, group.data[i]);
      });
      for (const [objectId, partitions] of byObject) {
        if (space.objects.has(objectId)) continue;
        const obj = buildObject(objectId, spaceId, partitions, pkg);
        if (obj) space.objects.set(objectId, obj);
      }
    }
    revId = manifest.baseRevId !== NIL_EXGUID ? resolveRevisionManifestId(pkg, idx, manifest.baseRevId) : null;
  }
  return space;
}

/** Parses an alternative-packaging `.one` file into its object spaces. */
export function parseOneStore(bytes: Uint8Array): OneStore {
  if (bytes.length < 72) throw new OneNoteFormatError("Not a OneNote section file.");
  const r = new ByteReader(bytes);
  const fileType = r.guid();
  r.guid(); // file
  r.guid(); // legacy file version
  const fileFormat = r.guid();
  if (fileFormat !== PACKAGE_STORE_FORMAT_GUID) {
    throw new OneNoteFormatError(
      fileType === ONE_SECTION_FILE_TYPE_GUID
        ? "This is a desktop-format OneNote section; only OneNote for the web / OneDrive downloads are supported so far."
        : "Not a OneNote section file.",
    );
  }
  if (r.u32() !== 0) throw new OneNoteFormatError("Invalid OneNote packaging padding.");
  expectHeader(r, T.OneNotePackaging);
  const storageIndexId = readExGuid(r);
  r.guid(); // cell schema
  const pkg = parseDataElementPackage(r);
  expectEnd16(r, T.OneNotePackaging);

  const idx = pkg.storageIndexes.get(storageIndexId) ?? [...pkg.storageIndexes.values()][0];
  const manifest = [...pkg.storageManifests.values()][0];
  if (!idx || !manifest) throw new OneNoteFormatError("OneNote storage index or manifest is missing.");
  const dataRootCell = manifest.roots.get(DATA_ROOT_CELL_ROOT);
  if (!dataRootCell) throw new OneNoteFormatError("OneNote data root is missing.");
  void HEADER_CELL_ROOT;

  const dataRoot = parseObjectSpace(pkg, idx, dataRootCell);
  const spaces = new Map<CellId, ObjectSpace>();
  const pending: CellId[] = [...dataRoot.objects.values()].flatMap((o) => o.spaceRefs);
  const seen = new Set<CellId>([dataRootCell]);
  while (pending.length > 0) {
    const cell = pending.shift()!;
    if (seen.has(cell)) continue;
    seen.add(cell);
    const mapping = idx.cellMappings.get(cell);
    if (!mapping || mapping.id === NIL_EXGUID) continue;
    const space = parseObjectSpace(pkg, idx, cell);
    spaces.set(cell, space);
    for (const o of space.objects.values()) pending.push(...o.spaceRefs);
  }
  return { schema: manifest.schema, dataRoot, spaces, fragmentCount: pkg.fragmentCount };
}

// ─── Property helpers for the semantic layer ─────────────────────────────────

export function prop(obj: OneObject, id: number): PropValue | undefined {
  return obj.props.entries.find((e) => e[0] === id)?.[1];
}

/** Object reference(s) held by property `id`, resolved through the object's reference stream. */
export function propRefs(obj: OneObject, id: number): ExGuid[] {
  const index = obj.props.entries.findIndex((e) => e[0] === id);
  if (index < 0) return [];
  const value = obj.props.entries[index][1];
  const count = value.t === "oid" ? 1 : value.t === "oids" ? value.n : 0;
  if (count === 0) return [];
  const offset = countObjectRefs(obj.props.entries.slice(0, index).map((e) => e[1]));
  const out: ExGuid[] = [];
  for (let i = offset; i < offset + count; i++) {
    const ref = obj.objectRefs[i];
    if (ref) out.push(ref);
  }
  return out;
}

/** Object space references held by property `id` (osid / osids), in stream order. */
export function propSpaceRefs(obj: OneObject, id: number): CellId[] {
  const index = obj.props.entries.findIndex((e) => e[0] === id);
  if (index < 0) return [];
  const value = obj.props.entries[index][1];
  const count = value.t === "osid" ? 1 : value.t === "osids" ? value.n : 0;
  let offset = 0;
  for (const [, v] of obj.props.entries.slice(0, index)) {
    if (v.t === "osid") offset += 1;
    else if (v.t === "osids") offset += v.n;
  }
  return obj.spaceRefs.slice(offset, offset + count);
}
