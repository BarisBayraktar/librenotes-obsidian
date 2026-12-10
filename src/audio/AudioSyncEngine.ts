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
  private recordingId: string | null = null;
  private recordingStartMs = 0;
  private recordingTitle = "";
  private recordingStartPageId = "";

  // Playback state
  private audioEl: HTMLAudioElement | null = null;
  private activePlaybackAudioId: string | null = null;
  private activeObjectUrl: string | null = null;
  private preferredOutputDeviceId = "default";

  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  getActiveRecordingId(): string | null {
    return this.recordingId;
  }

  getRecordingElapsedMs(): number {
    if (!this.isRecording()) return 0;
    return Math.max(0, Date.now() - this.recordingStartMs);
  }

  /**
   * Returns a live AudioBinding for StrokeEngine while recording is active.
   */
  getLiveStrokeBinding(): AudioBinding | null {
    if (!this.isRecording() || !this.recordingId) return null;
    const id = this.recordingId;
    return {
      audioId: id,
      getCurrentTimeMs: () => Math.max(0, Date.now() - this.recordingStartMs),
    };
  }

  /**
   * Starts microphone capture completely offline (zero network traffic).
   */
  async startRecording(
    title: string,
    startPageId: string,
    options?: { audioDeviceId?: string },
  ): Promise<string> {
    if (this.isRecording()) {
      throw new Error("An audio recording is already in progress.");
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      throw new Error("Audio recording is not supported in this environment.");
    }

    const audioConstraints: MediaTrackConstraints | boolean =
      options?.audioDeviceId && options.audioDeviceId !== "default"
        ? {
            deviceId: { ideal: options.audioDeviceId },
            echoCancellation: true,
            noiseSuppression: true,
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
          };

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
    const mimeType =
      typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
        ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? ""
        : "";

    this.chunks = [];
    this.recordingId = generateId("aud");
    this.recordingTitle = title.trim() || `Lecture ${new Date().toLocaleTimeString()}`;
    this.recordingStartPageId = startPageId;
    this.recordingStartMs = Date.now();

    this.recorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.recorder.start(500);
    return this.recordingId;
  }

  /**
   * Stops active recording and returns raw encoded bytes ready to save into `<notebook>/audio/`.
   */
  async stopRecording(): Promise<CompletedRecording | null> {
    const rec = this.recorder;
    const id = this.recordingId;
    if (!rec || !id) return null;

    const durationMs = Math.max(100, Date.now() - this.recordingStartMs);
    const mimeType = rec.mimeType || "audio/webm";

    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      if (rec.state !== "inactive") rec.stop();
      else resolve();
    });

    this.cleanupStream();

    const blob = new Blob(this.chunks, { type: mimeType });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extension = mimeType.includes("ogg")
      ? "ogg"
      : mimeType.includes("mp4")
        ? "m4a"
        : "webm";

    const result: CompletedRecording = {
      meta: {
        id,
        title: this.recordingTitle,
        mimeType,
        createdAt: this.recordingStartMs,
        durationMs,
        startPageId: this.recordingStartPageId,
      },
      bytes,
      extension,
    };

    this.recorder = null;
    this.recordingId = null;
    this.chunks = [];
    return result;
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
    const blob = new Blob([bytes.slice().buffer], { type: mimeType || "audio/webm" });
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

  destroy(): void {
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
