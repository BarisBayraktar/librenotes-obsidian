/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addCollabSettings } from "../ui/CollabModal";
import {
  App,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem,
  type SettingDefinitionPage,
} from "obsidian";
import type LibreNotesPlugin from "../main";
import type { EraserMode } from "../types/ink";
import type { PageMode, PageOrientation, PageSizePreset, PaperTint } from "../types/notebook";
import { DEFAULT_SETTINGS, type LibreNotesSettings, type StylusButtonAction } from "../types/settings";
import { TEMPLATE_CATALOG } from "../templates/TemplateRenderer";
import { appendIcon, type IconName } from "../ui/Icons";
import { twoStepClick } from "../ui/CreateItemModal";
import { HandwritingTrainerModal } from "../ui/Modals";
import { styleDestructive } from "../ui/ObsidianCompat";

export type SettingsSection =
  | "home"
  | "general"
  | "collaboration"
  | "writing"
  | "pages"
  | "embeds"
  | "shortcuts"
  | "reading-voice"
  | "files"
  | "troubleshooting";

interface SectionMeta {
  id: Exclude<SettingsSection, "home">;
  title: string;
  icon: IconName;
  renderSubtitle: (el: HTMLElement, plugin: LibreNotesPlugin) => void;
}

const SECTIONS: SectionMeta[] = [
  {
    id: "general",
    title: "General",
    icon: "palette",
    renderSubtitle: (el, plugin) => {
      const hand = plugin.settings.leftHandedMode ? "Left-handed" : "Right-handed";
      el.setText(`${hand} · Auto-save ${plugin.settings.autosaveDelayMs} ms`);
    },
  },
  {
    id: "collaboration",
    title: "Collaboration",
    icon: "users",
    renderSubtitle: (el, plugin) => {
      const on = plugin.settings.collabEnabled;
      el.createSpan({ cls: `ln-settings-status-dot ${on ? "is-on" : ""}`, attr: { "aria-hidden": "true" } });
      el.createSpan({ text: on ? `On · this device is “${plugin.device.name}”` : "Off · share notebooks through your synced vault" });
    },
  },
  {
    id: "writing",
    title: "Writing",
    icon: "pen",
    renderSubtitle: (el, plugin) => {
      const preset =
        plugin.settings.penPresets.find((p) => p.id === plugin.settings.activePresetId) ??
        plugin.settings.penPresets[0];
      const brushLabel = preset ? preset.name : "Pen";
      const sizeStr = preset ? `${preset.style.width.toFixed(1)} pt` : "";
      el.createSpan({ text: `${brushLabel} · ${sizeStr}` });
      if (preset) {
        const dot = el.createSpan({ cls: "ln-settings-color-dot" });
        dot.style.backgroundColor = preset.style.color;
      }
    },
  },
  {
    id: "pages",
    title: "Pages",
    icon: "file",
    renderSubtitle: (el, plugin) => {
      const tint =
        plugin.settings.defaultTemplate.paperTint.charAt(0).toUpperCase() +
        plugin.settings.defaultTemplate.paperTint.slice(1);
      const size = plugin.settings.defaultPageSize.toUpperCase();
      el.setText(`${tint} · ${size} · ${plugin.settings.defaultPageMode}`);
    },
  },
  {
    id: "embeds",
    title: "Embeds in notes",
    icon: "library",
    renderSubtitle: (el, plugin) => {
      el.setText(
        plugin.settings.autoSyncMarkdown
          ? "Companion .note.md sync enabled"
          : "Manual Markdown sync",
      );
    },
  },
  {
    id: "shortcuts",
    title: "Shortcuts",
    icon: "keyboard",
    renderSubtitle: (el) => {
      el.setText("Keyboard, touch & stylus gestures");
    },
  },
  {
    id: "reading-voice",
    title: "Reading and voice",
    icon: "scan",
    renderSubtitle: (el, plugin) => {
      const voiceDot = el.createSpan({
        cls: `ln-settings-status-dot ${plugin.settings.speechToText.enabled ? "is-on" : ""}`,
      });
      voiceDot.setAttr("aria-hidden", "true");
      el.createSpan({ text: "Voice" });
      const hwDot = el.createSpan({
        cls: `ln-settings-status-dot ${plugin.settings.autoIndexHandwriting ? "is-on" : ""}`,
      });
      hwDot.setAttr("aria-hidden", "true");
      el.createSpan({ text: "Handwriting" });
    },
  },
  {
    id: "files",
    title: "Files and folders",
    icon: "folder",
    renderSubtitle: (el, plugin) => {
      el.setText(
        `${plugin.settings.notebooksRoot}/ · ${plugin.settings.maxVersionSnapshotsPerPage} snapshots/page`,
      );
    },
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    icon: "wrench",
    renderSubtitle: (el) => {
      el.setText("Search index & diagnostics");
    },
  },
];

