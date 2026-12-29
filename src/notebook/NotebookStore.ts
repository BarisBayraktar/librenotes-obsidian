/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  FORMAT_VERSION,
  resolvePageDimensions,
  type AudioRecordingMeta,
  type HandwritingIndex,
  type NotebookCover,
  type NotebookMetadata,
  type PageData,
  type PageMode,
  type PageOrientation,
  type PageSizePreset,
  type PageTemplateConfig,
  type TrashEntry,
} from "../types/notebook";
import type { FileSystemAdapter } from "./FileSystemAdapter";
import {
  parseNotebookMetadata,
  parsePageData,
  serializePageData,
  type ParseResult,
} from "./FormatSchema";
import {
  applyChanges,
  differsFromBaseline,
  fingerprint,
  mergePageInto,
  META_KEY,
  recordChanges,
  takeBaseline,
  winningChanges,
  type DeviceChanges,
  type ItemChange,
  type PageBaseline,
  seedChanges,
  type WinningChange,
} from "./PageMerge";
import { RecoveryJournal, type JournalRecoveryReport } from "./RecoveryJournal";
import { renderNotebookMarkdown } from "./MarkdownBridge";
import { VersionHistoryManager } from "../history/VersionHistory";
import type { PageElement } from "../types/elements";
import type { Stroke } from "../types/ink";
import { formatPageFilename, generateId, newPageFilename } from "../utils/id";
import { joinVaultPath, sanitizeFilename, sanitizeVaultPath } from "../utils/sanitize";

export interface CreateNotebookOptions {
  title: string;
  folder?: string;
  cover?: Partial<NotebookCover>;
  pageMode?: PageMode;
  pageSize?: PageSizePreset;
  orientation?: PageOrientation;
  template?: PageTemplateConfig;
  tags?: string[];
  /** Optional free-text description ("What is it for?") */
  description?: string;
  initialPageCount?: number;
  /** When true, Page 1 renders the notebook's cover art and writing pages start at Page 2 */
  includeCoverPage?: boolean;
}

export interface NotebookHandle {
  metadata: NotebookMetadata;
  /** Vault-relative directory of the notebook, e.g. "Notebooks/Physics/Astrophysics" */
  dirPath: string;
  /** Vault-relative path to `<Name>.note.md` */
  markdownPath: string;
}

/** This device, when collaboration through a synced vault is on. */
export interface CollabDevice {
  id: string;
  name: string;
  color: string;
}

/** What a device last told the others about itself (`collab/devices/<id>.json`). */
export interface DevicePresence extends CollabDevice {
  lastSeen: number;
  pageId?: string;
}

export interface LoadedNotebook {
  handle: NotebookHandle;
  pages: PageData[];
  index: HandwritingIndex;
  recoveryReport: JournalRecoveryReport;
  warnings: string[];
}

/** Short name for a file's content: the same bytes give the same tag on every device. */
function contentTag(data: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const byte of data) h = Math.imul(h ^ byte, 0x01000193);
  return (h >>> 0).toString(36).padStart(7, "0").slice(-6);
}

/**
 * Vault-backed Notebook Store implementing LibreNotes' open directory layout:
 *
 * ```
 * <notebooksRoot>/<folder>/<Title>/
 * ├── <Title>.note.md         # Obsidian-native entry point (frontmatter, links, recognized text)
 * ├── notebook.json           # Open notebook metadata (cover, page order, audio, tags)
 * ├── pages/
 * │   ├── 001.ink             # Vector strokes + elements (open JSON v1 + checksum)
 * │   └── 002.ink
 * ├── index/
 * │   └── handwriting.json    # Offline handwriting & math OCR search index
 * ├── audio/                  # Synchronized lecture audio recordings
 * ├── attachments/            # Embedded images, imported PDFs, custom stickers
 * ├── templates/              # Custom page backgrounds/templates
 * ├── .history/               # Version snapshots per page
 * └── .trash/                 # Recoverable deleted pages
 * ```
 */
export class NotebookStore {
  public readonly journal: RecoveryJournal;
  public readonly versionHistory: VersionHistoryManager;
  /** Set while collaboration is on */
  public collabDevice: CollabDevice | null = null;
  /**
   * This device's id, also while collaboration is off. Pages that already have change logs keep
   * getting this device's edits in its own log, or turning collaboration on again would undo them.
   */
  public deviceId: string | null = null;

  /** Per open page: its content when last read/written, and the fingerprint of that file (null: never saved cleanly) */
  private readonly baselines = new WeakMap<PageData, PageBaseline & { disk: string | null }>();
  /** Per metadata object: the pages and recordings it has known, to tell "removed here" from "added elsewhere" */
  private readonly knownIds = new WeakMap<NotebookMetadata, { pages: Set<string>; audio: Set<string> }>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly changeLogCache = new Map<string, { stamp: string; log: DeviceChanges }>();

  constructor(
    private readonly fs: FileSystemAdapter,
    private notebooksRoot = "Notebooks",
    maxSnapshotsPerPage = 25,
  ) {
    this.journal = new RecoveryJournal(fs);
    this.versionHistory = new VersionHistoryManager(fs, maxSnapshotsPerPage);
  }

  setNotebooksRoot(root: string): void {
    this.notebooksRoot = sanitizeVaultPath(root) || "Notebooks";
  }

  getNotebooksRoot(): string {
    return this.notebooksRoot;
  }

  /** Folder a notebook really lives in, relative to the notebooks root. */
  private folderOf(dirPath: string): string {
    const parent = dirPath.slice(0, Math.max(0, dirPath.lastIndexOf("/")));
    const prefix = `${this.notebooksRoot}/`;
    return parent.startsWith(prefix) ? parent.slice(prefix.length) : "";
  }

