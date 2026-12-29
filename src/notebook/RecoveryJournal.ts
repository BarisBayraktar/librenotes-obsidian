/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { FileSystemAdapter } from "./FileSystemAdapter";
import type { PageData } from "../types/notebook";
import { parsePageData, serializePageData } from "./FormatSchema";
import { joinVaultPath } from "../utils/sanitize";

export interface JournalRecoveryReport {
  recoveredPages: { pageId: string; targetPath: string; strokeCount: number }[];
  discardedEntries: string[];
}

/**
 * Crash-safe Write-Ahead Recovery Journal.
 *
 * Before overwriting a page file (`pages/001.ink`), LibreNotes writes the serialized payload
 * to `.recovery/<pageId>.ink.tmp`. Only after the destination write completes is the journal
 * entry removed. If Obsidian or a mobile device crashes mid-write, `recoverPendingWrites`
 * restores any valid uncommitted journal entries on the next notebook load.
 */
export class RecoveryJournal {
  constructor(private readonly fs: FileSystemAdapter) {}

  private journalDir(notebookDir: string): string {
    return joinVaultPath(notebookDir, ".recovery");
  }

  private journalPath(notebookDir: string, pageId: string): string {
    return joinVaultPath(this.journalDir(notebookDir), `${pageId}.journal.json`);
  }

  /**
   * Performs an atomic-style journaled save of a PageData file.
   */
  async safeWritePage(
    notebookDir: string,
    targetPath: string,
    page: PageData,
    /** The page's text, when the caller already took it */
    serialized = serializePageData(page),
  ): Promise<void> {
    const jPath = this.journalPath(notebookDir, page.id);

    // Step 1: Persist recovery entry first
    const envelope = JSON.stringify({
      targetPath,
      pageId: page.id,
      timestamp: Date.now(),
      payload: serialized,
    });
    await this.fs.writeText(jPath, envelope);

    // Step 2: Commit to actual page destination
    await this.fs.writeText(targetPath, serialized);

    // Step 3: Clear journal entry upon successful commit
    await this.fs.remove(jPath);
  }

  /**
   * Checks `.recovery/` on notebook open and commits any valid uncommitted journal entries
   * left behind by an abrupt crash or power loss.
   */
  async recoverPendingWrites(notebookDir: string): Promise<JournalRecoveryReport> {
    const dir = this.journalDir(notebookDir);
    const report: JournalRecoveryReport = {
      recoveredPages: [],
      discardedEntries: [],
    };
    if (!(await this.fs.exists(dir))) {
      return report;
    }

    const listed = await this.fs.list(dir);
    for (const file of listed.files) {
      if (!file.endsWith(".journal.json")) continue;
      let raw: string;
      try {
        raw = await this.fs.readText(file);
      } catch {
        continue; // Unreadable right now: keep it for the next time
      }
      let envelope: { targetPath?: unknown; payload?: unknown } = {};
      try {
        envelope = (JSON.parse(raw) ?? {}) as typeof envelope;
      } catch {
        // The crash hit the journal itself, so the page file was never touched
      }
      const name = typeof envelope.targetPath === "string" ? envelope.targetPath.split("/").pop() ?? "" : "";
      const payload = typeof envelope.payload === "string" ? envelope.payload : "";
      const parsed = name.endsWith(".ink") && payload ? parsePageData(payload) : null;
      if (!parsed || !parsed.checksumValid || parsed.recovered) {
        report.discardedEntries.push(file);
        await this.fs.remove(file);
        continue;
      }
      // Always inside this notebook, also when it was renamed or moved after the crash
      const targetPath = joinVaultPath(notebookDir, "pages", name);
      if (await this.fs.exists(targetPath)) {
        const current = parsePageData(await this.fs.readText(targetPath));
        if (!current.recovered && current.checksumValid && current.data.updatedAt >= parsed.data.updatedAt) {
          report.discardedEntries.push(file); // Saved again since (here or on another device)
          await this.fs.remove(file);
          continue;
        }
      }
      try {
        await this.fs.writeText(targetPath, payload);
      } catch {
        continue; // Keep the entry: it may be the only good copy
      }
      report.recoveredPages.push({
        pageId: parsed.data.id,
        targetPath,
        strokeCount: parsed.data.strokes.length,
      });
      await this.fs.remove(file);
    }
    return report;
  }
}
