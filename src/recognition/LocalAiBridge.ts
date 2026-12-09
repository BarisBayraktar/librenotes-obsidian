/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { LocalAiSettings } from "../types/settings";
import { isLocalhostUrl } from "../utils/sanitize";

export interface LocalAiTaskRequest {
  kind: "ocr-markdown" | "ocr-latex" | "summarize-page";
  /** Optional base64 PNG data URL of the current page/selection (sent ONLY on explicit user click) */
  imageDataUrl?: string;
  /** Optional plain text context */
  textContext?: string;
}

export interface LocalAiTaskResponse {
  content: string;
  model: string;
}

/**
 * Optional Local AI Bridge (Ollama / LM Studio / Local OpenAI-compatible Server).
 *
 * STRICT PRIVACY GUARANTEES:
 * 1. Disabled by default (`enabled: false`, `explicitConsentGiven: false`).
 * 2. Never triggered in the background or on autosave — ONLY on explicit user command.
 * 3. Enforces localhost-only (`127.0.0.1` / `localhost` / `::1`) by default so handwritten
 *    notes NEVER leave the user's machine unless the user explicitly disables `localhostOnly`.
 */
export class LocalAiBridge {
  validateConfig(settings: LocalAiSettings): { ok: boolean; reason?: string } {
    if (!settings.enabled) {
      return {
        ok: false,
        reason: "Optional Local AI is disabled. Enable it explicitly in LibreNotes Settings.",
      };
    }
    if (!settings.explicitConsentGiven) {
      return {
        ok: false,
        reason: "Explicit privacy consent has not been granted for AI requests.",
      };
    }
    if (!settings.endpointUrl || !settings.endpointUrl.trim()) {
      return { ok: false, reason: "No AI endpoint URL configured." };
    }
    if (settings.localhostOnly && !isLocalhostUrl(settings.endpointUrl)) {
      return {
        ok: false,
        reason:
          "Blocked non-localhost AI URL because 'Localhost Only' privacy protection is enabled.",
      };
    }
    return { ok: true };
  }

  async runTask(
    request: LocalAiTaskRequest,
    settings: LocalAiSettings,
    fetcher: typeof fetch = globalThis.fetch,
  ): Promise<LocalAiTaskResponse> {
    const check = this.validateConfig(settings);
    if (!check.ok) {
      throw new Error(check.reason);
    }

    const systemPrompt = this.promptForTask(request.kind);
    const userContent: unknown[] = [
      {
        type: "text",
        text:
          request.textContext ||
          (request.kind === "ocr-latex"
            ? "Transcribe the handwritten math equations in this image into clean LaTeX."
            : "Transcribe the handwritten notes in this image into clean Obsidian Markdown."),
      },
    ];
    if (request.imageDataUrl) {
      userContent.push({
        type: "image_url",
        image_url: { url: request.imageDataUrl },
      });
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (settings.apiKey.trim()) {
      headers["Authorization"] = `Bearer ${settings.apiKey.trim()}`;
    }

    const response = await fetcher(settings.endpointUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: settings.modelName || "llama3.2-vision",
        temperature: 0.1,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Local AI endpoint returned HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
    };

    const content = data.choices?.[0]?.message?.content?.trim() ?? "";
    return {
      content,
      model: data.model ?? settings.modelName,
    };
  }

  private promptForTask(kind: LocalAiTaskRequest["kind"]): string {
    switch (kind) {
      case "ocr-latex":
        return "You are a precise STEM LaTeX transcriber. Output only clean LaTeX equations wrapped in $$...$$ without extra commentary.";
      case "summarize-page":
        return "Summarize these study notes concisely in Obsidian Markdown bullet points with key formulas preserved in LaTeX.";
      case "ocr-markdown":
      default:
        return "Transcribe handwritten notes into faithful Obsidian Markdown preserving headings, lists, [[wikilinks]], and LaTeX math.";
    }
  }
}
