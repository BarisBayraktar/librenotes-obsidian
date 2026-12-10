/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { App, Modal, Notice, Setting } from "obsidian";
import { styleDestructive } from "./ObsidianCompat";
import type LibreNotesPlugin from "../main";
import type { LoadedNotebook } from "../notebook/NotebookStore";
import type {
  CoverStyle,
  PageData,
  PageMode,
  PageOrientation,
  PageSizePreset,
  PaperTint,
  TemplateKind,
} from "../types/notebook";
import type { Stroke } from "../types/ink";
import { renderPageTemplate, TEMPLATE_CATALOG, type TemplateMetadata } from "../templates/TemplateRenderer";
import { PdfExporter } from "../pdf/PdfExporter";
import { SvgExporter } from "../export/SvgExporter";
import { MarkdownExporter } from "../export/MarkdownExporter";
import { ArchiveImporter } from "../import/ArchiveImporter";
import { StrokeEngine } from "../ink/StrokeEngine";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";
import {
  COVER_CATALOG,
  generateCoverSvg,
  getCoverCatalogItem,
  type CoverCategory,
} from "./CoverArt";
import { appendFolderIcon, appendIcon, FOLDER_ICON_OPTIONS } from "./Icons";
import type { FolderIconId, FolderPattern, FolderStyle } from "../types/settings";

export const COVER_OPTIONS = COVER_CATALOG;

function mountSvgSafely(container: HTMLElement, svgMarkup: string): void {
  container.empty();
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  const node = doc.documentElement;
  if (node && node.nodeName.toLowerCase() === "svg") {
    container.appendChild(activeDocument.importNode(node, true));
  }
}

