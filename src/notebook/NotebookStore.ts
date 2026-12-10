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
import { RecoveryJournal, type JournalRecoveryReport } from "./RecoveryJournal";
import { renderNotebookMarkdown } from "./MarkdownBridge";
import { VersionHistoryManager } from "../history/VersionHistory";
import { formatPageFilename, generateId } from "../utils/id";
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

export interface LoadedNotebook {
  handle: NotebookHandle;
  pages: PageData[];
  index: HandwritingIndex;
  recoveryReport: JournalRecoveryReport;
  warnings: string[];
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
    while (await this.fs.exists(this.notebookMetadataPath(baseDir))) {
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
      await this.fs.writeText(pPath, serializePageData(page));
    }
    await this.fs.writeText(this.notebookMetadataPath(baseDir), JSON.stringify(metadata, null, 2));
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
    if (cleanFolder === handle.metadata.folder) {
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

    handle.metadata.folder = cleanFolder;
    await this.saveMetadata(destDir, handle.metadata);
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

    const parentDir = handle.metadata.folder
      ? joinVaultPath(this.notebooksRoot, handle.metadata.folder)
      : this.notebooksRoot;
    let destDir = joinVaultPath(parentDir, cleanTitle);
    let suffix = 1;
    while (destDir !== handle.dirPath && (await this.fs.exists(destDir))) {
      suffix++;
      destDir = joinVaultPath(parentDir, `${cleanTitle} ${suffix}`);
    }
    const finalTitle = suffix > 1 ? `${cleanTitle} ${suffix}` : cleanTitle;

    const oldMdFilename = `${sanitizeFilename(handle.metadata.title)}.note.md`;
    if (destDir !== handle.dirPath) {
      await this.fs.rename(handle.dirPath, destDir);
    }

    const oldMdInNewDir = joinVaultPath(destDir, oldMdFilename);
    const newMdPath = this.notebookMarkdownPath(destDir, finalTitle);
    if (oldMdInNewDir !== newMdPath && (await this.fs.exists(oldMdInNewDir))) {
      await this.fs.rename(oldMdInNewDir, newMdPath);
    }

    handle.metadata.title = finalTitle;
    handle.metadata.updatedAt = Date.now();
    await this.saveMetadata(destDir, handle.metadata);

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

    // Update `metadata.folder` inside all notebooks that lived under `cleanOld`
    const all = await this.listNotebooks();
    const oldPrefix = `${cleanOld}/`;
    for (const nb of all) {
      if (nb.metadata.folder === cleanOld) {
        nb.metadata.folder = newFolderPath;
        await this.saveMetadata(nb.dirPath, nb.metadata);
      } else if (nb.metadata.folder.startsWith(oldPrefix)) {
        nb.metadata.folder = `${newFolderPath}/${nb.metadata.folder.slice(oldPrefix.length)}`;
        await this.saveMetadata(nb.dirPath, nb.metadata);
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
  ): Promise<{ movedCount: number; trashedCount: number; parentFolder: string }> {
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
    if (await this.fs.exists(fullPath)) {
      await this.fs.rmdir(fullPath, true);
    }

    return { movedCount, trashedCount, parentFolder };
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
   * Opens a notebook from disk, running crash recovery, schema migration, and malformed-file salvage.
   */
  async loadNotebook(dirPath: string): Promise<LoadedNotebook> {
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
    warnings.push(...metaParsed.warnings);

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
        parsed.data.pageNumber = pageNum;
        pages.push(parsed.data);
        warnings.push(...parsed.warnings);
      } else {
        warnings.push(`Missing page file ${filename}; recreated empty placeholder page.`);
        const dims = resolvePageDimensions(metadata.defaultPageSize, metadata.defaultOrientation);
        pages.push({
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
        });
      }
      pageNum++;
    }

    if (metadataRepaired) metadata.pageOrder = keptOrder;

    // Salvage any untracked .ink files in pages/ (e.g. from sync conflict or manual copy)
    for (const fPath of existingFiles.files) {
      const name = fPath.split("/").pop() ?? "";
      if (!name.endsWith(".ink") || knownFiles.has(name) || consumedFiles.has(name)) continue;
      try {
        const raw = await this.fs.readText(fPath);
        const parsed = parsePageData(raw, { pageNumber: pageNum });
        parsed.data.pageNumber = pageNum;
        pages.push(parsed.data);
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
    metadata.lastOpenedAt = Date.now();
    await this.saveMetadata(dirPath, metadata);

    return {
      handle: {
        metadata,
        dirPath,
        markdownPath: this.notebookMarkdownPath(dirPath, metadata.title),
      },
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
    metadata.updatedAt = Date.now();
    await this.fs.writeText(this.notebookMetadataPath(dirPath), JSON.stringify(metadata, null, 2));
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
    const fresh = (await this.fs.exists(metaPath))
      ? parseNotebookMetadata(await this.fs.readText(metaPath), dirPath.split("/").pop() || "Notebook").data
      : cached;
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
    page.updatedAt = Date.now();
    const filename = handle.metadata.pageFiles[page.id] ?? formatPageFilename(page.pageNumber);
    handle.metadata.pageFiles[page.id] = filename;
    const targetPath = joinVaultPath(handle.dirPath, "pages", filename);

    await this.journal.safeWritePage(handle.dirPath, targetPath, page);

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

    const usedFiles = new Set(Object.values(handle.metadata.pageFiles));
    let fileNum = pages.length + 1;
    const created: PageData[] = [];

    for (const opts of specs) {
      const sizePreset = opts.sizePreset ?? handle.metadata.defaultPageSize;
      const orientation = opts.orientation ?? handle.metadata.defaultOrientation;
      const dims = resolvePageDimensions(sizePreset, orientation, opts.customDimensions);
      const id = opts.id && !handle.metadata.pageFiles[opts.id] ? opts.id : generateId("pg");

      let filename = formatPageFilename(fileNum);
      while (usedFiles.has(filename)) {
        fileNum++;
        filename = formatPageFilename(fileNum);
      }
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
      await this.fs.writeText(pPath, serializePageData(page));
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
    cloned.strokes = src.strokes.map((s) => ({
      ...s,
      id: generateId("str"),
      points: s.points.map((pt) => ({ ...pt })),
      style: { ...s.style },
      bbox: { ...s.bbox },
    }));
    cloned.elements = src.elements.map((el) => ({ ...el, id: generateId("el") }));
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
      if (await this.fs.exists(target)) {
        target = `${target} (Restored)`;
      }
      await this.fs.rename(entry.trashPath, target);
    } else if (entry.kind === "page") {
      // Restore page file and re-attach to parent notebook metadata
      await this.fs.rename(entry.trashPath, entry.originalPath);
      const parentDir = entry.originalPath.replace(/\/pages\/[^/]+$/, "");
      const metaPath = this.notebookMetadataPath(parentDir);
      if (await this.fs.exists(metaPath)) {
        const metaRaw = await this.fs.readText(metaPath);
        const meta = parseNotebookMetadata(metaRaw).data;
        const pageRaw = await this.fs.readText(entry.originalPath);
        const page = parsePageData(pageRaw).data;
        const filename = entry.originalPath.split("/").pop() ?? formatPageFilename(meta.pageOrder.length + 1);
        if (!meta.pageOrder.includes(page.id)) {
          meta.pageOrder.push(page.id);
        }
        meta.pageFiles[page.id] = filename;
        await this.saveMetadata(parentDir, meta);
      }
    }

    entries.splice(idx, 1);
    await this.fs.writeText(this.trashManifestPath(), JSON.stringify(entries, null, 2));
    return entry;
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
    await this.fs.writeText(this.trashManifestPath(), JSON.stringify(entries, null, 2));
  }

  /**
   * Saves a binary attachment (image, PDF, sticker) inside `<notebook>/attachments/`.
   */
  async saveAttachment(
    dirPath: string,
    filename: string,
    data: Uint8Array,
  ): Promise<string> {
    const safeName = sanitizeFilename(filename, "attachment.bin");
    const relPath = joinVaultPath("attachments", safeName);
    const fullPath = joinVaultPath(dirPath, relPath);
    await this.fs.writeBinary(fullPath, data);
    return relPath;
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
    const safeName = sanitizeFilename(`${recordingMeta.title || recordingMeta.id}.${extension}`);
    const relPath = joinVaultPath("audio", safeName);
    const fullPath = joinVaultPath(handle.dirPath, relPath);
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
    await this.fs.writeText(this.trashManifestPath(), JSON.stringify(list, null, 2));
  }

  private renumberPages(pages: PageData[]): void {
    for (let i = 0; i < pages.length; i++) {
      pages[i].pageNumber = i + 1;
    }
  }
}
