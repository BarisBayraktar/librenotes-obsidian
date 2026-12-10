/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { applyAudioOutputSink } from "./AudioDeviceManager";

export interface CompletedVideoRecording {
  bytes: Uint8Array;
  mimeType: string;
  extension: string;
  durationMs: number;
  hasAudio: boolean;
  width: number;
  height: number;
}

export interface VideoRecorderStartResult {
  hasAudio: boolean;
  mimeType: string;
}

/**
 * 100% Offline Lecture Video Recorder for Instructor Mode.
 *
 * Renders the active LibreNotes canvas continuously onto a persistent offscreen
 * compositing canvas (`captureStream`) so page turns, tool switches, laser trails,
 * and equation spotlight never interrupt the video stream. Optionally mixes the
 * device microphone locally via MediaRecorder into a vault-saved `.webm` file.
 * Zero network calls, zero telemetry.
 */
export class CanvasVideoRecorder {
  private recorder: MediaRecorder | null = null;
  private compCanvas: HTMLCanvasElement | null = null;
  private compCtx: CanvasRenderingContext2D | null = null;
  private combinedStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private levelCtx: AudioContext | null = null;
  private levelAnalyser: AnalyserNode | null = null;
  private levelData: Uint8Array<ArrayBuffer> | null = null;
  private monitorAudioEl: HTMLAudioElement | null = null;
  private pumpHandle: number | null = null;
  private chunks: Blob[] = [];
  private startMs = 0;
  private hasAudio = false;
  private recWidth = 1280;
  private recHeight = 720;

  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  getElapsedMs(): number {
    if (!this.isRecording()) return 0;
    return Math.max(0, Date.now() - this.startMs);
  }

  /**
   * Returns live microphone volume (0..1) while recording, for the Instructor bar mini VU indicator.
   */
  getMicLevel(): number {
    if (!this.levelAnalyser || !this.levelData) return 0;
    this.levelAnalyser.getByteFrequencyData(this.levelData);
    let sum = 0;
    for (let i = 0; i < this.levelData.length; i++) {
      sum += this.levelData[i];
    }
    const avg = this.levelData.length > 0 ? sum / (this.levelData.length * 255) : 0;
    return Math.min(1, avg * 2.4);
  }

  /**
   * Starts recording the canvas returned by `getSourceCanvas()` at `fps` frames per second.
   * Gracefully falls back to video-only if microphone capture is unavailable or denied.
   */
  async start(
    getSourceCanvas: () => HTMLCanvasElement | null,
    options?: {
      fps?: number;
      includeAudio?: boolean;
      audioDeviceId?: string;
      monitorOutputDeviceId?: string;
      monitorToHeadphones?: boolean;
      backgroundColor?: string;
    },
  ): Promise<VideoRecorderStartResult> {
    if (this.isRecording()) {
      throw new Error("A lecture video recording is already in progress.");
    }
    if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
      throw new Error("Video recording is not supported in this environment.");
    }

    const src = getSourceCanvas();
    const fps = Math.max(10, Math.min(60, options?.fps ?? 30));
    const bgColor = options?.backgroundColor ?? "#0b0d12";

    // Choose crisp even-numbered HD dimensions matching the current stage aspect ratio
    const srcW = src && src.width > 0 ? src.width : 1280;
    const srcH = src && src.height > 0 ? src.height : 720;
    const maxDim = 1920;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    this.recWidth = Math.max(320, Math.floor((srcW * scale) / 2) * 2);
    this.recHeight = Math.max(240, Math.floor((srcH * scale) / 2) * 2);

    this.compCanvas = document.createElement("canvas");
    this.compCanvas.width = this.recWidth;
    this.compCanvas.height = this.recHeight;
    this.compCtx = this.compCanvas.getContext("2d");

    if (!this.compCtx) {
      throw new Error("Could not initialize video compositing canvas.");
    }
    if (typeof this.compCanvas.captureStream !== "function") {
      throw new Error("Canvas captureStream() is not supported on this platform.");
    }

    const paintFrame = () => {
      if (!this.compCtx) return;
      const w = this.recWidth;
      const h = this.recHeight;
      this.compCtx.fillStyle = bgColor;
      this.compCtx.fillRect(0, 0, w, h);

      const live = getSourceCanvas();
      if (live && live.width > 0 && live.height > 0) {
        const fit = Math.min(w / live.width, h / live.height);
        const dw = live.width * fit;
        const dh = live.height * fit;
        const dx = (w - dw) * 0.5;
        const dy = (h - dh) * 0.5;
        this.compCtx.drawImage(live, dx, dy, dw, dh);
      }
    };