/** Default settings, keeping what the user made or chose for their files: root folder, stamps, folder looks. */
export function resetSettingsToDefaults(current: LibreNotesSettings): LibreNotesSettings {
  return {
    ...DEFAULT_SETTINGS,
    // Turning it off would silently stop sharing this device's notes
    collabEnabled: current.collabEnabled,
    notebooksRoot: current.notebooksRoot,
    myStamps: current.myStamps,
    folderColors: current.folderColors ?? {},
    folderStyles: current.folderStyles ?? {},
    favoriteColors: [...DEFAULT_SETTINGS.favoriteColors],
    stylus: { ...DEFAULT_SETTINGS.stylus },
    defaultTemplate: { ...DEFAULT_SETTINGS.defaultTemplate },
    speechToText: { ...DEFAULT_SETTINGS.speechToText },
    penPresets: DEFAULT_SETTINGS.penPresets.map((p) => ({ ...p, style: { ...p.style } })),
  };
}

/**
 * Shared FineNotes-inspired categorized Settings renderer used by both
 * Obsidian's PluginSettingTab and LibreNotes' in-Library SettingsModal.
 */
export function renderLibreNotesSettings(
  containerEl: HTMLElement,
  app: App,
  plugin: LibreNotesPlugin,
  section: SettingsSection,
  onNavigate: (next: SettingsSection) => void,
): void {
  containerEl.empty();
  containerEl.addClass("ln-settings-root");

  if (section === "home") {
    const header = containerEl.createDiv({ cls: "ln-settings-hero" });
    appendIcon(header, "logo", 30);
    const titleWrap = header.createDiv();
    titleWrap.createEl("h2", { cls: "ln-settings-hero-title", text: "LibreNotes Settings" });
    titleWrap.createDiv({
      cls: "ln-settings-hero-sub",
      text: "Local-first · GPL-3.0-or-later · Zero telemetry",
    });

    const card = containerEl.createDiv({ cls: "ln-settings-card" });
    for (const meta of SECTIONS) {
      const row = card.createEl("button", {
        cls: "ln-settings-row",
        attr: { type: "button" },
      });
      const badge = row.createDiv({ cls: "ln-settings-icon-badge" });
      appendIcon(badge, meta.icon, 18);

      const textWrap = row.createDiv({ cls: "ln-settings-row-text" });
      textWrap.createDiv({ cls: "ln-settings-row-title", text: meta.title });
      const sub = textWrap.createDiv({ cls: "ln-settings-row-sub" });
      meta.renderSubtitle(sub, plugin);

      const chev = row.createDiv({ cls: "ln-settings-row-chev" });
      appendIcon(chev, "chevron-right", 16);

      row.addEventListener("click", () => onNavigate(meta.id));
    }

    renderProjectLinks(containerEl);
    return;
  }

  // Sub-page top bar with "← Settings" back navigation
  const activeMeta = SECTIONS.find((s) => s.id === section);
  const backBar = containerEl.createDiv({ cls: "ln-settings-back-bar" });
  const backBtn = backBar.createEl("button", {
    cls: "ln-settings-back-btn",
    attr: { type: "button" },
  });
  appendIcon(backBtn, "back", 15);
  backBtn.createSpan({ text: "Settings" });
  backBtn.addEventListener("click", () => onNavigate("home"));

  if (activeMeta) {
    const subTitle = backBar.createDiv({ cls: "ln-settings-subpage-title" });
    appendIcon(subTitle, activeMeta.icon, 18);
    subTitle.createSpan({ text: activeMeta.title });
  }

  const body = containerEl.createDiv({ cls: "ln-settings-subpage-body" });
  renderSectionBody(body, app, plugin, section, () =>
    renderLibreNotesSettings(containerEl, app, plugin, section, onNavigate),
  );
}

