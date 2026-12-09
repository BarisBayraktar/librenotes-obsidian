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
  ): Promise<void> {
    const serialized = serializePageData(page);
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
      try {
        const raw = await this.fs.readText(file);
        const envelope = JSON.parse(raw) as {
          targetPath?: string;
          pageId?: string;
          payload?: string;
        };
        if (
          typeof envelope.targetPath === "string" &&
          typeof envelope.payload === "string" &&
          envelope.targetPath.startsWith(notebookDir)
        ) {
          const parsed = parsePageData(envelope.payload);
          if (parsed.checksumValid && !parsed.recovered) {
            await this.fs.writeText(envelope.targetPath, envelope.payload);
            report.recoveredPages.push({
              pageId: parsed.data.id,
              targetPath: envelope.targetPath,
              strokeCount: parsed.data.strokes.length,
            });
          } else {
            report.discardedEntries.push(file);
          }
        } else {
          report.discardedEntries.push(file);
        }
      } catch {
        report.discardedEntries.push(file);
      } finally {
        await this.fs.remove(file);
      }
    }
    return report;
  }
}
