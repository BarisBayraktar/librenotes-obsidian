/*
 * Minimal Obsidian API mock for headless Vitest unit & integration tests.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export class Notice {
  constructor(public message: string, public timeout?: number) {}
}

export class Plugin {
  app: unknown = {};
  async loadData(): Promise<unknown> {
    return null;
  }
  async saveData(_data: unknown): Promise<void> {}
}

export class ItemView {
  contentEl: unknown = {};
  app: unknown = {};
  leaf: unknown;
  constructor(leaf: unknown) {
    this.leaf = leaf;
  }
}

export class Modal {
  contentEl: unknown = {};
  constructor(public app: unknown) {}
  open(): void {}
  close(): void {}
}

export class PluginSettingTab {
  containerEl: unknown = {};
  constructor(public app: unknown, public plugin: unknown) {}
}

export class Setting {
  constructor(_el: unknown) {}
  setName(_n: string) {
    return this;
  }
  setDesc(_d: string) {
    return this;
  }
  addText(_cb: unknown) {
    return this;
  }
  addToggle(_cb: unknown) {
    return this;
  }
  addSlider(_cb: unknown) {
    return this;
  }
  addDropdown(_cb: unknown) {
    return this;
  }
  addButton(_cb: unknown) {
    return this;
  }
}

export class TFile {
  path = "";
  basename = "";
}

export function addIcon(_iconId: string, _svgContent: string): void {}

export async function loadPdfJs(): Promise<unknown> {
  return null;
}

export const Platform = { isAndroidApp: false, isMobile: false, isDesktopApp: true };

export class MenuItem {
  title = "";
  disabled = false;
  run: () => void = () => {};
  setTitle(title: string) {
    this.title = title;
    return this;
  }
  setIcon(_icon: string) {
    return this;
  }
  setDisabled(disabled: boolean) {
    this.disabled = disabled;
    return this;
  }
  onClick(run: () => void) {
    this.run = run;
    return this;
  }
}

export class Menu {
  /** The menu opened last, for tests to look at */
  static shown: Menu | null = null;
  items: MenuItem[] = [];
  addItem(build: (item: MenuItem) => unknown) {
    const item = new MenuItem();
    build(item);
    this.items.push(item);
    return this;
  }
  addSeparator() {
    return this;
  }
  showAtPosition(_position: unknown, _doc?: unknown) {
    Menu.shown = this;
    return this;
  }
}