  /** Runs `job` after earlier jobs with the same key, so two saves of one file cannot interleave. */
  private async exclusive<T>(key: string, job: () => Promise<T>): Promise<T> {
    const before = this.locks.get(key) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(job);
    this.locks.set(key, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === run) this.locks.delete(key);
    }
  }

  private remember(page: PageData, raw: string | null): void {
    this.baselines.set(page, { ...takeBaseline(page), disk: raw === null ? null : fingerprint(raw) });
  }

  private rememberIds(metadata: NotebookMetadata): void {
    const known = this.knownIds.get(metadata) ?? { pages: new Set<string>(), audio: new Set<string>() };
    for (const id of metadata.pageOrder) known.pages.add(id);
    for (const rec of metadata.audioRecordings) known.audio.add(rec.id);
    this.knownIds.set(metadata, known);
  }

  /** True when the page changed since it was last read from or written to disk. */
  hasUnsavedChanges(page: PageData): boolean {
    const base = this.baselines.get(page);
    return !base || differsFromBaseline(page, base);
  }

  /** Keeps the raw text of a damaged file before something else is written in its place. */
  private async keepDamagedCopy(dir: string, name: string, raw: string): Promise<void> {
    if (!raw.trim()) return;
    const copy = joinVaultPath(dir, ".recovery", `damaged-${fingerprint(raw).replace(":", "-")}-${name}.txt`);
    if (!(await this.fs.exists(copy))) await this.fs.writeText(copy, raw);
  }

  /**
   * With several devices adding files at once, two different ones must not get the same name: the
   * vault's sync would keep only one of them.
   */
  private sharedName(name: string, tag: string): string {
    if (!this.collabDevice) return name;
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${name.slice(0, dot)}-${tag}${name.slice(dot)}` : `${name}-${tag}`;
  }

  /** First free path for `name` in `dir`: "photo.png", "photo 2.png"… */
  private async freePath(dir: string, name: string): Promise<string> {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let path = joinVaultPath(dir, name);
    for (let n = 2; await this.fs.exists(path); n++) path = joinVaultPath(dir, `${stem} ${n}${ext}`);
    return path;
  }

  private trashRoot(): string {
    return joinVaultPath(this.notebooksRoot, ".trash");
  }

  private trashManifestPath(): string {
    return joinVaultPath(this.trashRoot(), "manifest.json");
  }

  private notebookMetadataPath(dirPath: string): string {
    return joinVaultPath(dirPath, "notebook.json");
  }

  private notebookIndexPath(dirPath: string): string {
    return joinVaultPath(dirPath, "index", "handwriting.json");
  }

  private notebookMarkdownPath(dirPath: string, title: string): string {
    return joinVaultPath(dirPath, `${sanitizeFilename(title)}.note.md`);
  }

  /**
   * Creates a new notebook with full directory scaffolding and initial page(s).
   */
  async createNotebook(opts: CreateNotebookOptions): Promise<LoadedNotebook> {
    const cleanTitle = sanitizeFilename(opts.title, "Untitled Notebook");
    const cleanFolder = opts.folder ? sanitizeVaultPath(opts.folder) : "";
    let baseDir = joinVaultPath(this.notebooksRoot, cleanFolder, cleanTitle);

    // Avoid overwriting an existing notebook with the same name
    let suffix = 1;
    while (
      (await this.fs.exists(this.notebookMetadataPath(baseDir))) ||
      (await this.fs.exists(joinVaultPath(baseDir, "pages", formatPageFilename(1)))) // Its notebook.json has not synced yet
    ) {
      suffix++;
      baseDir = joinVaultPath(this.notebooksRoot, cleanFolder, `${cleanTitle} ${suffix}`);
    }

    const now = Date.now();
    const id = generateId("nb");
    const pageMode: PageMode = opts.pageMode ?? "paginated";
    const pageSize: PageSizePreset = pageMode === "infinite" ? "infinite" : opts.pageSize ?? "a4";
    const orientation: PageOrientation = opts.orientation ?? "portrait";
    const defaultTemplate: PageTemplateConfig = opts.template ?? {
      kind: "ruled-college",
      paperTint: "cream",
      lineSpacingPt: 24,
      marginLeftPt: 64,
    };

    const contentPageCount = Math.max(1, opts.initialPageCount ?? 1);
    const hasCoverPage = Boolean(opts.includeCoverPage) && pageMode !== "infinite" && defaultTemplate.kind !== "pdf";
    const totalPageCount = hasCoverPage ? contentPageCount + 1 : contentPageCount;
    const pages: PageData[] = [];
    const pageOrder: string[] = [];
    const pageFiles: Record<string, string> = {};
    const dims = resolvePageDimensions(pageSize, orientation);

    for (let i = 1; i <= totalPageCount; i++) {
      const pageId = generateId("pg");
      const filename = formatPageFilename(i);
      const isCover = hasCoverPage && i === 1;
      const page: PageData = {
        formatVersion: FORMAT_VERSION,
        id: pageId,
        pageNumber: i,
        width: dims.width,
        height: dims.height,
        orientation,
        sizePreset: pageSize,
        template: isCover ? { kind: "cover", paperTint: defaultTemplate.paperTint } : { ...defaultTemplate },
        rotation: 0,
        strokes: [],
        elements: [],
        createdAt: now,
        updatedAt: now,
      };
      pages.push(page);
      pageOrder.push(pageId);
      pageFiles[pageId] = filename;
    }

    const finalTitle = suffix > 1 ? `${cleanTitle} ${suffix}` : cleanTitle;
    const metadata: NotebookMetadata = {
      formatVersion: FORMAT_VERSION,
      id,
      title: finalTitle,
      ...(opts.description?.trim() ? { description: opts.description.trim().slice(0, 2000) } : {}),
      folder: cleanFolder,
      cover: {
        style: opts.cover?.style ?? "leather-navy",
        accentColor: opts.cover?.accentColor ?? "#38bdf8",
        customColor: opts.cover?.customColor,
        customSpineColor: opts.cover?.customSpineColor,
        customImagePath: opts.cover?.customImagePath,
        customImageDataUrl: opts.cover?.customImageDataUrl,
        icon: opts.cover?.icon,
        subtitle: opts.cover?.subtitle,
      },
      pageMode,
      defaultPageSize: pageSize,
      defaultOrientation: orientation,
      defaultTemplate,
      tags: opts.tags ?? [],
      isFavorite: false,
      pageOrder,
      pageFiles,
      audioRecordings: [],
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      lastPageId: pageOrder[0],
    };

    const index: HandwritingIndex = {
      formatVersion: FORMAT_VERSION,
      notebookId: id,
      updatedAt: now,
      pages: {},
    };

    // Scaffold standard open directories
    await Promise.all([
      this.fs.mkdir(joinVaultPath(baseDir, "pages")),
      this.fs.mkdir(joinVaultPath(baseDir, "index")),
      this.fs.mkdir(joinVaultPath(baseDir, "audio")),
      this.fs.mkdir(joinVaultPath(baseDir, "attachments")),
      this.fs.mkdir(joinVaultPath(baseDir, "templates")),
    ]);

    for (const page of pages) {
      const pPath = joinVaultPath(baseDir, "pages", pageFiles[page.id]);
      const raw = serializePageData(page);
      await this.fs.writeText(pPath, raw);
      this.remember(page, raw);
    }
    await this.fs.writeText(this.notebookMetadataPath(baseDir), JSON.stringify(metadata, null, 2));
    this.rememberIds(metadata);
    await this.fs.writeText(this.notebookIndexPath(baseDir), JSON.stringify(index, null, 2));

    const markdownPath = this.notebookMarkdownPath(baseDir, finalTitle);
    await this.fs.writeText(markdownPath, renderNotebookMarkdown(metadata, pages, index));

    return {
      handle: { metadata, dirPath: baseDir, markdownPath },
      pages,
      index,
      recoveryReport: { recoveredPages: [], discardedEntries: [] },
      warnings: [],
    };
  }

  /**
   * Discovers all LibreNotes notebooks recursively under `notebooksRoot`.
   */
  async listNotebooks(): Promise<NotebookHandle[]> {
    const results: NotebookHandle[] = [];
    if (!(await this.fs.exists(this.notebooksRoot))) {
      return results;
    }

    const walk = async (dir: string): Promise<void> => {
      const listed = await this.fs.list(dir);
      const metaPath = this.notebookMetadataPath(dir);
      if (listed.files.includes(metaPath)) {
        try {
          const raw = await this.fs.readText(metaPath);
          const parsed = parseNotebookMetadata(raw, dir.split("/").pop() || "Notebook");
          parsed.data.folder = this.folderOf(dir); // Where it is, not where it once was
          results.push({
            metadata: parsed.data,
            dirPath: dir,
            markdownPath: this.notebookMarkdownPath(dir, parsed.data.title),
          });
        } catch {
          // Ignore unreadable folders
        }
        return; // Don't recurse inside a notebook's internal subfolders
      }
      for (const sub of listed.folders) {
        const name = sub.split("/").pop() ?? "";
        if (name.startsWith(".")) continue; // skip .trash / .recovery
        await walk(sub);
      }
    };

    await walk(this.notebooksRoot);
    return results.sort((a, b) => b.metadata.lastOpenedAt - a.metadata.lastOpenedAt);
  }

  /**
   * Creates a folder (or nested subfolder like "University/Physics") inside `notebooksRoot`.
   */
  async createFolder(folderPath: string): Promise<string> {
    const clean = sanitizeVaultPath(folderPath);
    if (!clean) {
      throw new Error("Folder name cannot be empty.");
    }
    const fullDir = joinVaultPath(this.notebooksRoot, clean);
    await this.fs.mkdir(fullDir);
    return clean;
  }

  /**
   * Moves an existing notebook into a different folder (or "" for root).
   */
  async moveNotebookToFolder(handle: NotebookHandle, targetFolder: string): Promise<NotebookHandle> {
    const cleanFolder = targetFolder ? sanitizeVaultPath(targetFolder) : "";
    if (cleanFolder === this.folderOf(handle.dirPath)) {
      return handle;
    }

    const baseName = sanitizeFilename(handle.metadata.title, "Notebook");
    let destDir = joinVaultPath(this.notebooksRoot, cleanFolder, baseName);
    let suffix = 1;
    while (destDir !== handle.dirPath && (await this.fs.exists(destDir))) {
      suffix++;
      destDir = joinVaultPath(this.notebooksRoot, cleanFolder, `${baseName} ${suffix}`);
    }

    if (cleanFolder) {
      await this.fs.mkdir(joinVaultPath(this.notebooksRoot, cleanFolder));
    }
    await this.fs.rename(handle.dirPath, destDir);

    await this.updateMetadata(destDir, (m) => (m.folder = cleanFolder), handle.metadata);
    return {
      metadata: handle.metadata,
      dirPath: destDir,
      markdownPath: this.notebookMarkdownPath(destDir, handle.metadata.title),
    };
  }

  /**
   * Renames a notebook on disk, updates its companion `<Title>.note.md` file and `notebook.json`,
   * and returns the updated NotebookHandle.
   */
  async renameNotebook(handle: NotebookHandle, rawNewTitle: string): Promise<NotebookHandle> {
    const cleanTitle = sanitizeFilename(rawNewTitle, "");
    if (!cleanTitle) {
      throw new Error("Notebook name cannot be empty.");
    }
    if (cleanTitle === handle.metadata.title) {
      return handle;
    }

    const parentDir = handle.dirPath.slice(0, Math.max(0, handle.dirPath.lastIndexOf("/"))) || this.notebooksRoot;
    let destDir = joinVaultPath(parentDir, cleanTitle);
    let suffix = 1;
    // "physics" → "Physics": on macOS and Windows the new name already "exists", as this same folder
    const recased =
      destDir !== handle.dirPath &&
      destDir.toLowerCase() === handle.dirPath.toLowerCase() &&
      !(await this.fs.list(parentDir)).folders.includes(destDir);
    while (!recased && destDir !== handle.dirPath && (await this.fs.exists(destDir))) {
      suffix++;
      destDir = joinVaultPath(parentDir, `${cleanTitle} ${suffix}`);
    }
    const finalTitle = suffix > 1 ? `${cleanTitle} ${suffix}` : cleanTitle;

    const oldMdFilename = `${sanitizeFilename(handle.metadata.title)}.note.md`;
    if (recased) await this.renameCase(handle.dirPath, destDir);
    else if (destDir !== handle.dirPath) await this.fs.rename(handle.dirPath, destDir);

    const oldMdInNewDir = joinVaultPath(destDir, oldMdFilename);
    const newMdPath = this.notebookMarkdownPath(destDir, finalTitle);
    if (oldMdInNewDir !== newMdPath && (await this.fs.exists(oldMdInNewDir))) {
      if (recased) await this.renameCase(oldMdInNewDir, newMdPath);
      else await this.fs.rename(oldMdInNewDir, newMdPath);
    }

    // On top of what is on disk: the caller's copy may be older (the Library caches its list)
    await this.updateMetadata(destDir, (m) => (m.title = finalTitle), handle.metadata);

    const updatedHandle: NotebookHandle = {
      metadata: handle.metadata,
      dirPath: destDir,
      markdownPath: newMdPath,
    };

    // Refresh companion .note.md heading & YAML frontmatter title cleanly
    if (await this.fs.exists(newMdPath)) {
      try {
        const mdText = await this.fs.readText(newMdPath);
        const escapedTitle = finalTitle.replace(/"/g, '\\"');
        const updatedMd = mdText
          .replace(/^title:\s*".*"$/m, `title: "${escapedTitle}"`)
          .replace(/^#\s+.*$/m, `# ${finalTitle}`);
        await this.fs.writeText(newMdPath, updatedMd);
      } catch {
        // Non-fatal if companion markdown cannot be rewritten
      }
    }

    return updatedHandle;
  }

  /** Changes only upper and lower case in a name, by way of another name so no file system refuses it. */
  private async renameCase(from: string, to: string): Promise<void> {
    const between = `${to}.${generateId().slice(-6)}`;
    await this.fs.rename(from, between);
    try {
      await this.fs.rename(between, to);
    } catch (err) {
      await this.fs.rename(between, from);
      throw err;
    }
  }

  /**
   * Renames a folder inside `notebooksRoot` and updates `metadata.folder` for every notebook
   * inside it (including nested subfolders). Returns the new relative folder path.
   */
  async renameFolder(oldFolderPath: string, rawNewName: string): Promise<string> {
    const cleanOld = sanitizeVaultPath(oldFolderPath);
    if (!cleanOld) {
      throw new Error("Invalid folder path.");
    }
    const cleanNewLeaf = sanitizeFilename(rawNewName, "");
    if (!cleanNewLeaf) {
      throw new Error("Folder name cannot be empty.");
    }

    const parts = cleanOld.split("/");
    parts[parts.length - 1] = cleanNewLeaf;
    const newFolderPath = sanitizeVaultPath(parts.join("/"));
    if (newFolderPath === cleanOld) {
      return cleanOld;
    }

    const oldFull = joinVaultPath(this.notebooksRoot, cleanOld);
    const newFull = joinVaultPath(this.notebooksRoot, newFolderPath);
    if (await this.fs.exists(newFull)) {
      throw new Error(`A folder named "${cleanNewLeaf}" already exists here.`);
    }

    if (await this.fs.exists(oldFull)) {
      await this.fs.rename(oldFull, newFull);
    } else {
      await this.fs.mkdir(newFull);
    }

    // listNotebooks reads the folder from the notebook's location, so only the stored copy needs updating
    for (const nb of await this.listNotebooks()) {
      if (nb.metadata.folder === newFolderPath || nb.metadata.folder.startsWith(`${newFolderPath}/`)) {
        await this.updateMetadata(nb.dirPath, (m) => (m.folder = nb.metadata.folder));
      }
    }

    return newFolderPath;
  }

  /**
   * Deletes a folder inside `notebooksRoot`.
   * - `"keep-notebooks"`: moves any contained notebooks safely to the parent folder (or root) first.
   * - `"trash-notebooks"`: moves any contained notebooks into recoverable `.trash/` before removing the folder.
   */
  async deleteFolder(
    folderPath: string,
    mode: "keep-notebooks" | "trash-notebooks" = "keep-notebooks",
  ): Promise<{ movedCount: number; trashedCount: number; parentFolder: string; folderKept: boolean }> {
    const clean = sanitizeVaultPath(folderPath);
    if (!clean) {
      throw new Error("Invalid folder path.");
    }
    const parts = clean.split("/");
    parts.pop();
    const parentFolder = parts.join("/");

    const all = await this.listNotebooks();
    const prefix = `${clean}/`;
    const inside = all.filter(
      (nb) => nb.metadata.folder === clean || nb.metadata.folder.startsWith(prefix),
    );

    let movedCount = 0;
    let trashedCount = 0;
    for (const nb of inside) {
      if (mode === "trash-notebooks") {
        await this.trashNotebook(nb);
        trashedCount++;
      } else {
        await this.moveNotebookToFolder(nb, parentFolder);
        movedCount++;
      }
    }

    const fullPath = joinVaultPath(this.notebooksRoot, clean);
    // Anything still in there is not a notebook this method dealt with (other notes, a damaged
    // notebook): never delete it along with the folder.
    const folderKept = await this.holdsFiles(fullPath);
    if (!folderKept && (await this.fs.exists(fullPath))) {
      await this.fs.rmdir(fullPath, true);
    }

    return { movedCount, trashedCount, parentFolder, folderKept };
  }

  private async holdsFiles(dir: string): Promise<boolean> {
    const listed = await this.fs.list(dir);
    if (listed.files.some((f) => !/(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(f))) return true;
    for (const sub of listed.folders) if (await this.holdsFiles(sub)) return true;
    return false;
  }

  /**
   * Fast single-page read of a notebook's first page (used to inspect PDF cover backgrounds
   * without loading hundreds of pages in the Library view).
   */
  async readFirstPage(handle: NotebookHandle): Promise<PageData | null> {
    const firstId = handle.metadata.pageOrder[0];
    if (!firstId) return null;
    const filename = handle.metadata.pageFiles[firstId] ?? formatPageFilename(1);
    const fullPath = joinVaultPath(handle.dirPath, "pages", filename);
    if (!(await this.fs.exists(fullPath))) return null;
    try {
      const raw = await this.fs.readText(fullPath);
      return parsePageData(raw).data;
    } catch {
      return null;
    }
  }

  /**
   * Lists distinct folder paths under `notebooksRoot` (including empty user-created folders
   * and nested subfolders) for the Library sidebar tree.
   */
  async listFolders(): Promise<string[]> {
    const folders = new Set<string>();
    const rootPrefix = `${this.notebooksRoot}/`;

    if (await this.fs.exists(this.notebooksRoot)) {
      const walk = async (dir: string): Promise<void> => {
        const listed = await this.fs.list(dir);
        if (listed.files.includes(this.notebookMetadataPath(dir))) {
          return; // Stop at notebook leaf directories
        }
        if (dir !== this.notebooksRoot && dir.startsWith(rootPrefix)) {
          folders.add(dir.slice(rootPrefix.length));
        }
        for (const sub of listed.folders) {
          const name = sub.split("/").pop() ?? "";
          if (!name || name.startsWith(".") || name.startsWith("_")) continue;
          await walk(sub);
        }
      };
      await walk(this.notebooksRoot);
    }

    const notebooks = await this.listNotebooks();
    for (const nb of notebooks) {
      if (!nb.metadata.folder) continue;
      const parts = nb.metadata.folder.split("/").filter(Boolean);
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        folders.add(acc);
      }
    }
    return Array.from(folders).sort((a, b) => a.localeCompare(b));
  }

  /**
   * Reads a notebook from disk, running crash recovery, schema migration, and malformed-file salvage.
   * Repairs are written back only with `opened` (the user opened it), never when it is just being
   * indexed or embedded: a half-synced file must not be replaced behind the user's back.
   */
  async loadNotebook(dirPath: string, opts: { opened?: boolean } = {}): Promise<LoadedNotebook> {
    const warnings: string[] = [];
    const recoveryReport = await this.journal.recoverPendingWrites(dirPath);
    if (recoveryReport.recoveredPages.length > 0) {
      warnings.push(
        `Recovered ${recoveryReport.recoveredPages.length} unsaved page(s) from crash journal.`,
      );
    }

    const metaPath = this.notebookMetadataPath(dirPath);
    const metaRaw = await this.fs.readText(metaPath);
    const metaParsed = parseNotebookMetadata(metaRaw, dirPath.split("/").pop() || "Notebook");
    const metadata = metaParsed.data;
    metadata.folder = this.folderOf(dirPath);
    this.rememberIds(metadata); // Also the entries dropped below, so saving does not bring them back
    warnings.push(...metaParsed.warnings);
    if (metaParsed.recovered && opts.opened) await this.keepDamagedCopy(dirPath, "notebook.json", metaRaw);

    // Load pages in order; also discover any orphaned .ink files in pages/
    const pagesDir = joinVaultPath(dirPath, "pages");
    const existingFiles = await this.fs.list(pagesDir);
    const knownFiles = new Set(Object.values(metadata.pageFiles));

    const pages: PageData[] = [];
    let pageNum = 1;
    let metadataRepaired = false;
    const consumedFiles = new Set<string>();
    const keptOrder: string[] = [];
    let untrackedById: Map<string, string> | null = null;
    let trashedPageIds: Set<string> | null = null;
    for (const pageId of metadata.pageOrder) {
      if (metadata.pageRemovals?.[pageId]?.gone) {
        // In Trash. Its file may not have been removed here yet, or was edited since (see below)
        const file = metadata.pageFiles[pageId];
        delete metadata.pageFiles[pageId];
        if (file) knownFiles.delete(file);
        metadataRepaired = true;
        continue;
      }
      let filename = metadata.pageFiles[pageId] ?? formatPageFilename(pageNum);
      let pPath = joinVaultPath(pagesDir, filename);
      if (!(await this.fs.exists(pPath))) {
        // The page's file may live under another name (sync conflict copy, manual rename): match by id.
        untrackedById ??= await this.indexUntrackedPageFiles(existingFiles.files, knownFiles);
        const relocated = untrackedById.get(pageId);
        if (relocated) {
          warnings.push(`Page file ${filename} was missing; re-attached it from ${relocated}.`);
          filename = relocated;
          pPath = joinVaultPath(pagesDir, filename);
          metadata.pageFiles[pageId] = filename;
          consumedFiles.add(filename);
          metadataRepaired = true;
        } else {
          // A stale notebook.json can list a page the user already moved to Trash: keep it deleted.
          trashedPageIds ??= await this.trashedPageIdsFor(metadata.id);
          if (trashedPageIds.has(pageId)) {
            warnings.push(`Page file ${filename} is in Trash; removed the stale entry from the notebook.`);
            delete metadata.pageFiles[pageId];
            metadataRepaired = true;
            continue;
          }
        }
      }
      keptOrder.push(pageId);
      if (await this.fs.exists(pPath)) {
        const raw = await this.fs.readText(pPath);
        const parsed: ParseResult<PageData> = parsePageData(raw, {
          id: pageId,
          pageNumber: pageNum,
        });
        parsed.data.id = pageId;
        parsed.data.pageNumber = pageNum;
        pages.push(parsed.data);
        warnings.push(...parsed.warnings);
        // A file that did not read back whole counts as "not saved", so a copy is kept before it is replaced
        this.remember(parsed.data, parsed.recovered || parsed.warnings.length > 0 ? null : raw);
      } else {
        warnings.push(`Missing page file ${filename}; recreated empty placeholder page.`);
        const dims = resolvePageDimensions(metadata.defaultPageSize, metadata.defaultOrientation);
        const placeholder: PageData = {
          formatVersion: FORMAT_VERSION,
          id: pageId,
          pageNumber: pageNum,
          width: dims.width,
          height: dims.height,
          orientation: metadata.defaultOrientation,
          sizePreset: metadata.defaultPageSize,
          template: { ...metadata.defaultTemplate },
          rotation: 0,
          strokes: [],
          elements: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        pages.push(placeholder);
        this.remember(placeholder, null);
      }
      pageNum++;
    }

    if (metadataRepaired) metadata.pageOrder = keptOrder;

    const mergedCopies: { path: string; page: PageData }[] = [];
    // Salvage any untracked .ink files in pages/ (e.g. from sync conflict or manual copy)
    for (const fPath of existingFiles.files) {
      const name = fPath.split("/").pop() ?? "";
      if (!name.endsWith(".ink") || knownFiles.has(name) || consumedFiles.has(name)) continue;
      try {
        const raw = await this.fs.readText(fPath);
        const parsed = parsePageData(raw, { pageNumber: pageNum });
        const removal = metadata.pageRemovals?.[parsed.data.id];
        if (removal?.gone) {
          if (parsed.data.updatedAt <= removal.t) continue; // Trashed; the deletion has not synced yet
          this.markRemoval(metadata, parsed.data.id, false); // Written on after it was trashed: keep it
        }
        const twin = pages.find((p) => p.id === parsed.data.id);
        if (twin && /conflict/i.test(name)) {
          // A sync tool kept two versions of one page: put the ink of both on it
          mergedCopies.push({ path: fPath, page: twin });
          // The copy may be older than a deletion that is on record
          const changes = winningChanges(await this.readChangeLogs(dirPath, twin.id));
          const deleted = (item: { id: string }) => changes.get(item.id)?.v === null;
          parsed.data.strokes = parsed.data.strokes.filter((s) => !deleted(s));
          parsed.data.elements = parsed.data.elements.filter((e) => !deleted(e));
          if (mergePageInto(twin, parsed.data, null)) {
            warnings.push(`Merged the ink of ${name} into page ${twin.pageNumber}.`);
          }
          continue;
        }
        if (twin) parsed.data.id = generateId("pg");
        parsed.data.pageNumber = pageNum;
        pages.push(parsed.data);
        this.remember(parsed.data, parsed.recovered || parsed.warnings.length > 0 ? null : raw);
        metadata.pageOrder.push(parsed.data.id);
        metadata.pageFiles[parsed.data.id] = name;
        warnings.push(`Discovered & attached untracked page file: ${name}`);
        pageNum++;
      } catch {
        // Skip unreadable files
      }
    }

    // Guarantee at least one page
    if (pages.length === 0) {
      const dims = resolvePageDimensions(metadata.defaultPageSize, metadata.defaultOrientation);
      const fallbackPage: PageData = {
        formatVersion: FORMAT_VERSION,
        id: generateId("pg"),
        pageNumber: 1,
        width: dims.width,
        height: dims.height,
        orientation: metadata.defaultOrientation,
        sizePreset: metadata.defaultPageSize,
        template: { ...metadata.defaultTemplate },
        rotation: 0,
        strokes: [],
        elements: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      pages.push(fallbackPage);
      metadata.pageOrder = [fallbackPage.id];
      metadata.pageFiles[fallbackPage.id] = formatPageFilename(1);
    }

    const index = await this.loadHandwritingIndex(dirPath, metadata.id);
    this.rememberIds(metadata);
    const handle: NotebookHandle = {
      metadata,
      dirPath,
      markdownPath: this.notebookMarkdownPath(dirPath, metadata.title),
    };
    if (this.collabDevice) {
      for (const page of pages) await this.pullChanges(handle, page, true);
    }
    if (opts.opened) {
      metadata.lastOpenedAt = Date.now();
      // A damaged notebook.json may still be on its way from another device: leave it until something is edited
      if (!metaParsed.recovered) await this.saveMetadata(dirPath, metadata);
      for (const copy of mergedCopies) {
        await this.savePage(handle, copy.page);
        const name = copy.path.split("/").pop() ?? "page.ink";
        await this.fs.rename(copy.path, await this.freePath(joinVaultPath(dirPath, ".recovery"), `merged-${name}`));
      }
    }

    return {
      handle,
      pages,
      index,
      recoveryReport,
      warnings,
    };
  }

  /**
   * Resolves a `.note.md` path to its parent notebook directory.
   */
  resolveNotebookDirFromMarkdown(markdownPath: string): string {
    const idx = markdownPath.lastIndexOf("/");
    return idx > 0 ? markdownPath.slice(0, idx) : "";
  }

  async saveMetadata(dirPath: string, metadata: NotebookMetadata): Promise<void> {
    await this.exclusive(this.notebookMetadataPath(dirPath), async () => {
      metadata.updatedAt = Date.now();
      let merged = await this.withAdditionsFromDisk(dirPath, metadata);
      const gone = (id: string) => metadata.pageRemovals?.[id]?.gone === true;
      if (merged.pageOrder.some(gone)) {
        // Trashed on another device while it is still open here
        merged = {
          ...merged,
          pageOrder: merged.pageOrder.filter((id) => !gone(id)),
          pageFiles: Object.fromEntries(Object.entries(merged.pageFiles).filter(([id]) => !gone(id))),
        };
      }
      await this.fs.writeText(this.notebookMetadataPath(dirPath), JSON.stringify(merged, null, 2));
      this.rememberIds(metadata);
    });
  }

  /**
   * Pages and recordings another device added since `metadata` was read stay in the file. New pages
   * are not put into `metadata` itself, whose order must match the pages in memory (see pullPages).
   */
  private async withAdditionsFromDisk(dirPath: string, metadata: NotebookMetadata): Promise<NotebookMetadata> {
    const known = this.knownIds.get(metadata);
    const path = this.notebookMetadataPath(dirPath);
    if (!known || !(await this.fs.exists(path))) return metadata;
    const raw = await this.fs.readText(path);
    const disk = parseNotebookMetadata(raw);
    if (disk.recovered) {
      await this.keepDamagedCopy(dirPath, "notebook.json", raw);
      return metadata;
    }
    if (disk.data.id !== metadata.id) return metadata;
    this.mergeRemovals(metadata, disk.data);
    for (const rec of disk.data.audioRecordings) {
      if (rec?.id && !known.audio.has(rec.id) && !metadata.audioRecordings.some((r) => r.id === rec.id)) {
        metadata.audioRecordings.push(rec);
      }
    }
    const added = this.pagesAddedOnDisk(metadata, disk.data, known.pages);
    if (added.length === 0) return metadata;
    const merged = { ...metadata, pageOrder: [...metadata.pageOrder], pageFiles: { ...metadata.pageFiles } };
    for (const { id, after } of added) {
      merged.pageOrder.splice(after ? merged.pageOrder.indexOf(after) + 1 : 0, 0, id);
      merged.pageFiles[id] = disk.data.pageFiles[id];
    }
    return merged;
  }

  /** Takes over which pages other devices trashed or restored: the newest entry per page wins. */
  private mergeRemovals(metadata: NotebookMetadata, disk: NotebookMetadata): void {
    for (const [id, theirs] of Object.entries(disk.pageRemovals ?? {})) {
      const mine = metadata.pageRemovals?.[id];
      if (!mine || theirs.t > mine.t) (metadata.pageRemovals ??= {})[id] = { ...theirs };
    }
  }

  private markRemoval(metadata: NotebookMetadata, id: string, gone: boolean): void {
    const before = metadata.pageRemovals?.[id]?.t ?? 0;
    (metadata.pageRemovals ??= {})[id] = { t: Math.max(Date.now(), before + 1), gone };
  }

  private pagesAddedOnDisk(
    metadata: NotebookMetadata,
    disk: NotebookMetadata,
    known: ReadonlySet<string>,
  ): { id: string; after: string | null }[] {
    const order = new Set(metadata.pageOrder);
    const files = new Set(Object.values(metadata.pageFiles));
    const added: { id: string; after: string | null }[] = [];
    let after: string | null = null;
    for (const id of disk.pageOrder) {
      if (order.has(id)) after = id;
      else if (
        // Known but not in the order: trashed here, unless it was restored since
        (!known.has(id) || metadata.pageRemovals?.[id]?.gone === false) &&
        !metadata.pageRemovals?.[id]?.gone &&
        disk.pageFiles[id] &&
        !files.has(disk.pageFiles[id])
      ) {
        added.push({ id, after });
        after = id;
      }
    }
    return added;
  }

  /** Page id → filename for `.ink` files in pages/ that notebook.json does not reference. */
  private async indexUntrackedPageFiles(
    files: readonly string[],
    knownFiles: ReadonlySet<string>,
  ): Promise<Map<string, string>> {
    const byId = new Map<string, string>();
    for (const fPath of files) {
      const name = fPath.split("/").pop() ?? "";
      if (!name.endsWith(".ink") || knownFiles.has(name)) continue;
      try {
        const parsed = parsePageData(await this.fs.readText(fPath));
        if (parsed.data.id && !byId.has(parsed.data.id)) byId.set(parsed.data.id, name);
      } catch {
        // Unreadable: left for the salvage pass
      }
    }
    return byId;
  }

  /** Ids of this notebook's pages currently sitting in `.trash/`. */
  private async trashedPageIdsFor(notebookId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    try {
      for (const entry of await this.listTrash()) {
        if (entry.kind !== "page" || entry.parentNotebookId !== notebookId) continue;
        if (!(await this.fs.exists(entry.trashPath))) continue;
        try {
          ids.add(parsePageData(await this.fs.readText(entry.trashPath)).data.id);
        } catch {
          // Unreadable trash file
        }
      }
    } catch {
      // No trash manifest
    }
    return ids;
  }

  /**
   * Read-modify-write of `notebook.json` for callers holding a possibly stale copy (e.g. the Library's
   * cached handles). Writing a stale copy wholesale would resurrect trashed pages (their files are gone)
   * or drop newly added ones, so only the mutated fields are applied on top of what is on disk.
   * The caller's copy is updated to the fresh result.
   */
  async updateMetadata(
    dirPath: string,
    mutate: (metadata: NotebookMetadata) => void,
    cached?: NotebookMetadata,
  ): Promise<NotebookMetadata> {
    const metaPath = this.notebookMetadataPath(dirPath);
    let fresh = cached;
    if (await this.fs.exists(metaPath)) {
      const raw = await this.fs.readText(metaPath);
      const parsed = parseNotebookMetadata(raw, dirPath.split("/").pop() || "Notebook");
      if (parsed.recovered) await this.keepDamagedCopy(dirPath, "notebook.json", raw);
      if (!parsed.recovered || !fresh) fresh = parsed.data;
    }
    if (!fresh) throw new Error(`Notebook metadata not found: ${metaPath}`);
    mutate(fresh);
    await this.saveMetadata(dirPath, fresh);
    if (cached && cached !== fresh) Object.assign(cached, fresh);
    return fresh;
  }

  /**
   * Crash-safely persists a single page via Write-Ahead Recovery Journal,
   * optionally updating `<Notebook>.note.md` and creating a version snapshot.
   */
  async savePage(
    handle: NotebookHandle,
    page: PageData,
    allPages?: readonly PageData[],
    index?: HandwritingIndex,
    options?: { createSnapshot?: boolean; snapshotLabel?: string; syncMarkdown?: boolean },
  ): Promise<void> {
    await this.exclusive(`${handle.metadata.id}/${page.id}`, () => this.writePage(handle, page));

    if (options?.createSnapshot) {
      await this.versionHistory.createSnapshot(
        handle.dirPath,
        page,
        options.snapshotLabel ?? "Saved version",
      );
    }

    if (options?.syncMarkdown !== false && allPages) {
      await this.syncMarkdownBridge(handle, allPages, index);
    }
  }

  private async writePage(handle: NotebookHandle, page: PageData): Promise<void> {
    let filename = handle.metadata.pageFiles[page.id];
    if (!filename) {
      const free = await this.freePath(joinVaultPath(handle.dirPath, "pages"), newPageFilename(page.pageNumber));
      filename = free.split("/").pop()!;
      handle.metadata.pageFiles[page.id] = filename;
    }
    const targetPath = joinVaultPath(handle.dirPath, "pages", filename);

    const known = this.baselines.get(page);
    const onDisk = (await this.fs.exists(targetPath)) ? await this.fs.readText(targetPath) : null;
    if (onDisk !== null && known && known.disk === fingerprint(onDisk) && !differsFromBaseline(page, known)) {
      return; // Already saved exactly like this
    }
    if (onDisk !== null && (!known || known.disk !== fingerprint(onDisk))) {
      // Not the file this page was read from: another device or program wrote it meanwhile
      const theirs = parsePageData(onDisk, { id: page.id });
      if (theirs.recovered || theirs.warnings.length > 0) {
        await this.keepDamagedCopy(handle.dirPath, filename, onDisk);
      } else if (theirs.data.id === page.id && known) {
        mergePageInto(page, theirs.data, known);
        // Later than anything in that file, so an edit made now wins even with this device's clock behind
        page.updatedAt = Math.max(page.updatedAt, Math.min(theirs.data.updatedAt, Date.now() + 86_400_000));
      } else {
        await this.versionHistory.createSnapshot(handle.dirPath, theirs.data, "Replaced file");
      }
    }

    const log = await this.changeLogFor(handle, page);
    // From here to the first write nothing may be awaited: the change log, the page's text and the
    // baseline must be the same moment. Ink added while they are written stays "unsaved".
    const now = this.baselines.get(page);
    // The same time for the file and the log: whoever has either one makes later changes with a later time
    const clock = Date.now();
    page.updatedAt = Math.max(clock, Math.min(page.updatedAt, clock + 86_400_000) + 1, (log?.newest ?? 0) + 1);
    let changed = false;
    if (log && now) {
      if (log.first) changed = seedChanges(page, now, log.winners, log.changes);
      changed = recordChanges(page, now, log.changes, page.updatedAt) || changed;
    }
    const raw = serializePageData(page);
    const base = takeBaseline(page);
    const gone = new Set([...(now?.gone ?? []), ...(now?.items.keys() ?? [])].filter((id) => !base.items.has(id)));
    if (log && changed) {
      await this.fs.writeText(log.file, JSON.stringify(log.changes));
      this.changeLogCache.delete(log.file);
    }
    await this.journal.safeWritePage(handle.dirPath, targetPath, page, raw);
    this.baselines.set(page, { ...base, gone, disk: fingerprint(raw) });
  }

  // ─── Collaboration through a synced vault ──────────────────────────────────

  private changesDir(dirPath: string, pageId: string): string {
    return joinVaultPath(dirPath, "collab", sanitizeFilename(pageId, "page"));
  }

  /** Every device's change log for a page. Unchanged files are not read again. */
  private async readChangeLogs(dirPath: string, pageId: string): Promise<DeviceChanges[]> {
    const dir = this.changesDir(dirPath, pageId);
    if (!(await this.fs.exists(dir))) return [];
    const logs: DeviceChanges[] = [];
    for (const file of (await this.fs.list(dir)).files) {
      const name = file.split("/").pop() ?? "";
      if (!name.endsWith(".json")) continue;
      const stat = await this.fs.stat(file);
      const stamp = `${stat?.mtime}:${stat?.size}`;
      const cached = this.changeLogCache.get(file);
      if (cached && cached.stamp === stamp) {
        logs.push(cached.log);
        continue;
      }
      try {
        const log = this.parseChangeLog(await this.fs.readText(file));
        if (!log) continue;
        this.changeLogCache.set(file, { stamp, log });
        logs.push(log);
      } catch {
        // Half-synced: it is read again once the rest has arrived
      }
    }
    return logs;
  }

  /** Change logs come from other people's devices, so their items pass the same checks as page files. */
  private parseChangeLog(raw: string): DeviceChanges | null {
    const data = JSON.parse(raw) as { device?: unknown; items?: unknown } | null;
    if (!data || typeof data.device !== "string" || typeof data.items !== "object" || !data.items) return null;
    const log: DeviceChanges = { device: data.device, items: {} };
    for (const [id, value] of Object.entries(data.items as Record<string, Partial<ItemChange> | null>)) {
      if (!value || typeof value.t !== "number" || !Number.isFinite(value.t)) continue;
      // A device whose clock is far ahead must not win forever
      const t = Math.min(value.t, Date.now() + 86_400_000);
      if (value.v === null) {
        log.items[id] = { t, kind: "stroke", v: null };
      } else if (value.kind === "meta" && id === META_KEY) {
        const { strokes: _s, elements: _e, checksum: _c, updatedAt: _u, pageNumber: _n, formatVersion: _f, ...meta } =
          parsePageData(JSON.stringify({ ...value.v, formatVersion: FORMAT_VERSION })).data;
        log.items[id] = { t, kind: "meta", v: JSON.parse(JSON.stringify(meta)) as Partial<PageData> };
      } else if (value.kind === "stroke" || value.kind === "element") {
        const key = value.kind === "stroke" ? "strokes" : "elements";
        const item = parsePageData(JSON.stringify({ formatVersion: FORMAT_VERSION, [key]: [value.v] })).data[key][0];
        if (item && item.id === id) log.items[id] = { t, kind: value.kind, v: item };
      }
    }
    return log;
  }

  /** Brings other devices' changes onto `page`. Unsaved edits made here are left alone. */
  async pullChanges(handle: NotebookHandle, page: PageData, includeOwn = false): Promise<boolean> {
    // Not while the page is being saved: that replaces the baseline these changes are recorded in
    return this.exclusive(`${handle.metadata.id}/${page.id}`, async () => {
      const changed = await this.pullChangesNow(handle, page, includeOwn);
      if (!includeOwn && this.collabDevice) {
        // The first time with collaboration on: what is on the page already goes into the log as well
        const log = await this.changeLogFor(handle, page);
        const base = this.baselines.get(page);
        if (log?.first && base && seedChanges(page, base, log.winners, log.changes)) {
          await this.fs.writeText(log.file, JSON.stringify(log.changes));
          this.changeLogCache.delete(log.file);
        }
      }
      return changed;
    });
  }

  private async pullChangesNow(handle: NotebookHandle, page: PageData, includeOwn = false): Promise<boolean> {
    const base = this.baselines.get(page);
    if (!base || !this.collabDevice) return false;
    const logs = await this.readChangeLogs(handle.dirPath, page.id);
    if (logs.length === 0) return false;
    return applyChanges(page, winningChanges(logs), base, includeOwn ? undefined : this.collabDevice.id);
  }

  /** This device's own change log of a page, ready to record in; null when the page needs none. */
  private async changeLogFor(
    handle: NotebookHandle,
    page: PageData,
  ): Promise<{ file: string; changes: DeviceChanges; newest: number; first: boolean; winners: Map<string, WinningChange> } | null> {
    const device = this.collabDevice?.id ?? this.deviceId;
    const base = this.baselines.get(page);
    if (!device || !base) return null;
    if (!this.collabDevice && !(await this.fs.exists(this.changesDir(handle.dirPath, page.id)))) return null;
    await this.pullChangesNow(handle, page);
    const logs = await this.readChangeLogs(handle.dirPath, page.id);
    let newest = 0;
    for (const log of logs) for (const change of Object.values(log.items)) newest = Math.max(newest, change.t);
    const own = logs.find((l) => l.device === device);
    const next: DeviceChanges = { device, items: { ...own?.items } };
    const file = joinVaultPath(this.changesDir(handle.dirPath, page.id), `${sanitizeFilename(device, "device")}.json`);
    return { file, changes: next, newest, first: !own, winners: winningChanges(logs) };
  }

  /**
   * Adds pages other devices created to the open notebook. Returns how many arrived. All of them go
   * into `pages` in one go, inside `around`, so the caller can keep track of the page on screen.
   * Pages trashed on another device leave `pages` at the same time, unless they have unsaved edits.
   */
  async pullPages(
    handle: NotebookHandle,
    pages: PageData[],
    around: (insert: () => void) => void = (insert) => insert(),
  ): Promise<number> {
    const known = this.knownIds.get(handle.metadata);
    const path = this.notebookMetadataPath(handle.dirPath);
    if (!known || !(await this.fs.exists(path))) return 0;
    const disk = parseNotebookMetadata(await this.fs.readText(path));
    if (disk.recovered || disk.data.id !== handle.metadata.id) return 0;
    this.mergeRemovals(handle.metadata, disk.data);
    const arrived: { page: PageData; after: string | null; filename: string }[] = [];
    for (const { id, after } of this.pagesAddedOnDisk(handle.metadata, disk.data, known.pages)) {
      const filename = disk.data.pageFiles[id];
      const file = joinVaultPath(handle.dirPath, "pages", filename);
      if (!(await this.fs.exists(file))) continue; // Its file has not synced yet
      const raw = await this.fs.readText(file);
      const parsed = parsePageData(raw, { id });
      if (parsed.recovered) continue;
      parsed.data.id = id;
      this.remember(parsed.data, parsed.warnings.length > 0 ? null : raw);
      await this.pullChanges(handle, parsed.data, true);
      arrived.push({ page: parsed.data, after, filename });
    }
    let count = 0;
    const insert = () => {
      for (const { page, after, filename } of arrived) {
        // Added or trashed here while the files were being read
        const removal = handle.metadata.pageRemovals?.[page.id];
        if (pages.some((p) => p.id === page.id) || removal?.gone || (known.pages.has(page.id) && !removal)) continue;
        const at = after ? pages.findIndex((p) => p.id === after) + 1 : 0;
        pages.splice(at, 0, page);
        handle.metadata.pageOrder.splice(at, 0, page.id);
        handle.metadata.pageFiles[page.id] = filename;
        known.pages.add(page.id);
        count++;
      }
      for (const id of trashed()) {
        const at = pages.findIndex((p) => p.id === id);
        if (pages.length <= 1 || this.hasUnsavedChanges(pages[at])) {
          this.markRemoval(handle.metadata, id, false);
          continue;
        }
        pages.splice(at, 1);
        handle.metadata.pageOrder = handle.metadata.pageOrder.filter((other) => other !== id);
        delete handle.metadata.pageFiles[id];
      }
      this.renumberPages(pages);
    };
    const trashed = () => pages.flatMap((p) => (handle.metadata.pageRemovals?.[p.id]?.gone ? [p.id] : []));
    if (arrived.length > 0 || trashed().length > 0) around(insert);
    return count;
  }

  /** Tells the other devices this one's name, and where it is. */
  async writePresence(handle: NotebookHandle, pageId?: string): Promise<void> {
    const device = this.collabDevice;
    if (!device) return;
    const file = joinVaultPath(handle.dirPath, "collab", "devices", `${sanitizeFilename(device.id, "device")}.json`);
    const presence: DevicePresence = { ...device, lastSeen: Date.now(), ...(pageId ? { pageId } : {}) };
    await this.fs.writeText(file, JSON.stringify(presence));
  }

  async listDevices(dirPath: string): Promise<DevicePresence[]> {
    const devices: DevicePresence[] = [];
    for (const file of (await this.fs.list(joinVaultPath(dirPath, "collab", "devices"))).files) {
      try {
        const raw = JSON.parse(await this.fs.readText(file)) as Partial<DevicePresence> | null;
        if (!raw || typeof raw.id !== "string" || typeof raw.name !== "string") continue;
        if (devices.some((d) => d.id === raw.id)) continue; // Sync conflict copy
        devices.push({
          id: raw.id,
          name: raw.name.trim().slice(0, 40) || "Unnamed device",
          color: /^#[0-9a-f]{6}$/i.test(raw.color ?? "") ? raw.color! : "#8b5cf6",
          lastSeen: typeof raw.lastSeen === "number" ? raw.lastSeen : 0,
          ...(typeof raw.pageId === "string" ? { pageId: raw.pageId } : {}),
        });
      } catch {
        // Half-synced
      }
    }
    return devices.sort((a, b) => b.lastSeen - a.lastSeen);
  }

  async syncMarkdownBridge(
    handle: NotebookHandle,
    pages: readonly PageData[],
    index?: HandwritingIndex,
  ): Promise<void> {
    const md = renderNotebookMarkdown(handle.metadata, pages, index);
    await this.fs.writeText(handle.markdownPath, md);
  }

  async loadHandwritingIndex(dirPath: string, notebookId: string): Promise<HandwritingIndex> {
    const path = this.notebookIndexPath(dirPath);
    if (!(await this.fs.exists(path))) {
      return { formatVersion: FORMAT_VERSION, notebookId, updatedAt: Date.now(), pages: {} };
    }
    try {
      const raw = await this.fs.readText(path);
      const parsed = JSON.parse(raw) as HandwritingIndex;
      if (parsed && typeof parsed.pages === "object") {
        return parsed;
      }
    } catch {
      // Fallback to empty index
    }
    return { formatVersion: FORMAT_VERSION, notebookId, updatedAt: Date.now(), pages: {} };
  }

  async saveHandwritingIndex(dirPath: string, index: HandwritingIndex): Promise<void> {
    index.updatedAt = Date.now();
    await this.fs.writeText(this.notebookIndexPath(dirPath), JSON.stringify(index, null, 2));
  }

  /**
   * Adds a new page at the given 0-based index (defaults to end).
   */
  async addPage(
    handle: NotebookHandle,
    pages: PageData[],
    opts?: {
      insertIndex?: number;
      template?: PageTemplateConfig;
      sizePreset?: PageSizePreset;
      orientation?: PageOrientation;
      customDimensions?: { width: number; height: number };
      pdfBackground?: PageData["pdfBackground"];
      pdfLinks?: PageData["pdfLinks"];
    },
  ): Promise<PageData> {
    const added = await this.addPagesBatch(handle, pages, [opts ?? {}], opts?.insertIndex);
    return added[0];
  }

  /**
   * High-throughput batched page insertion (ideal for large 500-1000 page PDF imports).
   * Writes `.ink` page files and persists `notebook.json` + `.note.md` once at the end.
   */
  async addPagesBatch(
    handle: NotebookHandle,
    pages: PageData[],
    specs: readonly {
      template?: PageTemplateConfig;
      sizePreset?: PageSizePreset;
      orientation?: PageOrientation;
      customDimensions?: { width: number; height: number };
      pdfBackground?: PageData["pdfBackground"];
      pdfLinks?: PageData["pdfLinks"];
      /** Pre-assigned page ID (lets generators link pages before they exist); must be unique */
      id?: string;
      /** Initial page elements (typed text, shapes…) */
      elements?: PageData["elements"];
      /** Initial ink strokes */
      strokes?: PageData["strokes"];
      bookmark?: PageData["bookmark"];
    }[],
    insertIndex?: number,
    options?: { syncMarkdown?: boolean },
  ): Promise<PageData[]> {
    if (specs.length === 0) return [];
    const now = Date.now();
    let cursor =
      insertIndex !== undefined
        ? Math.max(0, Math.min(pages.length, insertIndex))
        : pages.length;

    // Also skip files notebook.json does not list (yet), such as a page another device just added
    const usedFiles = new Set(Object.values(handle.metadata.pageFiles));
    for (const file of (await this.fs.list(joinVaultPath(handle.dirPath, "pages"))).files) {
      usedFiles.add(file.split("/").pop() ?? "");
    }
    let fileNum = pages.length + 1;
    const created: PageData[] = [];

    for (const opts of specs) {
      const sizePreset = opts.sizePreset ?? handle.metadata.defaultPageSize;
      const orientation = opts.orientation ?? handle.metadata.defaultOrientation;
      const dims = resolvePageDimensions(sizePreset, orientation, opts.customDimensions);
      const id = opts.id && !handle.metadata.pageFiles[opts.id] ? opts.id : generateId("pg");

      let filename = newPageFilename(fileNum);
      while (usedFiles.has(filename)) filename = newPageFilename(fileNum);
      usedFiles.add(filename);
      fileNum++;

      const newPage: PageData = {
        formatVersion: FORMAT_VERSION,
        id,
        pageNumber: cursor + 1,
        width: dims.width,
        height: dims.height,
        orientation,
        sizePreset,
        template: opts.template ? { ...opts.template } : { ...handle.metadata.defaultTemplate },
        ...(opts.pdfBackground ? { pdfBackground: opts.pdfBackground } : {}),
        ...(opts.pdfLinks && opts.pdfLinks.length > 0 ? { pdfLinks: opts.pdfLinks } : {}),
        rotation: 0,
        strokes: opts.strokes ? [...opts.strokes] : [],
        elements: opts.elements ? [...opts.elements] : [],
        ...(opts.bookmark ? { bookmark: opts.bookmark } : {}),
        createdAt: now,
        updatedAt: now,
      };

      pages.splice(cursor, 0, newPage);
      handle.metadata.pageOrder.splice(cursor, 0, id);
      handle.metadata.pageFiles[id] = filename;
      created.push(newPage);
      cursor++;
    }

    this.renumberPages(pages);

    for (const page of created) {
      const filename = handle.metadata.pageFiles[page.id];
      const pPath = joinVaultPath(handle.dirPath, "pages", filename);
      const raw = serializePageData(page);
      const base = takeBaseline(page);
      await this.fs.writeText(pPath, raw);
      this.baselines.set(page, { ...base, disk: fingerprint(raw) });
    }

    await this.saveMetadata(handle.dirPath, handle.metadata);
    if (options?.syncMarkdown !== false) {
      await this.syncMarkdownBridge(handle, pages);
    }
    return created;
  }

  /**
   * Duplicates an existing page (strokes, elements, template, PDF background) right after it.
   */
  async duplicatePage(
    handle: NotebookHandle,
    pages: PageData[],
    pageId: string,
  ): Promise<PageData | null> {
    const idx = pages.findIndex((p) => p.id === pageId);
    if (idx === -1) return null;
    const src = pages[idx];
    const cloned = await this.addPage(handle, pages, {
      insertIndex: idx + 1,
      template: { ...src.template },
      sizePreset: src.sizePreset,
      orientation: src.orientation,
      customDimensions: { width: src.width, height: src.height },
      pdfBackground: src.pdfBackground ? { ...src.pdfBackground } : undefined,
      pdfLinks: src.pdfLinks ? src.pdfLinks.map((l) => ({ ...l, bbox: { ...l.bbox }, action: { ...l.action } })) : undefined,
    });
    cloned.rotation = src.rotation;
    if (src.title !== undefined) cloned.title = src.title;
    if (src.bookmark) cloned.bookmark = { ...src.bookmark, id: generateId("bm") };
    // Deep copies: text runs and shape corners must not be shared with the original
    const copy = <T extends Stroke | PageElement>(item: T, id: string): T => {
      const made = { ...(JSON.parse(JSON.stringify(item)) as T), id };
      delete made.by;
      return made;
    };
    const newIds = new Map(src.elements.map((el) => [el.id, generateId("el")]));
    cloned.strokes = src.strokes.map((s) => copy(s, generateId("str")));
    cloned.elements = src.elements.map((el) => {
      const made = copy(el, newIds.get(el.id)!);
      if (made.type === "connector") {
        // Tied to the copied shapes, not to those on the other page
        if (made.fromElementId) made.fromElementId = newIds.get(made.fromElementId) ?? made.fromElementId;
        if (made.toElementId) made.toElementId = newIds.get(made.toElementId) ?? made.toElementId;
      }
      return made;
    });
    await this.savePage(handle, cloned, pages);
    return cloned;
  }

  /**
   * Reorders pages (for Page Navigator drag-and-drop & PDF page manipulation).
   */
  async reorderPages(
    handle: NotebookHandle,
    pages: PageData[],
    fromIndex: number,
    toIndex: number,
  ): Promise<void> {
    if (
      fromIndex < 0 ||
      fromIndex >= pages.length ||
      toIndex < 0 ||
      toIndex >= pages.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const [moved] = pages.splice(fromIndex, 1);
    pages.splice(toIndex, 0, moved);
    handle.metadata.pageOrder = pages.map((p) => p.id);
    this.renumberPages(pages);
    await this.saveMetadata(handle.dirPath, handle.metadata);
    await this.syncMarkdownBridge(handle, pages);
  }

  /**
   * Rotates a page by +90 degrees clockwise (0 -> 90 -> 180 -> 270 -> 0).
   */
  async rotatePage(
    handle: NotebookHandle,
    pages: PageData[],
    pageId: string,
    deltaDegrees = 90,
  ): Promise<PageData | null> {
    const page = pages.find((p) => p.id === pageId);
    if (!page) return null;
    page.rotation = ((page.rotation + deltaDegrees) % 360 + 360) % 360;
    await this.savePage(handle, page, pages);
    return page;
  }

  /**
   * Moves a page into recoverable `.trash/` instead of permanently deleting it.
   */
  async trashPage(
    handle: NotebookHandle,
    pages: PageData[],
    pageId: string,
  ): Promise<TrashEntry | null> {
    if (pages.length <= 1) return null; // Keep at least one page in a notebook
    const idx = pages.findIndex((p) => p.id === pageId);
    if (idx === -1) return null;

    const [removed] = pages.splice(idx, 1);
    const filename = handle.metadata.pageFiles[pageId] ?? formatPageFilename(removed.pageNumber);
    const origPath = joinVaultPath(handle.dirPath, "pages", filename);
    const trashId = generateId("tr");
    const trashPath = joinVaultPath(this.trashRoot(), `${trashId}_${filename}`);

    await this.fs.mkdir(this.trashRoot());
    if (await this.fs.exists(origPath)) {
      await this.fs.rename(origPath, trashPath);
    } else {
      await this.fs.writeText(trashPath, serializePageData(removed));
    }

    handle.metadata.pageOrder = handle.metadata.pageOrder.filter((id) => id !== pageId);
    delete handle.metadata.pageFiles[pageId];
    this.markRemoval(handle.metadata, pageId, true);
    this.renumberPages(pages);
    await this.saveMetadata(handle.dirPath, handle.metadata);
    await this.syncMarkdownBridge(handle, pages);

    const entry: TrashEntry = {
      id: trashId,
      kind: "page",
      title: `${handle.metadata.title} — Page ${removed.pageNumber}`,
      originalPath: origPath,
      trashPath,
      deletedAt: Date.now(),
      parentNotebookId: handle.metadata.id,
      pageNumber: removed.pageNumber,
    };
    await this.appendTrashEntry(entry);
    return entry;
  }

  /**
   * Moves an entire notebook into recoverable `.trash/`.
   */
  async trashNotebook(handle: NotebookHandle): Promise<TrashEntry> {
    const trashId = generateId("tr");
    const trashPath = joinVaultPath(
      this.trashRoot(),
      `${trashId}_${sanitizeFilename(handle.metadata.title)}`,
    );
    await this.fs.mkdir(this.trashRoot());
    await this.fs.rename(handle.dirPath, trashPath);

    const entry: TrashEntry = {
      id: trashId,
      kind: "notebook",
      title: handle.metadata.title,
      originalPath: handle.dirPath,
      trashPath,
      deletedAt: Date.now(),
    };
    await this.appendTrashEntry(entry);
    return entry;
  }

  async listTrash(): Promise<TrashEntry[]> {
    const path = this.trashManifestPath();
    if (!(await this.fs.exists(path))) return [];
    try {
      const raw = await this.fs.readText(path);
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as TrashEntry[]) : [];
    } catch {
      return [];
    }
  }

  /**
   * Restores a trashed notebook or page back to its original vault location.
   */
  async restoreFromTrash(trashId: string): Promise<TrashEntry | null> {
    const entries = await this.listTrash();
    const idx = entries.findIndex((e) => e.id === trashId);
    if (idx === -1) return null;
    const entry = entries[idx];

    if (entry.kind === "notebook") {
      let target = entry.originalPath;
      for (let n = 1; await this.fs.exists(target); n++) {
        target = `${entry.originalPath} (Restored${n > 1 ? ` ${n}` : ""})`;
      }
      await this.fs.rename(entry.trashPath, target);
    } else if (entry.kind === "page") {
      await this.restorePage(entry);
    }

    entries.splice(idx, 1);
    await this.writeTrashManifest(entries);
    return entry;
  }

  private async restorePage(entry: TrashEntry): Promise<void> {
    // The notebook may have been renamed or moved since
    let parentDir = entry.originalPath.replace(/\/pages\/[^/]+$/, "");
    const owner = (await this.listNotebooks()).find((nb) => nb.metadata.id === entry.parentNotebookId);
    if (owner) parentDir = owner.dirPath;
    if (!(await this.fs.exists(this.notebookMetadataPath(parentDir)))) {
      throw new Error("The notebook this page belongs to is not in the Library. Restore the notebook first.");
    }
    const raw = await this.fs.readText(entry.trashPath);
    const page = parsePageData(raw).data;
    const target = await this.freePath(joinVaultPath(parentDir, "pages"), entry.originalPath.split("/").pop() ?? "page.ink");
    await this.fs.rename(entry.trashPath, target);
    await this.updateMetadata(parentDir, (meta) => {
      const id = meta.pageOrder.includes(page.id) ? generateId("pg") : page.id;
      meta.pageOrder.push(id);
      meta.pageFiles[id] = target.split("/").pop()!;
      if (meta.pageRemovals?.[id]) this.markRemoval(meta, id, false);
    });
  }

  /** Writes the Trash list, keeping a copy of the current file when it cannot be read. */
  private async writeTrashManifest(entries: readonly TrashEntry[]): Promise<void> {
    const path = this.trashManifestPath();
    if (await this.fs.exists(path)) {
      const raw = await this.fs.readText(path);
      try {
        if (!Array.isArray(JSON.parse(raw))) throw new Error("not a list");
      } catch {
        await this.keepDamagedCopy(this.trashRoot(), "manifest.json", raw);
      }
    }
    await this.fs.writeText(path, JSON.stringify(entries, null, 2));
  }

  /**
   * Permanently deletes a single item from `.trash/`.
   */
  async emptyTrashItem(trashId: string): Promise<void> {
    const entries = await this.listTrash();
    const idx = entries.findIndex((e) => e.id === trashId);
    if (idx === -1) return;
    const entry = entries[idx];
    if (entry.kind === "notebook") {
      await this.fs.rmdir(entry.trashPath, true);
    } else {
      await this.fs.remove(entry.trashPath);
    }
    entries.splice(idx, 1);
    await this.writeTrashManifest(entries);
  }

  /**
   * Saves a binary attachment (image, PDF, sticker) inside `<notebook>/attachments/` and returns its
   * path. A different file that already has this name is kept; the new one gets a number.
   */
  async saveAttachment(
    dirPath: string,
    filename: string,
    data: Uint8Array,
  ): Promise<string> {
    const safeName = this.sharedName(sanitizeFilename(filename, "attachment.bin"), contentTag(data));
    const dir = joinVaultPath(dirPath, "attachments");
    const wanted = joinVaultPath(dir, safeName);
    if ((await this.fs.exists(wanted)) && (await this.fs.stat(wanted))?.size === data.byteLength) {
      const same = await this.fs.readBinary(wanted);
      if (same.every((byte, i) => byte === data[i])) return joinVaultPath("attachments", safeName);
    }
    const fullPath = await this.freePath(dir, safeName);
    await this.fs.writeBinary(fullPath, data);
    return joinVaultPath("attachments", fullPath.split("/").pop()!);
  }

  /**
   * Saves an audio recording inside `<notebook>/audio/` and registers it in metadata.
   */
  async saveAudioRecording(
    handle: NotebookHandle,
    recordingMeta: Omit<AudioRecordingMeta, "filePath">,
    audioBytes: Uint8Array,
    extension = "webm",
  ): Promise<AudioRecordingMeta> {
    const safeName = this.sharedName(
      sanitizeFilename(`${recordingMeta.title || recordingMeta.id}.${extension}`),
      recordingMeta.id.slice(-6),
    );
    const fullPath = await this.freePath(joinVaultPath(handle.dirPath, "audio"), safeName);
    const relPath = joinVaultPath("audio", fullPath.split("/").pop()!);
    await this.fs.writeBinary(fullPath, audioBytes);

    const fullMeta: AudioRecordingMeta = {
      ...recordingMeta,
      filePath: relPath,
    };
    handle.metadata.audioRecordings.push(fullMeta);
    await this.saveMetadata(handle.dirPath, handle.metadata);
    return fullMeta;
  }

  private async appendTrashEntry(entry: TrashEntry): Promise<void> {
    const list = await this.listTrash();
    list.unshift(entry);
    await this.writeTrashManifest(list);
  }

  private renumberPages(pages: PageData[]): void {
    for (let i = 0; i < pages.length; i++) {
      pages[i].pageNumber = i + 1;
    }
  }
}
