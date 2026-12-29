/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { SpeechToTextSettings } from "../types/settings";
import type { TranscriptSegment } from "../types/notebook";
import { isLocalhostUrl } from "../utils/sanitize";

/**
 * Strictly opt-in offline speech-to-text adapter for local Whisper servers
 * (e.g., `whisper.cpp --server` or `faster-whisper-server` running on 127.0.0.1).
 *
 * Privacy guarantee:
 * - Disabled by default (`settings.enabled === false`).
 * - Refuses non-localhost endpoints to guarantee audio never leaves the user's machine.
 */
export class SpeechTranscriber {
  /**
   * Validates that offline transcription is explicitly opted-in and targets localhost only.
   */
  validateSettings(settings: SpeechToTextSettings): { ok: boolean; reason?: string } {
    if (!settings.enabled) {
      return { ok: false, reason: "Offline speech-to-text is disabled in Settings." };
    }
    if (!isLocalhostUrl(settings.localEndpointUrl)) {
      return {
        ok: false,
        reason: "Offline speech-to-text only allows localhost / 127.0.0.1 endpoints for privacy.",
      };
    }
    return { ok: true };
  }

  async transcribeAudio(
    audioBytes: Uint8Array,
    mimeType: string,
    settings: SpeechToTextSettings,
    fetcher: typeof fetch = window.fetch.bind(window),
  ): Promise<TranscriptSegment[]> {
    const check = this.validateSettings(settings);
    if (!check.ok) {
      throw new Error(check.reason);
    }

    const form = new FormData();
    const blob = new Blob([audioBytes.slice().buffer], { type: mimeType || "audio/webm" });
    form.append("file", blob, "recording.webm");
    form.append("response_format", "verbose_json");
    // "" and "auto" leave the choice to the server
    const language = (settings.language ?? "").trim();
    if (language && language.toLowerCase() !== "auto") {
      form.append("language", language);
    }

    const res = await fetcher(settings.localEndpointUrl, {
      method: "POST",
      body: form,
      // A redirect could carry the recording to another machine
      redirect: "error",
    });
    if (!res.ok) {
      throw new Error(`Local Whisper server returned HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      text?: string;
      segments?: { start?: number; end?: number; text?: string }[];
    };

    if (Array.isArray(json.segments) && json.segments.length > 0) {
      return json.segments
        .filter((s) => typeof s.text === "string" && s.text.trim().length > 0)
        .map((s) => ({
          startMs: Math.round((s.start ?? 0) * 1000),
          endMs: Math.round((s.end ?? s.start ?? 0) * 1000),
          text: s.text!.trim(),
        }));
    }

    if (typeof json.text === "string" && json.text.trim().length > 0) {
      return [{ startMs: 0, endMs: 0, text: json.text.trim() }];
    }
    return [];
  }
}
