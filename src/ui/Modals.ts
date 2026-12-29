/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { App, Modal, Notice, Setting } from "obsidian";
import { styleDestructive } from "./ObsidianCompat";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type { PageData } from "../types/notebook";
import type { Stroke } from "../types/ink";
import { PdfExporter } from "../pdf/PdfExporter";
import { loadSvgAssets, SvgExporter } from "../export/SvgExporter";
import { MarkdownExporter } from "../export/MarkdownExporter";
import { ArchiveImporter } from "../import/ArchiveImporter";
import { StrokeEngine } from "../ink/StrokeEngine";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";
import { COVER_CATALOG } from "./CoverArt";
import { appendFolderIcon, appendIcon, FOLDER_ICON_OPTIONS } from "./Icons";
import { CreateItemModal, twoStepClick } from "./CreateItemModal";
import { PadPointer } from "./StampDrawModal";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { FolderIconId, FolderPattern, FolderStyle } from "../types/settings";

export const COVER_OPTIONS = COVER_CATALOG;

/** Opens the combined create dialog on its Notebook tab (Planner and Folder are one tab away). */
export class CreateNotebookModal extends CreateItemModal {
  constructor(app: App, plugin: LibreNotesPlugin, onCreated: (loaded: LoadedNotebook) => void, initialFolder = "") {
    super(app, plugin, {
      tab: "notebook",
      folder: initialFolder,
      onNotebook: onCreated,
      onFolder: (folderPath) => {
        plugin.refreshSidebarViews();
        void plugin.openLibraryView(folderPath);
      },
    });
  }
}

/** Which notebook wrote each file in the Exports folder, so two with one title never share a file. */
const EXPORT_OWNERS = ".librenotes-exports.json";

/**
 * The name to export under: the one this notebook used before, else the first that would not write
 * over another notebook's export. `outputs` lists what one export with that name writes.
 */
export async function claimExportStem(
  fs: FileSystemAdapter,
  outFolder: string,
  notebook: { id: string; title: string; titleIsShared: boolean },
  outputs: (stem: string) => string[],
): Promise<{ stem: string; record: () => Promise<void> }> {
  const ownersPath = joinVaultPath(outFolder, EXPORT_OWNERS);
  const readOwners = async (): Promise<Record<string, string>> => {
    try {
      if (await fs.exists(ownersPath)) return (JSON.parse(await fs.readText(ownersPath)) as Record<string, string> | null) ?? {};
    } catch {
      // Unreadable: treated like exports made before the list existed
    }
    return {};
  };
  const owners = await readOwners();
  const base = sanitizeFilename(notebook.title);
  const keys = (stem: string) => outputs(stem).map((name) => name.toLowerCase());
  const stemAt = (n: number) => (n === 1 ? base : `${base} ${n}`);

  let stem = "";
  for (let n = 1; n <= Object.keys(owners).length + 1 && !stem; n++) {
    if (keys(stemAt(n)).some((key) => owners[key] === notebook.id)) stem = stemAt(n);
  }
  for (let n = 1; !stem; n++) {
    let taken = false;
    for (const name of outputs(stemAt(n))) {
      const owner = owners[name.toLowerCase()];
      // A file nobody is listed for is replaced only when no other notebook could have made it
      const unknown = !owner && (notebook.titleIsShared || n > 1) && (await fs.exists(joinVaultPath(outFolder, name)));
      if ((owner && owner !== notebook.id) || unknown) taken = true;
    }
    if (!taken) stem = stemAt(n);
  }

  return {
    stem,
    record: async () => {
      const latest = await readOwners();
      for (const key of keys(stem)) latest[key] = notebook.id;
      await fs.writeText(ownersPath, JSON.stringify(latest, null, 2));
    },
  };
}

/** Brings Library search up to date for notebooks that were renamed, moved, trashed or restored. */
export async function reindexNotebooks(plugin: LibreNotesPlugin, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const wanted = new Set(ids);
  const found = (await plugin.store.listNotebooks()).filter((nb) => wanted.has(nb.metadata.id));
  for (const id of wanted) plugin.searchEngine.removeNotebook(id);
  for (const nb of found) {
    try {
      const loaded = await plugin.store.loadNotebook(nb.dirPath);
      plugin.searchEngine.indexNotebook(loaded.handle.dirPath, loaded.handle.metadata, loaded.pages, loaded.index);
    } catch {
      // Unreadable right now: "Re-index" in Settings picks it up later
    }
  }
}