/** Bottom community & project links bar (CodeFloe — zero telemetry). */
function renderProjectLinks(containerEl: HTMLElement): void {
  const linksBar = containerEl.createDiv({ cls: "ln-settings-links-bar" });
  const makeLinkPill = (label: string, icon: IconName, href: string, cls: string) => {
    const a = linksBar.createEl("a", {
      cls: `ln-settings-link-pill ${cls}`,
      attr: { href, target: "_blank", rel: "noopener noreferrer" },
    });
    appendIcon(a, icon, 14);
    a.createSpan({ text: label });
  };
  makeLinkPill(
    "Ideas & Questions",
    "lightbulb",
    "https://codefloe.com/BarisBayraktar/librenotes-obsidian/issues",
    "is-ideas",
  );
  makeLinkPill(
    "Report a Bug",
    "bug",
    "https://codefloe.com/BarisBayraktar/librenotes-obsidian/issues/new",
    "is-bug",
  );
  makeLinkPill(
    "CodeFloe Repository",
    "library",
    "https://codefloe.com/BarisBayraktar/librenotes-obsidian",
    "is-repo",
  );
}

/** Renders one settings section's controls (shared by the tab, the in-canvas modal and 1.13+ pages). */
function renderSectionBody(
  body: HTMLElement,
  app: App,
  plugin: LibreNotesPlugin,
  section: SettingsSection,
  rerender: () => void,
): void {
  switch (section) {
    case "general":
      renderGeneralSection(body, plugin);
      break;
    case "collaboration":
      addCollabSettings(body, plugin);
      break;
    case "writing":
      renderWritingSection(body, plugin);
      break;
    case "pages":
      renderPagesSection(body, plugin);
      break;
    case "embeds":
      renderEmbedsSection(body, plugin);
      break;
    case "shortcuts":
      renderShortcutsSection(body);
      break;
    case "reading-voice":
      renderReadingAndVoiceSection(body, app, plugin, rerender);
      break;
    case "files":
      renderFilesSection(body, plugin);
      break;
    case "troubleshooting":
      renderTroubleshootingSection(body, plugin, rerender);
      break;
  }
}

/** Saves a setting that open notebooks read only when they are created, and hands it to them. */
async function saveAndApply(plugin: LibreNotesPlugin): Promise<void> {
  await plugin.saveSettings();
  plugin.applySettingsToOpenViews();
}

function renderGeneralSection(containerEl: HTMLElement, plugin: LibreNotesPlugin): void {
  new Setting(containerEl)
    .setName("Left-handed toolbar layout")
    .setDesc("Mirrors floating favorite pens dock and page navigator sidebar for left-handed writing.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.leftHandedMode).onChange(async (v) => {
        plugin.settings.leftHandedMode = v;
        await plugin.saveSettings();
      }),
    );

  new Setting(containerEl)
    .setName("Show page navigator sidebar by default")
    .setDesc("Open notebooks with the pages & PDF outline sidebar visible.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.showPageThumbnailsSidebar).onChange(async (v) => {
        plugin.settings.showPageThumbnailsSidebar = v;
        await plugin.saveSettings();
      }),
    );

  new Setting(containerEl)
    .setName("Show what's new after updates")
    .setDesc("Opens the release notes once when LibreNotes has been updated on this device. They are part of the plugin; nothing is downloaded.")
    .addButton((btn) => btn.setButtonText("Show now").onClick(() => plugin.showReleaseNotes()))
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.showReleaseNotes).onChange(async (v) => {
        plugin.settings.showReleaseNotes = v;
        await plugin.saveSettings();
      }),
    );

  new Setting(containerEl)
    .setName("Autosave debounce delay (ms)")
    .setDesc("How long after lifting the stylus before writing ink changes to disk.")
    .addSlider((slider) =>
      slider
        .setLimits(300, 3000, 100)
        .setValue(plugin.settings.autosaveDelayMs)
        .onChange(async (v) => {
          plugin.settings.autosaveDelayMs = v;
          await plugin.saveSettings();
        }),
    );

  new Setting(containerEl)
    .setName("Maximum undo steps")
    .setDesc("Number of stroke/edit undo steps kept in memory per open notebook.")
    .addSlider((slider) =>
      slider
        .setLimits(30, 300, 10)
        .setValue(plugin.settings.maxUndoSteps)
        .onChange(async (v) => {
          plugin.settings.maxUndoSteps = v;
          await saveAndApply(plugin);
        }),
    );
}

