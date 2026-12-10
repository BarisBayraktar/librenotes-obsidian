/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ItemView, WorkspaceLeaf } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { NotebookHandle } from "../notebook/NotebookStore";
import { generateCoverSvg } from "./CoverArt";
import { appendFolderIcon, appendIcon } from "./Icons";
import { CreateNotebookModal, ImportFileModal } from "./Modals";

export const VIEW_TYPE_LIBRENOTES_SIDEBAR = "librenotes-sidebar";

/**
 * Compact Obsidian Left-Sidebar Shortcut & Quick-Launcher Panel for LibreNotes.
 * Appears right alongside Files, Search, Tags, and Bookmarks in both Desktop
 * and Mobile sidebar switchers for one-tap access to Library, New Notebook,
 * PDF Import, Folders, and Recent/Favorite Notebooks.
 */
export class SidebarView extends ItemView {
  private notebooks: NotebookHandle[] = [];
  private folders: string[] = [];
  private filterQuery = "";

  constructor(leaf: WorkspaceLeaf, private readonly plugin: LibreNotesPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRENOTES_SIDEBAR;
  }

  getDisplayText(): string {
    return "LibreNotes";
  }

  getIcon(): string {
    return "librenotes-logo";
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
    root.addClass("ln-side-root");

    // ─── Header ─────────────────────────────────────────────────────────────
    const head = root.createDiv({ cls: "ln-side-header" });
    const brand = head.createDiv({ cls: "ln-side-brand" });
    appendIcon(brand, "logo", 20);
    brand.createSpan({ cls: "ln-side-title", text: "LibreNotes" });

    const refreshBtn = head.createEl("button", {
      cls: "ln-side-icon-btn",
      attr: { type: "button", title: "Refresh Notebooks", "aria-label": "Refresh" },
    });
    appendIcon(refreshBtn, "refresh", 15);
    refreshBtn.addEventListener("click", () => void this.refresh());

    // ─── Quick Action Shortcuts (Library / New / Import) ────────────────────
    const shortcuts = root.createDiv({ cls: "ln-side-shortcuts" });

    const libBtn = shortcuts.createEl("button", {
      cls: "ln-side-shortcut-btn is-primary",
      attr: { type: "button", title: "Open Full LibreNotes Library" },
    });
    appendIcon(libBtn, "library", 15);
    libBtn.createSpan({ text: "Library" });
    libBtn.addEventListener("click", () => void this.plugin.openLibraryView());

    const newBtn = shortcuts.createEl("button", {
      cls: "ln-side-shortcut-btn",
      attr: { type: "button", title: "Create New Handwritten Notebook" },
    });
    appendIcon(newBtn, "plus", 15);
    newBtn.createSpan({ text: "New" });
    newBtn.addEventListener("click", () => {
      new CreateNotebookModal(this.app, this.plugin, (loaded) => {
        void this.refresh();
        void this.plugin.openNotebook(loaded.handle.dirPath);
      }).open();
    });

    const impBtn = shortcuts.createEl("button", {
      cls: "ln-side-shortcut-btn",
      attr: { type: "button", title: "Import PDF, Image or Archive" },
    });
    appendIcon(impBtn, "import", 15);
    impBtn.createSpan({ text: "Import" });
    impBtn.addEventListener("click", () => {
      new ImportFileModal(this.app, this.plugin, (loaded) => {
        void this.refresh();
        void this.plugin.openNotebook(loaded.handle.dirPath);
      }).open();
    });

    // ─── Quick Filter Search ────────────────────────────────────────────────
    const searchWrap = root.createDiv({ cls: "ln-side-search" });
    appendIcon(searchWrap, "search", 13);
    const searchInput = searchWrap.createEl("input", {
      cls: "ln-side-search-input",
      attr: { type: "search", placeholder: "Filter notebooks…", value: this.filterQuery },
    });
    searchInput.addEventListener("input", () => {
      this.filterQuery = searchInput.value;
      this.renderList(listContainer);
    });

    const listContainer = root.createDiv({ cls: "ln-side-body" });
    this.renderList(listContainer);
  }

