/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addIcon, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, type LibreNotesSettings } from "./types/settings";
import { ObsidianFileSystemAdapter } from "./notebook/FileSystemAdapter";
import { NotebookStore } from "./notebook/NotebookStore";
import { isLibreNotesMarkdown } from "./notebook/MarkdownBridge";
import { HandwritingRecognizer, type HandwritingProfileData } from "./recognition/HandwritingRecognizer";
import { SearchEngine } from "./search/SearchEngine";
import { ObsidianIntegration } from "./obsidian/ObsidianIntegration";
import { LibreNotesSettingTab } from "./obsidian/SettingsTab";
import { LibraryView, VIEW_TYPE_LIBRENOTES_LIBRARY } from "./ui/LibraryView";
import { CanvasView, VIEW_TYPE_LIBRENOTES_CANVAS } from "./ui/CanvasView";
import { SidebarView, VIEW_TYPE_LIBRENOTES_SIDEBAR } from "./ui/SidebarView";
import { CreateNotebookModal, ImportFileModal } from "./ui/Modals";
import { LIBRENOTES_RIBBON_ICON_INNER } from "./ui/Icons";
import { joinVaultPath } from "./utils/sanitize";

export default class LibreNotesPlugin extends Plugin {
  public settings: LibreNotesSettings = { ...DEFAULT_SETTINGS };
  public fsAdapter!: ObsidianFileSystemAdapter;
  public store!: NotebookStore;
  public recognizer!: HandwritingRecognizer;
  public searchEngine!: SearchEngine;
  public obsidianIntegration!: ObsidianIntegration;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.fsAdapter = new ObsidianFileSystemAdapter(this.app.vault);
    this.store = new NotebookStore(
      this.fsAdapter,
      this.settings.notebooksRoot,
      this.settings.maxVersionSnapshotsPerPage,
    );
    this.searchEngine = new SearchEngine();
    this.recognizer = new HandwritingRecognizer(await this.loadHandwritingProfile());
    this.obsidianIntegration = new ObsidianIntegration(
      this.app,
      this.store,
      (dir, page) => this.openNotebook(dir, page),
    );

    // Register LibreNotes Library, Canvas & Left Sidebar Shortcut Views
    this.registerView(VIEW_TYPE_LIBRENOTES_LIBRARY, (leaf) => new LibraryView(leaf, this));
    this.registerView(VIEW_TYPE_LIBRENOTES_CANVAS, (leaf) => new CanvasView(leaf, this));
    this.registerView(VIEW_TYPE_LIBRENOTES_SIDEBAR, (leaf) => new SidebarView(leaf, this));

    // Register ```librenotes``` Markdown code block embed renderer
    this.registerMarkdownCodeBlockProcessor("librenotes", (source, el, ctx) =>
      this.obsidianIntegration.renderEmbedBlock(source, el, ctx),
    );

    // Register custom LibreNotes crystal + open book + fountain nib ribbon icon
    addIcon("librenotes-logo", LIBRENOTES_RIBBON_ICON_INNER);
    this.addRibbonIcon("librenotes-logo", "Open LibreNotes Library", () => {
      void this.openLibraryView();
    });

    // Command Palette commands
    this.addCommand({
      id: "open-librenotes-library",
      name: "Open Notebook Library",
      callback: () => void this.openLibraryView(),
    });

    this.addCommand({
      id: "open-librenotes-sidebar",
      name: "Open LibreNotes Sidebar Shortcut",
      callback: () => void this.activateSidebarView(true),
    });

    this.addCommand({
      id: "create-librenotes-notebook",
      name: "Create New Handwritten Notebook",
      callback: () => {
        new CreateNotebookModal(this.app, this, (loaded) => {
          void this.openNotebook(loaded.handle.dirPath);
        }).open();
      },
    });

    this.addCommand({
      id: "import-librenotes-file",
      name: "Import PDF / Noteshelf / Goodnotes / Notability / Archive",
      callback: () => {
        new ImportFileModal(this.app, this, (loaded) => {
          void this.openNotebook(loaded.handle.dirPath);
        }).open();
      },
    });

