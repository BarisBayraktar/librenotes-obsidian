/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { sanitizeMyStamps } from "./tools/Stamps";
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
import { TipsView, VIEW_TYPE_LIBRENOTES_TIPS } from "./ui/TipsView";
import { CreateNotebookModal, ImportFileModal } from "./ui/Modals";
import { LIBRENOTES_RIBBON_ICON_INNER } from "./ui/Icons";
import { joinVaultPath } from "./utils/sanitize";
import { CreateItemModal } from "./ui/CreateItemModal";
import { CourseMarkersModal } from "./ui/LectureModals";

/** What a just-created lecture should do once it opens (enter instructor mode, record, play). */
export interface PendingLectureStart {
  dirPath: string;
  instructor: boolean;
  record: boolean;
  play: boolean;
}

export default class LibreNotesPlugin extends Plugin {
  public settings: LibreNotesSettings = { ...DEFAULT_SETTINGS };
  public fsAdapter!: ObsidianFileSystemAdapter;
  public store!: NotebookStore;
  public recognizer!: HandwritingRecognizer;
  public searchEngine!: SearchEngine;
  public obsidianIntegration!: ObsidianIntegration;
  /** One-shot start action for the lecture the Create dialog just made */
  public pendingLectureStart: PendingLectureStart | null = null;
  /** One-shot "jump to this marker" for a lecture opened from the course marker browser */
  public pendingLectureJump: { dirPath: string; markerId: string } | null = null;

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
    this.registerView(VIEW_TYPE_LIBRENOTES_TIPS, (leaf) => new TipsView(leaf));

    // Register ```librenotes``` Markdown code block embed renderer
    this.registerMarkdownCodeBlockProcessor("librenotes", (source, el, ctx) =>
      this.obsidianIntegration.renderEmbedBlock(source, el, ctx),
    );

    // Native Obsidian page links point at stable blocks in the generated .note.md bridge.
    // Intercept those exact links so clicking a backlink/search result opens the ink canvas page.
    this.registerDomEvent(document, "click", (ev: MouseEvent) => {
      void this.obsidianIntegration.handleInternalLinkClick(ev);
    }, { capture: true });

    // Register custom LibreNotes crystal + open book + fountain nib ribbon icon
    addIcon("librenotes-logo", LIBRENOTES_RIBBON_ICON_INNER);
    this.addRibbonIcon("librenotes-logo", "Open LibreNotes Library", () => {
      void this.openLibraryView();
    });

    // Command Palette commands
    this.addCommand({
      id: "open-library",
      name: "Open notebook library",
      callback: () => void this.openLibraryView(),
    });

    this.addCommand({
      id: "open-tips",
      name: "Open tips & shortcuts",
      callback: () => void this.openTipsView(),
    });

    this.addCommand({
      id: "open-sidebar",
      name: "Open sidebar shortcut",
      callback: () => void this.activateSidebarView(true),
    });

    this.addCommand({
      id: "create-notebook",
      name: "Create new handwritten notebook",
      callback: () => {
        new CreateNotebookModal(this.app, this, (loaded) => {
          void this.openNotebook(loaded.handle.dirPath);
        }).open();
      },
    });

    this.addCommand({
      id: "create-lecture",
      name: "Create new lecture",
      callback: () => {
        new CreateItemModal(this.app, this, {
          tab: "lecture",
          onNotebook: (loaded) => void this.openNotebook(loaded.handle.dirPath),
        }).open();
      },
    });

    this.addCommand({
      id: "lecture-markers",
      name: "Show lecture markers across a course (Exam, Questions, Review…)",
      callback: () => new CourseMarkersModal(this.app, this).open(),
    });

    this.addCommand({
      id: "import-file",
      name: "Import PDF, Noteshelf, Goodnotes, Notability, or archive",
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
      id: "open-active-notebook",
      name: "Open current notebook (.note.md) in canvas",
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
      await this.app.workspace.revealLeaf(leaf);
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
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof LibraryView) {
      await leaf.view.refresh();
      if (folderPath !== undefined) {
        leaf.view.openFolder(folderPath);
      }
    }
  }

  /** The Tips & shortcuts page (reuses an open one). */
  async openTipsView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRENOTES_TIPS)[0];
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_TIPS, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  async openNotebook(dirPath: string, pageNumber?: number): Promise<void> {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE_LIBRENOTES_CANVAS, active: true });
    await this.app.workspace.revealLeaf(leaf);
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
    const loaded = (await this.loadData()) as (Partial<LibreNotesSettings> & { localAi?: unknown }) | null;
    const saved = loaded ?? {};
    // The local AI bridge was removed; drop its stale settings block from older data.json files.
    delete saved.localAi;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      stylus: { ...DEFAULT_SETTINGS.stylus, ...(saved.stylus ?? {}) },
      defaultTemplate: { ...DEFAULT_SETTINGS.defaultTemplate, ...(saved.defaultTemplate ?? {}) },
      speechToText: { ...DEFAULT_SETTINGS.speechToText, ...(saved.speechToText ?? {}) },
      myStamps: sanitizeMyStamps(saved.myStamps),
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