function renderWritingSection(containerEl: HTMLElement, plugin: LibreNotesPlugin): void {
  new Setting(containerEl)
    .setName("Palm rejection (pen-only ink mode)")
    .setDesc(
      "Only draw with stylus/mouse while finger touches pan and zoom. Blocks wrist touches while S Pen or Wacom nib hovers.",
    )
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.palmRejection).onChange(async (v) => {
        plugin.settings.stylus.palmRejection = v;
        await saveAndApply(plugin);
      }),
    );

  new Setting(containerEl)
    .setName("Post-pen palm cooldown (ms)")
    .setDesc("Ignore resting palm touches for this duration after lifting your S Pen or Wacom pen.")
    .addSlider((slider) =>
      slider
        .setLimits(0, 800, 50)
        .setValue(plugin.settings.stylus.palmRejectionCooldownMs)
        .onChange(async (v) => {
          plugin.settings.stylus.palmRejectionCooldownMs = v;
          await saveAndApply(plugin);
        }),
    );

  new Setting(containerEl)
    .setName("Wacom flipped tail eraser")
    .setDesc("Automatically switch to the eraser when flipping a Wacom stylus to its tail eraser end.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.wacomTailEraser).onChange(async (v) => {
        plugin.settings.stylus.wacomTailEraser = v;
        await saveAndApply(plugin);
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
      dd.setValue(plugin.settings.stylus.stylusPrimaryButtonAction).onChange(async (val) => {
        plugin.settings.stylus.stylusPrimaryButtonAction = val as StylusButtonAction;
        await saveAndApply(plugin);
      });
    });

  new Setting(containerEl)
    .setName("Wacom secondary barrel button")
    .setDesc("Action triggered by the second Wacom barrel button.")
    .addDropdown((dd) => {
      for (const [k, label] of Object.entries(buttonActionOptions)) dd.addOption(k, label);
      dd.setValue(plugin.settings.stylus.stylusSecondaryButtonAction).onChange(async (val) => {
        plugin.settings.stylus.stylusSecondaryButtonAction = val as StylusButtonAction;
        await saveAndApply(plugin);
      });
    });

  new Setting(containerEl)
    .setName("Default eraser mode")
    .setDesc("Choose between vector segment splitting, whole-stroke erasing, or highlighter-only.")
    .addDropdown((dd) => {
      dd.addOption("precision", "Precision Vector");
      dd.addOption("stroke", "Whole Stroke");
      dd.addOption("highlighter-only", "Highlighter Only");
      dd.setValue(plugin.settings.defaultEraserMode).onChange(async (v) => {
        plugin.settings.defaultEraserMode = v as EraserMode;
        await saveAndApply(plugin);
      });
    });

  new Setting(containerEl)
    .setName("Stylus hover cursor ring")
    .setDesc("Show live brush size & tilt preview while hovering an S Pen or Wacom nib above the screen.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.showHoverCursor).onChange(async (v) => {
        plugin.settings.stylus.showHoverCursor = v;
        await saveAndApply(plugin);
      }),
    );

  new Setting(containerEl)
    .setName("Pressure curve gamma")
    .setDesc("Lower (< 1.0) makes light strokes bolder; higher (> 1.0) requires firmer pressure.")
    .addSlider((slider) =>
      slider
        .setLimits(0.4, 2.2, 0.1)
        .setValue(plugin.settings.stylus.pressureGamma)
        .onChange(async (v) => {
          plugin.settings.stylus.pressureGamma = v;
          await saveAndApply(plugin);
        }),
    );

  new Setting(containerEl)
    .setName("Hold-to-snap geometric shapes")
    .setDesc("Pause briefly at the end of a freehand stroke to snap it cleanly into a line, arrow, circle, ellipse, triangle, rectangle, pentagon, hexagon, octagon, or star. Keep the pen down and move to resize and turn it.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.holdToSnapShapes).onChange(async (v) => {
        plugin.settings.stylus.holdToSnapShapes = v;
        await saveAndApply(plugin);
      }),
    );

  new Setting(containerEl)
    .setName("Two-finger tap undo / three-finger tap redo")
    .setDesc("Touch-first tablet gestures for rapid undo & redo.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.touchUndoRedoGestures).onChange(async (v) => {
        plugin.settings.stylus.touchUndoRedoGestures = v;
        await saveAndApply(plugin);
      }),
    );

  new Setting(containerEl)
    .setName("Double-tap to zoom")
    .setDesc("Double-tap the page to toggle between fit-to-width and 2x zoom.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.stylus.doubleTapZoom).onChange(async (v) => {
        plugin.settings.stylus.doubleTapZoom = v;
        await saveAndApply(plugin);
      }),
    );
}

