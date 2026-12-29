/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { NotebookMetadata } from "../types/notebook";
import type { NotebookHandle } from "../notebook/NotebookStore";
import type { SearchHit } from "../search/SearchEngine";
import {
  CreateFolderModal,
  CreateNotebookModal,
  CustomizeFolderModal,
  DeleteFolderModal,
  ImportFileModal,
  MoveToFolderModal,
  reindexNotebooks,
  RenameModal,
  TrashRecoveryModal,
} from "./Modals";
import { generateCoverSvg } from "./CoverArt";
import { appendFolderIcon, appendIcon, type IconName } from "./Icons";
import { PdfImporter } from "../pdf/PdfImporter";
import { SettingsModal } from "../obsidian/SettingsTab";
import { joinVaultPath } from "../utils/sanitize";

export const VIEW_TYPE_LIBRENOTES_LIBRARY = "librenotes-library";

type FilterMode = "all" | "favorites" | "recents" | "folder" | "tag";
type SortMode = "recent" | "title";

/**
 * True for a PDF notebook still wearing the cover every new notebook starts with, the only one the
 * first page may replace: any other was chosen by someone, and a lecture's carries its course.
 */
export function needsPdfCover(meta: NotebookMetadata): boolean {
  const c = meta.cover;
  if (meta.defaultTemplate.kind !== "pdf" && !meta.tags.includes("pdf")) return false;
  if (meta.lecture || c.style !== "leather-navy" || c.accentColor !== "#38bdf8") return false;
  return !c.customColor && !c.customImageDataUrl && !c.customImagePath && !c.subtitle;
}

/**
 * Noteshelf-inspired Notebook Library View:
 * - Branded LibreNotes header with official crystal-book-nib emblem
 * - Visual bookshelf grid & list view with tactile covers
 * - Full folder & nested subfolder creation, filtering, and notebook organization
 * - Clean monochrome icon header with pill search bar and accent "+ New" CTA
 * - Instant vault-wide offline search across titles, tags, text, math, audio transcripts, and handwriting
 */