    // Right-click menu on `.note.md` files to open directly in LibreNotes Canvas
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.path.endsWith(".note.md")) {
          menu.addItem((item) => {
            item
              .setTitle("Open in LibreNotes Canvas")
              .setIcon("pencil")
              .onClick(() => {
                const dir = this.store.resolveNotebookDirFromMarkdown(file.path);
                void this.openNotebook(dir);
              });
          });
        }
      }),
    );

    // Add command to open currently active `.note.md` file in LibreNotes Canvas
    this.addCommand({
      id: "open-active-note-in-librenotes",
      name: "Open Current Notebook (.note.md) in LibreNotes Canvas",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !file.path.endsWith(".note.md")) return false;
        if (!checking) {
          void this.app.vault.cachedRead(file).then((text) => {
            if (isLibreNotesMarkdown(text).isNotebook) {
              void this.openNotebook(this.store.resolveNotebookDirFromMarkdown(file.path));
            } else {
              new Notice("This file is not a LibreNotes notebook.");
            }
          });
        }
        return true;
      },
    });

    this.addSettingTab(new LibreNotesSettingTab(this.app, this));

    // Index existing notebooks & pin LibreNotes shortcut in Left Sidebar once layout is ready
    this.app.workspace.onLayoutReady(() => {
      void this.activateSidebarView(false);
      void this.rebuildVaultSearchIndex();
    });
  }

  async onunload(): Promise<void> {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_LIBRENOTES_CANVAS);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_LIBRENOTES_LIBRARY);
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_LIBRENOTES_SIDEBAR);
  }

  async activateSidebarView(reveal = true): Promise<void> {
    let leaf: WorkspaceLeaf | undefined = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_LIBRENOTES_SIDEBAR,
    )[0];
    if (!leaf) {
      const leftLeaf = this.app.workspace.getLeftLeaf(false);
      if (!leftLeaf) return;
      leaf = leftLeaf;
      await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_SIDEBAR, active: reveal });
    }
    if (reveal) {
      this.app.workspace.revealLeaf(leaf);
    }
    if (leaf.view instanceof SidebarView) {
      await leaf.view.refresh();
    }
  }

  refreshSidebarViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRENOTES_SIDEBAR)) {
      if (leaf.view instanceof SidebarView) {
        void leaf.view.refresh();
      }
    }
  }

  async openLibraryView(folderPath?: string): Promise<void> {
    let leaf: WorkspaceLeaf | undefined = this.app.workspace.getLeavesOfType(
      VIEW_TYPE_LIBRENOTES_LIBRARY,
    )[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_LIBRARY, active: true });
    }
    this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof LibraryView) {
      await leaf.view.refresh();
      if (folderPath !== undefined) {
        leaf.view.openFolder(folderPath);
      }
    }
  }

  async openNotebook(dirPath: string, pageNumber?: number): Promise<void> {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_CANVAS, active: true });
    this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof CanvasView) {
      await leaf.view.openNotebook(dirPath, pageNumber);
    }
  }

  async rebuildVaultSearchIndex(): Promise<void> {
    this.searchEngine.clear();
    const notebooks = await this.store.listNotebooks();
    for (const handle of notebooks) {
      try {
        const loaded = await this.store.loadNotebook(handle.dirPath);
        this.searchEngine.indexNotebook(
          loaded.handle.dirPath,
          loaded.handle.metadata,
          loaded.pages,
          loaded.index,
        );
      } catch {
        // Skip corrupt folders gracefully
      }
    }
  }

  private profilePath(): string {
    return joinVaultPath(this.settings.notebooksRoot, ".librenotes-handwriting-profile.json");
  }

  async loadHandwritingProfile(): Promise<HandwritingProfileData | undefined> {
    const path = this.profilePath();
    if (!(await this.fsAdapter.exists(path))) return undefined;
    try {
      const raw = await this.fsAdapter.readText(path);
      return JSON.parse(raw) as HandwritingProfileData;
    } catch {
      return undefined;
    }
  }

  async saveHandwritingProfile(): Promise<void> {
    const profile = this.recognizer.exportProfile();
    await this.fsAdapter.writeText(this.profilePath(), JSON.stringify(profile, null, 2));
  }

  async loadSettings(): Promise<void> {
    const saved = await this.loadData();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(saved ?? {}),
      stylus: { ...DEFAULT_SETTINGS.stylus, ...(saved?.stylus ?? {}) },
      defaultTemplate: { ...DEFAULT_SETTINGS.defaultTemplate, ...(saved?.defaultTemplate ?? {}) },
      localAi: { ...DEFAULT_SETTINGS.localAi, ...(saved?.localAi ?? {}) },
      speechToText: { ...DEFAULT_SETTINGS.speechToText, ...(saved?.speechToText ?? {}) },
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