export class CreateNotebookModal extends Modal {
  private title = "";
  private folder = "";
  private coverStyle: CoverStyle = "astro-constellations";
  private coverCategory: CoverCategory = "Astro & Cosmos";
  private accentColor = "#7dd3fc";
  private customCoverColor = "#1e293b";
  private customSpineColor = "#0f172a";
  private customCoverImageDataUrl?: string;
  private customCoverImageBytes?: Uint8Array;
  private customCoverImageName?: string;
  private pageMode: PageMode;
  private pageSize: PageSizePreset;
  private orientation: PageOrientation;
  private templateKind: TemplateKind;
  private paperTint: PaperTint;
  private customPaperColor = "#fff8e7";
  private tagsInput = "";

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onCreated: (loaded: LoadedNotebook) => void,
    initialFolder = "",
  ) {
    super(app);
    this.folder = initialFolder;
    this.pageMode = plugin.settings.defaultPageMode;
    this.pageSize = plugin.settings.defaultPageSize;
    this.orientation = plugin.settings.defaultOrientation;
    this.templateKind = plugin.settings.defaultTemplate.kind;
    this.paperTint = plugin.settings.defaultTemplate.paperTint;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: "New LibreNotes Notebook" });

    // Live Noteshelf-style Cover & Paper Preview row
    const previewRow = contentEl.createDiv({ cls: "ln-create-preview-row" });
    const coverPreviewBox = previewRow.createDiv({ cls: "ln-create-cover-preview" });
    const updateCoverPreview = () => {
      if (this.coverStyle === "custom" && this.customCoverImageDataUrl) {
        coverPreviewBox.empty();
        const img = coverPreviewBox.createEl("img", {
          attr: { src: this.customCoverImageDataUrl, alt: "Custom cover preview" },
        });
        img.addClass("ln-cover-fill-img");
      } else {
        mountSvgSafely(
          coverPreviewBox,
          generateCoverSvg(
            {
              style: this.coverStyle,
              accentColor: this.accentColor,
              customColor: this.customCoverColor,
              customSpineColor: this.customSpineColor,
            },
            this.title || "My Notebook",
          ),
        );
      }
    };
    updateCoverPreview();

    new Setting(contentEl).setName("Notebook title").addText((t) => {
      t.setPlaceholder("e.g. Astrophysics Lectures").onChange((v) => {
        this.title = v;
        updateCoverPreview();
      });
      t.inputEl.focus();
    });

    new Setting(contentEl)
      .setName("Folder / Subfolder")
      .setDesc("Optional nested folder path inside Notebooks root (e.g. University/Physics).")
      .addText((t) => t.setValue(this.folder).setPlaceholder("University/Physics").onChange((v) => (this.folder = v)));

    // Categorized Galaxy of Covers
    const coverSection = contentEl.createDiv({ cls: "ln-cover-picker" });
    coverSection.createDiv({ cls: "ln-field-label", text: "Choose Cover" });

    const categories: CoverCategory[] = [
      "Astro & Cosmos",
      "Programming",
      "Math",
      "Physics",
      "Chemistry",
      "Biology",
      "Marble",
      "Composition",
      "Band",
      "Horizon",
      "Grids & Gradients",
      "Classic Leather",
      "Botanical & Art",
      "Custom",
    ];
    const catTabs = coverSection.createDiv({ cls: "ln-tag-chips" });
    const coverGrid = coverSection.createDiv({ cls: "ln-cover-grid" });
    const customPanel = coverSection.createDiv({ cls: "ln-custom-cover-panel" });

    const renderCoverSection = () => {
      catTabs.empty();
      for (const cat of categories) {
        const tab = catTabs.createEl("button", {
          cls: `ln-chip-btn ${this.coverCategory === cat ? "is-active" : ""}`,
          text: cat,
          attr: { type: "button" },
        });
        tab.addEventListener("click", () => {
          this.coverCategory = cat;
          if (cat === "Custom") {
            this.coverStyle = "custom";
            updateCoverPreview();
          }
          renderCoverSection();
        });
      }

      coverGrid.empty();
      customPanel.empty();

      if (this.coverCategory === "Custom") {
        const row = customPanel.createDiv({ cls: "ln-toolbar-group" });
        row.createSpan({ text: "Cover Color:" });
        const bgInput = row.createEl("input", {
          attr: { type: "color", value: this.customCoverColor },
        });
        bgInput.addEventListener("input", () => {
          this.coverStyle = "custom";
          this.customCoverColor = bgInput.value;
          this.customCoverImageDataUrl = undefined;
          updateCoverPreview();
        });

        row.createSpan({ text: "Spine:" });
        const spInput = row.createEl("input", {
          attr: { type: "color", value: this.customSpineColor },
        });
        spInput.addEventListener("input", () => {
          this.coverStyle = "custom";
          this.customSpineColor = spInput.value;
          updateCoverPreview();
        });

        row.createSpan({ text: "Upload Cover Image:" });
        const imgInput = row.createEl("input", {
          attr: { type: "file", accept: "image/png,image/jpeg,image/webp,image/svg+xml" },
        });
        imgInput.addEventListener("change", () => void (async () => {
          const f = imgInput.files?.[0];
          if (!f) return;
          this.coverStyle = "custom";
          this.customCoverImageName = f.name;
          this.customCoverImageBytes = new Uint8Array(await f.arrayBuffer());
          const reader = new FileReader();
          reader.onload = () => {
            this.customCoverImageDataUrl = typeof reader.result === "string" ? reader.result : "";
            updateCoverPreview();
          };
          reader.readAsDataURL(f);
        })());
      } else {
        const items = COVER_CATALOG.filter((c) => c.category === this.coverCategory);
        for (const opt of items) {
          const swatch = coverGrid.createEl("button", {
            cls: `ln-cover-swatch-svg ${this.coverStyle === opt.style ? "is-selected" : ""}`,
            attr: { type: "button", title: opt.label, "aria-label": opt.label },
          });
          mountSvgSafely(swatch, generateCoverSvg({ style: opt.style, accentColor: opt.accent }));
          swatch.addEventListener("click", () => {
            this.coverStyle = opt.style;
            this.accentColor = opt.accent;
            updateCoverPreview();
            renderCoverSection();
          });
        }
      }
    };
    renderCoverSection();

    new Setting(contentEl).setName("Canvas mode").addDropdown((dd) => {
      dd.addOption("paginated", "Paginated (Noteshelf / Goodnotes)");
      dd.addOption("vertical", "Vertical Continuous Scroll");
      dd.addOption("infinite", "Infinite Canvas (OneNote-style)");
      dd.setValue(this.pageMode).onChange((v) => (this.pageMode = v as PageMode));
    });

    new Setting(contentEl).setName("Page size & orientation").addDropdown((dd) => {
      dd.addOption("a4", "A4");
      dd.addOption("letter", "US Letter");
      dd.addOption("legal", "US Legal");
      dd.addOption("a5", "A5");
      dd.addOption("b5", "B5");
      dd.addOption("presentation-16-9", "16:9 Presentation");
      dd.setValue(this.pageSize === "infinite" ? "a4" : this.pageSize).onChange(
        (v) => (this.pageSize = v as PageSizePreset),
      );
    }).addDropdown((dd) => {
      dd.addOption("portrait", "Portrait");
      dd.addOption("landscape", "Landscape");
      dd.setValue(this.orientation).onChange((v) => (this.orientation = v as PageOrientation));
    });

    const tintSetting = new Setting(contentEl).setName("Paper color tint").addDropdown((dd) => {
      dd.addOption("cream", "Warm Cream");
      dd.addOption("white", "Pure White");
      dd.addOption("vintage", "Vintage Yellow");
      dd.addOption("dark", "Obsidian Dark");
      dd.addOption("blueprint", "Blueprint Blue");
      dd.addOption("custom", "Custom Color (e.g. Cosmic Latte #FFF8E7)");
      dd.setValue(this.paperTint).onChange((v) => {
        this.paperTint = v as PaperTint;
        renderTemplateThumbnails();
      });
    });
    const customPaperPicker = tintSetting.controlEl.createEl("input", {
      attr: { type: "color", value: this.customPaperColor, title: "Custom paper hex color" },
    });
    customPaperPicker.addEventListener("input", () => {
      this.paperTint = "custom";
      this.customPaperColor = customPaperPicker.value;
      renderTemplateThumbnails();
    });

    // Visual Paper Template Thumbnail Picker (live-rendered in selected paper tint!)
    const tplSection = contentEl.createDiv({ cls: "ln-modal-tpl-section" });
    tplSection.createDiv({ cls: "ln-field-label", text: "Paper template" });
    const tplCatRow = tplSection.createDiv({ cls: "ln-tag-chips" });
    const tplGrid = tplSection.createDiv({ cls: "ln-modal-tpl-grid" });

    let activeTplCategory: "All" | TemplateMetadata["category"] = "All";
    const tplCategories: Array<"All" | TemplateMetadata["category"]> = [
      "All",
      "Basic",
      "Academic / STEM",
      "Planning",
      "Creative",
    ];

    const renderTemplateThumbnails = () => {
      tplCatRow.empty();
      for (const cat of tplCategories) {
        const chip = tplCatRow.createEl("button", {
          cls: `ln-chip-btn ${activeTplCategory === cat ? "is-active" : ""}`,
          text: cat,
          attr: { type: "button" },
        });
        chip.addEventListener("click", () => {
          activeTplCategory = cat;
          renderTemplateThumbnails();
        });
      }

      tplGrid.empty();
      const templates = TEMPLATE_CATALOG.filter(
        (t) =>
          t.kind !== "cover" &&
          (activeTplCategory === "All" || t.category === activeTplCategory),
      );

      for (const tpl of templates) {
        const selected = this.templateKind === tpl.kind;
        const card = tplGrid.createEl("button", {
          cls: `ln-modal-tpl-card ${selected ? "is-selected" : ""}`,
          attr: { type: "button", title: tpl.description, "aria-label": tpl.name },
        });

        const thumbBox = card.createDiv({ cls: "ln-modal-tpl-thumb" });
        const canvas = thumbBox.createEl("canvas", { cls: "ln-modal-tpl-canvas" });
        const cw = 132;
        const ch = 176;
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          const scale = cw / 595;
          ctx.scale(scale, scale);
          renderPageTemplate(ctx, 595, Math.round(ch / scale), {
            kind: tpl.kind,
            paperTint: this.paperTint,
            customPaperColor: this.paperTint === "custom" ? this.customPaperColor : undefined,
          });
          ctx.restore();
        }

        card.createDiv({ cls: "ln-modal-tpl-name", text: tpl.name });

        card.addEventListener("click", () => {
          this.templateKind = tpl.kind;
          renderTemplateThumbnails();
        });
      }
    };
    renderTemplateThumbnails();

    new Setting(contentEl)
      .setName("Tags (comma separated)")
      .addText((t) => t.setPlaceholder("physics, lecture, semester-1").onChange((v) => (this.tagsInput = v)));

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    const cancelBtn = footer.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const createBtn = footer.createEl("button", { cls: "mod-cta", text: "Create Notebook" });
    createBtn.addEventListener("click", () => void (async () => {
      const tags = this.tagsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const item = getCoverCatalogItem(this.coverStyle);
      const loaded = await this.plugin.store.createNotebook({
        title: this.title.trim() || "Untitled Notebook",
        folder: this.folder.trim(),
        cover: {
          style: this.coverStyle,
          accentColor: this.accentColor || item.accent,
          customColor: this.coverStyle === "custom" ? this.customCoverColor : undefined,
          customSpineColor: this.coverStyle === "custom" ? this.customSpineColor : undefined,
          customImageDataUrl: this.coverStyle === "custom" ? this.customCoverImageDataUrl : undefined,
        },
        pageMode: this.pageMode,
        pageSize: this.pageMode === "infinite" ? "infinite" : this.pageSize,
        orientation: this.orientation,
        template: {
          kind: this.templateKind,
          paperTint: this.paperTint,
          customPaperColor: this.paperTint === "custom" ? this.customPaperColor : undefined,
        },
        tags,
        includeCoverPage: this.pageMode !== "infinite",
      });

      if (this.coverStyle === "custom" && this.customCoverImageBytes && this.customCoverImageName) {
        const relPath = await this.plugin.store.saveAttachment(
          loaded.handle.dirPath,
          `cover-${this.customCoverImageName}`,
          this.customCoverImageBytes,
        );
        loaded.handle.metadata.cover.customImagePath = relPath;
        await this.plugin.store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
      }

      this.plugin.searchEngine.indexNotebook(
        loaded.handle.dirPath,
        loaded.handle.metadata,
        loaded.pages,
        loaded.index,
      );
      this.close();
      this.onCreated(loaded);
    })());
  }
}