export class LibraryView extends ItemView {
  private notebooks: NotebookHandle[] = [];
  private folders: string[] = [];
  private filterMode: FilterMode = "all";
  private activeFolder = "";
  private activeTag = "";
  private searchQuery = "";
  private layoutMode: "grid" | "list" = "grid";
  private sortMode: SortMode = "recent";
  private showNewMenu = false;
  private readonly pdfImporter = new PdfImporter();
  private readonly completedCoverBackfills = new Set<string>();
  private readonly inFlightCoverBackfills = new Set<string>();
  private readonly onDocumentClick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    if (this.showNewMenu && !target?.closest(".ln-new-menu-wrap")) {
      this.showNewMenu = false;
      this.render();
    }
  };

  constructor(leaf: WorkspaceLeaf, private readonly plugin: LibreNotesPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRENOTES_LIBRARY;
  }

  getDisplayText(): string {
    return "LibreNotes Library";
  }

  getIcon(): string {
    return "librenotes-logo";
  }

  async onOpen(): Promise<void> {
    // Registered on the view's own document (popout-window safe) and removed automatically on close
    this.registerDomEvent(this.containerEl.doc, "click", this.onDocumentClick);
    await this.refresh();
  }

  async onClose(): Promise<void> {
    this.pdfImporter.clearCache();
  }

  async refresh(): Promise<void> {
    this.notebooks = await this.plugin.store.listNotebooks();
    this.folders = await this.plugin.store.listFolders();
    this.render();
    this.plugin.refreshSidebarViews();
  }

  openFolder(folderPath: string): void {
    this.filterMode = folderPath ? "folder" : "all";
    this.activeFolder = folderPath;
    this.render();
  }

  private getHeaderTitle(): string {
    if (this.filterMode === "favorites") return "Favorites";
    if (this.filterMode === "recents") return "Recents";
    if (this.filterMode === "folder" && this.activeFolder) {
      return this.activeFolder.split("/").pop() || this.activeFolder;
    }
    if (this.filterMode === "tag" && this.activeTag) return `#${this.activeTag}`;
    return "Notebooks";
  }

  private render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("ln-library-root");

    // ─── Left Sidebar ──────────────────────────────────────────────────────
    const sidebar = root.createDiv({ cls: "ln-lib-sidebar" });
    const brand = sidebar.createDiv({ cls: "ln-lib-brand" });
    const logoWrap = brand.createDiv({ cls: "ln-lib-logo-mark" });
    appendIcon(logoWrap, "logo", 34);
    const brandText = brand.createDiv({ cls: "ln-lib-brand-text" });
    brandText.createDiv({ cls: "ln-lib-title", text: "LibreNotes" });
    brandText.createDiv({ cls: "ln-lib-sub", text: "Local-first notebooks" });

    const nav = sidebar.createDiv({ cls: "ln-lib-nav" });
    const addNavItem = (
      label: string,
      icon: IconName,
      active: boolean,
      onClick: () => void,
      count?: number,
    ) => {
      const btn = nav.createEl("button", {
        cls: `ln-nav-item ${active ? "is-active" : ""}`,
        attr: { type: "button" },
      });
      const left = btn.createSpan({ cls: "ln-nav-item-left" });
      appendIcon(left, icon, 15);
      left.createSpan({ text: label });
      if (count !== undefined) {
        btn.createSpan({ cls: "ln-nav-count", text: String(count) });
      }
      btn.addEventListener("click", onClick);
    };

    addNavItem(
      "All Notebooks",
      "library",
      this.filterMode === "all",
      () => {
        this.filterMode = "all";
        this.render();
      },
      this.notebooks.length,
    );
    addNavItem(
      "Favorites",
      "star",
      this.filterMode === "favorites",
      () => {
        this.filterMode = "favorites";
        this.render();
      },
      this.notebooks.filter((n) => n.metadata.isFavorite).length,
    );
    addNavItem("Recents", "clock", this.filterMode === "recents", () => {
      this.filterMode = "recents";
      this.render();
    });

    // Folders section with explicit "+ New Folder" button
    const folderHead = sidebar.createDiv({ cls: "ln-lib-section-head" });
    folderHead.createSpan({ cls: "ln-lib-section-label", text: "Folders" });
    const addFolderBtn = folderHead.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "Create New Folder", "aria-label": "Create New Folder" },
    });
    appendIcon(addFolderBtn, "folder-plus", 15);
    addFolderBtn.addEventListener("click", () => {
      new CreateFolderModal(
        this.app,
        this.plugin,
        (folderPath) => {
          this.filterMode = "folder";
          this.activeFolder = folderPath;
          void this.refresh();
        },
        this.filterMode === "folder" ? this.activeFolder : "",
      ).open();
    });

    const folderList = sidebar.createDiv({ cls: "ln-lib-nav" });
    if (this.folders.length === 0) {
      const hintBtn = folderList.createEl("button", {
        cls: "ln-nav-item ln-nav-hint",
        attr: { type: "button" },
      });
      const left = hintBtn.createSpan({ cls: "ln-nav-item-left" });
      appendIcon(left, "plus", 14);
      left.createSpan({ text: "New folder…" });
      hintBtn.addEventListener("click", () => {
        new CreateFolderModal(this.app, this.plugin, (folderPath) => {
          this.filterMode = "folder";
          this.activeFolder = folderPath;
          void this.refresh();
        }).open();
      });
    } else {
      for (const folder of this.folders) {
        const depth = folder.split("/").length - 1;
        const name = folder.split("/").pop() ?? folder;
        const count = this.notebooks.filter(
          (n) => n.metadata.folder === folder || n.metadata.folder.startsWith(`${folder}/`),
        ).length;
        const row = folderList.createDiv({ cls: "ln-nav-folder-row" });
        const btn = row.createEl("button", {
          cls: `ln-nav-item ${this.filterMode === "folder" && this.activeFolder === folder ? "is-active" : ""}`,
          attr: { type: "button", title: folder },
        });
        btn.style.paddingLeft = `${10 + depth * 14}px`;
        const left = btn.createSpan({ cls: "ln-nav-item-left" });
        const style = this.plugin.settings.folderStyles?.[folder];
        const fColor = style?.color ?? this.plugin.settings.folderColors?.[folder];
        const iconWrap =
          style?.icon && style.icon !== "none"
            ? appendFolderIcon(left, style.icon, 15)
            : appendIcon(left, "folder", 15);
        if (iconWrap && fColor && !(this.filterMode === "folder" && this.activeFolder === folder)) {
          iconWrap.style.color = fColor;
        }
        left.createSpan({ text: name });
        if (count > 0) {
          btn.createSpan({ cls: "ln-nav-count", text: String(count) });
        }
        btn.addEventListener("click", () => {
          this.filterMode = "folder";
          this.activeFolder = folder;
          this.render();
        });

        const delSideBtn = row.createEl("button", {
          cls: "ln-nav-folder-del",
          attr: { type: "button", title: `Delete folder "${name}"`, "aria-label": `Delete folder ${name}` },
        });
        appendIcon(delSideBtn, "trash", 13);
        delSideBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.promptDeleteFolder(folder);
        });
      }
    }

    // Tags section
    const allTags = Array.from(
      new Set(this.notebooks.flatMap((n) => n.metadata.tags)),
    ).sort();
    if (allTags.length > 0) {
      sidebar.createDiv({ cls: "ln-lib-section-head" }).createSpan({
        cls: "ln-lib-section-label",
        text: "Tags",
      });
      const tagWrap = sidebar.createDiv({ cls: "ln-tag-chips" });
      for (const tag of allTags) {
        const chip = tagWrap.createEl("button", {
          cls: `ln-chip-btn ${this.filterMode === "tag" && this.activeTag === tag ? "is-active" : ""}`,
          text: `#${tag}`,
          attr: { type: "button" },
        });
        chip.addEventListener("click", () => {
          this.filterMode = "tag";
          this.activeTag = tag;
          this.render();
        });
      }
    }

    // Trash pinned at sidebar footer
    const sidebarFooter = sidebar.createDiv({ cls: "ln-lib-sidebar-footer" });
    const trashBtn = sidebarFooter.createEl("button", {
      cls: "ln-nav-item",
      attr: { type: "button" },
    });
    const trashLeft = trashBtn.createSpan({ cls: "ln-nav-item-left" });
    appendIcon(trashLeft, "trash", 15);
    trashLeft.createSpan({ text: "Recoverable Trash" });
    trashBtn.addEventListener("click", () => {
      new TrashRecoveryModal(this.app, this.plugin, () => void this.refresh()).open();
    });

    // ─── Main Shelf Area (Clean Modern Header matching user's sleek design!) ──
    const main = root.createDiv({ cls: "ln-lib-main" });

    const topBar = main.createDiv({ cls: "ln-lib-topbar" });
    const titleBlock = topBar.createDiv({ cls: "ln-lib-heading-wrap" });
    const titleRow = titleBlock.createDiv({ cls: "ln-inline-flex" });
    titleRow.createEl("h1", { cls: "ln-lib-heading", text: this.getHeaderTitle() });
    if (this.filterMode === "folder" && this.activeFolder) {
      const renameActiveFolderBtn = titleRow.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Rename Folder", "aria-label": "Rename Folder" },
      });
      appendIcon(renameActiveFolderBtn, "edit", 14);
      renameActiveFolderBtn.addEventListener("click", () => {
        void this.promptRenameFolder(this.activeFolder);
      });

      const customActiveFolderBtn = titleRow.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Customize Folder (Icon, Color, Pattern)", "aria-label": "Customize Folder" },
      });
      appendIcon(customActiveFolderBtn, "palette", 14);
      customActiveFolderBtn.addEventListener("click", () => {
        new CustomizeFolderModal(this.app, this.plugin, this.activeFolder, () => this.render()).open();
      });

      const deleteActiveFolderBtn = titleRow.createEl("button", {
        cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
        attr: { type: "button", title: "Delete Folder", "aria-label": "Delete Folder" },
      });
      appendIcon(deleteActiveFolderBtn, "trash", 14);
      deleteActiveFolderBtn.addEventListener("click", () => {
        this.promptDeleteFolder(this.activeFolder);
      });
    }
    if (this.filterMode === "folder" && this.activeFolder.includes("/")) {
      titleBlock.createSpan({ cls: "ln-lib-breadcrumb", text: this.activeFolder });
    }

    const controls = topBar.createDiv({ cls: "ln-lib-controls" });

    const refreshBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "Refresh Library", "aria-label": "Refresh Library" },
    });
    appendIcon(refreshBtn, "refresh", 17);
    refreshBtn.addEventListener("click", () => void this.refresh());

    // Rounded dark pill search field
    const searchPill = controls.createDiv({ cls: "ln-search-pill" });
    appendIcon(searchPill, "search", 15);
    const searchInput = searchPill.createEl("input", {
      cls: "ln-search-pill-input",
      attr: {
        type: "search",
        placeholder: "Search",
        value: this.searchQuery,
        "aria-label": "Search notebooks, handwriting, LaTeX, tags, audio",
      },
    });
    searchInput.addEventListener("input", () => {
      this.searchQuery = searchInput.value;
      this.renderShelfContent(shelfContainer);
    });

    const sortBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: {
        type: "button",
        title: this.sortMode === "recent" ? "Sorted by Recent (click for A–Z)" : "Sorted A–Z (click for Recent)",
        "aria-label": "Toggle sort order",
      },
    });
    appendIcon(sortBtn, "sort", 17);
    sortBtn.addEventListener("click", () => {
      this.sortMode = this.sortMode === "recent" ? "title" : "recent";
      this.render();
    });

    const layoutBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: {
        type: "button",
        title: this.layoutMode === "grid" ? "Switch to List view" : "Switch to Shelf view",
        "aria-label": "Toggle layout view",
      },
    });
    appendIcon(layoutBtn, this.layoutMode === "grid" ? "list" : "grid", 17);
    layoutBtn.addEventListener("click", () => {
      this.layoutMode = this.layoutMode === "grid" ? "list" : "grid";
      this.render();
    });

    const newFolderTopBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "New Folder", "aria-label": "New Folder" },
    });
    appendIcon(newFolderTopBtn, "folder-plus", 17);
    newFolderTopBtn.addEventListener("click", () => {
      new CreateFolderModal(
        this.app,
        this.plugin,
        (folderPath) => {
          this.filterMode = "folder";
          this.activeFolder = folderPath;
          void this.refresh();
        },
        this.filterMode === "folder" ? this.activeFolder : "",
      ).open();
    });

    const importBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "Import PDF / Noteshelf / Goodnotes / Notability / Archive", "aria-label": "Import" },
    });
    appendIcon(importBtn, "import", 17);
    importBtn.addEventListener("click", () => {
      new ImportFileModal(
        this.app,
        this.plugin,
        (loaded) => {
          void this.refresh();
          void this.plugin.openNotebook(loaded.handle.dirPath);
        },
        this.filterMode === "folder" ? this.activeFolder : "",
      ).open();
    });

    // Sleek accent "+ New" pill CTA with dropdown menu
    const newMenuWrap = controls.createDiv({ cls: "ln-new-menu-wrap" });
    const newBtn = newMenuWrap.createEl("button", {
      cls: "ln-cta-pill",
      attr: {
        type: "button",
        "aria-haspopup": "menu",
        "aria-expanded": String(this.showNewMenu),
      },
    });
    appendIcon(newBtn, "plus", 16);
    newBtn.createSpan({ text: "New" });
    newBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showNewMenu = !this.showNewMenu;
      this.render();
    });

    if (this.showNewMenu) {
      const dropdown = newMenuWrap.createDiv({ cls: "ln-new-dropdown", attr: { role: "menu" } });
      const activeFolderTarget = this.filterMode === "folder" ? this.activeFolder : "";
      const addMenuItem = (label: string, onSelect: () => void) => {
        const item = dropdown.createEl("button", {
          cls: "ln-new-dropdown-item",
          text: label,
          attr: { type: "button", role: "menuitem" },
        });
        item.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this.showNewMenu = false;
          this.render();
          onSelect();
        });
      };

      addMenuItem("New notebook", () => {
        new CreateNotebookModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          activeFolderTarget,
        ).open();
      });

      addMenuItem("New note", () => {
        void this.createQuickItem("note", activeFolderTarget);
      });

      addMenuItem("New board", () => {
        void this.createQuickItem("board", activeFolderTarget);
      });

      addMenuItem("Import PDF…", () => {
        new ImportFileModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          activeFolderTarget,
          {
            title: "Import PDF",
            accept: ".pdf",
            subtitle: "Choose one or more PDF files",
          },
        ).open();
      });

      addMenuItem("Add image…", () => {
        new ImportFileModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          activeFolderTarget,
          {
            title: "Add image",
            accept: ".png,.jpg,.jpeg,.webp,.svg",
            subtitle: "Turn photos or diagrams into annotatable pages",
          },
        ).open();
      });

      addMenuItem("Import from another app…", () => {
        new ImportFileModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          activeFolderTarget,
        ).open();
      });

      addMenuItem("New folder", () => {
        new CreateFolderModal(
          this.app,
          this.plugin,
          (folderPath) => {
            this.filterMode = "folder";
            this.activeFolder = folderPath;
            void this.refresh();
          },
          activeFolderTarget,
        ).open();
      });
    }

    const tipsBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "Tips & shortcuts", "aria-label": "Tips & shortcuts" },
    });
    appendIcon(tipsBtn, "lightbulb", 18);
    tipsBtn.addEventListener("click", () => void this.plugin.openTipsView());

    // Settings gear button right next to "+ New"
    const settingsBtn = controls.createEl("button", {
      cls: "ln-ghost-icon-btn",
      attr: { type: "button", title: "LibreNotes Settings", "aria-label": "LibreNotes Settings" },
    });
    appendIcon(settingsBtn, "settings", 18);
    settingsBtn.addEventListener("click", () => {
      new SettingsModal(this.app, this.plugin, () => void this.refresh()).open();
    });

    const shelfContainer = main.createDiv({ cls: "ln-lib-content" });
    this.renderShelfContent(shelfContainer);
  }

  private renderShelfContent(container: HTMLElement): void {
    container.empty();

    // Offline full-text + handwriting search hits when query is active
    if (this.searchQuery.trim().length > 0) {
      const hits: SearchHit[] = this.plugin.searchEngine.search(this.searchQuery);
      const hitSection = container.createDiv({ cls: "ln-search-results" });
      hitSection.createEl("h4", { text: `Search Results (${hits.length})` });
      if (hits.length === 0) {
        hitSection.createDiv({
          cls: "ln-lib-empty-hint",
          text: "No matching notes, handwriting, math, or audio transcripts found.",
        });
      } else {
        for (const hit of hits.slice(0, 20)) {
          const row = hitSection.createDiv({ cls: "ln-search-hit" });
          row.createDiv({
            cls: "ln-search-hit-meta",
            text: `${hit.notebookTitle}${hit.pageNumber ? ` · Page ${hit.pageNumber}` : ""} · [${hit.source}]`,
          });
          row.createDiv({ cls: "ln-search-hit-snippet", text: hit.snippet });
          row.addEventListener("click", () => {
            void this.plugin.openNotebook(hit.notebookDir, hit.pageNumber);
          });
        }
      }
    }

    const visibleChildFolders = this.getVisibleChildFolders();
    const filtered = this.getFilteredNotebooks();

    if (visibleChildFolders.length === 0 && filtered.length === 0) {
      const empty = container.createDiv({ cls: "ln-empty-state" });
      const logoBox = empty.createDiv({ cls: "ln-empty-logo" });
      appendIcon(logoBox, "logo", 64);
      empty.createEl("h3", {
        text: this.filterMode === "folder" ? `Folder "${this.activeFolder}" is empty` : "No notebooks here yet",
      });
      empty.createEl("p", {
        text: "Create a handwritten notebook or import a PDF, Noteshelf, OneNote, Goodnotes, or Notability file.",
      });
      const emptyBtns = empty.createDiv({ cls: "ln-empty-actions" });
      const createBtn = emptyBtns.createEl("button", { cls: "ln-cta-pill", attr: { type: "button" } });
      appendIcon(createBtn, "plus", 15);
      createBtn.createSpan({ text: "New Notebook" });
      createBtn.addEventListener("click", () => {
        new CreateNotebookModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          this.filterMode === "folder" ? this.activeFolder : "",
        ).open();
      });

      const impBtn = emptyBtns.createEl("button", { cls: "ln-secondary-pill", attr: { type: "button" } });
      appendIcon(impBtn, "import", 15);
      impBtn.createSpan({ text: "Import PDF / Archive" });
      impBtn.addEventListener("click", () => {
        new ImportFileModal(
          this.app,
          this.plugin,
          (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          },
          this.filterMode === "folder" ? this.activeFolder : "",
        ).open();
      });
      return;
    }

    const grid = container.createDiv({
      cls: this.layoutMode === "grid" ? "ln-shelf-grid" : "ln-shelf-list",
    });

    for (const folder of visibleChildFolders) {
      this.renderFolderCard(grid, folder);
    }

    for (const nb of filtered) {
      this.renderNotebookCard(grid, nb);
    }
  }

  private async createQuickItem(kind: "note" | "board", folder: string): Promise<void> {
    const stamp = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const loaded = await this.plugin.store.createNotebook({
      title: kind === "board" ? `Board ${stamp}` : `Quick Note ${stamp}`,
      folder,
      pageMode: kind === "board" ? "infinite" : "paginated",
      pageSize: kind === "board" ? "infinite" : this.plugin.settings.defaultPageSize,
      orientation: this.plugin.settings.defaultOrientation,
      template:
        kind === "board"
          ? { kind: "dot-grid", paperTint: this.plugin.settings.defaultTemplate.paperTint }
          : { ...this.plugin.settings.defaultTemplate },
      cover:
        kind === "board"
          ? { style: "blueprint-grid", accentColor: "#38bdf8" }
          : { style: "astro-nebula", accentColor: "#a855f7" },
    });
    this.plugin.searchEngine.indexNotebook(
      loaded.handle.dirPath,
      loaded.handle.metadata,
      loaded.pages,
      loaded.index,
    );
    await this.refresh();
    await this.plugin.openNotebook(loaded.handle.dirPath);
  }

  private getVisibleChildFolders(): string[] {
    if (this.searchQuery.trim()) return [];
    if (this.filterMode === "all") {
      return this.folders.filter((f) => !f.includes("/"));
    }
    if (this.filterMode === "folder" && this.activeFolder) {
      const prefix = `${this.activeFolder}/`;
      return this.folders.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/"));
    }
    return [];
  }

  private renderFolderCard(parent: HTMLElement, folderPath: string): void {
    const name = folderPath.split("/").pop() ?? folderPath;
    const itemCount = this.notebooks.filter(
      (n) => n.metadata.folder === folderPath || n.metadata.folder.startsWith(`${folderPath}/`),
    ).length;
    const style = this.plugin.settings.folderStyles?.[folderPath];
    const baseColor = style?.color ?? this.plugin.settings.folderColors?.[folderPath] ?? "#0ea5e9";
    const iconId = style?.icon ?? "none";
    const pattern = style?.pattern ?? "solid";

    const card = parent.createDiv({ cls: "ln-nb-card ln-folder-card" });
    const stage = card.createDiv({ cls: "ln-folder-stage" });
    const visual = stage.createDiv({ cls: `ln-folder-visual ln-folder-pat-${pattern}` });
    visual.style.setProperty("--ln-folder-color", baseColor);
    visual.createDiv({ cls: "ln-folder-tab" });
    visual.createDiv({ cls: "ln-folder-paper-peek" });
    const body = visual.createDiv({ cls: "ln-folder-body" });
    if (iconId !== "none") {
      const emblem = body.createDiv({ cls: "ln-folder-emblem-center" });
      appendFolderIcon(emblem, iconId, 34);
    }
    body.createSpan({ cls: "ln-folder-count-badge", text: String(itemCount) });

    this.makeOpenable(visual, `Open folder ${name}`, () => {
      this.filterMode = "folder";
      this.activeFolder = folderPath;
      this.render();
    });

    const footer = card.createDiv({ cls: "ln-nb-footer" });
    const meta = footer.createDiv({ cls: "ln-nb-meta" });
    meta.createDiv({ cls: "ln-nb-name", text: name });
    meta.createDiv({
      cls: "ln-nb-date",
      text: `${itemCount} ${itemCount === 1 ? "item" : "items"}`,
    });

    const folderActions = footer.createDiv({ cls: "ln-nb-card-actions" });

    const renameFolderBtn = folderActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Rename Folder", "aria-label": "Rename Folder" },
    });
    appendIcon(renameFolderBtn, "edit", 14);
    renameFolderBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.promptRenameFolder(folderPath);
    });

    const customBtn = folderActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: {
        type: "button",
        title: "Customize Folder (Icon, Color & Pattern)",
        "aria-label": "Customize Folder",
      },
    });
    appendIcon(customBtn, "palette", 14);
    customBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      new CustomizeFolderModal(this.app, this.plugin, folderPath, () => this.render()).open();
    });

    const delFolderBtn = folderActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Delete Folder", "aria-label": "Delete Folder" },
    });
    appendIcon(delFolderBtn, "trash", 14);
    delFolderBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.promptDeleteFolder(folderPath);
    });
  }

  /** Click, Enter or Space opens the card. */
  private makeOpenable(el: HTMLElement, label: string, open: () => void): void {
    el.setAttrs({ role: "button", tabindex: "0", "aria-label": label });
    el.addEventListener("click", open);
    el.addEventListener("keydown", (ev) => {
      if (ev.target !== el || ev.repeat || (ev.key !== "Enter" && ev.key !== " ")) return;
      ev.preventDefault();
      open();
    });
  }

  private renderNotebookCard(parent: HTMLElement, nb: NotebookHandle): void {
    const card = parent.createDiv({ cls: "ln-nb-card" });

    const hasCustomImg =
      nb.metadata.cover.style === "custom" && Boolean(nb.metadata.cover.customImageDataUrl);
    const coverEl = card.createDiv({
      cls: `ln-nb-cover ${hasCustomImg ? "has-custom-cover" : ""}`,
    });
    const artLayer = coverEl.createDiv({ cls: "ln-nb-cover-art" });

    if (hasCustomImg && nb.metadata.cover.customImageDataUrl) {
      const img = artLayer.createEl("img", {
        cls: "ln-nb-cover-img",
        attr: { src: nb.metadata.cover.customImageDataUrl, alt: nb.metadata.title },
      });
      img.addClass("ln-cover-fill-img");
    } else {
      const svgMarkup = generateCoverSvg(nb.metadata.cover);
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
      if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === "svg") {
        artLayer.appendChild(activeDocument.importNode(doc.documentElement, true));
      }
    }

    const coverBody = coverEl.createDiv({ cls: "ln-nb-cover-body" });
    if (!hasCustomImg) {
      coverBody.createDiv({ cls: "ln-nb-cover-title", text: nb.metadata.title });
      if (nb.metadata.folder) {
        coverBody.createDiv({ cls: "ln-nb-cover-folder", text: nb.metadata.folder });
      }
    }

    const badges = coverEl.createDiv({ cls: "ln-nb-badges" });
    badges.createSpan({ cls: "ln-badge", text: `${nb.metadata.pageOrder.length}p` });
    if (nb.metadata.audioRecordings.length > 0) {
      const audioBadge = badges.createSpan({ cls: "ln-badge" });
      appendIcon(audioBadge, "mic", 11);
      audioBadge.createSpan({ text: String(nb.metadata.audioRecordings.length) });
    }

    // For PDF notebooks that don't yet have their rendered Page 1 cover thumbnail saved,
    // lazily generate and persist Page 1 right onto the shelf!
    if (
      needsPdfCover(nb.metadata) &&
      !this.completedCoverBackfills.has(nb.dirPath) &&
      !this.inFlightCoverBackfills.has(nb.dirPath)
    ) {
      this.inFlightCoverBackfills.add(nb.dirPath);
      void this.backfillPdfCover(nb, coverEl, artLayer, coverBody);
    }

    this.makeOpenable(coverEl, `Open notebook ${nb.metadata.title}`, () => {
      void this.plugin.openNotebook(nb.dirPath);
    });

    const footer = card.createDiv({ cls: "ln-nb-footer" });
    const metaInfo = footer.createDiv({ cls: "ln-nb-meta" });
    metaInfo.createDiv({ cls: "ln-nb-name", text: nb.metadata.title });
    metaInfo.createDiv({
      cls: "ln-nb-date",
      text: new Date(nb.metadata.updatedAt).toLocaleDateString(),
    });

    const cardActions = footer.createDiv({ cls: "ln-nb-card-actions" });

    const renameBtn = cardActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Rename Notebook", "aria-label": "Rename Notebook" },
    });
    appendIcon(renameBtn, "edit", 14);
    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      new RenameModal(
        this.app,
        `Rename "${nb.metadata.title}"`,
        nb.metadata.title,
        async (newTitle) => {
          try {
            const updated = await this.plugin.movingNotebooks(nb.dirPath, () => this.plugin.store.renameNotebook(nb, newTitle));
            await reindexNotebooks(this.plugin, [nb.metadata.id]);
            new Notice(`Renamed to "${updated.metadata.title}".`);
            await this.refresh();
          } catch (err) {
            new Notice(`Rename failed: ${err instanceof Error ? err.message : String(err)}`);
          }
        },
      ).open();
    });

    const moveBtn = cardActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Move to Folder", "aria-label": "Move to Folder" },
    });
    appendIcon(moveBtn, "folder-move", 14);
    moveBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      new MoveToFolderModal(
        this.app,
        this.folders,
        nb.metadata.folder,
        nb.metadata.title,
        (targetFolder) => void (async () => {
          try {
            await this.plugin.movingNotebooks(nb.dirPath, () => this.plugin.store.moveNotebookToFolder(nb, targetFolder));
            await reindexNotebooks(this.plugin, [nb.metadata.id]);
            new Notice(
              targetFolder
                ? `Moved "${nb.metadata.title}" to "${targetFolder}".`
                : `Moved "${nb.metadata.title}" to root.`,
            );
            await this.refresh();
          } catch (err) {
            new Notice(`Move failed: ${err instanceof Error ? err.message : String(err)}`);
          }
        })(),
      ).open();
    });

    const favBtn = cardActions.createEl("button", {
      cls: `ln-ghost-icon-btn ln-ghost-icon-sm ${nb.metadata.isFavorite ? "is-favorited" : ""}`,
      attr: { type: "button", title: "Toggle Favorite", "aria-label": "Toggle Favorite" },
    });
    appendIcon(favBtn, nb.metadata.isFavorite ? "star-filled" : "star", 14);
    favBtn.addEventListener("click", (e) => void (async () => {
      e.stopPropagation();
      const favorite = !nb.metadata.isFavorite;
      await this.plugin.store.updateMetadata(nb.dirPath, (m) => (m.isFavorite = favorite), nb.metadata);
      this.render();
    })());

    const delBtn = cardActions.createEl("button", {
      cls: "ln-ghost-icon-btn ln-ghost-icon-sm",
      attr: { type: "button", title: "Move to Trash", "aria-label": "Move to Trash" },
    });
    appendIcon(delBtn, "trash", 14);
    delBtn.addEventListener("click", (e) => void (async () => {
      e.stopPropagation();
      try {
        await this.plugin.movingNotebooks(nb.dirPath, () => this.plugin.store.trashNotebook(nb));
      } catch (err) {
        new Notice(`Could not move it to Trash: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      this.plugin.searchEngine.removeNotebook(nb.metadata.id);
      new Notice(`Moved "${nb.metadata.title}" to Recoverable Trash.`);
      await this.refresh();
    })());
  }

  private async backfillPdfCover(
    nb: NotebookHandle,
    coverEl: HTMLElement,
    artLayer: HTMLElement,
    coverBody: HTMLElement,
  ): Promise<void> {
    try {
      const firstPage = await this.plugin.store.readFirstPage(nb);
      const relPdf = firstPage?.pdfBackground?.pdfPath;
      if (!relPdf) return;
      const fullPdfPath = joinVaultPath(nb.dirPath, relPdf);
      if (!(await this.plugin.fsAdapter.exists(fullPdfPath))) return;

      const bytes = await this.plugin.fsAdapter.readBinary(fullPdfPath);
      const thumb = await this.pdfImporter.renderPdfCoverThumbnail(bytes, 440);
      if (!thumb) return;

      await this.plugin.store.updateMetadata(
        nb.dirPath,
        (m) => (m.cover = { ...m.cover, style: "custom", customImageDataUrl: thumb }),
        nb.metadata,
      );
      this.completedCoverBackfills.add(nb.dirPath);

      // Update live card DOM immediately if still mounted, or re-render if library refreshed
      if (artLayer.isConnected) {
        artLayer.empty();
        const img = artLayer.createEl("img", {
          cls: "ln-nb-cover-img",
          attr: { src: thumb, alt: nb.metadata.title },
        });
        img.addClass("ln-cover-fill-img");
        coverEl.addClass("has-custom-cover");
        coverBody.empty();
      } else {
        this.render();
      }
    } catch {
      // Non-fatal: keep fallback cover if PDF.js fails
    } finally {
      this.inFlightCoverBackfills.delete(nb.dirPath);
    }
  }

  private promptRenameFolder(folderPath: string): void {
    const leaf = folderPath.split("/").pop() ?? folderPath;
    new RenameModal(
      this.app,
      `Rename Folder "${leaf}"`,
      leaf,
      async (newName) => {
        try {
          const moved = await this.notebookIdsIn(folderPath);
          const newPath = await this.plugin.movingNotebooks(
            joinVaultPath(this.plugin.store.getNotebooksRoot(), folderPath),
            () => this.plugin.store.renameFolder(folderPath, newName),
          );
          await reindexNotebooks(this.plugin, moved);
          // Migrate custom folder colors & styles for this folder and nested subfolders
          const oldPrefix = `${folderPath}/`;
          const colors = this.plugin.settings.folderColors;
          if (colors) {
            const updatedColors: Record<string, string> = {};
            for (const [k, v] of Object.entries(colors)) {
              if (k === folderPath) updatedColors[newPath] = v;
              else if (k.startsWith(oldPrefix)) updatedColors[`${newPath}/${k.slice(oldPrefix.length)}`] = v;
              else updatedColors[k] = v;
            }
            this.plugin.settings.folderColors = updatedColors;
          }
          const styles = this.plugin.settings.folderStyles;
          if (styles) {
            const updatedStyles: typeof styles = {};
            for (const [k, v] of Object.entries(styles)) {
              if (k === folderPath) updatedStyles[newPath] = v;
              else if (k.startsWith(oldPrefix)) updatedStyles[`${newPath}/${k.slice(oldPrefix.length)}`] = v;
              else updatedStyles[k] = v;
            }
            this.plugin.settings.folderStyles = updatedStyles;
          }
          if (colors || styles) {
            await this.plugin.saveSettings();
          }
          if (this.filterMode === "folder") {
            if (this.activeFolder === folderPath) this.activeFolder = newPath;
            else if (this.activeFolder.startsWith(`${folderPath}/`)) {
              this.activeFolder = `${newPath}/${this.activeFolder.slice(folderPath.length + 1)}`;
            }
          }
          new Notice(`Renamed folder to "${newPath}".`);
          await this.refresh();
        } catch (err) {
          new Notice(`Rename failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      },
    ).open();
  }

  private async notebookIdsIn(folderPath: string): Promise<string[]> {
    return (await this.plugin.store.listNotebooks())
      .filter((n) => n.metadata.folder === folderPath || n.metadata.folder.startsWith(`${folderPath}/`))
      .map((n) => n.metadata.id);
  }

  private promptDeleteFolder(folderPath: string): void {
    const prefix = `${folderPath}/`;
    const count = this.notebooks.filter(
      (n) => n.metadata.folder === folderPath || n.metadata.folder.startsWith(prefix),
    ).length;

    new DeleteFolderModal(this.app, folderPath, count, async (mode) => {
      try {
        const inside = await this.notebookIdsIn(folderPath);
        // Also when it fails half way: some notebooks have moved or gone by then
        const res = await this.plugin
          .movingNotebooks(joinVaultPath(this.plugin.store.getNotebooksRoot(), folderPath), () =>
            this.plugin.store.deleteFolder(folderPath, mode),
          )
          .finally(() => reindexNotebooks(this.plugin, inside));
        if (res.folderKept) {
          new Notice(`"${folderPath}" still holds other files, so the folder was kept.`, 8000);
          await this.refresh();
          return;
        }

        // Clean up saved folder styles & colors for deleted folder and subfolders
        if (this.plugin.settings.folderColors) {
          for (const k of Object.keys(this.plugin.settings.folderColors)) {
            if (k === folderPath || k.startsWith(prefix)) {
              delete this.plugin.settings.folderColors[k];
            }
          }
        }
        if (this.plugin.settings.folderStyles) {
          for (const k of Object.keys(this.plugin.settings.folderStyles)) {
            if (k === folderPath || k.startsWith(prefix)) {
              delete this.plugin.settings.folderStyles[k];
            }
          }
        }
        await this.plugin.saveSettings();

        if (
          this.filterMode === "folder" &&
          (this.activeFolder === folderPath || this.activeFolder.startsWith(prefix))
        ) {
          if (res.parentFolder) {
            this.activeFolder = res.parentFolder;
          } else {
            this.filterMode = "all";
            this.activeFolder = "";
          }
        }

        const msg =
          res.trashedCount > 0
            ? `Deleted folder "${folderPath}" (${res.trashedCount} notebook(s) moved to Trash).`
            : res.movedCount > 0
              ? `Deleted folder "${folderPath}" (${res.movedCount} notebook(s) kept in ${res.parentFolder || "Library"}).`
              : `Deleted folder "${folderPath}".`;
        new Notice(msg);
        await this.refresh();
      } catch (err) {
        new Notice(`Delete folder failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }).open();
  }

  private getFilteredNotebooks(): NotebookHandle[] {
    let list = this.notebooks.slice();
    if (this.filterMode === "favorites") {
      list = list.filter((n) => n.metadata.isFavorite);
    } else if (this.filterMode === "recents") {
      list.sort((a, b) => b.metadata.lastOpenedAt - a.metadata.lastOpenedAt);
      list = list.slice(0, 12);
    } else if (this.filterMode === "folder") {
      list = list.filter(
        (n) =>
          n.metadata.folder === this.activeFolder ||
          n.metadata.folder.startsWith(`${this.activeFolder}/`),
      );
    } else if (this.filterMode === "tag") {
      list = list.filter((n) => n.metadata.tags.includes(this.activeTag));
    }

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.trim().toLowerCase();
      list = list.filter(
        (n) =>
          n.metadata.title.toLowerCase().includes(q) ||
          n.metadata.folder.toLowerCase().includes(q) ||
          n.metadata.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }

    if (this.sortMode === "title") {
      list.sort((a, b) => a.metadata.title.localeCompare(b.metadata.title));
    } else {
      list.sort((a, b) => b.metadata.lastOpenedAt - a.metadata.lastOpenedAt);
    }
    return list;
  }
}