function renderPagesSection(containerEl: HTMLElement, plugin: LibreNotesPlugin): void {
  new Setting(containerEl)
    .setName("Default canvas mode")
    .setDesc("Choose paginated pages, continuous vertical scroll, or an infinite whiteboard.")
    .addDropdown((dd) => {
      dd.addOption("paginated", "Fixed Pages");
      dd.addOption("vertical", "Vertical Continuous Scroll");
      dd.addOption("infinite", "Infinite Canvas Board");
      dd.setValue(plugin.settings.defaultPageMode).onChange(async (v) => {
        plugin.settings.defaultPageMode = v as PageMode;
        await plugin.saveSettings();
      });
    });

  new Setting(containerEl)
    .setName("Default page size")
    .addDropdown((dd) => {
      dd.addOption("a4", "A4");
      dd.addOption("letter", "US Letter");
      dd.addOption("legal", "US Legal");
      dd.addOption("a5", "A5");
      dd.addOption("b5", "B5");
      dd.addOption("presentation-16-9", "16:9 Presentation");
      dd.setValue(plugin.settings.defaultPageSize).onChange(async (v) => {
        plugin.settings.defaultPageSize = v as PageSizePreset;
        await plugin.saveSettings();
      });
    });

  new Setting(containerEl)
    .setName("Default orientation")
    .addDropdown((dd) => {
      dd.addOption("portrait", "Portrait");
      dd.addOption("landscape", "Landscape");
      dd.setValue(plugin.settings.defaultOrientation).onChange(async (v) => {
        plugin.settings.defaultOrientation = v as PageOrientation;
        await plugin.saveSettings();
      });
    });

  new Setting(containerEl)
    .setName("Default template for new notebooks")
    .addDropdown((dd) => {
      for (const t of TEMPLATE_CATALOG) dd.addOption(t.kind, `${t.name} (${t.category})`);
      dd.setValue(plugin.settings.defaultTemplate.kind).onChange(async (val) => {
        plugin.settings.defaultTemplate.kind = val as typeof plugin.settings.defaultTemplate.kind;
        await plugin.saveSettings();
      });
    });

  new Setting(containerEl)
    .setName("Default paper tint")
    .addDropdown((dd) => {
      dd.addOption("cream", "Cream (Cosmic Latte)");
      dd.addOption("white", "Pure White");
      dd.addOption("vintage", "Warm Vintage");
      dd.addOption("dark", "Dark Slate");
      dd.addOption("blueprint", "Blueprint Navy");
      dd.setValue(plugin.settings.defaultTemplate.paperTint).onChange(async (v) => {
        plugin.settings.defaultTemplate.paperTint = v as PaperTint;
        await plugin.saveSettings();
      });
    });
}