export class ExportNotebookModal extends Modal {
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
    const safeTitle = sanitizeFilename(this.notebook.handle.metadata.title);

    new Setting(contentEl)
      .setName("Vector PDF (Multi-page + Searchable Text Layer)")
      .setDesc("Exports all pages as a crisp vector PDF into your vault's Exports folder.")
      .addButton((btn) =>
        btn.setCta().setButtonText("Export PDF").onClick(async () => {
          const bytes = await this.pdfExporter.exportNotebookToPdf(
            this.plugin.fsAdapter,
            this.notebook.handle.dirPath,
            this.notebook.handle.metadata,
            this.notebook.pages,
            this.notebook.index,
            { includeTemplates: true, includeSearchableTextLayer: true },
          );
          const outPath = joinVaultPath(outFolder, `${safeTitle}.pdf`);
          await this.plugin.fsAdapter.writeBinary(outPath, bytes);
          new Notice(`Exported vector PDF to ${outPath}`);
          this.close();
        }),
      );

    new Setting(contentEl)
      .setName(`Current Page Vector SVG (Page ${this.currentPage.pageNumber})`)
      .setDesc("Standalone lossless SVG vector drawing of the active page.")
      .addButton((btn) =>
        btn.setButtonText("Export SVG").onClick(async () => {
          const svg = this.svgExporter.exportPageToSvg(this.currentPage, {
            includeTemplate: true,
            cover: this.notebook.handle.metadata.cover,
          });
          const outPath = joinVaultPath(outFolder, `${safeTitle}-page-${this.currentPage.pageNumber}.svg`);
          await this.plugin.fsAdapter.writeText(outPath, svg);
          new Notice(`Exported SVG to ${outPath}`);
          this.close();
        }),
      );

