/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PageElement } from "../types/elements";
import type { Stroke } from "../types/ink";
import type { PageData } from "../types/notebook";
import { computeChecksum } from "../utils/checksum";

/** What a page looked like when it was last read from or written to disk. */
export interface PageBaseline {
  /** Stroke/element id → fingerprint */
  items: Map<string, string>;
  /** Fingerprint of everything on the page that is not ink or an element */
  meta: string;
  /** Items deleted here since the page was opened, so an older copy of the file cannot bring them back */
  gone?: Set<string>;
}

export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value) ?? "";
  return `${text.length}:${computeChecksum(text)}`;
}

/** Page fields other than ink and elements. Page number and save time are bookkeeping, not content. */
export function pageMeta(page: PageData): Partial<PageData> {
  const { strokes: _s, elements: _e, checksum: _c, updatedAt: _u, pageNumber: _n, formatVersion: _f, ...meta } = page;
  return meta;
}

export function takeBaseline(page: PageData): PageBaseline {
  const items = new Map<string, string>();
  for (const s of page.strokes) items.set(s.id, fingerprint(s));
  for (const e of page.elements) items.set(e.id, fingerprint(e));
  return { items, meta: fingerprint(pageMeta(page)) };
}

export function differsFromBaseline(page: PageData, base: PageBaseline): boolean {
  if (page.strokes.length + page.elements.length !== base.items.size) return true;
  for (const s of page.strokes) if (base.items.get(s.id) !== fingerprint(s)) return true;
  for (const e of page.elements) if (base.items.get(e.id) !== fingerprint(e)) return true;
  return base.meta !== fingerprint(pageMeta(page));
}

/**
 * Brings what another device wrote to the same page file into `mine`. Nothing of `mine` is ever
 * removed: an item missing from the other file may simply not have reached that device yet.
 * Items this device deleted (in the baseline, no longer in `mine`) stay deleted.
 */
export function mergePageInto(mine: PageData, theirs: PageData, base: PageBaseline | null): boolean {
  let changed = false;
  const strokeIds = new Set(mine.strokes.map((s) => s.id));
  const newStrokes = theirs.strokes.filter((s) => !strokeIds.has(s.id) && !base?.items.has(s.id) && !base?.gone?.has(s.id));
  if (newStrokes.length > 0) {
    mine.strokes = [...mine.strokes, ...newStrokes];
    // Known from here on: not an edit made on this device
    for (const s of newStrokes) base?.items.set(s.id, fingerprint(s));
    changed = true;
  }

  const mineById = new Map(mine.elements.map((e) => [e.id, e]));
  const added: PageElement[] = [];
  const replaced = new Map<string, PageElement>();
  for (const el of theirs.elements) {
    const own = mineById.get(el.id);
    if (!own) {
      if (!base?.items.has(el.id) && !base?.gone?.has(el.id)) added.push(el);
    } else if (el.updatedAt > own.updatedAt && base?.items.get(el.id) === fingerprint(own)) {
      replaced.set(el.id, el);
    }
  }
  if (added.length > 0 || replaced.size > 0) {
    mine.elements = [...mine.elements.map((e) => replaced.get(e.id) ?? e), ...added];
    for (const e of [...added, ...replaced.values()]) base?.items.set(e.id, fingerprint(e));
    changed = true;
  }

  if (base && theirs.updatedAt > mine.updatedAt && base.meta === fingerprint(pageMeta(mine))) {
    if (fingerprint(pageMeta(theirs)) !== base.meta) {
      Object.assign(mine, pageMeta(theirs), { id: mine.id });
      base.meta = fingerprint(pageMeta(mine));
      changed = true;
    }
  }
  return changed;
}

// ─── Collaboration through a synced vault ────────────────────────────────────

/** Key of the page settings (paper, bookmark, title…) in a change log */
export const META_KEY = "@meta";

/** The newest thing one device did to one stroke or element. */
export interface ItemChange {
  /** Time of the change; the newest change to an item wins on every device */
  t: number;
  kind: "stroke" | "element" | "meta";
  /** The item, or null when it was deleted */
  v: Stroke | PageElement | Partial<PageData> | null;
}

/** One device's changes to one page. Only that device writes the file, so syncing cannot conflict. */
export interface DeviceChanges {
  device: string;
  items: Record<string, ItemChange>;
}

/** The winning change per item: newest time, then highest device id, so all devices agree. */
export type WinningChange = ItemChange & { device: string };

/** Time of an entry for ink that was on the page before anybody recorded changes: everything else beats it. */
const SEED_TIME = 0;

function savedAt(v: ItemChange["v"]): number {
  return v && "updatedAt" in v && typeof v.updatedAt === "number" ? v.updatedAt : 0;
}

/**
 * Puts what is on the page but in no device's log into this device's log. Without it, ink from before
 * collaboration was switched on is only in the page file, which an older copy from a device that had
 * not synced yet can replace.
 */
