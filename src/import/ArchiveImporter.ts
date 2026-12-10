/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import type { LoadedNotebook, NotebookStore } from "../notebook/NotebookStore";
import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import { parseNotebookMetadata, parsePageData, serializePageData } from "../notebook/FormatSchema";
import { PdfImporter } from "../pdf/PdfImporter";
import { generateId } from "../utils/id";
import { computeBBox } from "../utils/math";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";
import type { Stroke, StrokePoint } from "../types/ink";

/** Upper bounds on uncompressed archive contents (guards against zip bombs exhausting memory). */
export const MAX_ARCHIVE_ENTRY_BYTES = 512 * 1024 * 1024;
export const MAX_ARCHIVE_TOTAL_BYTES = 1024 * 1024 * 1024;

export interface ImportReport {
  notebook: LoadedNotebook;
  detectedFormat:
    | "librenote-archive"
    | "pdf"
    | "finenotes-json"
    | "noteshelf-archive"
    | "goodnotes-archive"
    | "notability-archive"
    | "image"
    | "markdown";
  importedPages: number;
  importedAudioCount: number;
  notes: string[];
}

/**
 * Portable Archive Exporter & Multi-Format Importer.
 *
 * Supports:
 * - `.librenote` (lossless open ZIP bundle containing `notebook.json`, `pages/*.ink`, `attachments/`, `audio/`, `index/`)
 * - `.pdf` (via `PdfImporter`)
 * - FineNotes-style JSON / `.finenote` vector ink files
 * - `.noteshelf` / `.goodnotes` / `.note` (Notability) ZIP-based archives — extracts embedded PDFs,
 *   page images, and audio recordings cleanly where their formats permit it, without proprietary cloud APIs.
 * - Images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`) & Markdown (`.md`)
 */
export class ArchiveImporter {
  private readonly pdfImporter = new PdfImporter();

  /**
   * Exports an entire LibreNotes notebook into a portable `.librenote` open ZIP archive.
   */
  async exportLibreNoteArchive(
    fs: FileSystemAdapter,
    notebookDir: string,
  ): Promise<Uint8Array> {
    const entries: Record<string, Uint8Array> = {};

    const collect = async (dir: string, relPrefix: string): Promise<void> => {
      const listed = await fs.list(dir);
      for (const file of listed.files) {
        const name = file.split("/").pop() ?? "";
        if (name.startsWith(".")) continue;
        const key = relPrefix ? `${relPrefix}/${name}` : name;
        entries[key] = await fs.readBinary(file);
      }
      for (const sub of listed.folders) {
        const name = sub.split("/").pop() ?? "";
        if (name.startsWith(".")) continue; // Exclude .recovery / .history / .trash
        await collect(sub, relPrefix ? `${relPrefix}/${name}` : name);
      }
    };

    await collect(notebookDir, "");
    return zipSync(entries, { level: 6 });
  }

