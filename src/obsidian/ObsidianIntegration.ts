/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { App, MarkdownPostProcessorContext } from "obsidian";
import type { NotebookStore } from "../notebook/NotebookStore";
import { SvgExporter } from "../export/SvgExporter";
import { joinVaultPath } from "../utils/sanitize";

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
   * Lists existing Markdown note titles in the vault for fast wikilink autocomplete.
   */
  listVaultNoteNames(): string[] {
    return this.app.vault
      .getMarkdownFiles()
      .map((f) => f.basename)
      .sort((a, b) => a.localeCompare(b));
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
      const svgMarkup = this.svgExporter.exportPageToSvg(page);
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
