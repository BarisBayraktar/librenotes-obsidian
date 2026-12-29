/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { AudioBinding } from "../ink/StrokeEngine";
import type { Point2D, Stroke } from "../types/ink";
import type { AudioRecordingMeta, PageData } from "../types/notebook";
import { applyAudioOutputSink } from "./AudioDeviceManager";
import { generateId } from "../utils/id";
import { pointToSegmentDistance } from "../utils/math";
import { floatToPcm, wavFromPcm } from "./WavEncoder";

export interface CompletedRecording {
  meta: Omit<AudioRecordingMeta, "filePath">;
  bytes: Uint8Array;
  extension: string;
}

export interface AudioSeekMatch {
  audioId: string;
  timeMs: number;
  strokeId: string;
}

/**
 * Notability-style Synchronized Audio Engine.
 *
 * - Captures lecture audio offline using the device microphone (`MediaRecorder`, Opus/WebM).
 * - Supplies a live `AudioBinding` to `StrokeEngine` so every stroke point records its exact
 *   millisecond offset into the active recording.
 * - Supports tap-any-handwriting-to-seek (`findSeekTargetForPoint`) and real-time playback
 *   progress for live ink dimming/highlighting.
 */
export class AudioSyncEngine {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  /** The same chunks as bytes, because a Blob cannot be read while the app is quitting */
  private chunkBytes: Uint8Array[] = [];
  /** Finished recordings the caller has not confirmed as saved */
  private unsaved: CompletedRecording[] = [];
  /**
   * Called once when capture ends without Stop (microphone unplugged, permission revoked, recorder
   * failure). Nothing more is captured; stopRecording() still returns what there is.
   */
  onInputEnded: (() => void) | null = null;
  private recordingId: string | null = null;
  private recordingStartMs = 0;
  private recordingTitle = "";
  private recordingStartPageId = "";
  /** Set when capture ended without Stop (microphone unplugged, permission revoked) */
  private recordingEndedMs: number | null = null;
  /** Resolves once the MediaRecorder has delivered its last chunk */
  private recorderDone: Promise<void> = Promise.resolve();
  private starting = false;
  private stopping = false;
  /** Bumped by destroy(), so a microphone granted afterwards is released again */
  private generation = 0;
  /** Lossless capture: 24-bit microphone samples, written as WAV on stop */
  private pcm: {
    ctx: AudioContext;
    source: MediaStreamAudioSourceNode;
    proc: ScriptProcessorNode;
    chunks: Uint8Array[];
  } | null = null;

  // Playback state
  private audioEl: HTMLAudioElement | null = null;
  private activePlaybackAudioId: string | null = null;
  private activeObjectUrl: string | null = null;
  private preferredOutputDeviceId = "default";

  /**
   * True until stopRecording() has handed the recording over. A microphone that ends by itself leaves
   * this true, so what was captured can still be stopped and saved, never overwritten.
   */
  isRecording(): boolean {
    return this.recorder !== null || this.pcm !== null;
  }

  /** True while a lossless (WAV) recording runs */
  isLosslessRecording(): boolean {
    return this.pcm !== null;
  }

  getActiveRecordingId(): string | null {
    return this.recordingId;
  }

  getRecordingElapsedMs(): number {
    if (!this.isRecording()) return 0;
    return Math.max(0, (this.recordingEndedMs ?? Date.now()) - this.recordingStartMs);
  }

  /**
   * Returns a live AudioBinding for StrokeEngine while recording is active.
   */
  getLiveStrokeBinding(): AudioBinding | null {
    if (!this.isRecording() || !this.recordingId || this.recordingEndedMs !== null) return this.getPlaybackStrokeBinding();
    const id = this.recordingId;
    return {
      audioId: id,
      getCurrentTimeMs: () => Math.max(0, Date.now() - this.recordingStartMs),
    };
  }

  /**
   * While a recording is playing (Study lecture), new ink is tied to the playback position, so
   * tapping it later jumps back to what was being said.
   */
  getPlaybackStrokeBinding(): AudioBinding | null {
    const el = this.audioEl;
    const id = this.activePlaybackAudioId;
    if (!el || !id || el.paused || el.ended) return null;
    return { audioId: id, getCurrentTimeMs: () => Math.round(el.currentTime * 1000) };
  }

