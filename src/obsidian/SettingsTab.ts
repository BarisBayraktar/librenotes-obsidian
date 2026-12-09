/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { StylusButtonAction } from "../types/settings";
import { TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
import { isLocalhostUrl } from "../utils/sanitize";

export class LibreNotesSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: LibreNotesPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "LibreNotes for Obsidian" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Local-first, open-source (GPL-3.0-or-later) handwritten notebooks stored as ordinary files in your Obsidian vault. Zero telemetry, zero mandatory cloud, zero silent network calls.",
    });

    // ─── Storage & Vault Integration ────────────────────────────────────────
    containerEl.createEl("h3", { text: "Storage & Vault Integration" });

    new Setting(containerEl)
      .setName("Notebooks root folder")
      .setDesc("Vault-relative folder where LibreNotes stores notebook directories (e.g. Notebooks).")
      .addText((text) =>
        text
          .setPlaceholder("Notebooks")
          .setValue(this.plugin.settings.notebooksRoot)
          .onChange(async (val) => {
            this.plugin.settings.notebooksRoot = val.trim() || "Notebooks";
            this.plugin.store.setNotebooksRoot(this.plugin.settings.notebooksRoot);
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Auto-sync companion Markdown (.note.md)")
      .setDesc("Keep <Notebook>.note.md updated with recognized handwriting, LaTeX, tags, and [[wikilinks]] for Obsidian Search & Graph View.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoSyncMarkdown).onChange(async (v) => {
          this.plugin.settings.autoSyncMarkdown = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Auto-index handwriting offline")
      .setDesc("Run LibreNotes' on-device handwriting recognizer automatically on save so pages are searchable across your vault.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoIndexHandwriting).onChange(async (v) => {
          this.plugin.settings.autoIndexHandwriting = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Version history snapshots per page")
      .setDesc("Maximum historical snapshots kept inside .history/ for each page.")
      .addSlider((slider) =>
        slider
          .setLimits(5, 100, 5)
          .setValue(this.plugin.settings.maxVersionSnapshotsPerPage)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.maxVersionSnapshotsPerPage = v;
            this.plugin.store.versionHistory.setMaxSnapshots(v);
            await this.plugin.saveSettings();
          }),
      );

    // ─── Stylus, S Pen, Wacom & Palm Rejection ──────────────────────────────
    containerEl.createEl("h3", { text: "Stylus, S Pen, Wacom & Palm Rejection" });

    new Setting(containerEl)
      .setName("Palm rejection (pen-only ink mode)")
      .setDesc("Only draw with stylus/mouse while finger touches pan and zoom. Also blocks wrist touches while S Pen or Wacom nib is hovering.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stylus.palmRejection).onChange(async (v) => {
          this.plugin.settings.stylus.palmRejection = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Post-pen palm cooldown (ms)")
      .setDesc("Ignore resting palm touches for this duration after lifting your S Pen or Wacom pen.")
      .addSlider((slider) =>
        slider
          .setLimits(0, 800, 50)
          .setValue(this.plugin.settings.stylus.palmRejectionCooldownMs)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.stylus.palmRejectionCooldownMs = v;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Wacom flipped tail eraser")
      .setDesc("Automatically switch to the eraser when flipping a Wacom stylus to its tail eraser end.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stylus.wacomTailEraser).onChange(async (v) => {
          this.plugin.settings.stylus.wacomTailEraser = v;
          await this.plugin.saveSettings();
        }),
      );

    const buttonActionOptions: Record<StylusButtonAction, string> = {
      "eraser-hold": "Hold to Erase (Recommended)",
      "eraser-toggle": "Toggle Eraser",
      "lasso-hold": "Hold for Lasso",
      "lasso-toggle": "Toggle Lasso",
      undo: "Undo",
      "quick-palette": "Quick Pen Palette",
      none: "Disabled",
    };

    new Setting(containerEl)
      .setName("S Pen / Wacom primary barrel button")
      .setDesc("Action triggered by pressing the S Pen side button or Wacom primary barrel button.")
      .addDropdown((dd) => {
        for (const [k, label] of Object.entries(buttonActionOptions)) dd.addOption(k, label);
        dd.setValue(this.plugin.settings.stylus.stylusPrimaryButtonAction).onChange(async (val) => {
          this.plugin.settings.stylus.stylusPrimaryButtonAction = val as StylusButtonAction;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Wacom secondary barrel button")
      .setDesc("Action triggered by the second Wacom barrel button.")
      .addDropdown((dd) => {
        for (const [k, label] of Object.entries(buttonActionOptions)) dd.addOption(k, label);
        dd.setValue(this.plugin.settings.stylus.stylusSecondaryButtonAction).onChange(async (val) => {
          this.plugin.settings.stylus.stylusSecondaryButtonAction = val as StylusButtonAction;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Stylus hover cursor ring")
      .setDesc("Show live brush size & tilt preview when hovering an S Pen or Wacom pen above the screen.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stylus.showHoverCursor).onChange(async (v) => {
          this.plugin.settings.stylus.showHoverCursor = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Pressure curve gamma")
      .setDesc("Lower (< 1.0) makes light S Pen / Wacom strokes bolder; higher (> 1.0) requires firmer pressure.")
      .addSlider((slider) =>
        slider
          .setLimits(0.4, 2.2, 0.1)
          .setValue(this.plugin.settings.stylus.pressureGamma)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.stylus.pressureGamma = v;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Hold-to-snap geometric shapes")
      .setDesc("Pause briefly at the end of a freehand stroke to snap it cleanly into a line, arrow, circle, rectangle, or triangle.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stylus.holdToSnapShapes).onChange(async (v) => {
          this.plugin.settings.stylus.holdToSnapShapes = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Two-finger tap undo / three-finger tap redo")
      .setDesc("Touch-first tablet gestures for fast undo & redo.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.stylus.touchUndoRedoGestures).onChange(async (v) => {
          this.plugin.settings.stylus.touchUndoRedoGestures = v;
          await this.plugin.saveSettings();
        }),
      );

    // ─── Defaults & UI ──────────────────────────────────────────────────────
    containerEl.createEl("h3", { text: "Default Paper & Layout" });

    new Setting(containerEl)
      .setName("Default template for new notebooks")
      .addDropdown((dd) => {
        for (const t of TEMPLATE_CATALOG) dd.addOption(t.kind, `${t.name} (${t.category})`);
        dd.setValue(this.plugin.settings.defaultTemplate.kind).onChange(async (val) => {
          this.plugin.settings.defaultTemplate.kind = val as typeof this.plugin.settings.defaultTemplate.kind;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Left-handed toolbar layout")
      .setDesc("Mirrors floating canvas controls for left-handed stylus writing.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.leftHandedMode).onChange(async (v) => {
          this.plugin.settings.leftHandedMode = v;
          await this.plugin.saveSettings();
        }),
      );

    // ─── Privacy & Strictly Opt-in Local AI / Speech-to-Text ────────────────
    containerEl.createEl("h3", { text: "Privacy, Optional Local AI & Offline Speech-to-Text" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Both features below are OFF by default. LibreNotes never sends notes or audio anywhere unless you explicitly enable and trigger them.",
    });

    new Setting(containerEl)
      .setName("Enable optional local AI assistant")
      .setDesc("Connect manually to a local Ollama / LM Studio server for vision OCR/LaTeX on explicit user click only.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.localAi.enabled).onChange(async (v) => {
          this.plugin.settings.localAi.enabled = v;
          this.plugin.settings.localAi.explicitConsentGiven = v;
          await this.plugin.saveSettings();
          this.display();
        }),
      );

    if (this.plugin.settings.localAi.enabled) {
      new Setting(containerEl)
        .setName("Localhost-only guardrail")
        .setDesc("Block any AI endpoint that is not localhost / 127.0.0.1 / ::1.")
        .addToggle((toggle) =>
          toggle.setValue(this.plugin.settings.localAi.localhostOnly).onChange(async (v) => {
            this.plugin.settings.localAi.localhostOnly = v;
            await this.plugin.saveSettings();
          }),
        );

      new Setting(containerEl)
        .setName("Local AI endpoint URL")
        .setDesc("OpenAI-compatible endpoint (default: Ollama on http://127.0.0.1:11434/v1/chat/completions).")
        .addText((text) =>
          text.setValue(this.plugin.settings.localAi.endpointUrl).onChange(async (v) => {
            const trimmed = v.trim();
            if (this.plugin.settings.localAi.localhostOnly && trimmed && !isLocalhostUrl(trimmed)) {
              new Notice("Localhost-only guardrail is ON: endpoint must be localhost or 127.0.0.1.");
            }
            this.plugin.settings.localAi.endpointUrl = trimmed;
            await this.plugin.saveSettings();
          }),
        );

      new Setting(containerEl)
        .setName("Local AI model name")
        .addText((text) =>
          text.setValue(this.plugin.settings.localAi.modelName).onChange(async (v) => {
            this.plugin.settings.localAi.modelName = v.trim() || "llama3.2-vision";
            await this.plugin.saveSettings();
          }),
        );
    }

    new Setting(containerEl)
      .setName("Enable offline Whisper speech-to-text")
      .setDesc("Transcribes lecture recordings via a local whisper.cpp / faster-whisper server on 127.0.0.1.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.speechToText.enabled).onChange(async (v) => {
          this.plugin.settings.speechToText.enabled = v;
          await this.plugin.saveSettings();
          this.display();
        }),
      );

    if (this.plugin.settings.speechToText.enabled) {
      new Setting(containerEl)
        .setName("Local Whisper endpoint URL")
        .addText((text) =>
          text.setValue(this.plugin.settings.speechToText.localEndpointUrl).onChange(async (v) => {
            this.plugin.settings.speechToText.localEndpointUrl = v.trim();
            await this.plugin.saveSettings();
          }),
        );
    }
  }
}