function renderEmbedsSection(containerEl: HTMLElement, plugin: LibreNotesPlugin): void {
  new Setting(containerEl)
    .setName("Auto-sync companion Markdown (.note.md)")
    .setDesc(
      "Keep <Notebook>.note.md updated with recognized handwriting, LaTeX, tags, and [[wikilinks]] for Obsidian Search, Backlinks & Graph View.",
    )
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.autoSyncMarkdown).onChange(async (v) => {
        plugin.settings.autoSyncMarkdown = v;
        await plugin.saveSettings();
      }),
    );

  const example = containerEl.createDiv({ cls: "ln-settings-callout" });
  example.createDiv({ cls: "ln-settings-callout-title", text: "Embed handwritten pages in any Markdown note" });
  example.createEl("pre", {
    text: "```librenotes\nnotebook: Notebooks/Astrophysics\npage: 1\n```",
  });
}

function renderShortcutsSection(containerEl: HTMLElement): void {
  const groups: { title: string; rows: [string, string][] }[] = [
    {
      title: "Canvas & Tools",
      rows: [
        ["Ctrl / Cmd + Z", "Undo"],
        ["Ctrl / Cmd + Shift + Z", "Redo"],
        ["Ctrl / Cmd + F", "Search inside notebook"],
        ["E", "Eraser tool"],
        ["L", "Lasso select tool"],
        ["R", "Toggle straight-edge ruler"],
        ["T", "Text box tool"],
        ["P", "Pen tool"],
      ],
    },
    {
      title: "PDF Navigation & Links",
      rows: [
        ["Ctrl / Cmd + Click", "Follow PDF link/tab from any tool"],
        ["Single Finger Tap (Palm Reject ON)", "Follow PDF divider tab / link / reveal Study Tape"],
        ["Alt + ← / Alt + →", "Jump Back / Jump Forward in PDF history"],
        ["Ctrl / Cmd + Wheel", "Zoom canvas"],
      ],
    },
    {
      title: "Touch & Stylus",
      rows: [
        ["2-Finger Tap", "Undo"],
        ["3-Finger Tap", "Redo"],
        ["Double-Tap", "Toggle Fit / 2x Zoom"],
        ["Wacom Tail Flip", "Automatic Eraser"],
      ],
    },
  ];

  for (const g of groups) {
    containerEl.createEl("h4", { cls: "ln-settings-group-heading", text: g.title });
    const list = containerEl.createDiv({ cls: "ln-shortcut-list" });
    for (const [keys, desc] of g.rows) {
      const row = list.createDiv({ cls: "ln-shortcut-row" });
      row.createSpan({ cls: "ln-shortcut-desc", text: desc });
      row.createEl("kbd", { cls: "ln-shortcut-kbd", text: keys });
    }
  }
}

