/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Modal, Setting, type App } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { ReleaseNotes } from "../tips/ReleaseNotes";

/** "What's new": opens once after an update, and any time from the command palette or settings. */
export class ReleaseNotesModal extends Modal {
  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    /** Newest first; the first one is shown open */
    private readonly releases: readonly ReleaseNotes[],
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText("What's new in LibreNotes");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal", "ln-release-notes");

    this.releases.forEach((release, i) => {
      const details = contentEl.createEl("details", { cls: "ln-release" });
      details.open = i === 0;
      const summary = details.createEl("summary", { cls: "ln-release-summary" });
      summary.createSpan({ cls: "ln-release-version", text: release.version });
      summary.createSpan({ cls: "ln-release-headline", text: release.headline });
      if (release.important) details.createEl("p", { cls: "ln-release-important", text: release.important });
      for (const section of release.sections) {
        details.createEl("h4", { text: section.heading });
        const list = details.createEl("ul");
        for (const note of section.notes) {
          const item = list.createEl("li");
          if (note.title) item.createEl("strong", { text: `${note.title}: ` });
          item.appendText(note.text);
        }
      }
    });

    new Setting(contentEl).setName("Show this after updates").addToggle((toggle) =>
      toggle.setValue(this.plugin.settings.showReleaseNotes).onChange(async (on) => {
        this.plugin.settings.showReleaseNotes = on;
        await this.plugin.saveSettings();
      }),
    );

    const footer = contentEl.createDiv({ cls: "ln-modal-footer" });
    const tips = footer.createEl("button", { text: "Tips & shortcuts", attr: { type: "button" } });
    tips.addEventListener("click", () => {
      this.close();
      void this.plugin.openTipsView();
    });
    const done = footer.createEl("button", { text: "Got it", cls: "mod-cta", attr: { type: "button" } });
    done.addEventListener("click", () => this.close());
    done.focus({ preventScroll: true });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