export class ExportNotebookModal extends Modal {
  private exporting = false;
  private readonly pdfExporter = new PdfExporter();
  private readonly svgExporter = new SvgExporter();
  private readonly mdExporter = new MarkdownExporter();
  private readonly archiveExporter = new ArchiveImporter();

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly notebook: LoadedNotebook,
    private readonly currentPage: PageData,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: `Export "${this.notebook.handle.metadata.title}"` });

    const outFolder = joinVaultPath(this.plugin.settings.notebooksRoot, "Exports");
    const fs = this.plugin.fsAdapter;
    const meta = this.notebook.handle.metadata;

    /** Runs one export under this notebook's own file name and says how it went. */
    const run = (what: string, outputs: (stem: string) => string[], write: (stem: string) => Promise<string>) => async () => {
      if (this.exporting) return;
      this.exporting = true;
      try {
        const title = sanitizeFilename(meta.title).toLowerCase();
        const namesakes = (await this.plugin.store.listNotebooks()).filter(
          (nb) => sanitizeFilename(nb.metadata.title).toLowerCase() === title,
        );
        const claim = await claimExportStem(fs, outFolder, { id: meta.id, title: meta.title, titleIsShared: namesakes.length > 1 }, outputs);
        const outPath = await write(claim.stem);
        await claim.record();
        new Notice(`Exported ${what} to ${outPath}`);
        this.close();
      } catch (err) {
        new Notice(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 8000);
      } finally {
        this.exporting = false;
      }
    };

    new Setting(contentEl)
      .setName("Vector PDF (Multi-page + Searchable Text Layer)")
      .setDesc("Exports all pages as a crisp vector PDF into your vault's Exports folder.")
      .addButton((btn) =>
        btn.setCta().setButtonText("Export PDF").onClick(
          run("vector PDF", (stem) => [`${stem}.pdf`], async (stem) => {
            const bytes = await this.pdfExporter.exportNotebookToPdf(
              fs,
              this.notebook.handle.dirPath,
              meta,
              this.notebook.pages,
              this.notebook.index,
              { includeTemplates: true, includeSearchableTextLayer: true },
            );
            const outPath = joinVaultPath(outFolder, `${stem}.pdf`);
            await fs.writeBinary(outPath, bytes);
            return outPath;
          }),
        ),
      );

    const pageNo = this.currentPage.pageNumber;
    new Setting(contentEl)
      .setName(`Current Page Vector SVG (Page ${pageNo})`)
      .setDesc("Standalone lossless SVG vector drawing of the active page.")
      .addButton((btn) =>
        btn.setButtonText("Export SVG").onClick(
          run("SVG", (stem) => [`${stem}-page-${pageNo}.svg`], async (stem) => {
            const svg = this.svgExporter.exportPageToSvg(this.currentPage, {
              includeTemplate: true,
              cover: meta.cover,
              // Pictures and the PDF page underneath live in other files
              ...(await loadSvgAssets(fs, this.notebook.handle.dirPath, this.currentPage)),
            });
            const outPath = joinVaultPath(outFolder, `${stem}-page-${pageNo}.svg`);
            await fs.writeText(outPath, svg);
            return outPath;
          }),
        ),
      );

    new Setting(contentEl)
      .setName("Obsidian Markdown + Embedded Page SVGs")
      .setDesc("Exports recognized text, LaTeX equations, links, and SVG page renders.")
      .addButton((btn) =>
        btn.setButtonText("Export Markdown").onClick(
          run("Markdown", (stem) => [`${stem}.md`, `${stem.replace(/[#^[\]]/g, "_")}-pages`], async (stem) => {
            const res = await this.mdExporter.exportNotebook(fs, outFolder, meta, this.notebook.pages, this.notebook.index, {
              includeSvgPages: true,
              notebookDir: this.notebook.handle.dirPath,
              fileStem: stem,
            });
            return res.markdownPath;
          }),
        ),
      );

    new Setting(contentEl)
      .setName("Portable Open Archive (.librenote)")
      .setDesc("Lossless ZIP archive containing all .ink vector pages, attachments, audio, and metadata.")
      .addButton((btn) =>
        btn.setButtonText("Export .librenote").onClick(
          run("archive", (stem) => [`${stem}.librenote`], async (stem) => {
            const zipBytes = await this.archiveExporter.exportLibreNoteArchive(fs, this.notebook.handle.dirPath);
            const outPath = joinVaultPath(outFolder, `${stem}.librenote`);
            await fs.writeBinary(outPath, zipBytes);
            return outPath;
          }),
        ),
      );
  }
}

export interface ImportModalOptions {
  title?: string;
  accept?: string;
  subtitle?: string;
}

const ALL_IMPORT_ACCEPT =
  ".pdf,.zip,.librenote,.noteshelf,.goodnotes,.note,.xopp,.sdoc,.sdocx,.one,.onepkg,.json,.finenote,.ink,.png,.jpg,.jpeg,.webp,.svg,.md,.markdown,.txt,.tex,.odt,.odp,.odg,.ods,.docx,.epub";

