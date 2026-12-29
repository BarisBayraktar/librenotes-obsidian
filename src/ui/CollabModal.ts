/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Modal, Setting, type App } from "obsidian";
import type LibreNotesPlugin from "../main";
import type { DevicePresence } from "../notebook/NotebookStore";
import type { PageData } from "../types/notebook";

/** "just now", "5 min ago", "3 h ago", "2 days ago" */
export function timeAgo(then: number, now = Date.now()): string {
  const min = Math.floor(Math.max(0, now - then) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** The on/off switch, device name and device color; used here and in the settings tab. */
export function addCollabSettings(el: HTMLElement, plugin: LibreNotesPlugin, onChange?: () => void): void {
  new Setting(el)
    .setName("Collaborate through the synced vault")
    .setDesc(
      "Merges ink from everyone who shares this vault through Obsidian Sync, Syncthing, Dropbox or similar. " +
        "Changes appear after each sync. LibreNotes itself never connects to the network. Turn this on for every device.",
    )
    .addToggle((toggle) =>
      toggle.setValue(plugin.settings.collabEnabled).onChange(async (on) => {
        plugin.settings.collabEnabled = on;
        await plugin.saveSettings();
        plugin.applyCollab();
        onChange?.();
      }),
    );
  new Setting(el)
    .setName("Name of this device")
    .setDesc("Shown to the others next to what you write. Kept on this device; not copied to your other devices' settings.")
    .addText((text) =>
      text
        .setPlaceholder("Baris tablet")
        .setValue(plugin.device.name)
        .onChange((name) => plugin.updateDevice({ name: name.trim().slice(0, 40) || plugin.defaultDeviceName() })),
    )
    .addColorPicker((color) => color.setValue(plugin.device.color).onChange((value) => plugin.updateDevice({ color: value })));
}

export interface CollabModalOptions {
  devices: () => Promise<DevicePresence[]>;
  pages: readonly PageData[];
  showAuthors: boolean;
  onShowAuthors: (show: boolean) => void;
  onClosed: () => void;
}

export class CollabModal extends Modal {
  constructor(
    app: App,
    private readonly plugin: LibreNotesPlugin,
    private readonly opts: CollabModalOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText("Collaboration");
    addCollabSettings(this.contentEl, this.plugin);
    new Setting(this.contentEl)
      .setName("Show who wrote what")
      .setDesc("Marks ink and objects with the name and color of the device that added them.")
      .addToggle((toggle) =>
        toggle.setValue(this.opts.showAuthors).onChange((show) => {
          this.opts.showAuthors = show;
          this.opts.onShowAuthors(show);
        }),
      );
    this.contentEl.createEl("h4", { text: "Devices in this notebook" });
    const list = this.contentEl.createDiv({ cls: "ln-collab-devices" });
    void this.fillDevices(list);
  }

  private async fillDevices(list: HTMLElement): Promise<void> {
    const devices = await this.opts.devices();
    if (devices.length === 0) {
      list.createEl("p", { text: "No other device has opened this notebook with collaboration on yet." });
      return;
    }
    for (const device of devices) {
      const row = list.createDiv({ cls: "ln-collab-device" });
      row.createSpan({ cls: "ln-collab-dot" }).style.backgroundColor = device.color;
      const own = device.id === this.plugin.device.id;
      row.createSpan({ cls: "ln-collab-name", text: own ? `${device.name} (this device)` : device.name });
      const page = this.opts.pages.findIndex((p) => p.id === device.pageId);
      row.createSpan({
        cls: "ln-collab-seen",
        text: `${page >= 0 ? `page ${page + 1}, ` : ""}${timeAgo(device.lastSeen)}`,
      });
    }
  }

  onClose(): void {
    this.contentEl.empty();
    this.opts.onClosed();
  }
}
