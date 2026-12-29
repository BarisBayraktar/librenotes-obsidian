/*
 * LibreNotes for Obsidian — Open Format Storage, Crash Recovery, Migration & Malformed File Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { parsePageData, serializePageData } from "../src/notebook/FormatSchema";
import { isLibreNotesMarkdown } from "../src/notebook/MarkdownBridge";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { DEFAULT_PEN_PRESETS } from "../src/types/settings";

function makeSampleStroke() {
  const engine = new StrokeEngine();
  engine.beginStroke(20, 30, 0.7, 5, 5, DEFAULT_PEN_PRESETS[0].style, "pen", { timestamp: 1000 });
  engine.appendPoint(80, 60, 0.8, 6, 4, { timestamp: 1020 });
  return engine.endStroke(0)!;
}

describe("NotebookStore, Open Format & Trash/History", () => {
  it("creates open directory structure, manages pages, version history, and recoverable trash", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks", 5);

    const loaded = await store.createNotebook({
      title: "Astrophysics",
      folder: "University/Physics",
      tags: ["astronomy", "relativity"],
      cover: { style: "astro-blackhole", accentColor: "#fb923c" },
    });

    expect(loaded.handle.dirPath).toBe("Notebooks/University/Physics/Astrophysics");
    expect(await fs.exists(loaded.handle.markdownPath)).toBe(true);

    // Companion .note.md carries valid LibreNotes frontmatter
    const mdRaw = await fs.readText(loaded.handle.markdownPath);
    expect(isLibreNotesMarkdown(mdRaw).isNotebook).toBe(true);
    expect(mdRaw).toContain("relativity");

    // Add stroke, create version snapshot, modify, and restore snapshot
    const p1 = loaded.pages[0];
    p1.strokes.push(makeSampleStroke());
    await store.savePage(loaded.handle, p1, loaded.pages, loaded.index, {
      createSnapshot: true,
      snapshotLabel: "After equation 1",
    });

    p1.strokes.push(makeSampleStroke());
    await store.savePage(loaded.handle, p1, loaded.pages, loaded.index);
    expect(p1.strokes).toHaveLength(2);

    const snaps = await store.versionHistory.listSnapshots(loaded.handle.dirPath, p1.id);
    expect(snaps).toHaveLength(1);
    const restored = await store.versionHistory.loadSnapshot(snaps[0]);
    expect(restored.strokes).toHaveLength(1);

    // Add, duplicate, reorder, rotate, trash & restore page
    const p2 = await store.addPage(loaded.handle, loaded.pages);
    expect(loaded.pages).toHaveLength(2);
    await store.rotatePage(loaded.handle, loaded.pages, p2.id, 90);
    expect(p2.rotation).toBe(90);

    const trashEntry = await store.trashPage(loaded.handle, loaded.pages, p2.id);
    expect(trashEntry).not.toBeNull();
    expect(loaded.pages).toHaveLength(1);

    const restoredTrash = await store.restoreFromTrash(trashEntry!.id);
    expect(restoredTrash).not.toBeNull();
    const reloaded = await store.loadNotebook(loaded.handle.dirPath);
    expect(reloaded.pages).toHaveLength(2);
  });

  it("never reports a missing page file when the page was trashed and a stale notebook.json still lists it", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({ title: "Stale", initialPageCount: 3 });
    const dir = loaded.handle.dirPath;
    // The Library cached the metadata while the notebook still had 3 pages...
    const libraryCopy = (await store.listNotebooks()).find((h) => h.dirPath === dir)!;
    expect(libraryCopy.metadata.pageOrder).toHaveLength(3);
    // ...then page 3 was trashed in the canvas (003.ink moves to .trash/)
    await store.trashPage(loaded.handle, loaded.pages, loaded.pages[2].id);
    expect(await fs.exists(`${dir}/pages/003.ink`)).toBe(false);
    // Favoriting from the Library no longer writes the stale page list back
    await store.updateMetadata(dir, (m) => (m.isFavorite = true), libraryCopy.metadata);
    expect(libraryCopy.metadata.pageOrder).toHaveLength(2);
    expect(libraryCopy.metadata.isFavorite).toBe(true);

    // Older builds already wrote the stale list: loading drops the trashed page instead of a blank one
    const stale = JSON.parse(await fs.readText(`${dir}/notebook.json`));
    const trash = await store.listTrash();
    const trashedPage = parsePageData(await fs.readText(trash[0].trashPath)).data;
    stale.pageOrder.push(trashedPage.id);
    stale.pageFiles[trashedPage.id] = "003.ink";
    await fs.writeText(`${dir}/notebook.json`, JSON.stringify(stale));

    const reopened = await store.loadNotebook(dir, { opened: true });
    expect(reopened.pages).toHaveLength(2);
    expect(reopened.warnings.some((w) => w.includes("recreated empty placeholder"))).toBe(false);
    // The repair is persisted: the next open is clean
    const again = await store.loadNotebook(dir);
    expect(again.warnings).toHaveLength(0);
    expect(again.pages).toHaveLength(2);
  });

  it("re-attaches a page whose file was renamed (sync conflict copy) instead of a blank placeholder", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({ title: "Synced", initialPageCount: 3 });
    const dir = loaded.handle.dirPath;
    const p3 = loaded.pages[2];
    p3.strokes.push(makeSampleStroke());
    await store.savePage(loaded.handle, p3, loaded.pages);
    // A sync tool renamed 003.ink
    await fs.writeText(`${dir}/pages/003 (conflict).ink`, await fs.readText(`${dir}/pages/003.ink`));
    await fs.remove(`${dir}/pages/003.ink`);

    const reopened = await store.loadNotebook(dir, { opened: true });
    expect(reopened.pages).toHaveLength(3); // not 4 (no duplicate) and not blank
    expect(reopened.pages[2].id).toBe(p3.id);
    expect(reopened.pages[2].strokes).toHaveLength(1);
    expect(reopened.warnings.some((w) => w.includes("recreated empty placeholder"))).toBe(false);
    expect((await store.loadNotebook(dir)).warnings).toHaveLength(0);
  });

  it("recovers unsaved page automatically from crash recovery journal after simulated write failure", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");
    const loaded = await store.createNotebook({ title: "CrashTest" });
    const p1 = loaded.pages[0];
    p1.strokes.push(makeSampleStroke());

    // Simulate power loss / IO failure on destination page write AFTER journal entry succeeds
    fs.failOnPath = (path, op) => op === "write" && path.endsWith("001.ink");
    await expect(store.savePage(loaded.handle, p1, loaded.pages)).rejects.toThrow(/Simulated write failure/);

    // Clear fault & reopen notebook — RecoveryJournal should automatically commit the unsaved stroke!
    fs.failOnPath = undefined;
    const reopened = await store.loadNotebook(loaded.handle.dirPath);
    expect(reopened.recoveryReport.recoveredPages).toHaveLength(1);
    expect(reopened.pages[0].strokes).toHaveLength(1);
  });

  it("migrates legacy v0 flat .ink files to v1 and salvages truncated/malformed JSON without data loss", () => {
    // 1. Legacy v0 flat stroke format
    const legacyV0 = JSON.stringify({
      id: "pg_legacy",
      pageNumber: 1,
      strokes: [
        {
          id: "old_1",
          brush: "highlighter",
          width: 14,
          color: "#fde047",
          points: [{ x: 10, y: 20, pressure: 0.5 }, { x: 90, y: 20, pressure: 0.5 }],
        },
      ],
    });
    const migrated = parsePageData(legacyV0);
    expect(migrated.migrated).toBe(true);
    expect(migrated.data.formatVersion).toBe(1);
    expect(migrated.data.strokes).toHaveLength(1);
    expect(migrated.data.strokes[0].style.brush).toBe("highlighter-chisel");
    expect(migrated.data.strokes[0].layer).toBe("under-ink");

    // 2. Truncated / corrupted JSON file salvage
    const validSerialized = serializePageData({
      ...migrated.data,
      strokes: [makeSampleStroke(), makeSampleStroke()],
    });
    const truncated = validSerialized.slice(0, Math.floor(validSerialized.length * 0.65));
    const salvaged = parsePageData(truncated);
    expect(salvaged.recovered).toBe(true);
    expect(salvaged.data.strokes.length).toBeGreaterThanOrEqual(1);
    expect(salvaged.warnings.length).toBeGreaterThan(0);
  });

  it("creates empty and nested folders, lists them, and moves notebooks cleanly between folders and root", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs, "Notebooks");

    // Create empty top-level & nested folders
    const createdRootFolder = await store.createFolder("University");
    const createdNested = await store.createFolder("University/Astrophysics");
    expect(createdRootFolder).toBe("University");
    expect(createdNested).toBe("University/Astrophysics");

    // Empty folders must appear in listFolders()
    const folders = await store.listFolders();
    expect(folders).toContain("University");
    expect(folders).toContain("University/Astrophysics");

    // Create a notebook at root and move it into the nested folder
    const nb = await store.createNotebook({ title: "Cosmology" });
    expect(nb.handle.dirPath).toBe("Notebooks/Cosmology");

    const moved = await store.moveNotebookToFolder(nb.handle, "University/Astrophysics");
    expect(moved.dirPath).toBe("Notebooks/University/Astrophysics/Cosmology");
    expect(moved.metadata.folder).toBe("University/Astrophysics");
    expect(await fs.exists("Notebooks/Cosmology")).toBe(false);
    expect(await fs.exists(moved.dirPath)).toBe(true);

    // Move back to root ("")
    const backToRoot = await store.moveNotebookToFolder(moved, "");
    expect(backToRoot.dirPath).toBe("Notebooks/Cosmology");
    expect(backToRoot.metadata.folder).toBe("");
    expect(await fs.exists("Notebooks/Cosmology")).toBe(true);

    // Internal underscore folders like _meta must be hidden from listFolders()
    await fs.mkdir("Notebooks/_meta");
    const afterInternal = await store.listFolders();
    expect(afterInternal).not.toContain("_meta");

    // Custom cover image data URL persists across reload AND includeCoverPage creates Cover Page 1
    const withCover = await store.createNotebook({
      title: "Astro Notes",
      cover: {
        style: "custom",
        accentColor: "#9f1239",
        customImageDataUrl: "data:image/jpeg;base64,AAAA",
      },
      includeCoverPage: true,
    });
    expect(withCover.pages).toHaveLength(2);
    expect(withCover.pages[0].template.kind).toBe("cover");
    expect(withCover.pages[1].template.kind).not.toBe("cover");
    const reloadedCover = await store.loadNotebook(withCover.handle.dirPath);
    expect(reloadedCover.handle.metadata.cover.customImageDataUrl).toBe("data:image/jpeg;base64,AAAA");

    // Rename notebook updates directory, metadata title, and companion .note.md
    const renamedNb = await store.renameNotebook(reloadedCover.handle, "Relativity Notes");
    expect(renamedNb.dirPath).toBe("Notebooks/Relativity Notes");
    expect(renamedNb.metadata.title).toBe("Relativity Notes");
    expect(await fs.exists("Notebooks/Relativity Notes/Relativity Notes.note.md")).toBe(true);
    expect(await fs.exists("Notebooks/Astro Notes")).toBe(false);

    // Move into folder, then rename folder and verify notebook metadata.folder updates
    const inFolder = await store.moveNotebookToFolder(renamedNb, "University/Astrophysics");
    const renamedFolder = await store.renameFolder("University/Astrophysics", "Cosmology");
    expect(renamedFolder).toBe("University/Cosmology");
    expect(await fs.exists("Notebooks/University/Cosmology/Relativity Notes")).toBe(true);
    const reloadedInRenamedFolder = await store.loadNotebook("Notebooks/University/Cosmology/Relativity Notes");
    expect(reloadedInRenamedFolder.handle.metadata.folder).toBe("University/Cosmology");
    expect(inFolder.metadata.title).toBe("Relativity Notes");
  });
});