    new Setting(contentEl)
      .setName("Obsidian Markdown + Embedded Page SVGs")
      .setDesc("Exports recognized text, LaTeX equations, links, and SVG page renders.")
      .addButton((btn) =>
        btn.setButtonText("Export Markdown").onClick(async () => {
          const res = await this.mdExporter.exportNotebook(
            this.plugin.fsAdapter,
            outFolder,
            this.notebook.handle.metadata,
            this.notebook.pages,
            this.notebook.index,
            { includeSvgPages: true },
          );
          new Notice(`Exported Markdown to ${res.markdownPath}`);
          this.close();
        }),
      );

    new Setting(contentEl)
      .setName("Portable Open Archive (.librenote)")
      .setDesc("Lossless ZIP archive containing all .ink vector pages, attachments, audio, and metadata.")
      .addButton((btn) =>
        btn.setButtonText("Export .librenote").onClick(async () => {
          const zipBytes = await this.archiveExporter.exportLibreNoteArchive(
            this.plugin.fsAdapter,
            this.notebook.handle.dirPath,
          );
          const outPath = joinVaultPath(outFolder, `${safeTitle}.librenote`);
          await this.plugin.fsAdapter.writeBinary(outPath, zipBytes);
          new Notice(`Exported archive to ${outPath}`);
          this.close();
        }),
      );
  }
}

