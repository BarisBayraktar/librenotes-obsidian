/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TFile, type App, type MarkdownPostProcessorContext } from "obsidian";
import type { NotebookHandle, NotebookStore } from "../notebook/NotebookStore";
import type { PageData } from "../types/notebook";
import { pageBlockId } from "../notebook/MarkdownBridge";
import { loadSvgAssets, SvgExporter } from "../export/SvgExporter";
import { joinVaultPath } from "../utils/sanitize";
import { ObsidianFileSystemAdapter } from "../notebook/FileSystemAdapter";

/**
 * Deep Obsidian integration:
 * 1. Resolves & opens `[[wikilinks]]` placed on handwritten pages (creating new notes if needed).
 * 2. Renders embedded handwritten pages directly inside any regular Markdown note via:
 *    ```librenotes
 *    notebook: Notebooks/Astrophysics
 *    page: 1
 *    ```
 * 3. Copies ordinary Obsidian vault attachments into notebook folders seamlessly.
 */
export class ObsidianIntegration {
  private readonly svgExporter = new SvgExporter();

  constructor(
    private readonly app: App,
    private readonly store: NotebookStore,
    private readonly openNotebookCallback: (notebookDir: string, pageNumber?: number) => Promise<void>,
  ) {}

  /** Stable Obsidian block ID for a LibreNotes page. Survives page reordering. */
  pageBlockId(page: PageData): string {
    return pageBlockId(page.id);
  }

  /**
   * Generates a native Obsidian wikilink to an exact LibreNotes page.
   * Because this targets the generated .note.md block, Obsidian Backlinks, Graph View,
   * Outgoing Links and link renaming all understand the relationship.
   */
  pageMarkdownLink(handle: NotebookHandle, page: PageData, sourcePath = ""): string {
    const file = this.app.vault.getAbstractFileByPath(handle.markdownPath);
    const subpath = `#^${this.pageBlockId(page)}`;
    if (file instanceof TFile) {
      return this.app.fileManager.generateMarkdownLink(
        file,
        sourcePath,
        subpath,
        `${handle.metadata.title} — Page ${page.pageNumber}`,
      );
    }
    return `[[${handle.markdownPath}${subpath}|${handle.metadata.title} — Page ${page.pageNumber}]]`;
  }

