/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { sanitizeMyStamps } from "./tools/Stamps";
import { addIcon, Notice, Platform, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, type LibreNotesSettings } from "./types/settings";
import { ObsidianFileSystemAdapter } from "./notebook/FileSystemAdapter";
import { NotebookStore, type CollabDevice } from "./notebook/NotebookStore";
import { isLibreNotesMarkdown } from "./notebook/MarkdownBridge";
import { HandwritingRecognizer, type HandwritingProfileData } from "./recognition/HandwritingRecognizer";
import { SearchEngine } from "./search/SearchEngine";
import { ObsidianIntegration } from "./obsidian/ObsidianIntegration";
import { LibreNotesSettingTab } from "./obsidian/SettingsTab";
import { LibraryView, VIEW_TYPE_LIBRENOTES_LIBRARY } from "./ui/LibraryView";
import { CanvasView, VIEW_TYPE_LIBRENOTES_CANVAS, type CanvasCommand } from "./ui/CanvasView";
import { SidebarView, VIEW_TYPE_LIBRENOTES_SIDEBAR } from "./ui/SidebarView";
import { TipsView, VIEW_TYPE_LIBRENOTES_TIPS } from "./ui/TipsView";
import { CreateNotebookModal, ImportFileModal } from "./ui/Modals";
import { LIBRENOTES_RIBBON_ICON_INNER } from "./ui/Icons";
import { joinVaultPath } from "./utils/sanitize";
import { generateId } from "./utils/id";
import { CreateItemModal } from "./ui/CreateItemModal";
import { CourseMarkersModal } from "./ui/LectureModals";
import { ReleaseNotesModal } from "./ui/ReleaseNotesModal";
import { RELEASE_NOTES, releaseNotesSince, type ReleaseNotes } from "./tips/ReleaseNotes";

const DEVICE_KEY = "librenotes-device";
const LAST_VERSION_KEY = "librenotes-last-version";

/** What a just-created lecture should do once it opens (enter instructor mode, record, play). */
export interface PendingLectureStart {
  dirPath: string;
  instructor: boolean;
  record: boolean;
  play: boolean;
}

/** Missing in some Obsidian versions this plugin supports */
interface VaultStorage {
  loadLocalStorage?(key: string): unknown;
  saveLocalStorage?(key: string, value: unknown): void;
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
    this.loadDevice();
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
    const followPageLinks = (doc: Document) =>
      this.registerDomEvent(doc, "click", (ev: MouseEvent) => {
        void this.obsidianIntegration.handleInternalLinkClick(ev);
      }, { capture: true });
    followPageLinks(document);
    this.registerEvent(this.app.workspace.on("window-open", (_view, win) => followPageLinks(win.document)));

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
      id: "release-notes",
      name: "Show what's new",
      callback: () => this.showReleaseNotes(),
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

    this.registerCanvasCommands();

    this.addSettingTab(new LibreNotesSettingTab(this.app, this));

