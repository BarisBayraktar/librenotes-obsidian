/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { NotebookHandle } from "../notebook/NotebookStore";
import type { SearchHit } from "../search/SearchEngine";
import {
  CreateNotebookModal,
  ImportFileModal,
  TrashRecoveryModal,
} from "./Modals";
import { generateCoverSvg } from "./CoverArt";

export const VIEW_TYPE_LIBRENOTES_LIBRARY = "librenotes-library";

type FilterMode = "all" | "favorites" | "recents" | "folder" | "tag";

/**
 * Noteshelf-inspired Notebook Library View:
 * - Visual bookshelf grid & list view with realistic tactile covers
 * - Nested folders/subfolders, Favorites, Recents, Tags filter
 * - Instant vault-wide offline search across titles, tags, text, math, audio transcripts, and handwriting
 * - Quick Create, Multi-Format Import, and Recoverable Trash
 */
export class LibraryView extends ItemView {
  private notebooks: NotebookHandle[] = [];
  private folders: string[] = [];
  private filterMode: FilterMode = "all";
  private activeFolder = "";
  private activeTag = "";
  private searchQuery = "";
  private layoutMode: "grid" | "list" = "grid";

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
    return "book-open";
  }

  async onOpen(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.notebooks = await this.plugin.store.listNotebooks();
    this.folders = await this.plugin.store.listFolders();
    this.render();
  }

  private render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("ln-library-root");

    // ─── Left Sidebar ──────────────────────────────────────────────────────
    const sidebar = root.createDiv({ cls: "ln-lib-sidebar" });
    const brand = sidebar.createDiv({ cls: "ln-lib-brand" });
    brand.createEl("span", { cls: "ln-lib-logo", text: "🖋️" });
    const brandText = brand.createDiv();
    brandText.createEl("div", { cls: "ln-lib-title", text: "LibreNotes" });
    brandText.createEl("div", { cls: "ln-lib-sub", text: "Local-first notebooks" });

    const nav = sidebar.createDiv({ cls: "ln-lib-nav" });
    const addNavItem = (label: string, icon: string, active: boolean, onClick: () => void) => {
      const btn = nav.createEl("button", {
        cls: `ln-nav-item ${active ? "is-active" : ""}`,
        attr: { type: "button" },
      });
      btn.createSpan({ text: `${icon} ${label}` });
      btn.addEventListener("click", onClick);
    };

    addNavItem(`All Notebooks (${this.notebooks.length})`, "📚", this.filterMode === "all", () => {
      this.filterMode = "all";
      this.render();
    });
    addNavItem(
      `Favorites (${this.notebooks.filter((n) => n.metadata.isFavorite).length})`,
      "⭐",
      this.filterMode === "favorites",
      () => {
        this.filterMode = "favorites";
        this.render();
      },
    );
    addNavItem("Recents", "🕒", this.filterMode === "recents", () => {
      this.filterMode = "recents";
      this.render();
    });

    // Folders section
    sidebar.createDiv({ cls: "ln-lib-section-label", text: "Folders" });
    const folderList = sidebar.createDiv({ cls: "ln-lib-nav" });
    if (this.folders.length === 0) {
      folderList.createDiv({ cls: "ln-lib-empty-hint", text: "No subfolders yet" });
    } else {
      for (const folder of this.folders) {
        const depth = folder.split("/").length - 1;
        const name = folder.split("/").pop() ?? folder;
        const btn = folderList.createEl("button", {
          cls: `ln-nav-item ${this.filterMode === "folder" && this.activeFolder === folder ? "is-active" : ""}`,
          attr: { type: "button" },
        });
        btn.style.paddingLeft = `${12 + depth * 14}px`;
        btn.setText(`📁 ${name}`);
        btn.addEventListener("click", () => {
          this.filterMode = "folder";
          this.activeFolder = folder;
          this.render();
        });
      }
    }

    // Tags section
    const allTags = Array.from(
      new Set(this.notebooks.flatMap((n) => n.metadata.tags)),
    ).sort();
    sidebar.createDiv({ cls: "ln-lib-section-label", text: "Tags" });
    const tagWrap = sidebar.createDiv({ cls: "ln-tag-chips" });
    for (const tag of allTags) {
      const chip = tagWrap.createEl("button", {
        cls: `ln-chip-btn ${this.filterMode === "tag" && this.activeTag === tag ? "is-active" : ""}`,
        text: `#${tag}`,
      });
      chip.addEventListener("click", () => {
        this.filterMode = "tag";
        this.activeTag = tag;
        this.render();
      });
    }

    // Trash button pinned at sidebar footer
    const sidebarFooter = sidebar.createDiv({ cls: "ln-lib-sidebar-footer" });
    const trashBtn = sidebarFooter.createEl("button", {
      cls: "ln-nav-item",
      text: "🗑️ Recoverable Trash",
    });
    trashBtn.addEventListener("click", () => {
      new TrashRecoveryModal(this.app, this.plugin, () => void this.refresh()).open();
    });

    // ─── Main Shelf Area ───────────────────────────────────────────────────
    const main = root.createDiv({ cls: "ln-lib-main" });

    const topBar = main.createDiv({ cls: "ln-lib-topbar" });
    const searchInput = topBar.createEl("input", {
      cls: "ln-search-input",
      attr: {
        type: "search",
        placeholder: "Search notebooks, handwriting, LaTeX, tags, audio transcripts…",
        value: this.searchQuery,
      },
    });
    searchInput.addEventListener("input", () => {
      this.searchQuery = searchInput.value;
      this.renderShelfContent(shelfContainer);
    });

    const actions = topBar.createDiv({ cls: "ln-lib-actions" });
    const layoutBtn = actions.createEl("button", {
      cls: "ln-btn",
      text: this.layoutMode === "grid" ? "☰ List" : "⊞ Shelf",
    });
    layoutBtn.addEventListener("click", () => {
      this.layoutMode = this.layoutMode === "grid" ? "list" : "grid";
      this.render();
    });

    const importBtn = actions.createEl("button", {
      cls: "ln-btn",
      text: "📥 Import",
    });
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

    const newBtn = actions.createEl("button", {
      cls: "ln-btn ln-btn-primary",
      text: "+ New Notebook",
    });
    newBtn.addEventListener("click", () => {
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

    const shelfContainer = main.createDiv({ cls: "ln-lib-content" });
    this.renderShelfContent(shelfContainer);
  }

  private renderShelfContent(container: HTMLElement): void {
    container.empty();

    // If user typed a search query, show offline full-text + handwriting search hits first!
    if (this.searchQuery.trim().length > 0) {
      const hits: SearchHit[] = this.plugin.searchEngine.search(this.searchQuery);
      const hitSection = container.createDiv({ cls: "ln-search-results" });
      hitSection.createEl("h4", {
        text: `Search Results (${hits.length})`,
      });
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

    const filtered = this.getFilteredNotebooks();
    if (filtered.length === 0) {
      const empty = container.createDiv({ cls: "ln-empty-state" });
      empty.createEl("div", { cls: "ln-empty-icon", text: "📓" });
      empty.createEl("h3", { text: "No notebooks here yet" });
      empty.createEl("p", {
        text: "Create a handwritten notebook or import a PDF, Noteshelf, Goodnotes, Notability, or FineNotes file.",
      });
      return;
    }

    const grid = container.createDiv({
      cls: this.layoutMode === "grid" ? "ln-shelf-grid" : "ln-shelf-list",
    });

    for (const nb of filtered) {
      this.renderNotebookCard(grid, nb);
    }
  }

  private renderNotebookCard(parent: HTMLElement, nb: NotebookHandle): void {
    const card = parent.createDiv({ cls: "ln-nb-card" });

    const coverEl = card.createDiv({ cls: "ln-nb-cover" });
    const artLayer = coverEl.createDiv({ cls: "ln-nb-cover-art" });

    if (nb.metadata.cover.style === "custom" && nb.metadata.cover.customImageDataUrl) {
      const img = artLayer.createEl("img", {
        attr: { src: nb.metadata.cover.customImageDataUrl, alt: nb.metadata.title },
      });
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "cover";
    } else {
      const svgMarkup = generateCoverSvg(nb.metadata.cover);
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
      if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === "svg") {
        artLayer.appendChild(document.importNode(doc.documentElement, true));
      }
    }

    const coverBody = coverEl.createDiv({ cls: "ln-nb-cover-body" });
    coverBody.createDiv({ cls: "ln-nb-cover-title", text: nb.metadata.title });
    if (nb.metadata.folder) {
      coverBody.createDiv({ cls: "ln-nb-cover-folder", text: nb.metadata.folder });
    }

    const badges = coverEl.createDiv({ cls: "ln-nb-badges" });
    badges.createSpan({
      cls: "ln-badge",
      text: `${nb.metadata.pageOrder.length}p`,
    });
    if (nb.metadata.audioRecordings.length > 0) {
      badges.createSpan({
        cls: "ln-badge",
        text: `🎙️ ${nb.metadata.audioRecordings.length}`,
      });
    }

    coverEl.addEventListener("click", () => {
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
    const favBtn = cardActions.createEl("button", {
      cls: "ln-icon-btn",
      text: nb.metadata.isFavorite ? "★" : "☆",
      attr: { title: "Toggle Favorite", "aria-label": "Toggle Favorite" },
    });
    favBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      nb.metadata.isFavorite = !nb.metadata.isFavorite;
      await this.plugin.store.saveMetadata(nb.dirPath, nb.metadata);
      this.render();
    });

    const delBtn = cardActions.createEl("button", {
      cls: "ln-icon-btn",
      text: "🗑️",
      attr: { title: "Move to Trash", "aria-label": "Move to Trash" },
    });
    delBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await this.plugin.store.trashNotebook(nb);
      this.plugin.searchEngine.removeNotebook(nb.metadata.id);
      new Notice(`Moved "${nb.metadata.title}" to Recoverable Trash.`);
      await this.refresh();
    });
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
    return list;
  }
}