export function seedChanges(page: PageData, base: PageBaseline, winners: Map<string, WinningChange>, log: DeviceChanges): boolean {
  let changed = false;
  const visit = (item: Stroke | PageElement, kind: ItemChange["kind"]): void => {
    if (log.items[item.id] || base.items.get(item.id) !== fingerprint(item)) return; // Unsaved edits are recorded on saving
    const win = winners.get(item.id);
    if (win && (win.t !== SEED_TIME || savedAt(win.v) >= savedAt(item as PageElement))) return;
    log.items[item.id] = { t: SEED_TIME, kind, v: JSON.parse(JSON.stringify(item)) as Stroke | PageElement };
    changed = true;
  };
  for (const s of page.strokes) visit(s, "stroke");
  for (const e of page.elements) visit(e, "element");
  return changed;
}

export function winningChanges(all: readonly DeviceChanges[]): Map<string, WinningChange> {
  const best = new Map<string, WinningChange>();
  for (const log of all) {
    for (const [id, change] of Object.entries(log.items)) {
      const cur = best.get(id);
      const later = cur && (change.t - cur.t || (change.t === SEED_TIME ? savedAt(change.v) - savedAt(cur.v) : 0));
      if (!cur || later! > 0 || (later === 0 && log.device > cur.device)) {
        best.set(id, { ...change, device: log.device });
      }
    }
  }
  return best;
}

/**
 * Applies the winning changes to `page`, leaving items with unsaved local edits alone (they are
 * recorded, with a newer time, when the page is saved). Updates the baseline for applied items so
 * they are not mistaken for local edits.
 */
export function applyChanges(
  page: PageData,
  changes: Map<string, WinningChange>,
  base: PageBaseline,
  /** Skip what this device added or edited itself (it is already on the page), but not what it deleted */
  skipDevice?: string,
): boolean {
  let changed = false;
  const run = <T extends { id: string }>(list: T[], kind: ItemChange["kind"]): T[] => {
    const have = new Set<string>();
    const out: T[] = [];
    for (const item of list) {
      have.add(item.id);
      const win = changes.get(item.id);
      // An old copy of the page file may have brought back what was deleted here
      const applies = win && (win.v === null || (win.device !== skipDevice && win.kind === kind));
      const now = applies ? fingerprint(item) : "";
      // From before changes were recorded: this page may have a newer version
      const older = win?.t === SEED_TIME && savedAt(win.v) <= savedAt(item as unknown as PageElement);
      if (!win || !applies || older || base.items.get(item.id) !== now) {
        out.push(item);
      } else if (win.v === null) {
        base.items.delete(item.id);
        changed = true;
      } else {
        const next = fingerprint(win.v);
        if (next === now) out.push(item);
        else {
          out.push(JSON.parse(JSON.stringify(win.v)) as T);
          base.items.set(item.id, next);
          changed = true;
        }
      }
    }
    for (const [id, win] of changes) {
      // In the baseline but not on the page: deleted here and not saved yet
      if (win.kind !== kind || win.device === skipDevice || win.v === null || have.has(id) || base.items.has(id)) continue;
      out.push(JSON.parse(JSON.stringify(win.v)) as T);
      base.items.set(id, fingerprint(win.v));
      changed = true;
    }
    return out;
  };
  const strokes = run(page.strokes, "stroke");
  const elements = run(page.elements, "element");
  if (changed) {
    page.strokes = strokes;
    page.elements = elements;
  }
  const meta = changes.get(META_KEY);
  if (meta?.kind === "meta" && meta.v && meta.device !== skipDevice) {
    const now = fingerprint(pageMeta(page));
    const next = fingerprint(meta.v);
    if (now === base.meta && next !== now) {
      for (const key of Object.keys(pageMeta(page))) if (!(key in meta.v)) Reflect.deleteProperty(page, key);
      Object.assign(page, JSON.parse(JSON.stringify(meta.v)), { id: page.id });
      base.meta = fingerprint(pageMeta(page));
      changed = true;
    }
  }
  return changed;
}

/** Records what changed on `page` since the baseline into this device's own change log, as done at `t`. */
export function recordChanges(page: PageData, base: PageBaseline, log: DeviceChanges, t: number): boolean {
  let changed = false;
  const seen = new Set<string>();
  const visit = (item: Stroke | PageElement, kind: ItemChange["kind"]): void => {
    seen.add(item.id);
    if (base.items.get(item.id) === fingerprint(item)) return;
    if (!base.items.has(item.id) && !item.by) item.by = log.device;
    log.items[item.id] = { t, kind, v: JSON.parse(JSON.stringify(item)) as Stroke | PageElement };
    changed = true;
  };
  for (const s of page.strokes) visit(s, "stroke");
  for (const e of page.elements) visit(e, "element");
  for (const id of base.items.keys()) {
    if (seen.has(id)) continue;
    log.items[id] = { t, kind: "stroke", v: null };
    changed = true;
  }
  const meta = pageMeta(page);
  if (fingerprint(meta) !== base.meta) {
    log.items[META_KEY] = { t, kind: "meta", v: JSON.parse(JSON.stringify(meta)) as Partial<PageData> };
    changed = true;
  }
  return changed;
}
