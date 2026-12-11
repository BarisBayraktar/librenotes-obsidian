/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Tips & shortcuts page: every feature grouped by topic, with search, a level filter
 * (essentials / everyday / everything) and keyboard chips. Uses Obsidian theme variables.
 */

import { ItemView, type WorkspaceLeaf } from "obsidian";
import { searchTips, TIP_SECTIONS, type Tip, type TipLevel, type TipSection } from "../tips/TipsContent";
import { appendIcon, type IconName } from "./Icons";

export const VIEW_TYPE_LIBRENOTES_TIPS = "librenotes-tips";

type LevelFilter = "start" | "everyday" | "all";

const LEVEL_LABEL: Record<TipLevel, string> = { start: "Essential", everyday: "Everyday", pro: "Power user" };

export class TipsView extends ItemView {
  private query = "";
  private level: LevelFilter = "all";
  private listEl: HTMLElement | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRENOTES_TIPS;
  }

  getDisplayText(): string {
    return "LibreNotes tips";
  }

  getIcon(): string {
    return "lightbulb";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  private render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("ln-tips-root");
    const page = root.createDiv({ cls: "ln-tips" });

    const hero = page.createDiv({ cls: "ln-tips-hero" });
    const heroIcon = hero.createDiv({ cls: "ln-tips-hero-icon" });
    appendIcon(heroIcon, "lightbulb", 26);
    const heroText = hero.createDiv();
    heroText.createEl("h1", { text: "Tips & shortcuts" });
    const total = TIP_SECTIONS.reduce((n, s) => n + s.tips.length, 0);
    heroText.createEl("p", {
      text: `${total} tips across ${TIP_SECTIONS.length} topics: gestures, keyboard shortcuts, stylus tricks, lectures, recording, Markdown and more.`,
    });

    // Search + level filter
    const controls = page.createDiv({ cls: "ln-tips-controls" });
    const searchWrap = controls.createDiv({ cls: "ln-tips-search" });
    appendIcon(searchWrap, "search", 16);
    const search = searchWrap.createEl("input", {
      attr: { type: "search", placeholder: "Search tips (e.g. erase, exam, lossless, Ctrl)", "aria-label": "Search tips" },
    });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderList();
    });

    const levels = controls.createDiv({ cls: "ln-tips-levels", attr: { role: "radiogroup", "aria-label": "Show" } });
    for (const [id, label] of [
      ["start", "Essentials"],
      ["everyday", "Everyday"],
      ["all", "Everything"],
    ] as [LevelFilter, string][]) {
      const b = levels.createEl("button", {
        cls: `ln-tips-level ${this.level === id ? "is-active" : ""}`,
        text: label,
        attr: { type: "button", role: "radio", "aria-checked": String(this.level === id) },
      });
      b.addEventListener("click", () => {
        this.level = id;
        for (const el of Array.from(levels.children)) {
          el.toggleClass("is-active", el === b);
          el.setAttr("aria-checked", String(el === b));
        }
        this.renderList();
      });
    }

    // Topic chips (jump to a section)
    const nav = page.createDiv({ cls: "ln-tips-nav" });
    for (const s of TIP_SECTIONS) {
      const chip = nav.createEl("button", { cls: "ln-tips-chip", attr: { type: "button" } });
      appendIcon(chip, s.icon as IconName, 14);
      chip.createSpan({ text: s.title });
      chip.addEventListener("click", () => {
        if (this.query) {
          this.query = "";
          search.value = "";
          this.renderList();
        }
        this.listEl?.querySelector(`[data-section="${s.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    this.listEl = page.createDiv({ cls: "ln-tips-list" });
    this.renderList();
  }

  private visible(tip: Tip): boolean {
    const lvl = tip.level ?? "everyday";
    if (this.level === "start") return lvl === "start";
    if (this.level === "everyday") return lvl !== "pro";
    return true;
  }

  private renderList(): void {
    const list = this.listEl;
    if (!list) return;
    list.empty();
    const hits = searchTips(this.query).filter(({ tip }) => this.visible(tip));
    if (hits.length === 0) {
      const empty = list.createDiv({ cls: "ln-tips-empty" });
      empty.createDiv({ text: `No tips match “${this.query.trim()}”.` });
      empty.createDiv({ cls: "ln-tips-muted", text: "Try a shorter word, or switch the filter to Everything." });
      return;
    }
    const bySection = new Map<TipSection, Tip[]>();
    for (const { section, tip } of hits) {
      const arr = bySection.get(section) ?? [];
      arr.push(tip);
      bySection.set(section, arr);
    }
    for (const [section, tips] of bySection) {
      const sec = list.createEl("section", { cls: "ln-tips-section", attr: { "data-section": section.id } });
      const head = sec.createDiv({ cls: "ln-tips-section-head" });
      const icon = head.createDiv({ cls: "ln-tips-section-icon" });
      appendIcon(icon, section.icon as IconName, 18);
      const ht = head.createDiv();
      ht.createEl("h2", { text: section.title });
      ht.createEl("p", { cls: "ln-tips-muted", text: section.intro });
      const grid = sec.createDiv({ cls: "ln-tips-grid" });
      for (const tip of tips) this.renderTip(grid, tip);
    }
  }

  private renderTip(parent: HTMLElement, tip: Tip): void {
    const card = parent.createDiv({ cls: `ln-tip ln-tip-${tip.level ?? "everyday"}` });
    const top = card.createDiv({ cls: "ln-tip-top" });
    top.createEl("h3", { text: tip.title });
    top.createSpan({ cls: "ln-tip-badge", text: LEVEL_LABEL[tip.level ?? "everyday"] });
    card.createEl("p", { text: tip.body });
    if (tip.keys && tip.keys.length > 0) {
      const keys = card.createDiv({ cls: "ln-tip-keys" });
      for (const k of tip.keys) {
        const combo = keys.createSpan({ cls: "ln-tip-combo" });
        k.split("+").forEach((part, i) => {
          if (i > 0) combo.createSpan({ cls: "ln-tip-plus", text: "+" });
          combo.createEl("kbd", { text: part });
        });
      }
    }
  }
}
