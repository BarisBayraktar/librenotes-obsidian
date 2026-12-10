/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { FileSystemAdapter } from "../notebook/FileSystemAdapter";
import type { HandwritingIndex, NotebookMetadata, PageData } from "../types/notebook";
import { renderNotebookMarkdown } from "../notebook/MarkdownBridge";
import { SvgExporter } from "./SvgExporter";
import { joinVaultPath, sanitizeFilename } from "../utils/sanitize";

export interface MarkdownExportResult {
  markdownPath: string;
  markdownContent: string;
  svgPaths: string[];
}

/**
 * Exports a complete LibreNotes notebook as portable Obsidian Markdown
 * with optional embedded vector SVG renders for every handwritten page.
 */
export class MarkdownExporter {
  constructor(private readonly svgExporter = new SvgExporter()) {}

  async exportNotebook(
    fs: FileSystemAdapter,
    outputDir: string,
    meta: NotebookMetadata,
    pages: readonly PageData[],
    index?: HandwritingIndex,
    options?: { includeSvgPages?: boolean },
  ): Promise<MarkdownExportResult> {
    const safeTitle = sanitizeFilename(meta.title, "Notebook");
    let md = renderNotebookMarkdown(meta, pages, index);
    const svgPaths: string[] = [];

    if (options?.includeSvgPages) {
      const assetsDir = joinVaultPath(outputDir, `${safeTitle}-pages`);
      await fs.mkdir(assetsDir);
      const embedLines: string[] = ["", "## Rendered Vector Pages", ""];
      for (const page of pages) {
        const svgName = `page-${String(page.pageNumber).padStart(3, "0")}.svg`;
        const svgPath = joinVaultPath(assetsDir, svgName);
        await fs.writeText(
          svgPath,
          this.svgExporter.exportPageToSvg(page, { includeTemplate: true, cover: meta.cover }),
        );
        svgPaths.push(svgPath);
        embedLines.push(`### Page ${page.pageNumber}`, `![[${safeTitle}-pages/${svgName}]]`, "");
      }
      md += "\n" + embedLines.join("\n");
    }

    const markdownPath = joinVaultPath(outputDir, `${safeTitle}.md`);
    await fs.writeText(markdownPath, md);
    return { markdownPath, markdownContent: md, svgPaths };
  }
}

/**
 * Exports a rendered HTMLCanvasElement to PNG Uint8Array bytes (browser/Electron runtime).
 */
export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to encode PNG from canvas."));
        return;
      }
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, "image/png");
  });
}