  private renderList(container: HTMLElement): void {
    container.empty();
    const q = this.filterQuery.trim().toLowerCase();

    const filtered = this.notebooks
      .filter((nb) => {
        if (!q) return true;
        return (
          nb.metadata.title.toLowerCase().includes(q) ||
          nb.metadata.folder.toLowerCase().includes(q) ||
          nb.metadata.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.metadata.isFavorite !== b.metadata.isFavorite) {
          return a.metadata.isFavorite ? -1 : 1;
        }
        return (b.metadata.lastOpenedAt || b.metadata.updatedAt) - (a.metadata.lastOpenedAt || a.metadata.updatedAt);
      });

    // Folders quick jump (when not filtering)
    if (!q && this.folders.length > 0) {
      container.createDiv({ cls: "ln-side-sec-label", text: `Folders (${this.folders.length})` });
      const fWrap = container.createDiv({ cls: "ln-side-folders" });
      for (const folder of this.folders.slice(0, 8)) {
        const name = folder.split("/").pop() ?? folder;
        const style = this.plugin.settings.folderStyles?.[folder];
        const color = style?.color ?? this.plugin.settings.folderColors?.[folder];
        const pill = fWrap.createEl("button", {
          cls: "ln-side-folder-pill",
          attr: { type: "button", title: folder },
        });
        const ico =
          style?.icon && style.icon !== "none"
            ? appendFolderIcon(pill, style.icon, 13)
            : appendIcon(pill, "folder", 13);
        if (ico && color) ico.style.color = color;
        pill.createSpan({ text: name });
        pill.addEventListener("click", () => {
          void this.plugin.openLibraryView(folder);
        });
      }
    }

    container.createDiv({
      cls: "ln-side-sec-label",
      text: `Notebooks (${filtered.length})`,
    });

    if (filtered.length === 0) {
      const empty = container.createDiv({ cls: "ln-side-empty" });
      empty.createDiv({
        text: q ? "No matching notebooks." : "No notebooks yet.",
      });
      if (!q) {
        const createBtn = empty.createEl("button", {
          cls: "ln-side-shortcut-btn is-primary",
          attr: { type: "button" },
        });
        appendIcon(createBtn, "plus", 14);
        createBtn.createSpan({ text: "Create First Notebook" });
        createBtn.addEventListener("click", () => {
          new CreateNotebookModal(this.app, this.plugin, (loaded) => {
            void this.refresh();
            void this.plugin.openNotebook(loaded.handle.dirPath);
          }).open();
        });
      }
      return;
    }

    const list = container.createDiv({ cls: "ln-side-nb-list" });
    for (const nb of filtered) {
      const row = list.createEl("button", {
        cls: "ln-side-nb-row",
        attr: { type: "button", title: nb.metadata.title },
      });

      const thumb = row.createDiv({ cls: "ln-side-nb-thumb" });
      if (nb.metadata.cover.style === "custom" && nb.metadata.cover.customImageDataUrl) {
        const img = thumb.createEl("img", {
          attr: { src: nb.metadata.cover.customImageDataUrl, alt: nb.metadata.title },
        });
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.objectFit = "cover";
      } else {
        const doc = new DOMParser().parseFromString(
          generateCoverSvg(nb.metadata.cover),
          "image/svg+xml",
        );
        if (doc.documentElement && doc.documentElement.nodeName.toLowerCase() === "svg") {
          thumb.appendChild(document.importNode(doc.documentElement, true));
        }
      }

      const meta = row.createDiv({ cls: "ln-side-nb-meta" });
      const titleLine = meta.createDiv({ cls: "ln-side-nb-name" });
      if (nb.metadata.isFavorite) {
        const star = titleLine.createSpan({ cls: "ln-side-star" });
        appendIcon(star, "star-filled", 11);
      }
      titleLine.createSpan({ text: nb.metadata.title });

      const subParts: string[] = [`${nb.metadata.pageOrder.length}p`];
      if (nb.metadata.folder) subParts.push(nb.metadata.folder);
      meta.createDiv({ cls: "ln-side-nb-sub", text: subParts.join(" · ") });

      row.addEventListener("click", () => {
        void this.plugin.openNotebook(nb.dirPath);
      });
    }
  }
}