  /**
   * Intercepts clicks on stable LibreNotes page block links and opens the real ink canvas
   * at that page instead of leaving the user in the generated Markdown bridge.
   * Returns true only when the click was handled.
   */
  async handleInternalLinkClick(ev: MouseEvent): Promise<boolean> {
    // Leave modifier/middle clicks (open in new tab/split) to Obsidian.
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return false;
    // No instanceof: a pop-out window has its own Element class
    const target = (ev.target as Partial<Element> | null)?.closest?.("a.internal-link");
    if (!target) return false;
    const dataHref = target.getAttribute("data-href") ?? target.getAttribute("href") ?? "";
    const match = dataHref.match(/^(.*?)#\^(ln-page-[A-Za-z0-9-]+)$/);
    if (!match) return false;

    // Stop Obsidian's default Markdown navigation synchronously. The async notebook load below
    // would otherwise run too late to prevent the original click from opening the bridge file.
    ev.preventDefault();
    ev.stopPropagation();

    const sourcePath = this.app.workspace.getActiveFile()?.path ?? "";
    // Same-file links (e.g. bookmarks inside the .note.md itself) have an empty linkpath.
    const file = match[1]
      ? this.app.metadataCache.getFirstLinkpathDest(match[1], sourcePath)
      : this.app.workspace.getActiveFile();
    if (!file || !file.path.endsWith(".note.md")) {
      await this.app.workspace.openLinkText(dataHref, sourcePath, false);
      return false;
    }

    const dir = this.store.resolveNotebookDirFromMarkdown(file.path);
    try {
      const loaded = await this.store.loadNotebook(dir);
      const idx = loaded.pages.findIndex((page) => pageBlockId(page.id) === match[2]);
      if (idx < 0) {
        await this.app.workspace.openLinkText(dataHref, sourcePath, false);
        return false;
      }
      await this.openNotebookCallback(dir, loaded.pages[idx].pageNumber);
      return true;
    } catch {
      // If a notebook is temporarily unavailable/corrupt, preserve normal Obsidian navigation.
      await this.app.workspace.openLinkText(dataHref, sourcePath, false);
      return false;
    }
  }

  /**
   * Opens an Obsidian `[[wikilink]]` from a handwritten page, or jumps directly to a page
   * if the target is another LibreNotes notebook.
   */
  async openWikilink(target: string, sourceMarkdownPath: string, targetPage?: number): Promise<void> {
    const cleanTarget = target.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
    if (!cleanTarget) return;

    // Check if target resolves to a LibreNotes `.note.md`
    const file = this.app.metadataCache.getFirstLinkpathDest(cleanTarget, sourceMarkdownPath);
    if (file && file.path.endsWith(".note.md")) {
      const nbDir = this.store.resolveNotebookDirFromMarkdown(file.path);
      await this.openNotebookCallback(nbDir, targetPage);
      return;
    }

    // Standard Obsidian link opening (auto-creates note if it doesn't exist yet)
    await this.app.workspace.openLinkText(cleanTarget, sourceMarkdownPath, false);
  }

  /**
   * Markdown code block processor for ```librenotes ... ``` embeds inside regular Obsidian notes!
   */
  async renderEmbedBlock(
    source: string,
    el: HTMLElement,
    _ctx: MarkdownPostProcessorContext,
  ): Promise<void> {
    const lines = source.split(/\r?\n/);
    let notebookRef = "";
    let pageNum = 1;
    let maxHeight = 420;

    for (const line of lines) {
      const m = line.match(/^\s*([a-zA-Z_-]+)\s*:\s*(.+?)\s*$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2];
      if (key === "notebook" || key === "path") notebookRef = val;
      else if (key === "page") pageNum = Math.max(1, parseInt(val, 10) || 1);
      else if (key === "height") maxHeight = Math.max(120, Math.min(1200, parseInt(val, 10) || 420));
    }

    const wrapper = el.createDiv({ cls: "ln-embed-card" });
    if (!notebookRef) {
      wrapper.createDiv({
        cls: "ln-embed-error",
        text: "LibreNotes embed: specify `notebook: Notebooks/MyNotebook` and optional `page: 1`.",
      });
      return;
    }

    try {
      const dir = notebookRef.endsWith(".note.md")
        ? this.store.resolveNotebookDirFromMarkdown(notebookRef)
        : joinVaultPath(notebookRef);
      const loaded = await this.store.loadNotebook(dir);
      const page = loaded.pages.find((p) => p.pageNumber === pageNum) ?? loaded.pages[0];

      const header = wrapper.createDiv({ cls: "ln-embed-header" });
      header.createSpan({
        cls: "ln-embed-title",
        text: `${loaded.handle.metadata.title} — Page ${page.pageNumber} / ${loaded.pages.length}`,
      });
      const openBtn = header.createEl("button", { cls: "ln-btn-sm", text: "Open in LibreNotes" });
      openBtn.addEventListener("click", () => {
        void this.openNotebookCallback(loaded.handle.dirPath, page.pageNumber);
      });

      const svgContainer = wrapper.createDiv({ cls: "ln-embed-svg" });
      svgContainer.style.maxHeight = `${maxHeight}px`;
      const assets = await loadSvgAssets(new ObsidianFileSystemAdapter(this.app.vault), loaded.handle.dirPath, page);
      const svgMarkup = this.svgExporter.exportPageToSvg(page, { cover: loaded.handle.metadata.cover, ...assets });
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
      const svgNode = doc.documentElement;
      if (svgNode && svgNode.nodeName.toLowerCase() === "svg") {
        svgContainer.appendChild(activeDocument.importNode(svgNode, true));
      }
    } catch (err) {
      wrapper.createDiv({
        cls: "ln-embed-error",
        text: `Could not load LibreNotes notebook "${notebookRef}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
}