    // Draw initial frame immediately before capturing stream
    paintFrame();

    const canvasStream = this.compCanvas.captureStream(fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    this.hasAudio = false;

    if (
      options?.includeAudio !== false &&
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    ) {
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
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        for (const audioTrack of this.micStream.getAudioTracks()) {
          tracks.push(audioTrack);
          this.hasAudio = true;
        }
        // Attach lightweight analyser for live recording VU indicator
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx && this.hasAudio) {
          this.levelCtx = new AudioCtx();
          const srcNode = this.levelCtx.createMediaStreamSource(this.micStream);
          this.levelAnalyser = this.levelCtx.createAnalyser();
          this.levelAnalyser.fftSize = 64;
          this.levelAnalyser.smoothingTimeConstant = 0.7;
          srcNode.connect(this.levelAnalyser);
          this.levelData = new Uint8Array(this.levelAnalyser.frequencyBinCount);
        }
        // Optional live headphone monitoring during recording
        if (options?.monitorToHeadphones && this.hasAudio) {
          this.monitorAudioEl = document.createElement("audio");
          this.monitorAudioEl.srcObject = this.micStream;
          this.monitorAudioEl.volume = 0.85;
          await applyAudioOutputSink(this.monitorAudioEl, options.monitorOutputDeviceId ?? "default");
          try {
            await this.monitorAudioEl.play();
          } catch {
            // ignore autoplay restrictions
          }
        }
      } catch {
        // Microphone denied or absent — continue with video-only capture
        this.micStream = null;
        this.hasAudio = false;
      }
    }

    this.combinedStream = new MediaStream(tracks);

    const preferredTypes = this.hasAudio
      ? [
          "video/webm;codecs=vp9,opus",
          "video/webm;codecs=vp8,opus",
          "video/webm",
          "video/mp4",
        ]
      : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];

    const mimeType =
      typeof MediaRecorder.isTypeSupported === "function"
        ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? ""
        : "";

    this.chunks = [];
    this.startMs = Date.now();
    this.recorder = mimeType
      ? new MediaRecorder(this.combinedStream, {
          mimeType,
          videoBitsPerSecond: 3_500_000,
        })
      : new MediaRecorder(this.combinedStream);

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.recorder.start(500);

    // Pump frames on an interval so audio-only speech moments still keep smooth video timing
    const intervalMs = Math.max(16, Math.round(1000 / fps));
    this.pumpHandle = window.setInterval(paintFrame, intervalMs);

    return {
      hasAudio: this.hasAudio,
      mimeType: this.recorder.mimeType || mimeType || "video/webm",
    };
  }

  /**
   * Stops the active recording and returns encoded bytes ready to write into the vault.
   */
  async stop(): Promise<CompletedVideoRecording | null> {
    const rec = this.recorder;
    if (!rec) return null;

    const durationMs = Math.max(100, Date.now() - this.startMs);
    const mimeType = rec.mimeType || "video/webm";
    const recordedAudio = this.hasAudio;
    const width = this.recWidth;
    const height = this.recHeight;

    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      if (rec.state !== "inactive") {
        rec.stop();
      } else {
        resolve();
      }
    });

    const blob = new Blob(this.chunks, { type: mimeType });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extension = mimeType.includes("mp4") ? "mp4" : "webm";

    this.cleanup();

    return {
      bytes,
      mimeType,
      extension,
      durationMs,
      hasAudio: recordedAudio,
      width,
      height,
    };
  }

  destroy(): void {
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanup();
  }

  private cleanup(): void {
    if (this.pumpHandle !== null) {
      window.clearInterval(this.pumpHandle);
      this.pumpHandle = null;
    }
    if (this.monitorAudioEl) {
      this.monitorAudioEl.pause();
      this.monitorAudioEl.srcObject = null;
      this.monitorAudioEl = null;
    }
    if (this.levelCtx) {
      void this.levelCtx.close();
      this.levelCtx = null;
    }
    this.levelAnalyser = null;
    this.levelData = null;
    if (this.combinedStream) {
      for (const track of this.combinedStream.getTracks()) {
        track.stop();
      }
      this.combinedStream = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    this.recorder = null;
    this.compCanvas = null;
    this.compCtx = null;
    this.chunks = [];
    this.hasAudio = false;
  }
}
