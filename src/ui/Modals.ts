/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { App, Modal, Notice, Setting } from "obsidian";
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
import { TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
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

export const COVER_OPTIONS = COVER_CATALOG;

function mountSvgSafely(container: HTMLElement, svgMarkup: string): void {
  container.empty();
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  const node = doc.documentElement;
  if (node && node.nodeName.toLowerCase() === "svg") {
    container.appendChild(document.importNode(node, true));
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
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.objectFit = "cover";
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

    // Categorized Noteshelf-style Galaxy of Covers (including Astro & Cosmos + Custom!)
    const coverSection = contentEl.createDiv({ cls: "ln-cover-picker" });
    coverSection.createDiv({ cls: "ln-field-label", text: "Choose Cover (Astro, Composition, Band, Horizon, Custom)" });

    const categories: CoverCategory[] = [
      "Astro & Cosmos",
      "Composition",
      "Band",
      "Horizon",
      "Grids & Gradients",
      "Classic Leather",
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
        imgInput.addEventListener("change", async () => {
          const f = imgInput.files?.[0];
          if (!f) return;
          this.coverStyle = "custom";
          this.customCoverImageName = f.name;
          this.customCoverImageBytes = new Uint8Array(await f.arrayBuffer());
          const reader = new FileReader();
          reader.onload = () => {
            this.customCoverImageDataUrl = String(reader.result || "");
            updateCoverPreview();
          };
          reader.readAsDataURL(f);
        });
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

    new Setting(contentEl).setName("Paper template").addDropdown((dd) => {
      for (const t of TEMPLATE_CATALOG) dd.addOption(t.kind, `${t.name} (${t.category})`);
      dd.setValue(this.templateKind).onChange((v) => (this.templateKind = v as TemplateKind));
    });

    const tintSetting = new Setting(contentEl).setName("Paper color tint").addDropdown((dd) => {
      dd.addOption("cream", "Warm Cream");
      dd.addOption("white", "Pure White");
      dd.addOption("vintage", "Vintage Yellow");
      dd.addOption("dark", "Obsidian Dark");
      dd.addOption("blueprint", "Blueprint Blue");
      dd.addOption("custom", "Custom Color (e.g. Cosmic Latte #FFF8E7)");
      dd.setValue(this.paperTint).onChange((v) => (this.paperTint = v as PaperTint));
    });
    const customPaperPicker = tintSetting.controlEl.createEl("input", {
      attr: { type: "color", value: this.customPaperColor, title: "Custom paper hex color" },
    });
    customPaperPicker.addEventListener("input", () => {
      this.paperTint = "custom";
      this.customPaperColor = customPaperPicker.value;
    });

    new Setting(contentEl)
      .setName("Tags (comma separated)")
      .addText((t) => t.setPlaceholder("physics, lecture, semester-1").onChange((v) => (this.tagsInput = v)));

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    const cancelBtn = footer.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const createBtn = footer.createEl("button", { cls: "mod-cta", text: "Create Notebook" });
    createBtn.addEventListener("click", async () => {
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
    });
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
          const svg = this.svgExporter.exportPageToSvg(this.currentPage);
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

export class ImportFileModal extends Modal {
  private readonly importer = new ArchiveImporter();

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onImported: (loaded: LoadedNotebook) => void,
    private readonly targetFolder = "",
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.createEl("h2", { text: "Import Notebook or Document" });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "Supports PDF, .librenote, FineNotes JSON, Noteshelf (.noteshelf), Goodnotes (.goodnotes), Notability (.note), images (PNG/JPG/SVG), and Markdown.",
    });

    const input = contentEl.createEl("input", {
      attr: {
        type: "file",
        accept: ".pdf,.librenote,.noteshelf,.goodnotes,.note,.json,.finenote,.ink,.png,.jpg,.jpeg,.webp,.svg,.md",
      },
    });
    input.style.margin = "12px 0";

    const status = contentEl.createDiv({ cls: "ln-status-text" });

    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      status.setText(`Importing "${file.name}"…`);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const report = await this.importer.importFile(
          this.plugin.store,
          this.plugin.fsAdapter,
          file.name,
          bytes,
          this.targetFolder,
        );
        this.plugin.searchEngine.indexNotebook(
          report.notebook.handle.dirPath,
          report.notebook.handle.metadata,
          report.notebook.pages,
          report.notebook.index,
        );
        new Notice(`Imported ${report.importedPages} page(s) (${report.detectedFormat}).`);
        this.close();
        this.onImported(report.notebook);
      } catch (err) {
        status.setText(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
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
          btn.setWarning().setButtonText("Delete Permanently").onClick(async () => {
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
    saveBtn.addEventListener("click", async () => {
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
    });
  }
}
