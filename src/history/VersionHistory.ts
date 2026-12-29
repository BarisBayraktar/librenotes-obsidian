/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { PageData, PageVersionSnapshot } from "../types/notebook";
import { parsePageData, serializePageData } from "../notebook/FormatSchema";
import { generateId } from "../utils/id";
import { joinVaultPath } from "../utils/sanitize";

/**
 * Persistent page version history stored inside `<notebook>/.history/<pageId>/`.
 * Allows users to inspect prior versions of any handwritten page and roll back safely.
 */
export class VersionHistoryManager {
  constructor(
    private readonly fs: FileSystemAdapter,
    private maxSnapshotsPerPage = 25,
  ) {}

  setMaxSnapshots(max: number): void {
    this.maxSnapshotsPerPage = Math.max(1, max);
  }

  private pageHistoryDir(notebookDir: string, pageId: string): string {
    return joinVaultPath(notebookDir, ".history", pageId);
  }

  private manifestPath(notebookDir: string, pageId: string): string {
    return joinVaultPath(this.pageHistoryDir(notebookDir, pageId), "manifest.json");
  }

  /**
   * Saves an immutable snapshot of a page and prunes snapshots beyond the configured limit.
   */
  async createSnapshot(
    notebookDir: string,
    page: PageData,
    label = "Autosave snapshot",
  ): Promise<PageVersionSnapshot> {
    const dir = this.pageHistoryDir(notebookDir, page.id);
    await this.fs.mkdir(dir);

    const timestamp = Date.now();
    const id = generateId("ver");
    const filename = `${timestamp}_${id}.ink`;
    const snapshotPath = joinVaultPath(dir, filename);

    await this.fs.writeText(snapshotPath, serializePageData(page));

    const entry: PageVersionSnapshot = {
      id,
      pageId: page.id,
      timestamp,
      label,
      strokeCount: page.strokes.length,
      elementCount: page.elements.length,
      snapshotPath,
    };

    const existing = await this.listSnapshots(notebookDir, page.id);
    const updated = [entry, ...existing];

    // Prune oldest snapshots beyond retention limit
    while (updated.length > this.maxSnapshotsPerPage) {
      const removed = updated.pop();
      if (removed) {
        await this.fs.remove(removed.snapshotPath);
      }
    }

    await this.fs.writeText(
      this.manifestPath(notebookDir, page.id),
      JSON.stringify(updated, null, 2),
    );
    return entry;
  }

  async listSnapshots(notebookDir: string, pageId: string): Promise<PageVersionSnapshot[]> {
    const mPath = this.manifestPath(notebookDir, pageId);
    if (!(await this.fs.exists(mPath))) return [];
    try {
      const raw = await this.fs.readText(mPath);
      const list: unknown = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      // The notebook may have been renamed or moved since: the files are always next to this list
      const dir = this.pageHistoryDir(notebookDir, pageId);
      return (list as PageVersionSnapshot[]).flatMap((entry) => {
        const name = typeof entry?.snapshotPath === "string" ? entry.snapshotPath.split("/").pop() ?? "" : "";
        return name.endsWith(".ink") ? [{ ...entry, snapshotPath: joinVaultPath(dir, name) }] : [];
      });
    } catch {
      return [];
    }
  }

  async loadSnapshot(snapshot: PageVersionSnapshot): Promise<PageData> {
    const raw = await this.fs.readText(snapshot.snapshotPath);
    const parsed = parsePageData(raw, { id: snapshot.pageId });
    return parsed.data;
  }
}
