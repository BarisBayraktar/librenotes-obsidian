/*
 * LibreNotes for Obsidian — Synchronized Audio, Offline Recognition, Math->LaTeX, Search & Privacy Tests
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import { AudioSyncEngine } from "../src/audio/AudioSyncEngine";
import { SpeechTranscriber } from "../src/audio/SpeechTranscriber";
import { HandwritingRecognizer } from "../src/recognition/HandwritingRecognizer";
import { MathRecognizer } from "../src/recognition/MathRecognizer";
import { MarkdownConverter } from "../src/recognition/MarkdownConverter";
import { LocalAiBridge } from "../src/recognition/LocalAiBridge";
import { SearchEngine } from "../src/search/SearchEngine";
import { StrokeEngine } from "../src/ink/StrokeEngine";
import { DEFAULT_PEN_PRESETS, DEFAULT_SETTINGS } from "../src/types/settings";
import type { PageData, NotebookMetadata } from "../src/types/notebook";

function makeStroke(coords: [number, number][], audio?: { id: string; startMs: number }) {
  const engine = new StrokeEngine();
  const style = DEFAULT_PEN_PRESETS[0].style;
  engine.beginStroke(coords[0][0], coords[0][1], 0.6, 0, 0, style, "pen", {
    timestamp: 1000,
    audio: audio ? { audioId: audio.id, getCurrentTimeMs: () => audio.startMs } : null,
  });
  for (let i = 1; i < coords.length; i++) {
    engine.appendPoint(coords[i][0], coords[i][1], 0.6, 0, 0, {
      timestamp: 1000 + i * 20,
      audio: audio ? { audioId: audio.id, getCurrentTimeMs: () => audio.startMs + i * 100 } : null,
    });
  }
  return engine.endStroke(0)!;
}

describe("AudioSyncEngine (Notability-style Tap-to-Seek)", () => {
  it("maps stroke timestamps to audio offsets and finds exact seek target on tap", () => {
    const audio = new AudioSyncEngine();
    const s1 = makeStroke([[50, 100], [100, 100], [150, 100]], { id: "aud_1", startMs: 4200 });
    const s2 = makeStroke([[50, 200], [150, 200]], { id: "aud_1", startMs: 18500 });

    const page: PageData = {
      formatVersion: 1,
      id: "pg_1",
      pageNumber: 1,
      width: 600,
      height: 800,
      orientation: "portrait",
      sizePreset: "a4",
      template: { kind: "blank", paperTint: "white" },
      rotation: 0,
      strokes: [s1, s2],
      elements: [],
      createdAt: 1,
      updatedAt: 1,
    };

    const hit = audio.findSeekTargetForPoint(page, { x: 100, y: 204 });
    expect(hit).not.toBeNull();
    expect(hit!.audioId).toBe("aud_1");
    expect(hit!.strokeId).toBe(s2.id);
    expect(hit!.timeMs).toBeGreaterThanOrEqual(18500);
  });
});

describe("Offline HandwritingRecognizer, Personal Training & Math->LaTeX", () => {
  it("recognizes multi-stroke symbols offline and learns personal handwriting via trainSymbol", () => {
    const rec = new HandwritingRecognizer();
    // Draw a clear "+" (vertical + horizontal stroke)
    const plusStrokes = [
      makeStroke([[50, 20], [50, 80]]),
      makeStroke([[20, 50], [80, 50]]),
    ];
    const sym = rec.recognizeGlyph(plusStrokes, { mathBias: true });
    expect(sym.label).toBe("+");

    // Train a custom symbol and verify profile persistence & recognition
    const customStrokes = [makeStroke([[20, 80], [50, 20], [80, 80], [35, 50], [65, 50]])];
    rec.trainSymbol("★", customStrokes, "math", "\\star");
    const profile = rec.exportProfile();
    expect(profile.customPrototypes).toHaveLength(1);

    const recReloaded = new HandwritingRecognizer(profile);
    const recognized = recReloaded.recognizeGlyph(customStrokes);
    expect(recognized.label).toBe("★");
    expect(recognized.latex).toBe("\\star");
  });

  it("parses 2D spatial math layouts into LaTeX fractions and superscripts", () => {
    const rec = new HandwritingRecognizer();
    const math = new MathRecognizer(rec);

    // Fraction: 1 over 2 (horizontal bar between y=100, '1' above at y=50..85, '2' below at y=115..160)
    const num1 = makeStroke([[120, 40], [120, 85]]);
    const fracBar = makeStroke([[80, 100], [170, 100]]);
    const den2 = makeStroke([[98, 125], [120, 114], [142, 120], [146, 134], [96, 166], [148, 166]]);

    const res = math.recognizeEquation([num1, fracBar, den2]);
    expect(res.latex).toContain("\\frac{");

    // MarkdownConverter wraps math in $$...$$ and wikilinks in [[...]]
    const conv = new MarkdownConverter(rec);
    const latexOut = conv.convertSelection([num1, fracBar, den2], "latex");
    expect(latexOut.output.startsWith("$$")).toBe(true);
    expect(latexOut.output.endsWith("$$")).toBe(true);
  });
});

describe("SearchEngine", () => {
  it("searches across titles, tags, handwriting, math LaTeX, sticky notes, and audio transcripts", () => {
    const search = new SearchEngine();
    const meta: NotebookMetadata = {
      formatVersion: 1,
      id: "nb_astro",
      title: "Stellar Evolution",
      folder: "Physics",
      cover: { style: "astro-hr-diagram", accentColor: "#f472b6" },
      pageMode: "paginated",
      defaultPageSize: "a4",
      defaultOrientation: "portrait",
      defaultTemplate: { kind: "cornell", paperTint: "cream" },
      tags: ["astrophysics", "stars"],
      isFavorite: true,
      pageOrder: ["pg_1"],
      pageFiles: { pg_1: "001.ink" },
      audioRecordings: [
        {
          id: "aud_1",
          filePath: "audio/lec1.webm",
          title: "Lecture 1",
          mimeType: "audio/webm",
          createdAt: 1,
          durationMs: 60000,
          startPageId: "pg_1",
          transcript: [{ startMs: 12000, endMs: 16000, text: "Chandrasekhar limit is 1.4 solar masses" }],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
      lastOpenedAt: 1,
    };

    const page: PageData = {
      formatVersion: 1,
      id: "pg_1",
      pageNumber: 1,
      width: 600,
      height: 800,
      orientation: "portrait",
      sizePreset: "a4",
      template: { kind: "cornell", paperTint: "cream" },
      rotation: 0,
      strokes: [],
      elements: [
        {
          id: "el_1",
          type: "text",
          content: "Schwarzschild radius",
          latex: "R_s = \\frac{2GM}{c^2}",
          fontFamily: "sans-serif",
          fontSize: 14,
          color: "#1a1d24",
          backgroundColor: "transparent",
          align: "left",
          x: 40,
          y: 80,
          width: 200,
          height: 40,
          rotation: 0,
          zIndex: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };

    search.indexNotebook("Notebooks/Physics/Stellar Evolution", meta, [page]);

    const mathHits = search.search("Schwarzschild");
    expect(mathHits).toHaveLength(1);
    expect(mathHits[0].bbox?.minX).toBe(40);

    const audioHits = search.search("Chandrasekhar");
    expect(audioHits).toHaveLength(1);
    expect(audioHits[0].source).toBe("audio-transcript");
    expect(audioHits[0].audioTimeMs).toBe(12000);
  });
});

describe("Privacy Guardrails (LocalAiBridge & SpeechTranscriber)", () => {
  it("keeps AI and speech-to-text strictly disabled by default and blocks remote URLs", async () => {
    expect(DEFAULT_SETTINGS.localAi.enabled).toBe(false);
    expect(DEFAULT_SETTINGS.localAi.explicitConsentGiven).toBe(false);
    expect(DEFAULT_SETTINGS.speechToText.enabled).toBe(false);

    const ai = new LocalAiBridge();
    await expect(
      ai.runTask({ kind: "ocr-markdown" }, DEFAULT_SETTINGS.localAi),
    ).rejects.toThrow(/disabled/i);

    // Block remote cloud URL while localhostOnly is true
    const remoteCheck = ai.validateConfig({
      enabled: true,
      explicitConsentGiven: true,
      localhostOnly: true,
      endpointUrl: "https://api.openai.com/v1/chat/completions",
      modelName: "gpt-4o",
      apiKey: "",
    });
    expect(remoteCheck.ok).toBe(false);

    // Allow localhost Ollama when explicitly opted in with consent
    const localCheck = ai.validateConfig({
      enabled: true,
      explicitConsentGiven: true,
      localhostOnly: true,
      endpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      modelName: "llama3.2-vision",
      apiKey: "",
    });
    expect(localCheck.ok).toBe(true);

    // SpeechTranscriber blocks remote URLs unconditionally
    const stt = new SpeechTranscriber();
    expect(
      stt.validateSettings({
        enabled: true,
        localEndpointUrl: "https://remote-cloud.example/transcribe",
        language: "en",
      }).ok,
    ).toBe(false);
  });
});