  /**
   * Auto-detects format by filename & content signature and imports into the user's vault.
   */
  async importFile(
    store: NotebookStore,
    fs: FileSystemAdapter,
    filename: string,
    bytes: Uint8Array,
    folder = "",
  ): Promise<ImportReport> {
    const lower = filename.toLowerCase();
    const baseName = sanitizeFilename(filename.replace(/\.[^.]+$/, ""), "Imported Notebook");

    // 1. PDF
    if (lower.endsWith(".pdf") || this.hasPdfHeader(bytes)) {
      const notebook = await this.pdfImporter.importPdfAsNewNotebook(store, bytes, filename, folder);
      return {
        notebook,
        detectedFormat: "pdf",
        importedPages: notebook.pages.length,
        importedAudioCount: 0,
        notes: [`Imported ${notebook.pages.length} PDF page(s) losslessly.`],
      };
    }

    // 2. ZIP-based archives (.librenote, .noteshelf, .goodnotes, .note, .zip)
    if (this.hasZipHeader(bytes)) {
      return this.importZipArchive(store, fs, filename, baseName, bytes, folder);
    }

    // 3. Images
    if (/\.(png|jpe?g|webp|svg)$/i.test(lower)) {
      const loaded = await store.createNotebook({
        title: baseName,
        folder,
        template: { kind: "blank", paperTint: "white" },
        initialPageCount: 1,
      });
      const rel = await store.saveAttachment(loaded.handle.dirPath, filename, bytes);
      const p1 = loaded.pages[0];
      p1.elements.push({
        id: generateId("img"),
        type: "image",
        src: rel,
        alt: filename,
        x: 36,
        y: 36,
        width: p1.width - 72,
        height: p1.height - 72,
        rotation: 0,
        zIndex: 0,
        opacity: 1,
        aspectLocked: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await store.savePage(loaded.handle, p1, loaded.pages, loaded.index);
      return {
        notebook: loaded,
        detectedFormat: "image",
        importedPages: 1,
        importedAudioCount: 0,
        notes: [`Imported image "${filename}" as Page 1.`],
      };
    }

    // 4. JSON (FineNotes / raw LibreNotes .ink)
    const text = strFromU8(bytes);
    if (lower.endsWith(".json") || lower.endsWith(".ink") || lower.endsWith(".finenote") || text.trimStart().startsWith("{")) {
      return this.importJsonNotebook(store, baseName, text, folder);
    }

    // 5. Markdown fallback
    const loaded = await store.createNotebook({
      title: baseName,
      folder,
      initialPageCount: 1,
    });
    const p1 = loaded.pages[0];
    p1.elements.push({
      id: generateId("txt"),
      type: "text",
      content: text.slice(0, 12000),
      fontFamily: "sans-serif",
      fontSize: 12,
      color: "#1e293b",
      backgroundColor: "transparent",
      align: "left",
      isMarkdown: true,
      x: 44,
      y: 48,
      width: p1.width - 88,
      height: p1.height - 96,
      rotation: 0,
      zIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await store.savePage(loaded.handle, p1, loaded.pages, loaded.index);
    return {
      notebook: loaded,
      detectedFormat: "markdown",
      importedPages: 1,
      importedAudioCount: 0,
      notes: [`Imported Markdown text from "${filename}".`],
    };
  }

  private async importZipArchive(
    store: NotebookStore,
    fs: FileSystemAdapter,
    filename: string,
    baseName: string,
    bytes: Uint8Array,
    folder: string,
  ): Promise<ImportReport> {
    let files: Record<string, Uint8Array>;
    let declaredTotal = 0;
    let oversized: string | null = null;
    try {
      files = unzipSync(bytes, {
        // Reject zip bombs before inflating: fflate reports each entry's declared size up front.
        filter: (entry) => {
          declaredTotal += entry.originalSize;
          if (entry.originalSize > MAX_ARCHIVE_ENTRY_BYTES || declaredTotal > MAX_ARCHIVE_TOTAL_BYTES) {
            oversized ??= entry.name;
          }
          return oversized === null;
        },
      });
    } catch (err) {
      throw new Error(
        `Invalid or corrupted ZIP archive "${filename}": ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
    if (oversized !== null) {
      throw new Error(
        `Archive "${filename}" is too large to import safely (entry "${String(oversized)}"; limit ${Math.round(
          MAX_ARCHIVE_TOTAL_BYTES / (1024 * 1024),
        )} MB uncompressed).`,
      );
    }

    const keys = Object.keys(files).filter((k) => !k.endsWith("/") && !k.includes(".."));

    // Case A: Native .librenote open archive
    if (keys.includes("notebook.json")) {
      const metaRaw = strFromU8(files["notebook.json"]);
      const meta = parseNotebookMetadata(metaRaw, baseName).data;
      const loaded = await store.createNotebook({
        title: meta.title || baseName,
        folder: folder || meta.folder,
        cover: meta.cover,
        pageMode: meta.pageMode,
        pageSize: meta.defaultPageSize,
        orientation: meta.defaultOrientation,
        template: meta.defaultTemplate,
        tags: meta.tags,
        initialPageCount: 1,
      });

      // Restore attachments, audio, templates
      for (const k of keys) {
        if (k.startsWith("attachments/") || k.startsWith("audio/") || k.startsWith("templates/")) {
          const target = joinVaultPath(loaded.handle.dirPath, k);
          await fs.writeBinary(target, files[k]);
        }
      }

      // Restore .ink pages
      const inkKeys = keys.filter((k) => k.startsWith("pages/") && k.endsWith(".ink")).sort();
      if (inkKeys.length > 0) {
        loaded.pages = [];
        loaded.handle.metadata.pageOrder = [];
        loaded.handle.metadata.pageFiles = {};
        let pageNum = 1;
        const usedNames = new Set<string>();
        for (const ik of inkKeys) {
          const parsed = parsePageData(strFromU8(files[ik]), { pageNumber: pageNum });
          parsed.data.pageNumber = pageNum;
          // Pages are stored flat; nested entries sharing a basename (pages/a/x.ink, pages/b/x.ink)
          // must not overwrite each other, so de-duplicate the sanitized filename.
          const stem = sanitizeFilename((ik.split("/").pop() ?? "").replace(/\.ink$/i, ""), `page-${pageNum}`);
          let fname = `${stem}.ink`;
          for (let n = 2; usedNames.has(fname.toLowerCase()); n++) fname = `${stem}-${n}.ink`;
          usedNames.add(fname.toLowerCase());
          loaded.pages.push(parsed.data);
          loaded.handle.metadata.pageOrder.push(parsed.data.id);
          loaded.handle.metadata.pageFiles[parsed.data.id] = fname;
          await fs.writeText(joinVaultPath(loaded.handle.dirPath, "pages", fname), serializePageData(parsed.data));
          pageNum++;
        }
      }

      loaded.handle.metadata.audioRecordings = meta.audioRecordings ?? [];
      await store.saveMetadata(loaded.handle.dirPath, loaded.handle.metadata);
      await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);

      return {
        notebook: loaded,
        detectedFormat: "librenote-archive",
        importedPages: loaded.pages.length,
        importedAudioCount: loaded.handle.metadata.audioRecordings.length,
        notes: [`Restored native LibreNotes archive with ${loaded.pages.length} page(s).`],
      };
    }

    // Case B: Noteshelf (.noteshelf), Goodnotes (.goodnotes), or Notability (.note) ZIP archive
    const lower = filename.toLowerCase();
    const detectedFormat: ImportReport["detectedFormat"] = lower.endsWith(".noteshelf")
      ? "noteshelf-archive"
      : lower.endsWith(".goodnotes")
        ? "goodnotes-archive"
        : "notability-archive";

    const notes: string[] = [];
    const pdfKeys = keys.filter((k) => k.toLowerCase().endsWith(".pdf")).sort();
    const imgKeys = keys.filter((k) => /\.(png|jpe?g|webp)$/i.test(k) && !k.toLowerCase().includes("thumb")).sort();
    const audioKeys = keys.filter((k) => /\.(m4a|mp3|wav|ogg|webm|opus)$/i.test(k)).sort();

    let loaded: LoadedNotebook;

    if (pdfKeys.length > 0) {
      loaded = await this.pdfImporter.importPdfAsNewNotebook(
        store,
        files[pdfKeys[0]],
        `${baseName}.pdf`,
        folder,
      );
      notes.push(`Extracted primary PDF (${pdfKeys[0]}) from ${detectedFormat}.`);
      for (let i = 1; i < pdfKeys.length; i++) {
        await this.pdfImporter.appendPdfToNotebook(
          store,
          loaded.handle,
          loaded.pages,
          files[pdfKeys[i]],
          pdfKeys[i].split("/").pop() || `doc-${i}.pdf`,
        );
      }
    } else {
      loaded = await store.createNotebook({
        title: baseName,
        folder,
        tags: [detectedFormat.replace("-archive", "")],
        initialPageCount: 1,
      });
    }

    // Attach any extracted page images (if no PDF pages were present, place them on dedicated pages)
    if (imgKeys.length > 0 && pdfKeys.length === 0) {
      for (let i = 0; i < imgKeys.length; i++) {
        const k = imgKeys[i];
        const page = i === 0 ? loaded.pages[0] : await store.addPage(loaded.handle, loaded.pages);
        const rel = await store.saveAttachment(
          loaded.handle.dirPath,
          k.split("/").pop() || `page-${i + 1}.png`,
          files[k],
        );
        page.elements.push({
          id: generateId("img"),
          type: "image",
          src: rel,
          alt: k,
          x: 24,
          y: 24,
          width: page.width - 48,
          height: page.height - 48,
          rotation: 0,
          zIndex: 0,
          opacity: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
      }
      notes.push(`Extracted ${imgKeys.length} embedded image(s).`);
    }

    // Extract any embedded audio recordings (e.g. Notability lecture recordings!)
    let audioCount = 0;
    for (const ak of audioKeys) {
      const ext = ak.split(".").pop()?.toLowerCase() || "m4a";
      await store.saveAudioRecording(
        loaded.handle,
        {
          id: generateId("aud"),
          title: ak.split("/").pop()?.replace(/\.[^.]+$/, "") || `Audio ${audioCount + 1}`,
          mimeType: ext === "m4a" ? "audio/mp4" : `audio/${ext}`,
          createdAt: Date.now(),
          durationMs: 0,
          startPageId: loaded.pages[0].id,
        },
        files[ak],
        ext,
      );
      audioCount++;
    }
    if (audioCount > 0) {
      notes.push(`Extracted ${audioCount} embedded audio recording(s).`);
    }
    if (pdfKeys.length === 0 && imgKeys.length === 0 && audioKeys.length === 0) {
      notes.push(
        `Archive contained proprietary binary ink not directly decodable; created notebook shell safely. Tip: export as PDF from the source app for complete vector fidelity.`,
      );
    }

    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    return {
      notebook: loaded,
      detectedFormat,
      importedPages: loaded.pages.length,
      importedAudioCount: audioCount,
      notes,
    };
  }

  private async importJsonNotebook(
    store: NotebookStore,
    baseName: string,
    rawText: string,
    folder: string,
  ): Promise<ImportReport> {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error("File is not valid JSON.");
    }

    const loaded = await store.createNotebook({
      title: typeof parsed.title === "string" ? parsed.title : baseName,
      folder,
      tags: ["imported"],
      initialPageCount: 1,
    });

    const rawPages = Array.isArray(parsed.pages) ? parsed.pages : [parsed];
    for (let i = 0; i < rawPages.length; i++) {
      const page = i === 0 ? loaded.pages[0] : await store.addPage(loaded.handle, loaded.pages);
      const rp = rawPages[i] as Record<string, unknown>;
      const rawStrokes = Array.isArray(rp.strokes) ? rp.strokes : [];

      const converted: Stroke[] = [];
      for (const rs of rawStrokes) {
        if (!rs || typeof rs !== "object") continue;
        const sObj = rs as Record<string, unknown>;
        const rPts = Array.isArray(sObj.points) ? sObj.points : [];
        const pts: StrokePoint[] = [];
        for (const p of rPts) {
          if (Array.isArray(p) && p.length >= 2) {
            pts.push({
              x: Number(p[0]) || 0,
              y: Number(p[1]) || 0,
              pressure: p.length >= 3 ? Number(p[2]) || 0.5 : 0.5,
              tiltX: 0,
              tiltY: 0,
              timestamp: Date.now(),
            });
          } else if (p && typeof p === "object") {
            const po = p as Record<string, unknown>;
            pts.push({
              x: Number(po.x) || 0,
              y: Number(po.y) || 0,
              pressure: typeof po.pressure === "number" ? po.pressure : typeof po.p === "number" ? po.p : 0.5,
              tiltX: typeof po.tiltX === "number" ? po.tiltX : 0,
              tiltY: typeof po.tiltY === "number" ? po.tiltY : 0,
              timestamp: typeof po.timestamp === "number" ? po.timestamp : Date.now(),
            });
          }
        }
        if (pts.length === 0) continue;
        const width = typeof sObj.width === "number" ? sObj.width : 2.2;
        const color = typeof sObj.color === "string" ? sObj.color : "#1a1d24";
        const isHl = sObj.tool === "highlighter" || sObj.brush === "highlighter";
        converted.push({
          id: generateId("str"),
          points: pts,
          style: {
            brush: isHl ? "highlighter-chisel" : "fountain",
            width,
            color,
            opacity: isHl ? 0.36 : 1,
            smoothing: 0.35,
            pressureSensitivity: isHl ? 0.1 : 0.65,
            tiltSensitivity: 0.4,
          },
          bbox: computeBBox(pts, width * 1.5),
          createdAt: Date.now(),
          layer: isHl ? "under-ink" : "ink",
        });
      }
      page.strokes = converted;
      await store.savePage(loaded.handle, page, loaded.pages, loaded.index, { syncMarkdown: false });
    }

    await store.syncMarkdownBridge(loaded.handle, loaded.pages, loaded.index);
    return {
      notebook: loaded,
      detectedFormat: "finenotes-json",
      importedPages: loaded.pages.length,
      importedAudioCount: 0,
      notes: [`Imported ${loaded.pages.length} vector ink page(s) from JSON.`],
    };
  }

  private hasPdfHeader(bytes: Uint8Array): boolean {
    return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  }

  private hasZipHeader(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);
  }
}

export { strToU8 };
