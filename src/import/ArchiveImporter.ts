/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { gunzipSync, unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import type { LoadedNotebook, NotebookStore } from "../notebook/NotebookStore";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import { parseNotebookMetadata, parsePageData, serializePageData } from "../notebook/FormatSchema";
import { PdfImporter } from "../pdf/PdfImporter";
import { generateId } from "../utils/id";
import { computeBBox } from "../utils/math";
import { joinVaultPath, sanitizeFilename, sanitizeVaultPath } from "../utils/sanitize";
import type { Stroke, StrokePoint } from "../types/ink";
import type { HandwritingIndex, NotebookMetadata, PageData, PageOrientation, PageTemplateConfig } from "../types/notebook";
import { parsePlist, type PlistValue } from "./PlistParser";
import { importOneNoteSection } from "./onenote/OneNoteImporter";
import { convertNoteshelfAnnotations, type NoteshelfPageConversion } from "./NoteshelfAnnotations";
import {
  createDocumentNotebook,
  imageSize,
  layoutFlow,
  pictureFile,
  unshownPicturesNote,
  type AttachFn,
  type FlowBlock,
  type PageSpec,
} from "./DocumentFlow";
import { markdownToBlocks } from "./MarkdownImport";
import { latexToBlocks } from "./LatexImport";
import { isOpenDocument, readOpenDocument } from "./OdfImport";
import { isEpub, readEpub } from "./HtmlImport";
import { isDocx, readDocx } from "./DocxImport";

/** Upper bounds on uncompressed archive contents (guards against zip bombs exhausting memory). */
export const MAX_ARCHIVE_ENTRY_BYTES = 512 * 1024 * 1024;
export const MAX_ARCHIVE_TOTAL_BYTES = 1024 * 1024 * 1024;

/** Largest uncompressed Xournal++ XML accepted (guards against gzip bombs). */
export const MAX_XOPP_XML_BYTES = 256 * 1024 * 1024;

/**
 * Decodes a .xopp/.xoj file: gzip-compressed XML (or plain XML). The gzip footer's declared size
 * is checked before inflating, and fflate never writes past an output buffer of that size, so a
 * crafted file cannot make the importer allocate more than MAX_XOPP_XML_BYTES.
 */
function decodeXournalXml(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (bytes.length < 18) throw new Error("Invalid Xournal++ .xopp file: truncated gzip data.");
    const declared = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 4, true);
    if (declared > MAX_XOPP_XML_BYTES) {
      throw new Error(
        `Xournal++ file is too large to import safely (${Math.round(declared / (1024 * 1024))} MB uncompressed; limit ${MAX_XOPP_XML_BYTES / (1024 * 1024)} MB).`,
      );
    }
    try {
      return strFromU8(gunzipSync(bytes, { out: new Uint8Array(declared) }));
    } catch (err) {
      throw new Error(`Invalid Xournal++ .xopp file: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
  }
  if (bytes.length > MAX_XOPP_XML_BYTES) throw new Error("Xournal++ file is too large to import safely.");
  return strFromU8(bytes);
}

/** Parses Noteshelf's "{{x, y}}, {w, h}}" page rect (note the unbalanced braces). */
function parseNoteshelfRect(raw: string): { width: number; height: number } | null {
  const nums = raw.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 4 || !(nums[2] > 0) || !(nums[3] > 0)) return null;
  return { width: nums[2], height: nums[3] };
}

function isPlistDict(v: PlistValue | undefined): v is { [key: string]: PlistValue } {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array);
}

/** Environment-independent base64 encoder (works in Obsidian and in Node tests). */
function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + alphabet[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63] + "==";
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + "=";
  }
  return out;
}

/** True when the first 8 KB contain NUL bytes, i.e. the file is binary rather than text. */
function looksBinary(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, 8192);
  for (let i = 0; i < end; i++) if (bytes[i] === 0) return true;
  return false;
}

function xmlAttr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrs);
  return m ? m[1] ?? m[2] : undefined;
}

/** The attributes and content of every closed <name> element, found in one forward pass. */
function* xmlElements(xml: string, name: string): Generator<[attrs: string, body: string]> {
  const open = new RegExp(`<${name}\\b`, "gi");
  const close = new RegExp(`</${name}>`, "gi");
  while (open.exec(xml)) {
    const gt = xml.indexOf(">", open.lastIndex);
    if (gt < 0) return;
    close.lastIndex = gt + 1;
    const end = close.exec(xml);
    if (!end) return; // nothing later can be closed either
    yield [xml.slice(open.lastIndex, gt), xml.slice(gt + 1, end.index)];
    open.lastIndex = close.lastIndex;
  }
}

/** The largest size with the picture's own shape that fits the box (the whole box when unknown). */
function fitInside(data: Uint8Array, width: number, height: number): { width: number; height: number } {
  const size = imageSize(data);
  if (!size) return { width, height };
  const k = Math.min(width / size.width, height / size.height);
  return { width: size.width * k, height: size.height * k };
}

function audioFiles(keys: readonly string[]): string[] {
  return keys.filter((k) => /\.(m4a|mp3|wav|ogg|webm|opus)$/i.test(k)).sort();
}

/** Previews an app stores beside the real content, told by their path. */
const PREVIEW_PATH = /thumb|preview|cover-shelf-image/i;

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Xournal's legacy named pen colors. */
const XOURNAL_NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  blue: "#3333cc",
  red: "#ff0000",
  green: "#008000",
  gray: "#808080",
  lightblue: "#00c0ff",
  lightgreen: "#00ff00",
  magenta: "#ff00ff",
  orange: "#ff8000",
  yellow: "#ffff00",
  white: "#ffffff",
};

/** Converts Xournal++ colors (`#RRGGBBAA`, `#RRGGBB` or legacy names) to `#rrggbb` + alpha. */
function parseXournalColor(raw: string): { hex: string; alpha: number } {
  const value = raw.trim().toLowerCase();
  const named = XOURNAL_NAMED_COLORS[value];
  if (named) return { hex: named, alpha: 1 };
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(value);
  if (!m) return { hex: "#000000", alpha: 1 };
  return { hex: `#${m[1]}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
}

/** Maps a Xournal++ <background> element to the closest LibreNotes page template. */
function xournalBackgroundTemplate(bgAttrs: string): PageTemplateConfig {
  const style = (xmlAttr(bgAttrs, "style") ?? "plain").toLowerCase();
  const { hex } = parseXournalColor(xmlAttr(bgAttrs, "color") ?? "#ffffffff");
  const isWhite = hex === "#ffffff";
  const base: PageTemplateConfig = {
    kind: "blank",
    paperTint: isWhite ? "white" : "custom",
    ...(isWhite ? {} : { customPaperColor: hex }),
  };
  switch (style) {
    case "lined":
    case "ruled":
      return { ...base, kind: "ruled-college" };
    case "graph":
      return { ...base, kind: "grid-5mm" };
    case "isograph":
      return { ...base, kind: "isometric" };
    case "dotted":
    case "isodotted":
      return { ...base, kind: "dot-grid" };
    case "staves":
      return { ...base, kind: "music-staff" };
    default:
      return base;
  }
}

function isJsonObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** LibreNotes' own page format (strokes carry a `style`), as opposed to other apps' flat stroke JSON. */
function isNativePage(page: Record<string, unknown>): boolean {
  const strokes = Array.isArray(page.strokes) ? page.strokes : [];
  if (strokes.length > 0) return strokes.some((s) => isJsonObject(s) && isJsonObject(s.style));
  return typeof page.formatVersion === "number" || Array.isArray(page.elements);
}

/** Page files of a .librenote archive in notebook order; pages the notebook doesn't list come last. */
function orderedPageKeys(keys: readonly string[], files: Record<string, Uint8Array>, meta: NotebookMetadata): string[] {
  const rest = new Set(
    keys
      .filter((k) => k.startsWith("pages/") && k.endsWith(".ink"))
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
  );
  const ordered: string[] = [];
  let byId: Map<string, string> | null = null;
  for (const id of meta.pageOrder) {
    let key: string | undefined = `pages/${meta.pageFiles[id] ?? ""}`;
    if (!rest.has(key)) {
      // The file was renamed: find it by the page id inside
      byId ??= new Map([...rest].map((k) => [parsePageData(strFromU8(files[k])).data.id, k]));
      key = byId.get(id);
    }
    if (key && rest.delete(key)) ordered.push(key);
  }
  return [...ordered, ...rest];
}

/** Recognized-handwriting index of a .librenote archive; malformed entries are dropped. */
function readHandwritingPages(data: Uint8Array | undefined): HandwritingIndex["pages"] | null {
  if (!data) return null;
  try {
    const raw: unknown = JSON.parse(strFromU8(data));
    if (!isJsonObject(raw) || !isJsonObject(raw.pages)) return null;
    const pages: HandwritingIndex["pages"] = {};
    for (const [id, regions] of Object.entries(raw.pages)) {
      if (!Array.isArray(regions)) continue;
      pages[id] = regions.filter((r): r is HandwritingIndex["pages"][string][number] => isJsonObject(r) && typeof r.text === "string");
    }
    return pages;
  } catch {
    return null;
  }
}

export interface ImportReport {
  notebook: LoadedNotebook;
  detectedFormat:
    | "librenote-archive"
    | "pdf"
    | "finenotes-json"
    | "noteshelf-archive"
    | "goodnotes-archive"
    | "notability-archive"
    | "samsung-notes-archive"
    | "onenote-archive"
    | "onenote-section"
    | "generic-archive"
    | "xournalpp"
    | "image"
    | "markdown"
    | "latex"
    | "opendocument"
    | "epub"
    | "docx";
  importedPages: number;
  importedAudioCount: number;
  /** How much of the source remained structurally editable after migration. */
  preservation: "lossless" | "editable-ink" | "flattened" | "partial";
  importedEditableStrokeCount: number;
  flattenedItemCount: number;
  notes: string[];
}

/**
 * Portable Archive Exporter & Multi-Format Importer.
 *
 * Supports:
 * - `.librenote` (lossless open ZIP bundle containing `notebook.json`, `pages/*.ink`, `attachments/`, `audio/`, `index/`)
 * - `.pdf` (via `PdfImporter`)
 * - FineNotes-style JSON / `.finenote` vector ink files
 * - `.noteshelf` / `.goodnotes` / `.note` (Notability) ZIP-based archives — extracts embedded PDFs,
 *   page images, and audio recordings cleanly where their formats permit it, without proprietary cloud APIs.
 * - Images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`) & Markdown (`.md`)
 */
export class ArchiveImporter {
  private readonly pdfImporter = new PdfImporter();

  /**
   * Exports an entire LibreNotes notebook into a portable `.librenote` open ZIP archive.
   */
  async exportLibreNoteArchive(
    fs: FileSystemAdapter,
    notebookDir: string,
  ): Promise<Uint8Array> {
    const entries: Record<string, Uint8Array> = {};

    const collect = async (dir: string, relPrefix: string): Promise<void> => {
      const listed = await fs.list(dir);
      for (const file of listed.files) {
        const name = file.split("/").pop() ?? "";
        if (name.startsWith(".")) continue;
        const key = relPrefix ? `${relPrefix}/${name}` : name;
        entries[key] = await fs.readBinary(file);
      }
      for (const sub of listed.folders) {
        const name = sub.split("/").pop() ?? "";
        if (name.startsWith(".")) continue; // Exclude .recovery / .history / .trash
        await collect(sub, relPrefix ? `${relPrefix}/${name}` : name);
      }
    };

    await collect(notebookDir, "");
    return zipSync(entries, { level: 6 });
  }

  /**
   * Auto-detects format by filename & content signature and imports into the user's vault.
   */
  async importFile(
    store: NotebookStore,
    fs: FileSystemAdapter,
    filename: string,
    bytes: Uint8Array,
    folder = "",
  ): Promise<ImportReport> {
    // Remember the folder this import creates, so a failed import doesn't leave half a notebook
    const created: string[] = [];
    const tracked = Object.create(store) as NotebookStore;
    tracked.createNotebook = async (opts) => {
      const parent = joinVaultPath(store.getNotebooksRoot(), opts.folder ? sanitizeVaultPath(opts.folder) : "");
      const nameOf = (path: string): string => (path.split("/").pop() ?? "").toLowerCase();
      const before = new Set((await fs.exists(parent)) ? (await fs.list(parent)).folders.map(nameOf) : []);
      const loaded = await store.createNotebook(opts);
      // A folder that was already there may hold the user's own files: never remove that one
      if (!before.has(nameOf(loaded.handle.dirPath))) created.push(loaded.handle.dirPath);
      return loaded;
    };
    try {
      return await this.importInto(tracked, fs, filename, bytes, folder);
    } catch (err) {
      for (const dir of created) {
        try {
          await fs.rmdir(dir, true);
        } catch {
          // The import error matters more than the leftover folder
        }
      }
      throw err;
    }
  }

  private async importInto(
    store: NotebookStore,
    fs: FileSystemAdapter,
    filename: string,
    bytes: Uint8Array,
    folder: string,
  ): Promise<ImportReport> {
    const lower = filename.toLowerCase();
    const baseName = sanitizeFilename(filename.replace(/\.[^.]+$/, ""), "Imported Notebook");

    // 1. PDF
    if (lower.endsWith(".pdf") || this.hasPdfHeader(bytes)) {
      const notebook = await this.pdfImporter.importPdfAsNewNotebook(store, bytes, filename, folder);
      return {
        notebook,
        detectedFormat: "pdf",
        importedPages: notebook.pages.length,
        importedAudioCount: 0,
        preservation: "flattened",
        importedEditableStrokeCount: 0,
        flattenedItemCount: notebook.pages.length,
        notes: [`Imported ${notebook.pages.length} PDF page(s) as annotatable page backgrounds; existing PDF marks are flattened/non-editable.`],
      };
    }

    // 2. ZIP-based archives (.librenote, .noteshelf, .goodnotes, .note, .zip)
    if (this.hasZipHeader(bytes)) {
      return this.importZipArchive(store, fs, filename, baseName, bytes, folder);
    }

    // Proprietary OneNote packages that are not ZIP containers cannot be decoded safely in-browser.
    // Fail explicitly instead of misinterpreting binary data as Markdown.
    // 2b. Native OneNote section (.one)
    if (lower.endsWith(".one")) {
      const result = await importOneNoteSection(store, baseName, bytes, folder);
      return {
        notebook: result.notebook,
        detectedFormat: "onenote-section",
        importedPages: result.pages,
        importedAudioCount: 0,
        preservation: "partial",
        importedEditableStrokeCount: result.strokes,
        flattenedItemCount: result.images + result.files,
        notes: result.notes,
      };
    }
    if (lower.endsWith(".onepkg")) {
      throw new Error("OneNote notebook packages (.onepkg) are not supported yet. Import the notebook's sections (.one files) one by one, or export them as PDF.");
    }
    if (/\.(sdocx?|snb)$/i.test(lower)) {
      throw new Error("This Samsung Notes file is not a portable ZIP export. In Samsung Notes, share the note as PDF, then import that file into LibreNotes.");
    }

    // 3. Xournal++ native vector notebook (.xopp is gzip-compressed XML)
    if (lower.endsWith(".xopp")) {
      return this.importXournalpp(store, baseName, bytes, folder);
    }

    // 3b. Images
    if (/\.(png|jpe?g|webp|svg)$/i.test(lower)) {
      const loaded = await store.createNotebook({
        title: baseName,
        folder,
        template: { kind: "blank", paperTint: "white" },
        initialPageCount: 1,
      });
      const picture = pictureFile(bytes, filename);
      const rel = await store.saveAttachment(loaded.handle.dirPath, picture.name, bytes);
      const p1 = loaded.pages[0];
      if (picture.drawable) {
        p1.elements.push({
          id: generateId("img"),
          type: "image",
          src: rel,
          alt: filename,
          x: 36,
          y: 36,
          ...fitInside(bytes, p1.width - 72, p1.height - 72),
          rotation: 0,
          zIndex: 0,
          opacity: 1,
          aspectLocked: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        await store.savePage(loaded.handle, p1, loaded.pages, loaded.index);
      }
      return {
        notebook: loaded,
        detectedFormat: "image",
        importedPages: 1,
        importedAudioCount: 0,
        preservation: picture.drawable ? "flattened" : "partial",
        importedEditableStrokeCount: 0,
        flattenedItemCount: picture.drawable ? 1 : 0,
        notes: [picture.drawable ? `Imported image "${filename}" as Page 1.` : unshownPicturesNote(1)],
      };
    }

    // 4. JSON (FineNotes / raw LibreNotes .ink)
    const text = strFromU8(bytes);
    if (lower.endsWith(".json") || lower.endsWith(".ink") || lower.endsWith(".finenote") || text.trimStart().startsWith("{")) {
      return this.importJsonNotebook(store, baseName, text, folder);
    }

    // 5. LaTeX and Markdown documents — only for real text, never for unrecognized binary files
    if (looksBinary(bytes)) {
      throw new Error(`"${filename}" is not a format LibreNotes can import. Export it as PDF and import that instead.`);
    }
    const isLatex = /\.(tex|latex|ltx)$/i.test(lower) || (!/\.(md|markdown|txt)$/i.test(lower) && /\\(documentclass|begin\{document\})/.test(text));
    const parsed = isLatex ? latexToBlocks(text) : markdownToBlocks(text);
    // The text formats only name their pictures; say so rather than let "0 pictures" pass for complete
    const named = parsed.blocks
      .flatMap((b) => (b.kind === "text" ? b.paras : []))
      .flatMap((p) => p.runs)
      .reduce((n, r) => n + (r.text.match(isLatex ? /\[figure: /g : /\[image: /g)?.length ?? 0), 0);
    const notes = named > 0 ? [`${named} picture(s) are separate files and were not imported; their names are kept in the text.`] : [];
    return this.importDocumentBlocks(store, parsed.title || baseName, folder, parsed.blocks, isLatex ? "latex" : "markdown", filename, notes);
  }

  private async importOpenDocument(store: NotebookStore, baseName: string, files: Record<string, Uint8Array>, folder: string, filename: string): Promise<ImportReport> {
    let doc: ReturnType<typeof readOpenDocument>;
    try {
      doc = readOpenDocument(files);
    } catch (err) {
      throw new Error(`Could not read "${filename}": ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
    const title = doc.title || baseName;
    if (doc.pages) return this.importDocumentBlocks(store, title, folder, doc.pages, "opendocument", filename, doc.notes);
    const blocks = await doc.blocks!(async () => "");
    return this.importDocumentBlocks(store, title, folder, blocks, "opendocument", filename, doc.notes);
  }

  /** Lays out document blocks (Markdown, LaTeX, OpenDocument text) on pages and reports the result. */
  private async importDocumentBlocks(
    store: NotebookStore,
    title: string,
    folder: string,
    blocks: FlowBlock[] | ((attach: AttachFn) => Promise<PageSpec[]>),
    format: "markdown" | "latex" | "opendocument" | "epub" | "docx",
    filename: string,
    extraNotes: string[] = [],
  ): Promise<ImportReport> {
    const unshown: string[] = [];
    const notebook = await createDocumentNotebook(
      store,
      { title, folder, tags: [format === "opendocument" ? "libreoffice" : format === "docx" ? "word" : format, "imported"] },
      (attach) => (typeof blocks === "function" ? blocks(attach) : layoutFlow(blocks, attach)),
      unshown,
    );
    let paragraphs = 0;
    let equations = 0;
    let images = 0;
    let shapes = 0;
    for (const p of notebook.pages) {
      for (const el of p.elements) {
        if (el.type === "image") images++;
        else if (el.type === "shape") shapes++;
        else if (el.type === "text" && el.latex !== undefined) equations++;
        else if (el.type === "text") paragraphs += el.paragraphs?.filter((q) => q.runs.length > 0).length ?? 1;
      }
    }
    const label = { latex: "LaTeX", markdown: "Markdown", opendocument: "LibreOffice", epub: "EPUB", docx: "Word" }[format];
    return {
      notebook,
      detectedFormat: format,
      importedPages: notebook.pages.length,
      importedAudioCount: 0,
      preservation: "partial",
      importedEditableStrokeCount: 0,
      flattenedItemCount: 0,
      notes: [
        `Imported "${filename}" (${label}) onto ${notebook.pages.length} page(s): ${paragraphs} paragraph(s) as editable text, ${equations} equation(s), ${images} picture(s)${shapes ? `, ${shapes} shape(s)` : ""}.`,
        ...(typeof blocks === "function"
          ? ["Slides keep their size and positions; fonts that aren't installed fall back to similar ones."]
          : ["Page layout is reflowed onto A4; fonts and exact spacing are approximated."]),
        ...extraNotes,
        ...(unshown.length > 0 ? [unshownPicturesNote(unshown.length)] : []),
      ],
    };
  }

  private async importZipArchive(
    store: NotebookStore,
    fs: FileSystemAdapter,
    filename: string,
    baseName: string,
    bytes: Uint8Array,
    folder: string,
  ): Promise<ImportReport> {
    let files: Record<string, Uint8Array>;
    let declaredTotal = 0;
    let oversized: string | null = null;
    try {
      // First pass reads only the entry list, so an oversized archive is rejected before any copying.
      unzipSync(bytes, {
        filter: (entry) => {
          // Stored entries are copied by their compressed size, whatever original size they claim
          const size = Math.max(entry.size, entry.originalSize);
          declaredTotal += size;
          if (size > MAX_ARCHIVE_ENTRY_BYTES || declaredTotal > MAX_ARCHIVE_TOTAL_BYTES) oversized ??= entry.name;
          return false;
        },
      });
      files = oversized === null ? unzipSync(bytes) : {};
    } catch (err) {
      throw new Error(
        `Invalid or corrupted ZIP archive "${filename}": ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
    if (oversized !== null) {
      throw new Error(
        `Archive "${filename}" is too large to import safely (entry "${String(oversized)}"; limit ${Math.round(
          MAX_ARCHIVE_TOTAL_BYTES / (1024 * 1024),
        )} MB uncompressed).`,
      );
    }

    const keys = Object.keys(files).filter((k) => !k.endsWith("/") && !k.includes(".."));

    // OpenDocument (LibreOffice / OpenOffice): .odt, .odp, .odg, .ods
    if (isOpenDocument(files)) {
      return this.importOpenDocument(store, baseName, files, folder, filename);
    }

    // EPUB books and Word documents
    if (isEpub(files) && !filename.toLowerCase().endsWith(".librenote")) {
      let book: ReturnType<typeof readEpub>;
      try {
        book = readEpub(files);
      } catch (err) {
        throw new Error(`Could not read "${filename}": ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
      return this.importDocumentBlocks(store, book.title || baseName, folder, book.blocks, "epub", filename, [
        `${book.chapters} chapter(s)${book.author ? ` by ${book.author}` : ""}; each chapter starts on a new page.`,
        ...book.notes,
      ]);
    }
    if (isDocx(files)) {
      let docx: ReturnType<typeof readDocx>;
      try {
        docx = readDocx(files);
      } catch (err) {
        throw new Error(`Could not read "${filename}": ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
      return this.importDocumentBlocks(store, docx.title || baseName, folder, docx.blocks, "docx", filename, docx.notes);
    }

    // Case A: Native .librenote open archive
    if (keys.includes("notebook.json")) {
      const metaRaw = strFromU8(files["notebook.json"]);
      const meta = parseNotebookMetadata(metaRaw, baseName).data;
      const loaded = await store.createNotebook({
        title: meta.title || baseName,
        description: meta.description,
        folder: folder || meta.folder,
        cover: meta.cover,
        pageMode: meta.pageMode,
        pageSize: meta.defaultPageSize,
        orientation: meta.defaultOrientation,
        template: meta.defaultTemplate,
        tags: meta.tags,
        initialPageCount: 1,
      });

      // Restore attachments, audio, templates
      for (const k of keys) {
        if (k.startsWith("attachments/") || k.startsWith("audio/") || k.startsWith("templates/")) {
          const target = joinVaultPath(loaded.handle.dirPath, k);
          await fs.writeBinary(target, files[k]);
        }
      }

      // Restore .ink pages
      const inkKeys = orderedPageKeys(keys, files, meta);
      let damagedPages = 0;
      if (inkKeys.length > 0) {
        // The placeholder createNotebook wrote would be picked up as an extra page on the next load
        for (const name of Object.values(loaded.handle.metadata.pageFiles)) {
          await fs.remove(joinVaultPath(loaded.handle.dirPath, "pages", name));
        }
        loaded.pages = [];
        loaded.handle.metadata.pageOrder = [];
        loaded.handle.metadata.pageFiles = {};
        let pageNum = 1;
        const usedNames = new Set<string>();
        for (const ik of inkKeys) {
          const parsed = parsePageData(strFromU8(files[ik]), { pageNumber: pageNum });
          parsed.data.pageNumber = pageNum;
          if (parsed.recovered) damagedPages++;
          // Pages are stored flat; nested entries sharing a basename (pages/a/x.ink, pages/b/x.ink)
          // must not overwrite each other, so de-duplicate the sanitized filename.
          const stem = sanitizeFilename((ik.split("/").pop() ?? "").replace(/\.ink$/i, ""), `page-${pageNum}`);
          let fname = `${stem}.ink`;
          for (let n = 2; usedNames.has(fname.toLowerCase()); n++) fname = `${stem}-${n}.ink`;
          usedNames.add(fname.toLowerCase());
          // Two copies of one page must stay two pages
          if (loaded.handle.metadata.pageFiles[parsed.data.id]) parsed.data.id = generateId("pg");
          loaded.pages.push(parsed.data);
          loaded.handle.metadata.pageOrder.push(parsed.data.id);
          loaded.handle.metadata.pageFiles[parsed.data.id] = fname;
          await fs.writeText(joinVaultPath(loaded.handle.dirPath, "pages", fname), serializePageData(parsed.data));
          pageNum++;
        }
      }

      const restored = loaded.handle.metadata;
      restored.audioRecordings = meta.audioRecordings ?? [];
      restored.isFavorite = meta.isFavorite;
      if (meta.isArchived) restored.isArchived = true;
      if (meta.lecture) restored.lecture = meta.lecture;
      if (meta.pdfOutline) restored.pdfOutline = meta.pdfOutline;
      restored.createdAt = meta.createdAt;
      restored.lastPageId =
        meta.lastPageId && restored.pageOrder.includes(meta.lastPageId) ? meta.lastPageId : restored.pageOrder[0];
      const indexed = readHandwritingPages(files["index/handwriting.json"]);
      if (indexed) {
        loaded.index.pages = indexed;
        await store.saveHandwritingIndex(loaded.handle.dirPath, loaded.index);
      }
      await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
      await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);

      return {
        notebook: loaded,
        detectedFormat: "librenote-archive",
        importedPages: loaded.pages.length,
        importedAudioCount: loaded.handle.metadata.audioRecordings.length,
        preservation: damagedPages > 0 ? "partial" : "lossless",
        importedEditableStrokeCount: loaded.pages.reduce((n, p) => n + p.strokes.length, 0),
        flattenedItemCount: 0,
        notes: [
          `Restored native LibreNotes archive with ${loaded.pages.length} page(s).`,
          ...(damagedPages > 0 ? [`${damagedPages} page file(s) were damaged; only what could be read from them was restored.`] : []),
        ],
      };
    }

    // Case B: Noteshelf (.noteshelf), Goodnotes (.goodnotes), or Notability (.note) ZIP archive
    const lower = filename.toLowerCase();
    const detectedFormat: ImportReport["detectedFormat"] = lower.endsWith(".noteshelf")
      ? "noteshelf-archive"
      : lower.endsWith(".goodnotes")
        ? "goodnotes-archive"
        : lower.endsWith(".note")
          ? "notability-archive"
          : /\.(sdocx?|snb)$/i.test(lower)
            ? "samsung-notes-archive"
            : /\.(onepkg|one)$/i.test(lower)
              ? "onenote-archive"
              : "generic-archive";

    // Noteshelf 3: Document.plist lists every page in order, each pointing at a page of an
    // embedded PDF (stored as Templates/<uuid>.ns_pdf). Import that exact order so PDF tabs/links work.
    const noteshelfManifest = keys.find((k) => /(^|\/)Document\.plist$/.test(k));
    if (noteshelfManifest) {
      const report = await this.importNoteshelf3(store, baseName, files, keys, noteshelfManifest, folder);
      if (report) return report;
    }

    const notes: string[] = [];
    // Detect PDFs by content as well as extension (apps store them as .ns_pdf, extension-less, …)
    const pdfKeys = keys.filter((k) => k.toLowerCase().endsWith(".pdf") || this.hasPdfHeader(files[k])).sort();
    const audioKeys = audioFiles(keys);
    const pictureKeys = keys.filter((k) => /\.(png|jpe?g|webp|gif|bmp|svg|heic|tiff?)$/i.test(k) && !/(^|\/)(__MACOSX\/|\._)/.test(k)).sort();
    // Beside a PDF, previews of its pages are common; without one, only thumbnails are left out
    const isPreview = (k: string): boolean => (pdfKeys.length > 0 ? PREVIEW_PATH.test(k) : k.toLowerCase().includes("thumb"));
    const imgKeys = pictureKeys.filter((k) => !isPreview(k));
    const previews = pictureKeys.length - imgKeys.length;

    let loaded: LoadedNotebook;

    if (pdfKeys.length > 0) {
      loaded = await this.pdfImporter.importPdfAsNewNotebook(
        store,
        files[pdfKeys[0]],
        `${baseName}.pdf`,
        folder,
      );
      notes.push(`Extracted primary PDF (${pdfKeys[0]}) from ${detectedFormat}.`);
      for (let i = 1; i < pdfKeys.length; i++) {
        await this.pdfImporter.appendPdfToNotebook(
          store,
          loaded.handle,
          loaded.pages,
          files[pdfKeys[i]],
          pdfKeys[i].split("/").pop() || `doc-${i}.pdf`,
        );
      }
    } else {
      loaded = await store.createNotebook({
        title: baseName,
        folder,
        tags: [detectedFormat.replace("-archive", "")],
        initialPageCount: 1,
      });
    }

    // Pictures get a page each, after the PDF's pages when there is one
    let placed = 0;
    for (let i = 0; i < imgKeys.length; i++) {
      const k = imgKeys[i];
      const picture = pictureFile(files[k], k.split("/").pop() || `page-${i + 1}.png`);
      const rel = await store.saveAttachment(loaded.handle.dirPath, picture.name, files[k]);
      if (!picture.drawable) continue;
      const size = imageSize(files[k]);
      const page =
        placed === 0 && pdfKeys.length === 0
          ? loaded.pages[0]
          : await store.addPage(
              loaded.handle,
              loaded.pages,
              pdfKeys.length === 0
                ? undefined
                : {
                    sizePreset: "a4",
                    orientation: size && size.width > size.height ? "landscape" : "portrait",
                    template: { kind: "blank", paperTint: "white" },
                  },
            );
      page.elements.push({
        id: generateId("img"),
        type: "image",
        src: rel,
        alt: k,
        x: 24,
        y: 24,
        ...fitInside(files[k], page.width - 48, page.height - 48),
        rotation: 0,
        zIndex: 0,
        opacity: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
      placed++;
    }
    if (placed > 0) notes.push(`Extracted ${placed} embedded image(s)${pdfKeys.length > 0 ? " onto pages after the PDF" : ""}.`);
    if (imgKeys.length > placed) notes.push(unshownPicturesNote(imgKeys.length - placed));
    if (previews > 0) notes.push(`${previews} preview or thumbnail picture(s) (by their file or folder name) were left out.`);

    // Extract any embedded audio recordings (e.g. Notability lecture recordings!)
    const audioCount = await this.importAudio(store, loaded, files, audioKeys);
    if (audioCount > 0) {
      notes.push(`Extracted ${audioCount} embedded audio recording(s).`);
    }
    if (pdfKeys.length === 0 && imgKeys.length === 0 && audioKeys.length === 0) {
      notes.push(
        `Archive contained proprietary binary ink not directly decodable; created notebook shell safely. Tip: export as PDF from the source app for complete vector fidelity.`,
      );
    }

    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    return {
      notebook: loaded,
      detectedFormat,
      importedPages: loaded.pages.length,
      importedAudioCount: audioCount,
      preservation: imgKeys.length === placed && (pdfKeys.length > 0 || placed > 0) ? "flattened" : "partial",
      importedEditableStrokeCount: 0,
      flattenedItemCount: pdfKeys.length + placed,
      notes: [
        ...notes,
        "Proprietary ink is preserved as editable strokes only when LibreNotes has a documented decoder for that format; PDF/image content is flattened by design.",
      ],
    };
  }

  private async importAudio(store: NotebookStore, loaded: LoadedNotebook, files: Record<string, Uint8Array>, audioKeys: string[]): Promise<number> {
    let count = 0;
    for (const ak of audioKeys) {
      const ext = ak.split(".").pop()?.toLowerCase() || "m4a";
      await store.saveAudioRecording(
        loaded.handle,
        {
          id: generateId("aud"),
          title: ak.split("/").pop()?.replace(/\.[^.]+$/, "") || `Audio ${count + 1}`,
          mimeType: ext === "m4a" ? "audio/mp4" : `audio/${ext}`,
          createdAt: Date.now(),
          durationMs: 0,
          startPageId: loaded.pages[0].id,
        },
        files[ak],
        ext,
      );
      count++;
    }
    return count;
  }

  /**
   * Imports a Noteshelf 3 archive from its Document.plist manifest. Returns null when the
   * manifest has no usable pages (the generic archive importer then takes over).
   */
  private async importNoteshelf3(
    store: NotebookStore,
    baseName: string,
    files: Record<string, Uint8Array>,
    keys: string[],
    manifestKey: string,
    folder: string,
  ): Promise<ImportReport | null> {
    let manifest: PlistValue;
    try {
      manifest = parsePlist(files[manifestKey]);
    } catch {
      return null;
    }
    const rawPages = isPlistDict(manifest) && Array.isArray(manifest.pages) ? manifest.pages : [];
    const entries = rawPages
      .filter(isPlistDict)
      .map((p) => ({
        pdfName: typeof p.associatedPDFFileName === "string" ? p.associatedPDFFileName : "",
        pageIndex: typeof p.associatedPageIndex === "number" ? Math.floor(p.associatedPageIndex) : 1,
        rotation: typeof p.rotationAngle === "number" ? p.rotationAngle : 0,
        bookmarked: p.isBookmarked === true,
        bookmarkTitle: typeof p.bookmarkTitle === "string" ? p.bookmarkTitle : "",
        bookmarkColor: typeof p.bookmarkColor === "string" ? p.bookmarkColor : "",
        uuid: typeof p.uuid === "string" ? p.uuid : "",
        rect: parseNoteshelfRect(typeof p.pdfKitPageRect === "string" ? p.pdfKitPageRect : ""),
      }))
      .filter((e) => e.pdfName);
    if (entries.length === 0) return null;

    const root = manifestKey.slice(0, manifestKey.length - "Document.plist".length);
    const findFile = (name: string): string | undefined =>
      [`${root}Templates/${name}`, `${root}${name}`].find((k) => files[k]) ?? keys.find((k) => k.endsWith(`/${name}`));

    // Inspect each referenced PDF once (page sizes + navigation links)
    const pdfInfo = new Map<string, { key: string; info: Awaited<ReturnType<PdfImporter["inspectPdf"]>> }>();
    const missing = new Set<string>();
    for (const e of entries) {
      if (pdfInfo.has(e.pdfName) || missing.has(e.pdfName)) continue;
      const key = findFile(e.pdfName);
      if (!key || !this.hasPdfHeader(files[key])) {
        missing.add(e.pdfName);
        continue;
      }
      try {
        pdfInfo.set(e.pdfName, { key, info: await this.pdfImporter.inspectPdf(files[key], e.pdfName) });
      } catch {
        missing.add(e.pdfName);
      }
    }

    const usable = entries.filter((e) => {
      const rec = pdfInfo.get(e.pdfName);
      return rec !== undefined && e.pageIndex >= 1 && e.pageIndex <= rec.info.pageCount;
    });
    if (usable.length === 0) return null;

    const firstInfo = pdfInfo.get(usable[0].pdfName)!.info.pages[usable[0].pageIndex - 1];
    const loaded = await store.createNotebook({
      title: baseName,
      folder,
      orientation: firstInfo.width > firstInfo.height ? "landscape" : "portrait",
      pageSize: "custom",
      template: { kind: "pdf", paperTint: "white" },
      tags: ["noteshelf", "imported"],
      initialPageCount: 1,
    });

    // Save each used PDF once as an attachment
    const relPaths = new Map<string, string>();
    for (const [name, rec] of pdfInfo) {
      const stem = name.replace(/\.ns_pdf$/i, "").replace(/\.pdf$/i, "");
      relPaths.set(name, await store.saveAttachment(loaded.handle.dirPath, `${stem}.pdf`, files[rec.key]));
    }

    // Handwriting, shapes, text boxes and pictures live in per-page SQLite databases
    const resourceKeys = keys.filter((k) => k.startsWith(`${root}Resources/`) && !k.endsWith("/"));
    const findResource = (id: string) => {
      const key = resourceKeys.find((k) => k.slice(k.lastIndexOf("/") + 1).toLowerCase().startsWith(`${id.toLowerCase()}.`));
      return key ? { name: key.slice(key.lastIndexOf("/") + 1), data: files[key] } : undefined;
    };
    const saveImage = (name: string, data: Uint8Array) => store.saveAttachment(loaded.handle.dirPath, name, data);
    let strokeTotal = 0;
    let annotatedPages = 0;
    let stickers = 0;
    let unreadable = 0;
    let unconverted = 0;
    const annotations = new Map<number, NoteshelfPageConversion>();
    for (let i = 0; i < usable.length; i++) {
      const e = usable[i];
      const db = e.uuid ? files[`${root}Annotations/${e.uuid}`] : undefined;
      if (!db) continue;
      const pi = pdfInfo.get(e.pdfName)!.info.pages[e.pageIndex - 1];
      const shownWidth = pi.viewWidth;
      const scale = shownWidth / (e.rect?.width || 1200);
      try {
        const conv = await convertNoteshelfAnnotations(db, scale, findResource, saveImage, (data, widthPx) =>
          this.pdfImporter.renderPdfToPng(data, widthPx),
        );
        annotations.set(i, conv);
        strokeTotal += conv.strokes.length;
        stickers += conv.stickers;
        unconverted += conv.skipped;
        if (conv.strokes.length + conv.elements.length > 0) annotatedPages++;
      } catch {
        unreadable++;
      }
    }

    const now = Date.now();
    const specs = usable.map((e, i) => {
      const pi = pdfInfo.get(e.pdfName)!.info.pages[e.pageIndex - 1];
      const orientation: PageOrientation = pi.viewWidth > pi.viewHeight ? "landscape" : "portrait";
      const conv = annotations.get(i);
      return {
        strokes: conv?.strokes,
        elements: conv?.elements,
        sizePreset: "custom" as const,
        orientation,
        customDimensions: { width: pi.viewWidth, height: pi.viewHeight },
        template: { kind: "pdf" as const, paperTint: "white" as const },
        pdfBackground: { pdfPath: relPaths.get(e.pdfName)!, pdfPageNumber: e.pageIndex, rotation: pi.rotation },
        pdfLinks: pi.links.length > 0 ? pi.links : undefined,
        rotation: ((Math.round(e.rotation / 90) * 90) % 360 + 360) % 360,
        bookmark: e.bookmarked
          ? {
              id: generateId("bm"),
              title: e.bookmarkTitle || "Bookmark",
              color: /^[0-9a-f]{6}$/i.test(e.bookmarkColor) ? `#${e.bookmarkColor}` : "#f59e0b",
              createdAt: now,
            }
          : undefined,
      };
    });

    const [first, ...rest] = specs;
    const p1 = loaded.pages[0];
    p1.width = first.customDimensions.width;
    p1.height = first.customDimensions.height;
    p1.orientation = first.orientation;
    p1.sizePreset = "custom";
    p1.template = first.template;
    p1.pdfBackground = first.pdfBackground;
    if (first.pdfLinks) p1.pdfLinks = first.pdfLinks;
    p1.rotation = first.rotation;
    if (first.bookmark) p1.bookmark = first.bookmark;
    if (first.strokes) p1.strokes = first.strokes;
    if (first.elements) p1.elements = first.elements;
    const added = await store.addPagesBatch(loaded.handle, loaded.pages, rest, undefined, { syncMarkdown: false });
    // addPagesBatch does not take page rotation; apply it before the final save
    await store.savePage(loaded.handle, p1, loaded.pages, loaded.index, { syncMarkdown: false });
    for (let i = 0; i < added.length; i++) {
      if (rest[i].rotation) {
        added[i].rotation = rest[i].rotation;
        await store.savePage(loaded.handle, added[i], loaded.pages, loaded.index, { syncMarkdown: false });
      }
    }

    // Shelf cover thumbnail becomes the notebook cover
    const coverKey = keys.find((k) => /cover-shelf-image\.(png|jpe?g)$/i.test(k));
    if (coverKey) {
      const mime = coverKey.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
      loaded.handle.metadata.cover = {
        ...loaded.handle.metadata.cover,
        style: "custom",
        customImageDataUrl: `data:${mime};base64,${bytesToBase64(files[coverKey])}`,
      };
      await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
    }
    const audioCount = await this.importAudio(store, loaded, files, audioFiles(keys));
    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);

    const annotationFiles = keys.filter((k) => k.startsWith(`${root}Annotations/`) && !k.endsWith("/")).length;
    const linkCount = loaded.pages.reduce((n, p) => n + (p.pdfLinks?.length ?? 0), 0);
    const notes = [
      `Imported ${loaded.pages.length} Noteshelf page(s) in their original order from ${pdfInfo.size} embedded PDF(s), with ${linkCount} tab/link hotspot(s).`,
    ];
    const skipped = rawPages.length - usable.length;
    if (skipped > 0) notes.push(`${skipped} page(s) referenced missing or unreadable PDF data and were skipped.`);
    if (annotationFiles > 0) {
      notes.push(`Converted handwriting on ${annotatedPages} page(s): ${strokeTotal} stroke(s) and shape(s) as editable ink.`);
    }
    if (stickers > 0) notes.push(`${stickers} Noteshelf sticker(s) could not be converted.`);
    if (unreadable > 0) notes.push(`${unreadable} annotation file(s) could not be read.`);
    if (unconverted > 0) notes.push(`${unconverted} handwriting, shape or picture annotation(s) in an unknown format were not converted.`);
    if (audioCount > 0) notes.push(`Extracted ${audioCount} embedded audio recording(s).`);
    return {
      notebook: loaded,
      detectedFormat: "noteshelf-archive",
      importedPages: loaded.pages.length,
      importedAudioCount: audioCount,
      preservation: skipped > 0 || stickers > 0 || unreadable > 0 || unconverted > 0 ? "partial" : strokeTotal > 0 ? "editable-ink" : "flattened",
      importedEditableStrokeCount: strokeTotal,
      flattenedItemCount: loaded.pages.length,
      notes,
    };
  }

  private async importXournalpp(
    store: NotebookStore,
    baseName: string,
    bytes: Uint8Array,
    folder: string,
  ): Promise<ImportReport> {
    const xml = decodeXournalXml(bytes);
    if (!/<xournal\b/i.test(xml) || !/<page\b/i.test(xml)) {
      throw new Error("File is not a valid Xournal++ notebook.");
    }

    const pageMatches = [...xmlElements(xml, "page")];
    if (pageMatches.length === 0) throw new Error("File is not a valid Xournal++ notebook.");
    const cutPages = (xml.match(/<page\b/gi)?.length ?? 0) - pageMatches.length;
    const loaded = await store.createNotebook({
      title: baseName,
      folder,
      tags: ["xournalpp", "imported"],
      initialPageCount: 1,
    });

    let strokeCount = 0;
    let skippedText = 0;
    let skippedImages = 0;
    let pdfBackgroundPages = 0;
    let cutStrokes = 0;

    for (let i = 0; i < pageMatches.length; i++) {
      const [pageAttrs, body] = pageMatches[i];
      const width = clampNumber(parseFloat(xmlAttr(pageAttrs, "width") ?? ""), 50, 20000, 595.28);
      const height = clampNumber(parseFloat(xmlAttr(pageAttrs, "height") ?? ""), 50, 20000, 841.89);
      const bgAt = body.search(/<background\b/i);
      const bgEnd = bgAt < 0 ? -1 : body.indexOf(">", bgAt);
      const bgTag = bgEnd < 0 ? "" : body.slice(bgAt + "<background".length, bgEnd);
      if ((xmlAttr(bgTag, "type") ?? "").toLowerCase() === "pdf") pdfBackgroundPages++;
      const template = xournalBackgroundTemplate(bgTag);
      const orientation = width > height ? "landscape" : "portrait";

      let page: PageData;
      if (i === 0) {
        page = loaded.pages[0];
        page.width = width;
        page.height = height;
        page.sizePreset = "custom";
        page.orientation = orientation;
        page.template = template;
      } else {
        page = await store.addPage(loaded.handle, loaded.pages, {
          sizePreset: "custom",
          orientation,
          customDimensions: { width, height },
          template,
        });
      }

      skippedText += (body.match(/<(text|teximage)\b/gi) ?? []).length;
      skippedImages += (body.match(/<image\b/gi) ?? []).length;

      const now = Date.now();
      cutStrokes += body.match(/<stroke\b/gi)?.length ?? 0;
      for (const [attrs, data] of xmlElements(body, "stroke")) {
        cutStrokes--;
        const tool = (xmlAttr(attrs, "tool") ?? "pen").toLowerCase();
        const { hex, alpha } = parseXournalColor(xmlAttr(attrs, "color") ?? "black");
        // `width` holds the base width, optionally followed by per-point pressure widths
        const baseWidth = clampNumber(parseFloat((xmlAttr(attrs, "width") ?? "").trim().split(/\s+/)[0]), 0.2, 200, 1.41);
        const nums = data.trim().split(/\s+/).map(Number);
        const pts: StrokePoint[] = [];
        for (let j = 0; j + 1 < nums.length; j += 2) {
          if (!Number.isFinite(nums[j]) || !Number.isFinite(nums[j + 1])) continue;
          pts.push({ x: nums[j], y: nums[j + 1], pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: now + j / 2 });
        }
        if (pts.length < 2) continue;
        const isHighlighter = tool === "highlighter";
        page.strokes.push({
          id: generateId("str"),
          points: pts,
          style: {
            brush: isHighlighter ? "highlighter-round" : "ballpoint",
            width: baseWidth,
            color: hex,
            // Xournal++ always draws highlighters translucent, even with an opaque color
            opacity: isHighlighter ? Math.min(alpha, 0.5) : Math.max(0.05, alpha),
            smoothing: 0,
            pressureSensitivity: 0,
            tiltSensitivity: 0,
          },
          bbox: computeBBox(pts, baseWidth * 1.5),
          createdAt: now,
          layer: isHighlighter ? "under-ink" : "ink",
        });
        strokeCount++;
      }
      await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
    }
    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);

    const notes = [
      `Imported ${strokeCount} Xournal++ stroke(s) as editable LibreNotes vector ink across ${loaded.pages.length} page(s).`,
      "Per-point pressure widths are imported at the stroke's base width.",
    ];
    if (skippedText > 0) notes.push(`${skippedText} text/LaTeX object(s) were not converted.`);
    if (skippedImages > 0) notes.push(`${skippedImages} image(s) were not converted.`);
    if (pdfBackgroundPages > 0) {
      notes.push(`${pdfBackgroundPages} page(s) used a PDF background, which is not embedded in .xopp files; import the PDF separately.`);
    }
    if (cutPages > 0 || cutStrokes > 0) {
      notes.push(`The file is damaged or cut off: ${cutPages} page(s) and ${cutStrokes} stroke(s) could not be read.`);
    }
    const lossy = skippedText > 0 || skippedImages > 0 || pdfBackgroundPages > 0 || cutPages > 0 || cutStrokes > 0;
    return {
      notebook: loaded,
      detectedFormat: "xournalpp",
      importedPages: loaded.pages.length,
      importedAudioCount: 0,
      preservation: lossy ? "partial" : "editable-ink",
      importedEditableStrokeCount: strokeCount,
      flattenedItemCount: 0,
      notes,
    };
  }

  private async importJsonNotebook(
    store: NotebookStore,
    baseName: string,
    rawText: string,
    folder: string,
  ): Promise<ImportReport> {
    let json: unknown;
    try {
      json = JSON.parse(rawText);
    } catch {
      throw new Error("File is not valid JSON.");
    }
    if (!isJsonObject(json)) throw new Error("This JSON file has no note pages.");
    const parsed = json;
    const rawPages = (Array.isArray(parsed.pages) ? parsed.pages : [parsed]).filter(isJsonObject);
    if (rawPages.length === 0) throw new Error("This JSON file has no note pages.");

    const loaded = await store.createNotebook({
      title: typeof parsed.title === "string" ? parsed.title : baseName,
      folder,
      tags: ["imported"],
      initialPageCount: 1,
    });

    let missingFiles = false;
    for (let i = 0; i < rawPages.length; i++) {
      const page = i === 0 ? loaded.pages[0] : await store.addPage(loaded.handle, loaded.pages);
      const rp = rawPages[i];
      if (isNativePage(rp)) {
        // A LibreNotes page (.ink): styles, text boxes and shapes come along as they are
        const native = parsePageData(JSON.stringify(rp)).data;
        if (native.pdfBackground) {
          missingFiles = true;
          delete native.pdfBackground;
          delete native.pdfLinks;
          if (native.template.kind === "pdf") native.template = { ...native.template, kind: "blank" };
        }
        if (native.elements.some((el) => el.type === "image" && !el.src.startsWith("data:"))) missingFiles = true;
        Object.assign(page, native, { id: page.id, pageNumber: page.pageNumber });
        await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
        continue;
      }
      const rawStrokes = Array.isArray(rp.strokes) ? rp.strokes : [];

      const converted: Stroke[] = [];
      for (const rs of rawStrokes) {
        if (!rs || typeof rs !== "object") continue;
        const sObj = rs as Record<string, unknown>;
        const rPts = Array.isArray(sObj.points) ? sObj.points : [];
        const pts: StrokePoint[] = [];
        for (const p of rPts) {
          if (Array.isArray(p) && p.length >= 2) {
            pts.push({
              x: Number(p[0]) || 0,
              y: Number(p[1]) || 0,
              pressure: p.length >= 3 ? Number(p[2]) || 0.5 : 0.5,
              tiltX: 0,
              tiltY: 0,
              timestamp: Date.now(),
            });
          } else if (p && typeof p === "object") {
            const po = p as Record<string, unknown>;
            pts.push({
              x: Number(po.x) || 0,
              y: Number(po.y) || 0,
              pressure: typeof po.pressure === "number" ? po.pressure : typeof po.p === "number" ? po.p : 0.5,
              tiltX: typeof po.tiltX === "number" ? po.tiltX : 0,
              tiltY: typeof po.tiltY === "number" ? po.tiltY : 0,
              timestamp: typeof po.timestamp === "number" ? po.timestamp : Date.now(),
            });
          }
        }
        if (pts.length === 0) continue;
        const width = typeof sObj.width === "number" ? sObj.width : 2.2;
        const color = typeof sObj.color === "string" ? sObj.color : "#1a1d24";
        const isHl = sObj.tool === "highlighter" || sObj.brush === "highlighter";
        converted.push({
          id: generateId("str"),
          points: pts,
          style: {
            brush: isHl ? "highlighter-chisel" : "fountain",
            width,
            color,
            opacity: isHl ? 0.36 : 1,
            smoothing: 0.35,
            pressureSensitivity: isHl ? 0.1 : 0.65,
            tiltSensitivity: 0.4,
          },
          bbox: computeBBox(pts, width * 1.5),
          createdAt: Date.now(),
          layer: isHl ? "under-ink" : "ink",
        });
      }
      page.strokes = converted;
      await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
    }

    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    return {
      notebook: loaded,
      detectedFormat: "finenotes-json",
      importedPages: loaded.pages.length,
      importedAudioCount: 0,
      preservation: missingFiles ? "partial" : "editable-ink",
      importedEditableStrokeCount: loaded.pages.reduce((n, p) => n + p.strokes.length, 0),
      flattenedItemCount: 0,
      notes: [
        `Imported ${loaded.pages.length} vector ink page(s) from JSON.`,
        ...(missingFiles ? ["Pictures or PDF backgrounds are separate files and are not part of a single page file; export the notebook as .librenote to keep them."] : []),
      ],
    };
  }

  private hasPdfHeader(bytes: Uint8Array): boolean {
    return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  }

  private hasZipHeader(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);
  }
}

export { strToU8 };