  /**
   * Starts microphone capture completely offline (zero network traffic).
   */
  async startRecording(
    title: string,
    startPageId: string,
    options?: { audioDeviceId?: string; lossless?: boolean },
  ): Promise<string> {
    if (this.isRecording() || this.starting || this.stopping) {
      throw new Error("An audio recording is already in progress.");
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      throw new Error("Audio recording is not supported in this environment.");
    }

    // Lossless keeps the microphone signal untouched: no echo cancelling, denoising or auto gain
    const processing = options?.lossless
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      : { echoCancellation: true, noiseSuppression: true };
    const audioConstraints: MediaTrackConstraints | boolean =
      options?.audioDeviceId && options.audioDeviceId !== "default"
        ? { deviceId: { ideal: options.audioDeviceId }, ...processing }
        : { ...processing };

    const generation = this.generation;
    this.starting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      if (generation !== this.generation) {
        for (const track of stream.getTracks()) track.stop();
        throw new Error("The recording was cancelled.");
      }
      this.stream = stream;
      return this.beginCapture(stream, title, startPageId, options?.lossless === true);
    } catch (err) {
      if (!this.isRecording()) this.cleanupStream();
      throw err;
    } finally {
      this.starting = false;
    }
  }

  private beginCapture(stream: MediaStream, title: string, startPageId: string, lossless: boolean): string {
    this.recordingEndedMs = null;
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", () => {
        if (this.stream === stream) this.inputEnded();
      });
    }

    if (lossless) {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Uint8Array[] = [];
      proc.onaudioprocess = (ev) => {
        chunks.push(floatToPcm(ev.inputBuffer.getChannelData(0), 24));
      };
      source.connect(proc);
      proc.connect(ctx.destination); // output stays silent; the connection keeps the node running
      this.pcm = { ctx, source, proc, chunks };
      this.chunks = [];
      this.recordingId = generateId("aud");
      this.recordingTitle = title.trim() || `Lecture ${new Date().toLocaleTimeString()}`;
      this.recordingStartPageId = startPageId;
      this.recordingStartMs = Date.now();
      return this.recordingId;
    }
    const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
    const mimeType =
      typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
        ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? ""
        : "";

    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const chunkBytes: Uint8Array[] = [];
    recorder.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      const at = chunks.push(ev.data) - 1;
      void ev.data.arrayBuffer().then(
        (buf) => (chunkBytes[at] = new Uint8Array(buf)),
        () => undefined, // only the rescue copy misses it; Stop reads the Blob itself
      );
    };
    this.recorderDone = new Promise<void>((resolve) => {
      recorder.onstop = () => {
        if (this.recorder === recorder) {
          if (this.stream === stream) this.inputEnded();
          else this.recordingEndedMs ??= Date.now();
        }
        resolve();
      };
    });
    recorder.start(500);

    this.recorder = recorder;
    this.chunks = chunks;
    this.chunkBytes = chunkBytes;
    this.recordingId = generateId("aud");
    this.recordingTitle = title.trim() || `Lecture ${new Date().toLocaleTimeString()}`;
    this.recordingStartPageId = startPageId;
    this.recordingStartMs = Date.now();
    return this.recordingId;
  }

  private inputEnded(): void {
    if (this.recordingEndedMs !== null) return;
    this.recordingEndedMs = Date.now();
    if (this.stopping) return;
    // An ended microphone delivers silence: do not keep adding it to the recording
    if (this.pcm) this.pcm.proc.onaudioprocess = null;
    this.onInputEnded?.();
  }

  /**
   * Stops active recording and returns raw encoded bytes ready to save into `<notebook>/audio/`.
   * Also returns what was captured when the microphone ended by itself. A second call while the
   * first is still finishing returns null, so one recording is never saved twice.
   * The result stays in getUnsavedRecordings() until markSaved() is called for it.
   */
  async stopRecording(): Promise<CompletedRecording | null> {
    if (this.stopping) return null;
    this.stopping = true;
    try {
      const done = this.pcm && this.recordingId ? await this.stopLosslessRecording() : await this.stopCompressedRecording();
      if (done) this.unsaved.push(done);
      return done;
    } finally {
      this.stopping = false;
    }
  }

  private async stopCompressedRecording(): Promise<CompletedRecording | null> {
    const rec = this.recorder;
    const id = this.recordingId;
    if (!rec || !id) return null;

    const durationMs = Math.max(100, (this.recordingEndedMs ?? Date.now()) - this.recordingStartMs);
    const mimeType = rec.mimeType || "audio/webm";
    const chunks = this.chunks;

    if (rec.state !== "inactive") rec.stop();
    // The last chunk arrives before "stop"; the timeout only guards against a recorder that never reports it
    await Promise.race([this.recorderDone, new Promise<void>((resolve) => window.setTimeout(resolve, 2000))]);

    this.cleanupStream();

    const blob = new Blob(chunks, { type: mimeType });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const result = this.compressedResult(id, mimeType, durationMs, bytes);

    this.recorder = null;
    this.recordingId = null;
    this.chunks = [];
    this.chunkBytes = [];
    return result;
  }

  private compressedResult(id: string, mimeType: string, durationMs: number, bytes: Uint8Array): CompletedRecording {
    return {
      meta: {
        id,
        title: this.recordingTitle,
        mimeType,
        createdAt: this.recordingStartMs,
        durationMs,
        startPageId: this.recordingStartPageId,
      },
      bytes,
      extension: mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm",
    };
  }

  private async stopLosslessRecording(): Promise<CompletedRecording | null> {
    const pcm = this.pcm!;
    const id = this.recordingId!;
    pcm.proc.onaudioprocess = null;
    try {
      pcm.source.disconnect();
      pcm.proc.disconnect();
      await pcm.ctx.close();
    } catch {
      // Already closed
    }
    this.cleanupStream();
    const result = this.losslessResult(id, pcm.chunks, pcm.ctx.sampleRate, true);
    this.pcm = null;
    this.recordingId = null;
    return result;
  }

  private losslessResult(id: string, chunks: Uint8Array[], sampleRate: number, release: boolean): CompletedRecording {
    // 24-bit mono: three bytes a frame. Counted first, as building the file may release the chunks
    const frames = chunks.reduce((n, c) => n + c.length, 0) / 3;
    return {
      meta: {
        id,
        title: this.recordingTitle,
        mimeType: "audio/wav",
        createdAt: this.recordingStartMs,
        durationMs: Math.max(100, Math.round((frames / sampleRate) * 1000)),
        startPageId: this.recordingStartPageId,
        lossless: true,
      },
      bytes: wavFromPcm(chunks, sampleRate, 24, release),
      extension: "wav",
    };
  }

  /**
   * What has been captured so far, without stopping: synchronous, for a rescue copy while the app
   * is quitting. Compressed audio can miss the last second. The id is the finished recording's.
   */
  snapshotRecording(): CompletedRecording | null {
    const id = this.recordingId;
    if (!id) return null;
    if (this.pcm) {
      if (this.pcm.chunks.length === 0) return null;
      return this.losslessResult(id, this.pcm.chunks, this.pcm.ctx.sampleRate, false);
    }
    if (!this.recorder) return null;
    // Only the unbroken start: audio with a gap in it would not decode
    let count = 0;
    while (this.chunkBytes[count]) count++;
    if (count === 0) return null;
    const parts = this.chunkBytes.slice(0, count);
    const bytes = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    return this.compressedResult(id, this.recorder.mimeType || "audio/webm", this.getRecordingElapsedMs(), bytes);
  }

  /** Recordings stopRecording() returned that are not yet confirmed as saved: save these again. */
  getUnsavedRecordings(): readonly CompletedRecording[] {
    return [...this.unsaved];
  }

  /** Call once a recording is safely in the vault; the engine then lets go of its bytes. */
  markSaved(done: CompletedRecording): void {
    this.unsaved = this.unsaved.filter((r) => r !== done);
  }

  /**
   * Sets preferred headphone/speaker output device for playback (uses setSinkId where supported).
   */
  async setOutputDevice(deviceId: string): Promise<void> {
    this.preferredOutputDeviceId = deviceId || "default";
    if (this.audioEl) {
      await applyAudioOutputSink(this.audioEl, this.preferredOutputDeviceId);
    }
  }

  /**
   * Loads an audio recording from vault bytes for playback & stroke-sync seeking.
   */
  loadForPlayback(audioId: string, bytes: Uint8Array, mimeType: string): void {
    this.stopPlayback();
    if (typeof Audio === "undefined" || typeof URL === "undefined") return;
    // The Blob takes its own copy, so no second one is made here
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType || "audio/webm" });
    this.activeObjectUrl = URL.createObjectURL(blob);
    this.audioEl = new Audio(this.activeObjectUrl);
    void applyAudioOutputSink(this.audioEl, this.preferredOutputDeviceId);
    this.activePlaybackAudioId = audioId;
  }

  play(): void {
    void this.audioEl?.play();
  }

  pause(): void {
    this.audioEl?.pause();
  }

  seekToMs(timeMs: number): void {
    if (!this.audioEl) return;
    const sec = Math.max(0, timeMs / 1000);
    if (Number.isFinite(this.audioEl.duration)) {
      this.audioEl.currentTime = Math.min(sec, this.audioEl.duration);
    } else {
      this.audioEl.currentTime = sec;
    }
  }

  setPlaybackRate(rate: number): void {
    if (this.audioEl) {
      this.audioEl.playbackRate = Math.max(0.5, Math.min(2.5, rate));
    }
  }

  getPlaybackState(): {
    audioId: string;
    currentTimeMs: number;
    durationMs: number;
    isPlaying: boolean;
  } | null {
    if (!this.audioEl || !this.activePlaybackAudioId) return null;
    return {
      audioId: this.activePlaybackAudioId,
      currentTimeMs: Math.round(this.audioEl.currentTime * 1000),
      durationMs: Number.isFinite(this.audioEl.duration)
        ? Math.round(this.audioEl.duration * 1000)
        : 0,
      isPlaying: !this.audioEl.paused && !this.audioEl.ended,
    };
  }

  stopPlayback(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = "";
      this.audioEl = null;
    }
    if (this.activeObjectUrl && typeof URL !== "undefined") {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    this.activePlaybackAudioId = null;
  }

  /** Releases the microphone and playback. Call stopRecording() first to keep a running recording. */
  destroy(): void {
    this.generation++;
    this.stopPlayback();
    this.cleanupStream();
  }

  /**
   * Tap-any-handwriting-to-seek: finds the nearest audio-linked stroke at `worldPoint`
   * and returns the exact point-level or stroke-start audio timestamp!
   */
  findSeekTargetForPoint(
    page: PageData,
    worldPoint: Point2D,
    maxDistancePt = 18,
  ): AudioSeekMatch | null {
    let bestStroke: Stroke | null = null;
    let bestDist = maxDistancePt;
    let bestTimeMs = 0;

    for (const stroke of page.strokes) {
      if (!stroke.audioId) continue;
      if (
        worldPoint.x < stroke.bbox.minX - maxDistancePt ||
        worldPoint.x > stroke.bbox.maxX + maxDistancePt ||
        worldPoint.y < stroke.bbox.minY - maxDistancePt ||
        worldPoint.y > stroke.bbox.maxY + maxDistancePt
      ) {
        continue;
      }

      const pts = stroke.points;
      for (let i = 0; i < pts.length; i++) {
        const d =
          i === 0
            ? Math.hypot(worldPoint.x - pts[0].x, worldPoint.y - pts[0].y)
            : pointToSegmentDistance(worldPoint, pts[i - 1], pts[i]);
        if (d < bestDist) {
          bestDist = d;
          bestStroke = stroke;
          bestTimeMs = pts[i].audioTimeMs ?? stroke.audioStartMs ?? 0;
        }
      }
    }

    if (!bestStroke || !bestStroke.audioId) return null;
    return {
      audioId: bestStroke.audioId,
      timeMs: Math.max(0, bestTimeMs),
      strokeId: bestStroke.id,
    };
  }

  /**
   * Lists all strokes on a page linked to a specific audio recording, sorted chronologically.
   */
  getStrokesForAudio(page: PageData, audioId: string): Stroke[] {
    return page.strokes
      .filter((s) => s.audioId === audioId)
      .sort((a, b) => (a.audioStartMs ?? 0) - (b.audioStartMs ?? 0));
  }

  private cleanupStream(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }
}