export class ImportFileModal extends Modal {
  private readonly importer = new ArchiveImporter();
  private destinationFolder: string;
  private folders: string[] = [];
  private showExportHelp = false;
  private isImporting = false;

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onImported: (loaded: LoadedNotebook) => void,
    targetFolder = "",
    private readonly options: ImportModalOptions = {},
  ) {
    super(app);
    this.destinationFolder = targetFolder;
  }

  async onOpen(): Promise<void> {
    this.modalEl.addClass("ln-import-modal-shell");
    this.folders = await this.plugin.store.listFolders();
    this.render();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.addClass("ln-import-modal");

    const title = this.options.title ?? "Import notebooks";
    const accept = this.options.accept ?? ALL_IMPORT_ACCEPT;
    const dropSubtitle = this.options.subtitle ?? "Notebook files or a PDF, several at once";

    const header = contentEl.createDiv({ cls: "ln-import-header" });
    header.createEl("h2", { cls: "ln-import-title", text: title });

    const grid = contentEl.createDiv({ cls: "ln-import-grid" });

    // ─── Left Column: Dropzone ───────────────────────────────────────────────
    const leftCol = grid.createDiv({ cls: "ln-import-left" });

    const fileInput = leftCol.createEl("input", {
      cls: "ln-hidden-file-input",
      attr: {
        type: "file",
        multiple: "true",
        accept,
      },
    });

    const statusEl = contentEl.createDiv({ cls: "ln-import-status" });

    const runImportFiles = async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0 || this.isImporting) return;
      this.isImporting = true;
      let lastLoaded: LoadedNotebook | null = null;
      let importedCount = 0;
      const preservationSummaries: string[] = [];
      const failures: string[] = [];

      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        statusEl.setText(`Importing (${i + 1}/${list.length}): "${file.name}"…`);
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const report = await this.importer.importFile(
            this.plugin.store,
            this.plugin.fsAdapter,
            file.name,
            bytes,
            this.destinationFolder,
          );
          this.plugin.searchEngine.indexNotebook(
            report.notebook.handle.dirPath,
            report.notebook.handle.metadata,
            report.notebook.pages,
            report.notebook.index,
          );
          lastLoaded = report.notebook;
          importedCount++;
          preservationSummaries.push(`${file.name}: ${report.preservation}; ${report.importedEditableStrokeCount} editable stroke(s), ${report.flattenedItemCount} flattened item(s)`);
        } catch (err) {
          failures.push(`Import failed for "${file.name}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      this.isImporting = false;
      // The next file's progress would hide a failure, and the dialog closes after any success
      if (failures.length > 0) statusEl.setText(failures.join("\n"));
      if (failures.length > 0 && !lastLoaded) new Notice(failures.join("\n"), 15000);
      if (lastLoaded) {
        new Notice(
          (importedCount === 1
            ? `Imported "${lastLoaded.handle.metadata.title}".`
            : `Imported ${importedCount} notebook(s).`) +
            [...failures, ...preservationSummaries].map((line) => `\n${line}`).join(""),
          failures.length > 0 ? 30000 : 9000,
        );
        this.close();
        this.onImported(lastLoaded);
      }
    };

    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        void runImportFiles(Array.from(fileInput.files));
        // Otherwise choosing the same file again changes nothing
        fileInput.value = "";
      }
    });

    const dropzone = leftCol.createDiv({ cls: "ln-import-dropzone" });
    const iconBox = dropzone.createDiv({ cls: "ln-import-drop-icon" });
    appendIcon(iconBox, "upload", 34);
    dropzone.createDiv({ cls: "ln-import-drop-title", text: "Drop files or a .zip" });
    dropzone.createDiv({ cls: "ln-import-drop-sub", text: dropSubtitle });

    const chooseBtn = dropzone.createEl("button", {
      cls: "ln-import-choose-btn",
      text: "Choose files",
      attr: { type: "button" },
    });
    chooseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      fileInput.click();
    });

    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.addClass("is-dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.removeClass("is-dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.removeClass("is-dragover");
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void runImportFiles(e.dataTransfer.files);
      }
    });

    // ─── Right Column: "What comes over" ─────────────────────────────────────
    const rightCol = grid.createDiv({ cls: "ln-import-info" });
    rightCol.createEl("h3", { cls: "ln-import-info-heading", text: "What comes over" });

    // Keep this list in step with what ArchiveImporter actually converts, format by format
    const checklist = rightCol.createDiv({ cls: "ln-import-checklist" });
    const comesOver: [boolean, string][] = [
      [true, "Editable ink from OneNote (.one), Noteshelf, Xournal++ and LibreNotes files"],
      [true, "Editable text from OneNote pages and Noteshelf text boxes"],
      [true, "PDF pages and pictures as backgrounds you can write on, with Noteshelf tabs and links working"],
      [true, "Audio recordings inside Notability and other ZIP exports"],
      [true, "Documents as editable text and equations: LibreOffice (.odt, .ods), Word (.docx), EPUB books, Markdown and LaTeX (.tex)"],
      [true, "LibreOffice slides and drawings (.odp, .odg) page for page, with text boxes, pictures and shapes in place"],
      [false, "Goodnotes and Notability handwriting isn't converted yet: only their PDF pages, pictures and audio come in. Export as PDF to keep the ink (flattened)."],
    ];
    for (const [ok, label] of comesOver) {
      const row = checklist.createDiv({ cls: `ln-import-check-row ${ok ? "" : "is-missing"}` });
      const chk = row.createSpan({ cls: "ln-import-check-icon" });
      appendIcon(chk, ok ? "check" : "minus", 15);
      row.createSpan({ text: label });
    }

    rightCol.createDiv({
      cls: "ln-import-apps-note ln-import-tested-note",
      text: "Tested on real notebooks: Noteshelf and OneNote. The other formats are not tested on real notebooks yet, so check the result after importing and report anything that's missing.",
    });

    rightCol.createDiv({
      cls: "ln-import-apps-note",
      text: "Samsung Notes and OneNote notebook packages (.onepkg) aren't read directly: share Samsung notes as PDF, and import OneNote sections (.one) one at a time.",
    });

    const pdfNote = rightCol.createDiv({ cls: "ln-import-pdf-note" });
    appendIcon(pdfNote, "file", 16);
    pdfNote.createSpan({
      text: "A PDF comes in as it is: you can write over its pages, but what's already on them can't be edited.",
    });

    // Move statusEl right below grid
    contentEl.appendChild(statusEl);

    // Optional inline export help drawer
    if (this.showExportHelp) {
      const helpBox = contentEl.createDiv({ cls: "ln-import-help-box" });
      helpBox.createEl("strong", { text: "How to export from other apps:" });
      const ul = helpBox.createEl("ul");
      ul.createEl("li", { text: "Goodnotes: Share → Export All → .goodnotes or PDF." });
      ul.createEl("li", { text: "Noteshelf: Share → Export → Noteshelf (.noteshelf) or PDF." });
      ul.createEl("li", { text: "Notability: Share → Other Apps → Format: Note (.note) or PDF." });
      ul.createEl("li", { text: "Xournal++: import .xopp directly; vector strokes remain editable." });
      ul.createEl("li", { text: "OneNote: download a section as .one from OneNote for the web / OneDrive; ink and text stay editable." });
      ul.createEl("li", { text: "Samsung Notes: share as PDF; proprietary ink is flattened." });
    }

    // ─── Footer Bar: Save to [Folder] + How do I export? ─────────────────────
    const footer = contentEl.createDiv({ cls: "ln-import-footer" });
    const saveWrap = footer.createDiv({ cls: "ln-import-save-to" });
    saveWrap.createSpan({ cls: "ln-import-save-label", text: "Save to" });

    const folderSelectWrap = saveWrap.createDiv({ cls: "ln-import-folder-pill" });
    appendIcon(folderSelectWrap, "folder", 14);
    const folderSel = folderSelectWrap.createEl("select", {
      cls: "ln-import-folder-select",
      attr: { "aria-label": "Destination folder" },
    });
    const rootOpt = folderSel.createEl("option", {
      value: "",
      text: `${this.plugin.settings.notebooksRoot} (top folder)`,
    });
    if (!this.destinationFolder) rootOpt.selected = true;
    for (const f of this.folders) {
      const opt = folderSel.createEl("option", { value: f, text: f });
      if (this.destinationFolder === f) opt.selected = true;
    }
    folderSel.addEventListener("change", () => {
      this.destinationFolder = folderSel.value;
    });

    const helpBtn = footer.createEl("button", {
      cls: "ln-import-help-link",
      text: this.showExportHelp ? "Hide export guide" : "How do I export?",
      attr: { type: "button" },
    });
    helpBtn.addEventListener("click", () => {
      this.showExportHelp = !this.showExportHelp;
      this.render();
    });
  }
}

export class VersionHistoryModal extends Modal {
  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly notebookDir: string,
    private readonly page: PageData,
    private readonly onRestore: (restored: PageData) => void,
  ) {
    super(app);
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: `Page ${this.page.pageNumber} — Version History` });

    const snapshots = await this.plugin.store.versionHistory.listSnapshots(
      this.notebookDir,
      this.page.id,
    );

    if (snapshots.length === 0) {
      contentEl.createEl("p", {
        text: "No saved snapshots for this page yet. Snapshots are created automatically on major saves or via 'Save Snapshot'.",
      });
      return;
    }

    for (const snap of snapshots) {
      new Setting(contentEl)
        .setName(`${snap.label} — ${new Date(snap.timestamp).toLocaleString()}`)
        .setDesc(`${snap.strokeCount} stroke(s), ${snap.elementCount} element(s)`)
        .addButton((btn) =>
          btn.setButtonText("Restore").onClick(
            twoStepClick(
              (text) => void btn.setButtonText(text),
              { idle: "Restore", confirm: "Replace current page?" },
              async () => {
                try {
                  const restored = await this.plugin.store.versionHistory.loadSnapshot(snap);
                  restored.pageNumber = this.page.pageNumber;
                  this.onRestore(restored);
                  new Notice("Restored page snapshot.");
                  this.close();
                } catch (err) {
                  new Notice(`Restore failed: ${err instanceof Error ? err.message : String(err)}`);
                }
              },
            ),
          ),
        );
    }
  }
}

export class TrashRecoveryModal extends Modal {
  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onChanged: () => void,
  ) {
    super(app);
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: "Recoverable Trash" });

    const items = await this.plugin.store.listTrash();
    if (items.length === 0) {
      contentEl.createEl("p", { text: "Trash is empty." });
      return;
    }

    const days = this.plugin.settings.trashRetentionDays;
    const isOld = (item: (typeof items)[number]) => Date.now() - item.deletedAt > days * 86_400_000;
    const old = items.filter(isOld);
    if (old.length > 0) {
      const label = `Delete ${old.length} ${old.length === 1 ? "item" : "items"} older than ${days} days`;
      new Setting(contentEl)
        .setName("Old items")
        .setDesc("Nothing is deleted unless you choose to.")
        .addButton((btn) =>
          styleDestructive(btn).setButtonText(label).onClick(
            twoStepClick(
              (text) => void btn.setButtonText(text),
              { idle: label, confirm: "Click again to delete forever" },
              async () => {
                let failed = 0;
                for (const item of old) {
                  try {
                    await this.plugin.store.emptyTrashItem(item.id);
                  } catch {
                    failed++;
                  }
                }
                if (failed > 0) new Notice(`Could not delete ${failed} of ${old.length} items.`);
                this.onChanged();
                void this.onOpen();
              },
            ),
          ),
        );
    }

    for (const item of items) {
      new Setting(contentEl)
        .setName(`${item.title} (${item.kind})`)
        .setDesc(`Deleted ${new Date(item.deletedAt).toLocaleString()}${isOld(item) ? ` · older than ${days} days` : ""}`)
        .addButton((btn) =>
          btn.setCta().setButtonText("Restore").onClick(async () => {
            try {
              await this.plugin.store.restoreFromTrash(item.id);
              new Notice(`Restored "${item.title}".`);
              // A notebook may come back beside its old place; a page belongs to its notebook
              const back = (await this.plugin.store.listNotebooks()).filter((nb) =>
                item.kind === "page"
                  ? nb.metadata.id === item.parentNotebookId
                  : nb.dirPath === item.originalPath || nb.dirPath.startsWith(`${item.originalPath} (Restored`),
              );
              await reindexNotebooks(this.plugin, back.map((nb) => nb.metadata.id));
            } catch (err) {
              new Notice(`Restore failed: ${err instanceof Error ? err.message : String(err)}`);
            }
            this.onChanged();
            void this.onOpen();
          }),
        )
        .addButton((btn) =>
          styleDestructive(btn).setButtonText("Delete Permanently").onClick(
            twoStepClick(
              (text) => void btn.setButtonText(text),
              { idle: "Delete Permanently", confirm: "Click again to delete forever" },
              async () => {
                try {
                  await this.plugin.store.emptyTrashItem(item.id);
                } catch (err) {
                  new Notice(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
                }
                this.onChanged();
                void this.onOpen();
              },
            ),
          ),
        );
    }
  }
}

export class InsertWikilinkModal extends Modal {
  private target = "";
  private alias = "";

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onInsert: (target: string, alias?: string) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: "Insert Obsidian [[Wikilink]] on Page" });

    new Setting(contentEl)
      .setName("Target Obsidian note")
      .setDesc("Type any note name (existing or new).")
      .addText((t) => {
        t.setPlaceholder("Black Holes").onChange((v) => (this.target = v));
        t.inputEl.focus();
      });

    new Setting(contentEl)
      .setName("Display alias (optional)")
      .addText((t) => t.setPlaceholder("Schwarzschild Radius").onChange((v) => (this.alias = v)));

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    const okBtn = footer.createEl("button", { cls: "mod-cta", text: "Place Wikilink" });
    okBtn.addEventListener("click", () => {
      if (!this.target.trim()) return;
      this.onInsert(this.target.trim(), this.alias.trim() || undefined);
      this.close();
    });
  }
}

export class HandwritingTrainerModal extends Modal {
  private label = "α";
  private latex = "\\alpha";
  private strokes: Stroke[] = [];
  private engine = new StrokeEngine();

  constructor(app: App, private readonly plugin: LibreNotesPlugin) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: "Train Offline Handwriting Recognizer" });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "Draw any character, digit, or STEM symbol in your own handwriting below. Samples stay 100% local in your vault.",
    });

    // "\alpha" goes with the "α" the dialog starts on; another character must not inherit it
    let prefilled = true;
    let clearLatex = () => {};
    new Setting(contentEl).setName("Character / Symbol").addText((t) =>
      t.setValue(this.label).onChange((v) => {
        this.label = v.trim();
        if (prefilled && this.label !== "α") clearLatex();
      }),
    );
    new Setting(contentEl).setName("Optional LaTeX output").addText((t) => {
      t.setValue(this.latex).setPlaceholder("\\alpha").onChange((v) => {
        this.latex = v.trim();
        prefilled = false;
      });
      clearLatex = () => {
        prefilled = false;
        this.latex = "";
        t.setValue("");
      };
    });

    const canvas = contentEl.createEl("canvas", { cls: "ln-trainer-canvas" });
    canvas.width = 280;
    canvas.height = 220;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fdfbf3";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pointer = new PadPointer();
    const redraw = () => {
      ctx.fillStyle = "#fdfbf3";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#1a1d24";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      const all = this.engine.getActiveStroke()
        ? [...this.strokes, this.engine.getActiveStroke()!]
        : this.strokes;
      for (const s of all) {
        if (s.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
        ctx.stroke();
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      const action = pointer.down(e);
      if (!action) return;
      if (action === "replace") this.engine.cancelStroke();
      // Without it, lifting outside the pad is never heard of and hovering goes on drawing
      canvas.setPointerCapture(e.pointerId);
      const r = canvas.getBoundingClientRect();
      this.engine.beginStroke(
        e.clientX - r.left,
        e.clientY - r.top,
        e.pressure || 0.5,
        e.tiltX || 0,
        e.tiltY || 0,
        this.plugin.settings.penPresets[0].style,
        e.pointerType === "pen" ? "pen" : "mouse",
      );
      redraw();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointer.owns(e)) return;
      const r = canvas.getBoundingClientRect();
      this.engine.appendPoint(e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5, e.tiltX || 0, e.tiltY || 0);
      redraw();
    });
    const finish = () => {
      const finished = this.engine.endStroke();
      if (finished) this.strokes.push(finished);
      redraw();
    };
    canvas.addEventListener("pointerup", (e) => {
      if (pointer.up(e)) finish();
    });
    canvas.addEventListener("pointercancel", (e) => {
      if (!pointer.up(e)) return;
      // A cancelled touch is the system saying it was a palm
      if (e.pointerType === "touch") this.engine.cancelStroke();
      finish();
    });

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    const clearBtn = footer.createEl("button", { text: "Clear Pad" });
    clearBtn.addEventListener("click", () => {
      this.strokes = [];
      redraw();
    });

    const saveBtn = footer.createEl("button", { cls: "mod-cta", text: "Save Training Sample" });
    saveBtn.addEventListener("click", () => void (async () => {
      if (!this.label || this.strokes.length === 0) {
        new Notice("Draw the symbol first.");
        return;
      }
      this.plugin.recognizer.trainSymbol(
        this.label,
        this.strokes,
        this.latex ? "math" : "letter",
        this.latex || undefined,
      );
      await this.plugin.saveHandwritingProfile();
      new Notice(
        `Trained offline recognizer on "${this.label}" (${this.plugin.recognizer.getUserPrototypeCount()} custom sample(s)).`,
      );
      this.strokes = [];
      redraw();
    })());
  }
}

export const FOLDER_COLOR_PALETTE: { label: string; hex: string }[] = [
  { label: "Sky Blue", hex: "#0ea5e9" },
  { label: "Amethyst", hex: "#8b5cf6" },
  { label: "Maroon", hex: "#9f1239" },
  { label: "Emerald", hex: "#10b981" },
  { label: "Amber Gold", hex: "#f59e0b" },
  { label: "Rose", hex: "#ec4899" },
  { label: "Teal", hex: "#14b8a6" },
  { label: "Obsidian Slate", hex: "#475569" },
];

const FOLDER_PATTERNS: { id: FolderPattern; label: string }[] = [
  { id: "solid", label: "Solid" },
  { id: "dots", label: "Dots" },
  { id: "grid", label: "Grid" },
  { id: "diagonal", label: "Lines" },
  { id: "stars", label: "Cosmos" },
];

function renderFolderCustomizerControls(
  parent: HTMLElement,
  state: { color: string; icon: FolderIconId; pattern: FolderPattern },
): void {
  // Live 3D Folder Preview
  const previewRow = parent.createDiv({ cls: "ln-folder-preview-row" });
  const previewVisual = previewRow.createDiv({ cls: "ln-folder-visual ln-folder-preview-card" });

  const updatePreview = () => {
    previewVisual.empty();
    previewVisual.style.setProperty("--ln-folder-color", state.color);
    previewVisual.className = `ln-folder-visual ln-folder-preview-card ln-folder-pat-${state.pattern}`;
    previewVisual.createDiv({ cls: "ln-folder-tab" });
    previewVisual.createDiv({ cls: "ln-folder-paper-peek" });
    const body = previewVisual.createDiv({ cls: "ln-folder-body" });
    if (state.icon && state.icon !== "none") {
      const emblemWrap = body.createDiv({ cls: "ln-folder-emblem-center" });
      appendFolderIcon(emblemWrap, state.icon, 30);
    }
  };
  updatePreview();

  // Color selector
  const colorWrap = parent.createDiv({ cls: "ln-folder-color-picker" });
  colorWrap.createDiv({ cls: "ln-field-label", text: "Color" });
  const swatchRow = colorWrap.createDiv({ cls: "ln-color-row" });
  const renderSwatches = () => {
    swatchRow.empty();
    for (const opt of FOLDER_COLOR_PALETTE) {
      const sw = swatchRow.createEl("button", {
        cls: `ln-color-dot ${state.color.toLowerCase() === opt.hex.toLowerCase() ? "is-selected" : ""}`,
        attr: { type: "button", title: opt.label, "aria-label": opt.label },
      });
      sw.style.backgroundColor = opt.hex;
      sw.addEventListener("click", () => {
        state.color = opt.hex;
        renderSwatches();
        updatePreview();
      });
    }
    const customColor = swatchRow.createEl("input", {
      attr: { type: "color", value: state.color, title: "Custom folder color" },
    });
    customColor.addEventListener("input", () => {
      state.color = customColor.value;
      updatePreview();
    });
  };
  renderSwatches();

  // Icon on Folder selector
  const iconWrap = parent.createDiv({ cls: "ln-folder-color-picker" });
  iconWrap.createDiv({ cls: "ln-field-label", text: "Icon on folder" });
  const iconGrid = iconWrap.createDiv({ cls: "ln-folder-icon-grid" });
  const renderIcons = () => {
    iconGrid.empty();
    for (const opt of FOLDER_ICON_OPTIONS) {
      const btn = iconGrid.createEl("button", {
        cls: `ln-folder-icon-opt ${state.icon === opt.id ? "is-selected" : ""}`,
        attr: { type: "button", title: opt.label, "aria-label": opt.label },
      });
      if (opt.id === "none") {
        btn.createSpan({ text: "—" });
      } else {
        appendFolderIcon(btn, opt.id, 17);
      }
      btn.addEventListener("click", () => {
        state.icon = opt.id;
        renderIcons();
        updatePreview();
      });
    }
  };
  renderIcons();

  // Surface Pattern selector
  const patWrap = parent.createDiv({ cls: "ln-folder-color-picker" });
  patWrap.createDiv({ cls: "ln-field-label", text: "Surface pattern" });
  const patRow = patWrap.createDiv({ cls: "ln-folder-pat-row" });
  const renderPatterns = () => {
    patRow.empty();
    for (const pat of FOLDER_PATTERNS) {
      const btn = patRow.createEl("button", {
        cls: `ln-btn-sm ${state.pattern === pat.id ? "is-active" : ""}`,
        text: pat.label,
        attr: { type: "button" },
      });
      btn.addEventListener("click", () => {
        state.pattern = pat.id;
        renderPatterns();
        updatePreview();
      });
    }
  };
  renderPatterns();
}

/** Opens the combined create dialog on its Folder tab. */
export class CreateFolderModal extends CreateItemModal {
  constructor(app: App, plugin: LibreNotesPlugin, onCreated: (folderPath: string) => void, parentFolder = "") {
    super(app, plugin, {
      tab: "folder",
      folder: parentFolder,
      onFolder: onCreated,
      onNotebook: (loaded) => {
        plugin.refreshSidebarViews();
        void plugin.openNotebook(loaded.handle.dirPath);
      },
    });
  }
}

export class CustomizeFolderModal extends Modal {
  private styleState: { color: string; icon: FolderIconId; pattern: FolderPattern };

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly folderPath: string,
    private readonly onSaved: () => void,
  ) {
    super(app);
    const existing: FolderStyle | undefined = plugin.settings.folderStyles?.[folderPath];
    const legacyColor = plugin.settings.folderColors?.[folderPath];
    this.styleState = {
      color: existing?.color ?? legacyColor ?? FOLDER_COLOR_PALETTE[0].hex,
      icon: existing?.icon ?? "none",
      pattern: existing?.pattern ?? "solid",
    };
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    const leaf = this.folderPath.split("/").pop() ?? this.folderPath;
    contentEl.createEl("h2", { text: `Customize "${leaf}"` });

    renderFolderCustomizerControls(contentEl, this.styleState);

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer
      .createEl("button", { cls: "mod-cta", text: "Save Folder Style" })
      .addEventListener("click", () => void (async () => {
        if (!this.plugin.settings.folderColors) this.plugin.settings.folderColors = {};
        if (!this.plugin.settings.folderStyles) this.plugin.settings.folderStyles = {};
        this.plugin.settings.folderColors[this.folderPath] = this.styleState.color;
        this.plugin.settings.folderStyles[this.folderPath] = { ...this.styleState };
        await this.plugin.saveSettings();
        new Notice(`Updated style for "${leaf}".`);
        this.close();
        this.onSaved();
      })());
  }
}

export class MoveToFolderModal extends Modal {
  private selectedFolder = "";
  /** A new path typed instead; erasing it goes back to the chosen folder */
  private typedFolder = "";

  constructor(
    app: App,
    private readonly folders: readonly string[],
    private readonly currentFolder: string,
    private readonly notebookTitle: string,
    private readonly onMove: (targetFolder: string) => void,
  ) {
    super(app);
    this.selectedFolder = currentFolder;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: `Move "${this.notebookTitle}"` });

    new Setting(contentEl)
      .setName("Destination folder")
      .setDesc("Choose an existing folder or leave empty for root.")
      .addDropdown((dd) => {
        dd.addOption("", "Root (No Folder)");
        for (const f of this.folders) {
          dd.addOption(f, f);
        }
        dd.setValue(this.selectedFolder).onChange((v) => (this.selectedFolder = v));
      });

    new Setting(contentEl)
      .setName("Or type a new folder path")
      .addText((t) => {
        t.setPlaceholder("e.g. University/Physics").onChange((v) => (this.typedFolder = v.trim()));
      });

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer.createEl("button", { cls: "mod-cta", text: "Move Notebook" }).addEventListener("click", () => {
      this.close();
      this.onMove(this.typedFolder || this.selectedFolder);
    });
  }
}

export class TextInputModal extends Modal {
  private value = "";

  constructor(
    app: App,
    private readonly heading: string,
    private readonly placeholder: string,
    private readonly onSubmit: (value: string) => void,
    private readonly multiline = false,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: this.heading });

    const confirm = () => {
      const trimmed = this.value.trim();
      if (!trimmed) return;
      this.close();
      this.onSubmit(trimmed);
    };

    if (this.multiline) {
      const area = contentEl.createEl("textarea", {
        cls: "ln-modal-textarea",
        attr: { placeholder: this.placeholder, rows: "4" },
      });
      area.addEventListener("input", () => (this.value = area.value));
      area.focus();
    } else {
      new Setting(contentEl).setName("Content").addText((t) => {
        t.setPlaceholder(this.placeholder).onChange((v) => (this.value = v));
        t.inputEl.focus();
        t.inputEl.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            confirm();
          }
        });
      });
    }

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer
      .createEl("button", { cls: "mod-cta", text: "Insert" })
      .addEventListener("click", confirm);
  }
}

export class RenameModal extends Modal {
  private value: string;

  constructor(
    app: App,
    private readonly heading: string,
    currentName: string,
    private readonly onRename: (newName: string) => void | Promise<void>,
  ) {
    super(app);
    this.value = currentName;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: this.heading });

    const submit = async () => {
      const trimmed = this.value.trim();
      if (!trimmed) {
        new Notice("Name cannot be empty.");
        return;
      }
      this.close();
      await this.onRename(trimmed);
    };

    new Setting(contentEl).setName("New name").addText((t) => {
      t.setValue(this.value).onChange((v) => (this.value = v));
      t.inputEl.focus();
      t.inputEl.select();
      t.inputEl.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          void submit();
        }
      });
    });

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer
      .createEl("button", { cls: "mod-cta", text: "Rename" })
      .addEventListener("click", () => void submit());
  }
}

export class DeleteFolderModal extends Modal {
  constructor(
    app: App,
    private readonly folderPath: string,
    private readonly notebookCount: number,
    private readonly onConfirm: (mode: "keep-notebooks" | "trash-notebooks") => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    const leaf = this.folderPath.split("/").pop() ?? this.folderPath;
    contentEl.createEl("h2", { text: `Delete folder "${leaf}"?` });

    if (this.notebookCount === 0) {
      contentEl.createEl("p", {
        text: `Folder "${this.folderPath}" is empty and will be removed.`,
      });
    } else {
      contentEl.createEl("p", {
        text: `Folder "${this.folderPath}" contains ${this.notebookCount} ${
          this.notebookCount === 1 ? "notebook" : "notebooks"
        }. Choose what to do with them:`,
      });
    }

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());

    if (this.notebookCount === 0) {
      const delBtn = footer.createEl("button", {
        cls: "mod-warning",
        text: "Delete Folder",
      });
      delBtn.addEventListener("click", () => void (async () => {
        this.close();
        await this.onConfirm("keep-notebooks");
      })());
    } else {
      const trashAllBtn = footer.createEl("button", {
        cls: "mod-warning",
        text: "Move Notebooks to Trash",
      });
      trashAllBtn.addEventListener("click", () => void (async () => {
        this.close();
        await this.onConfirm("trash-notebooks");
      })());

      const keepBtn = footer.createEl("button", {
        cls: "mod-cta",
        text: "Keep Notebooks & Delete Folder",
      });
      keepBtn.addEventListener("click", () => void (async () => {
        this.close();
        await this.onConfirm("keep-notebooks");
      })());
    }
  }
}