function renderReadingAndVoiceSection(
  containerEl: HTMLElement,
  app: App,
  plugin: LibreNotesPlugin,
  refresh: () => void,
): void {
  new Setting(containerEl)
    .setName("Auto-index handwriting offline")
    .setDesc("Run LibreNotes' on-device handwriting recognizer on save so pages stay searchable offline.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.autoIndexHandwriting).onChange(async (v) => {
        plugin.settings.autoIndexHandwriting = v;
        await plugin.saveSettings();
        refresh();
      }),
    );

  new Setting(containerEl)
    .setName("Personal handwriting trainer")
    .setDesc("Teach the offline recognizer your personal letters, digits, and math symbols locally.")
    .addButton((btn) =>
      btn.setButtonText("Open Trainer").onClick(() => {
        new HandwritingTrainerModal(app, plugin).open();
      }),
    );

  new Setting(containerEl)
    .setName("Enable offline Whisper speech-to-text")
    .setDesc("OFF by default. Transcribes lecture recordings via a local whisper.cpp / faster-whisper server on 127.0.0.1.")
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.speechToText.enabled).onChange(async (v) => {
        plugin.settings.speechToText.enabled = v;
        await plugin.saveSettings();
        refresh();
      }),
    );

  if (plugin.settings.speechToText.enabled) {
    new Setting(containerEl)
      .setName("Local Whisper endpoint URL")
      .addText((text) =>
        text.setValue(plugin.settings.speechToText.localEndpointUrl).onChange(async (v) => {
          plugin.settings.speechToText.localEndpointUrl = v.trim();
          await plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Spoken language")
      .setDesc(
        'Two-letter code of the language in your recordings, such as en or tr. Leave empty (or "auto") to send none and let the server detect it; a whisper.cpp server may need to be started with -l auto for that.',
      )
      .addText((text) =>
        text.setValue(plugin.settings.speechToText.language).onChange(async (v) => {
          const code = v.trim().toLowerCase();
          plugin.settings.speechToText.language = code === "auto" ? "" : code;
          await plugin.saveSettings();
        }),
      );
  }
}

function renderFilesSection(containerEl: HTMLElement, plugin: LibreNotesPlugin): void {
  new Setting(containerEl)
    .setName("Notebooks root folder")
    .setDesc("Vault-relative folder where LibreNotes stores open notebook directories (e.g. Notebooks).")
    .addText((text) =>
      text
        .setPlaceholder("Notebooks")
        .setValue(plugin.settings.notebooksRoot)
        .onChange(async (val) => {
          plugin.settings.notebooksRoot = val.trim() || "Notebooks";
          plugin.store.setNotebooksRoot(plugin.settings.notebooksRoot);
          await plugin.saveSettings();
        }),
    );

  new Setting(containerEl)
    .setName("Version history snapshots per page")
    .setDesc("Maximum historical snapshots kept inside .history/ for each page.")
    .addSlider((slider) =>
      slider
        .setLimits(5, 100, 5)
        .setValue(plugin.settings.maxVersionSnapshotsPerPage)
        .onChange(async (v) => {
          plugin.settings.maxVersionSnapshotsPerPage = v;
          plugin.store.versionHistory.setMaxSnapshots(v);
          await plugin.saveSettings();
        }),
    );

  new Setting(containerEl)
    .setName("Trash retention (days)")
    .setDesc(
      "Nothing is deleted automatically. Recoverable Trash marks items older than this and offers to delete them together.",
    )
    .addSlider((slider) =>
      slider
        .setLimits(7, 90, 1)
        .setValue(plugin.settings.trashRetentionDays)
        .onChange(async (v) => {
          plugin.settings.trashRetentionDays = v;
          await plugin.saveSettings();
        }),
    );
}

function renderTroubleshootingSection(containerEl: HTMLElement, plugin: LibreNotesPlugin, rerender: () => void): void {
  new Setting(containerEl)
    .setName("Stylus input debugger")
    .setDesc(
      "Show raw PointerEvent data and event history for S Pen / Wacom input on the canvas. No data leaves the device.",
    )
    .addToggle((toggle) =>
      toggle.setValue(Boolean(plugin.settings.stylus.showStylusDebugger)).onChange(async (v) => {
        plugin.settings.stylus.showStylusDebugger = v;
        await saveAndApply(plugin);
      }),
    );

  new Setting(containerEl)
    .setName("Re-index offline search library")
    .setDesc("Rescans all notebooks in your vault to refresh full-text, tag, LaTeX, and handwriting search.")
    .addButton((btn) =>
      btn.setButtonText("Re-index Now").onClick(async () => {
        const list = await plugin.store.listNotebooks();
        for (const handle of list) {
          try {
            const loaded = await plugin.store.loadNotebook(handle.dirPath);
            plugin.searchEngine.indexNotebook(
              loaded.handle.dirPath,
              loaded.handle.metadata,
              loaded.pages,
              loaded.index,
            );
          } catch {
            // skip unreadable notebook
          }
        }
        new Notice(`Re-indexed ${list.length} notebook(s).`);
      }),
    );

  new Setting(containerEl)
    .setName("Reset settings to defaults")
    .setDesc(
      "Restores default pen presets, palm rejection, paper and other settings without touching notebooks, your stamps, folder styles or collaboration.",
    )
    .addButton((btn) =>
      styleDestructive(btn)
        .setButtonText("Reset Defaults")
        .onClick(
          twoStepClick(
            (text) => void btn.setButtonText(text),
            { idle: "Reset Defaults", confirm: "Click again to reset" },
            async () => {
              plugin.settings = resetSettingsToDefaults(plugin.settings);
              plugin.store.versionHistory.setMaxSnapshots(plugin.settings.maxVersionSnapshotsPerPage);
              await saveAndApply(plugin);
              new Notice("LibreNotes settings reset to defaults.");
              // The controls on screen still show what was there before
              rerender();
            },
          ),
        ),
    );
}

export class LibreNotesSettingTab extends PluginSettingTab {
  private currentSection: SettingsSection = "home";

  constructor(app: App, private readonly plugin: LibreNotesPlugin) {
    super(app, plugin);
  }

  /**
   * Obsidian 1.13+ declarative settings: one native page per section, rendered by the same
   * section renderers as `display()`, with every setting name indexed for settings search.
   * Older Obsidian versions keep using `display()`.
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const pages: SettingDefinitionItem[] = SECTIONS.map(
      (meta): SettingDefinitionPage => ({
        type: "page",
        name: meta.title,
        desc: sectionSubtitleText(meta, this.plugin),
        items: [
          {
            name: meta.title,
            aliases: collectSectionSearchTerms(meta.id, this.app, this.plugin),
            render: (setting) => {
              const host = setting.settingEl;
              host.empty();
              host.addClass("ln-settings-embedded");
              const body = host.createDiv({ cls: "ln-settings-root ln-settings-subpage-body" });
              const draw = () => {
                body.empty();
                renderSectionBody(body, this.app, this.plugin, meta.id, draw);
              };
              draw();
            },
          },
        ],
      }),
    );
    pages.push({
      name: "Project links",
      searchable: false,
      render: (setting) => {
        const host = setting.settingEl;
        host.empty();
        host.addClass("ln-settings-embedded");
        renderProjectLinks(host.createDiv({ cls: "ln-settings-root" }));
      },
    });
    return pages;
  }

  display(): void {
    renderLibreNotesSettings(
      this.containerEl,
      this.app,
      this.plugin,
      this.currentSection,
      (next) => {
        this.currentSection = next;
        this.display();
      },
    );
  }
}

/** Plain-text section subtitle (the same summary the home screen shows). */
function sectionSubtitleText(meta: SectionMeta, plugin: LibreNotesPlugin): string {
  const tmp = createDiv();
  meta.renderSubtitle(tmp, plugin);
  return (tmp.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Every setting name and group heading in a section, so Obsidian's settings search can find it. */
function collectSectionSearchTerms(section: SettingsSection, app: App, plugin: LibreNotesPlugin): string[] {
  const tmp = createDiv();
  renderSectionBody(tmp, app, plugin, section, () => undefined);
  const terms = new Set<string>();
  tmp.querySelectorAll(".setting-item-name, .ln-settings-group-heading").forEach((node) => {
    const text = (node.textContent ?? "").trim();
    if (text) terms.add(text);
  });
  return [...terms];
}

export class SettingsModal extends Modal {
  private currentSection: SettingsSection = "home";

  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly onClosed?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("ln-settings-modal-shell");
    this.render();
  }

  onClose(): void {
    this.onClosed?.();
  }

  private render(): void {
    renderLibreNotesSettings(
      this.contentEl,
      this.app,
      this.plugin,
      this.currentSection,
      (next) => {
        this.currentSection = next;
        this.render();
      },
    );
  }
}