    // Obsidian waits a moment for these when it closes: the page being written and a running recording
    this.registerEvent(
      this.app.workspace.on("quit", (tasks) => {
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRENOTES_CANVAS)) {
          const view = leaf.view;
          if (view instanceof CanvasView) tasks.add(() => view.settleNotebook());
        }
      }),
    );

    // Index existing notebooks & pin LibreNotes shortcut in Left Sidebar once layout is ready
    this.app.workspace.onLayoutReady(() => {
      void this.activateSidebarView(false);
      void this.rebuildVaultSearchIndex();
      void this.announceUpdate();
    });
  }

  /**
   * Notebook actions for the command palette, each of which can be given its own hotkey.
   * They only show up while a notebook page is the active view.
   */
  private registerCanvasCommands(): void {
    const commands: [id: string, name: string, command: CanvasCommand][] = [
      ["tool-pen", "Tool: pen", { kind: "tool", tool: "pen" }],
      ["tool-highlighter", "Tool: highlighter", { kind: "tool", tool: "highlighter" }],
      ["tool-eraser", "Tool: eraser", { kind: "tool", tool: "eraser" }],
      ["tool-lasso", "Tool: lasso", { kind: "tool", tool: "lasso" }],
      ["tool-shape", "Tool: shapes", { kind: "tool", tool: "shape" }],
      ["tool-text", "Tool: text", { kind: "tool", tool: "text" }],
      ["tool-pdf-text", "Tool: select PDF text", { kind: "tool", tool: "pdf-text" }],
      ["tool-add-space", "Tool: add space", { kind: "tool", tool: "add-space" }],
      ["tool-laser", "Tool: laser pointer", { kind: "tool", tool: "laser" }],
      ["tool-pan", "Tool: pan", { kind: "tool", tool: "pan" }],
      ["tool-snip", "Tool: snip part of the page to a picture", { kind: "tool", tool: "snip" }],
      ["ink-next-color", "Ink color: next", { kind: "next-color" }],
      ["ink-next-size", "Ink size: next", { kind: "next-size" }],
      ["ink-undo", "Undo", { kind: "undo" }],
      ["ink-redo", "Redo", { kind: "redo" }],
      ["selection-copy", "Selection: copy", { kind: "copy" }],
      ["selection-cut", "Selection: cut", { kind: "cut" }],
      ["selection-paste", "Selection: paste", { kind: "paste" }],
      ["selection-snip", "Selection: snip to a picture", { kind: "snip-selection" }],
      ["fit-ink", "Zoom to fit everything written", { kind: "fit-ink" }],
      ["clear-page-ink", "Delete all ink on this page", { kind: "clear-ink" }],
    ];
    for (const slot of [1, 2, 3, 4]) {
      commands.push([`pen-preset-${slot}`, `Pen preset ${slot}`, { kind: "preset", highlighter: false, slot }]);
    }
    for (const slot of [1, 2, 3, 4]) {
      commands.push([
        `highlighter-preset-${slot}`,
        `Highlighter preset ${slot}`,
        { kind: "preset", highlighter: true, slot },
      ]);
    }
    for (const [id, name, command] of commands) {
      this.addCommand({
        id,
        name,
        checkCallback: (checking) =>
          this.app.workspace.getActiveViewOfType(CanvasView)?.runCommand(command, checking) ?? false,
      });
    }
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

  /** The "What's new" dialog, with all versions unless told otherwise. */
  showReleaseNotes(releases: readonly ReleaseNotes[] = RELEASE_NOTES): void {
    const modal = new ReleaseNotesModal(this.app, this, releases);
    this.register(() => modal.close());
    modal.open();
  }

  /** Shows what changed, once, on the first start after an update. A new installation shows nothing. */
  async announceUpdate(): Promise<void> {
    const current = this.manifest.version;
    const stored = this.readLocal(LAST_VERSION_KEY);
    const last = typeof stored === "string" ? stored : null;
    if (last === current) return;
    const isUpdate = last !== null || this.usedBefore || (await this.fsAdapter.exists(this.settings.notebooksRoot));
    this.storeLocal(LAST_VERSION_KEY, current);
    if (!isUpdate || !this.settings.showReleaseNotes) return;
    const releases = releaseNotesSince(last, current);
    if (releases.length > 0) this.showReleaseNotes(releases);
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
    const rescued: string[] = [];
    for (const handle of notebooks) {
      try {
        const loaded = await this.store.loadNotebook(handle.dirPath);
        if (loaded.recoveryReport.recoveredPages.length > 0) rescued.push(loaded.handle.metadata.title);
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
    if (rescued.length > 0) {
      new Notice(`LibreNotes brought back writing that was not saved when Obsidian last closed, in: ${rescued.join(", ")}`, 10000);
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

  // ─── Collaboration: this device ────────────────────────────────────────────

  /** Name and color of this device. Kept outside data.json, which sync tools copy to every device. */
  public device: CollabDevice = { id: "", name: "", color: "#8b5cf6" };

  defaultDeviceName(): string {
    return Platform.isTablet ? "Tablet" : Platform.isPhone ? "Phone" : "Computer";
  }

  /** LibreNotes has settings or a device name here, so this is not its first start */
  private usedBefore = false;

  /**
   * Obsidian made its per-vault local storage public in 1.8.7. Many older versions have it too, and
   * the device's id may already be stored there, so this looks for the methods, not for a version.
   */
  private get vaultStorage(): VaultStorage {
    return this.app;
  }

  private readLocal(key: string): unknown {
    try {
      const store = this.vaultStorage;
      if (typeof store.loadLocalStorage === "function") return store.loadLocalStorage(key);
      return JSON.parse(window.localStorage.getItem(key) ?? "null");
    } catch {
      return null;
    }
  }

  private storeLocal(key: string, value: unknown): void {
    const store = this.vaultStorage;
    if (typeof store.saveLocalStorage === "function") store.saveLocalStorage(key, value);
    else window.localStorage.setItem(key, JSON.stringify(value));
  }

  private storeDevice(): void {
    this.storeLocal(DEVICE_KEY, this.device);
  }

  private loadDevice(): void {
    const saved = this.readLocal(DEVICE_KEY) as Partial<CollabDevice> | null;
    if (saved?.id) this.usedBefore = true;
    const id = typeof saved?.id === "string" && saved.id ? saved.id : generateId("dev");
    const colors = ["#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#ef4444"];
    const sum = [...id].reduce((n, ch) => n + ch.charCodeAt(0), 0);
    this.device = {
      id,
      name: typeof saved?.name === "string" && saved.name ? saved.name : this.defaultDeviceName(),
      color: typeof saved?.color === "string" && saved.color ? saved.color : colors[sum % colors.length],
    };
    if (saved?.id !== id) this.storeDevice();
    this.applyCollab();
  }

  updateDevice(change: Partial<Pick<CollabDevice, "name" | "color">>): void {
    this.device = { ...this.device, ...change };
    this.storeDevice();
    this.applyCollab();
  }

  applyCollab(): void {
    this.store.collabDevice = this.settings.collabEnabled ? { ...this.device } : null;
    this.store.deviceId = this.device.id;
  }

  // ─── Renaming, moving and trashing notebooks that are open ─────────────────

  /**
   * Runs a rename, move or delete of the notebook or folder at `dir`. Open views save first, then
   * follow their notebook to its new place, or close when it is gone.
   */
  async movingNotebooks<T>(dir: string, change: () => Promise<T>): Promise<T> {
    const views = this.app.workspace
      .getLeavesOfType(VIEW_TYPE_LIBRENOTES_CANVAS)
      .map((leaf) => leaf.view)
      .filter((view): view is CanvasView => view instanceof CanvasView)
      .flatMap((view) => {
        const open = view.getNotebookDir();
        return open && (open === dir || open.startsWith(`${dir}/`)) ? [{ view, open, id: view.getNotebookId() }] : [];
      });
    for (const { view } of views) await view.settleNotebook();
    try {
      return await change();
    } finally {
      if (views.length > 0) {
        const all = await this.store.listNotebooks();
        for (const { view, open, id } of views) {
          const now = all.find((nb) => nb.dirPath === open) ?? all.find((nb) => nb.metadata.id === id);
          if (now) await view.relocateNotebook(now.dirPath);
          else if (!(await this.fsAdapter.exists(open))) view.leaf.detach();
        }
      }
    }
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as (Partial<LibreNotesSettings> & { localAi?: unknown }) | null;
    const saved = loaded ?? {};
    if (loaded) this.usedBefore = true;
    // The local AI bridge was removed; drop its stale settings block from older data.json files.
    delete saved.localAi;
    this.settings = {
      // A copy: editing a pen must not change the defaults that Reset Defaults goes back to
      ...(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as LibreNotesSettings),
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

  /** Makes open notebooks use pen, gesture and undo settings that were just changed. */
  applySettingsToOpenViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRENOTES_CANVAS)) {
      if (leaf.view instanceof CanvasView) leaf.view.applySettings();
    }
  }
}
