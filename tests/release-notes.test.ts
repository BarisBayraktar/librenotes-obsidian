/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { compareVersions, RELEASE_NOTES, releaseNotesSince } from "../src/tips/ReleaseNotes";
import LibreNotesPlugin from "../src/main";

const { version } = JSON.parse(readFileSync("manifest.json", "utf8")) as { version: string };

describe("release notes", () => {
  it("has notes for the version being shipped, newest first", () => {
    expect(RELEASE_NOTES[0].version).toBe(version);
    for (let i = 1; i < RELEASE_NOTES.length; i++) {
      expect(compareVersions(RELEASE_NOTES[i - 1].version, RELEASE_NOTES[i].version)).toBeGreaterThan(0);
    }
  });

  it("compares versions by number", () => {
    expect(compareVersions("0.2.10", "0.2.9")).toBeGreaterThan(0);
    expect(compareVersions("0.2.5", "0.2.5")).toBe(0);
    expect(compareVersions("0.3", "0.2.9")).toBeGreaterThan(0);
  });

  it("collects every version since the last one, and nothing newer than the current one", () => {
    const list = (last: string | null, now: string) => releaseNotesSince(last, now).map((r) => r.version);
    expect(list("0.2.2", "0.2.4")).toEqual(["0.2.4", "0.2.3"]);
    expect(list(null, "0.2.4")).toEqual(["0.2.4"]);
    expect(list("0.2.5", "0.2.4")).toEqual([]);
  });
});

/** Starts the plugin's update check on a device with this local storage. */
async function start(local: Map<string, unknown>, opts: { root?: boolean; usedBefore?: boolean; enabled?: boolean } = {}) {
  const plugin = Object.create(LibreNotesPlugin.prototype) as LibreNotesPlugin;
  const show = vi.fn();
  Object.assign(plugin, {
    app: {
      loadLocalStorage: (k: string) => local.get(k) ?? null,
      saveLocalStorage: (k: string, v: unknown) => void local.set(k, v),
    },
    manifest: { version },
    settings: { notebooksRoot: "Notebooks", showReleaseNotes: opts.enabled ?? true },
    fsAdapter: { exists: async () => opts.root ?? false },
    usedBefore: opts.usedBefore ?? false,
    showReleaseNotes: show,
  });
  await plugin.announceUpdate();
  return show.mock.calls.map(([releases]) => (releases as { version: string }[]).map((r) => r.version));
}

describe("dialog after an update", () => {
  it("opens once after an update", async () => {
    const local = new Map<string, unknown>([["librenotes-last-version", "0.2.3"]]);
    const [first] = await start(local);
    expect(first).toContain(version);
    expect(first).not.toContain("0.2.3");
    expect(await start(local)).toEqual([]);
  });

  it("opens for people who used a version without this dialog, not on a new installation", async () => {
    expect(await start(new Map(), { usedBefore: true })).toEqual([[version]]);
    expect(await start(new Map(), { root: true })).toEqual([[version]]);
    const fresh = new Map<string, unknown>();
    expect(await start(fresh)).toEqual([]);
    // Notebooks made since then do not turn the next start into an update
    expect(await start(fresh, { root: true, usedBefore: true })).toEqual([]);
  });

  it("stays closed when switched off, also later", async () => {
    const local = new Map<string, unknown>([["librenotes-last-version", "0.2.3"]]);
    expect(await start(local, { enabled: false })).toEqual([]);
    expect(await start(local)).toEqual([]);
  });
});