export interface ImportModalOptions {
  title?: string;
  accept?: string;
  subtitle?: string;
}

const ALL_IMPORT_ACCEPT =
  ".pdf,.zip,.librenote,.noteshelf,.goodnotes,.note,.json,.finenote,.ink,.png,.jpg,.jpeg,.webp,.svg,.md";

const IMPORTABLE_EXTENSIONS = new Set([
  "pdf",
  "zip",
  "librenote",
  "noteshelf",
  "goodnotes",
  "note",
  "json",
  "finenote",
  "ink",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "svg",
  "md",
]);

export class ImportFileModal extends Modal {
  private readonly importer = new ArchiveImporter();
  private destinationFolder: string;
  private folders: string[] = [];
  private showVaultPicker = false;
  private showExportHelp = false;
  private vaultSearch = "";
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

    // ─── Left Column: Dropzone + "From this vault >" ─────────────────────────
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
        } catch (err) {
          statusEl.setText(
            `Import failed for "${file.name}": ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      this.isImporting = false;
      if (lastLoaded) {
        new Notice(
          importedCount === 1
            ? `Imported "${lastLoaded.handle.metadata.title}".`
            : `Imported ${importedCount} notebook(s).`,
        );
        this.close();
        this.onImported(lastLoaded);
      }
    };

    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        void runImportFiles(fileInput.files);
      }
    });

    if (!this.showVaultPicker) {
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

      const vaultBtn = leftCol.createEl("button", {
        cls: "ln-import-vault-btn",
        attr: { type: "button" },
      });
      const vaultLeft = vaultBtn.createSpan({ cls: "ln-inline-flex" });
      appendIcon(vaultLeft, "folder", 16);
      vaultLeft.createSpan({ text: "From this vault" });
      appendIcon(vaultBtn, "chevron-right", 16);
      vaultBtn.addEventListener("click", () => {
        this.showVaultPicker = true;
        this.render();
      });
    } else {
      const pickerBox = leftCol.createDiv({ cls: "ln-vault-picker" });
      const pickerHead = pickerBox.createDiv({ cls: "ln-vault-picker-head" });
      const backBtn = pickerHead.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Back to file dropzone" },
      });
      appendIcon(backBtn, "back", 14);
      backBtn.addEventListener("click", () => {
        this.showVaultPicker = false;
        this.render();
      });
      const filterInput = pickerHead.createEl("input", {
        cls: "ln-vault-picker-search",
        attr: {
          type: "search",
          placeholder: "Filter PDFs, images, archives in vault…",
          value: this.vaultSearch,
        },
      });

      const listEl = pickerBox.createDiv({ cls: "ln-vault-picker-list" });
      const allowedExts = this.options.accept
        ? new Set(
            this.options.accept
              .split(",")
              .map((s) => s.trim().replace(/^\./, "").toLowerCase())
              .filter(Boolean),
          )
        : IMPORTABLE_EXTENSIONS;

      const allVaultFiles = this.app.vault
        .getFiles()
        .filter((f) => allowedExts.has(f.extension.toLowerCase()))
        .sort((a, b) => a.path.localeCompare(b.path));

      const renderVaultList = () => {
        listEl.empty();
        const q = this.vaultSearch.trim().toLowerCase();
        const matching = q
          ? allVaultFiles.filter((f) => f.path.toLowerCase().includes(q))
          : allVaultFiles;

        if (matching.length === 0) {
          listEl.createDiv({
            cls: "ln-lib-empty-hint",
            text: "No matching files found in this vault.",
          });
          return;
        }
        for (const tf of matching.slice(0, 60)) {
          const item = listEl.createEl("button", {
            cls: "ln-vault-picker-item",
            attr: { type: "button", title: tf.path },
          });
          appendIcon(item, "file", 14);
          const nameWrap = item.createDiv({ cls: "ln-vault-picker-text" });
          nameWrap.createDiv({ cls: "ln-vault-picker-name", text: tf.name });
          nameWrap.createDiv({ cls: "ln-vault-picker-path", text: tf.path });
          item.addEventListener("click", () => void (async () => {
            if (this.isImporting) return;
            this.isImporting = true;
            statusEl.setText(`Importing "${tf.name}" from vault…`);
            try {
              const raw = await this.app.vault.readBinary(tf);
              const report = await this.importer.importFile(
                this.plugin.store,
                this.plugin.fsAdapter,
                tf.name,
                new Uint8Array(raw),
                this.destinationFolder,
              );
              this.plugin.searchEngine.indexNotebook(
                report.notebook.handle.dirPath,
                report.notebook.handle.metadata,
                report.notebook.pages,
                report.notebook.index,
              );
              new Notice(`Imported ${report.importedPages} page(s) from "${tf.name}".`);
              this.close();
              this.onImported(report.notebook);
            } catch (err) {
              statusEl.setText(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
            } finally {
              this.isImporting = false;
            }
          })());
        }
      };

      filterInput.addEventListener("input", () => {
        this.vaultSearch = filterInput.value;
        renderVaultList();
      });
      renderVaultList();
      filterInput.focus();
    }

    // ─── Right Column: "What comes over" ─────────────────────────────────────
    const rightCol = grid.createDiv({ cls: "ln-import-info" });
    rightCol.createEl("h3", { cls: "ln-import-info-heading", text: "What comes over" });

    const checklist = rightCol.createDiv({ cls: "ln-import-checklist" });
    for (const label of [
      "Handwriting, still editable",
      "Paper and templates",
      "Pictures",
    ]) {
      const row = checklist.createDiv({ cls: "ln-import-check-row" });
      const chk = row.createSpan({ cls: "ln-import-check-icon" });
      appendIcon(chk, "check", 15);
      row.createSpan({ text: label });
    }

    rightCol.createDiv({
      cls: "ln-import-apps-note",
      text: "From Goodnotes, Noteshelf, Freenotes, Notability and more.",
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
      ul.createEl("li", { text: "FineNotes / Freenotes: Export as .finenote, JSON, or PDF." });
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
          btn.setButtonText("Restore").onClick(async () => {
            const restored = await this.plugin.store.versionHistory.loadSnapshot(snap);
            restored.pageNumber = this.page.pageNumber;
            this.onRestore(restored);
            new Notice("Restored page snapshot.");
            this.close();
          }),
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

    for (const item of items) {
      new Setting(contentEl)
        .setName(`${item.title} (${item.kind})`)
        .setDesc(`Deleted ${new Date(item.deletedAt).toLocaleString()}`)
        .addButton((btn) =>
          btn.setCta().setButtonText("Restore").onClick(async () => {
            await this.plugin.store.restoreFromTrash(item.id);
            new Notice(`Restored "${item.title}".`);
            this.onChanged();
            void this.onOpen();
          }),
        )
        .addButton((btn) =>
          styleDestructive(btn).setButtonText("Delete Permanently").onClick(async () => {
            await this.plugin.store.emptyTrashItem(item.id);
            this.onChanged();
            void this.onOpen();
          }),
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

    const noteNames = this.plugin.obsidianIntegration.listVaultNoteNames();

    new Setting(contentEl)
      .setName("Target Obsidian note")
      .setDesc("Type any note name (existing or new) or pick one below.")
      .addText((t) => {
        t.setPlaceholder("Black Holes").onChange((v) => (this.target = v));
        t.inputEl.focus();
      });

    new Setting(contentEl)
      .setName("Display alias (optional)")
      .addText((t) => t.setPlaceholder("Schwarzschild Radius").onChange((v) => (this.alias = v)));

    if (noteNames.length > 0) {
      const quickList = contentEl.createDiv({ cls: "ln-quick-notes" });
      for (const name of noteNames.slice(0, 12)) {
        const chip = quickList.createEl("button", { cls: "ln-chip-btn", text: name });
        chip.addEventListener("click", () => {
          this.onInsert(name, this.alias.trim() || undefined);
          this.close();
        });
      }
    }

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

    new Setting(contentEl).setName("Character / Symbol").addText((t) =>
      t.setValue(this.label).onChange((v) => (this.label = v.trim())),
    );
    new Setting(contentEl).setName("Optional LaTeX output").addText((t) =>
      t.setValue(this.latex).setPlaceholder("\\alpha").onChange((v) => (this.latex = v.trim())),
    );

    const canvas = contentEl.createEl("canvas", { cls: "ln-trainer-canvas" });
    canvas.width = 280;
    canvas.height = 220;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fdfbf3";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let drawing = false;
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
      drawing = true;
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
      if (!drawing) return;
      const r = canvas.getBoundingClientRect();
      this.engine.appendPoint(e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5, e.tiltX || 0, e.tiltY || 0);
      redraw();
    });
    canvas.addEventListener("pointerup", () => {
      if (!drawing) return;
      drawing = false;
      const finished = this.engine.endStroke();
      if (finished) this.strokes.push(finished);
      redraw();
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

export class CreateFolderModal extends Modal {
  private folderName = "";
  private styleState: { color: string; icon: FolderIconId; pattern: FolderPattern } = {
    color: FOLDER_COLOR_PALETTE[0].hex,
    icon: "none",
    pattern: "solid",
  };

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onCreated: (folderPath: string) => void,
    private readonly parentFolder = "",
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", {
      text: this.parentFolder ? `New Subfolder in "${this.parentFolder}"` : "New Folder",
    });

    const submit = async () => {
      const raw = this.folderName.trim();
      if (!raw) {
        new Notice("Please enter a folder name.");
        return;
      }
      const combined = this.parentFolder ? `${this.parentFolder}/${raw}` : raw;
      try {
        const created = await this.plugin.store.createFolder(combined);
        if (!this.plugin.settings.folderColors) this.plugin.settings.folderColors = {};
        if (!this.plugin.settings.folderStyles) this.plugin.settings.folderStyles = {};
        this.plugin.settings.folderColors[created] = this.styleState.color;
        this.plugin.settings.folderStyles[created] = { ...this.styleState };
        await this.plugin.saveSettings();
        new Notice(`Created folder "${created}".`);
        this.close();
        this.onCreated(created);
      } catch (err) {
        new Notice(`Could not create folder: ${err instanceof Error ? err.message : String(err)}`);
      }
    };

    new Setting(contentEl)
      .setName("Folder name")
      .setDesc("Supports nested paths like University/Astrophysics.")
      .addText((t) => {
        t.setPlaceholder("e.g. Philosophy 314").onChange((v) => (this.folderName = v));
        t.inputEl.focus();
        t.inputEl.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            void submit();
          }
        });
      });

    renderFolderCustomizerControls(contentEl, this.styleState);

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer
      .createEl("button", { cls: "mod-cta", text: "Create Folder" })
      .addEventListener("click", () => void submit());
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
        t.setPlaceholder("e.g. University/Physics").onChange((v) => {
          if (v.trim()) this.selectedFolder = v.trim();
        });
      });

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    footer.createEl("button", { cls: "mod-cta", text: "Move Notebook" }).addEventListener("click", () => {
      this.close();
      this.onMove(this.selectedFolder);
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
