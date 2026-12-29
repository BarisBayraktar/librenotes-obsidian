/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { App, Modal, Notice } from "obsidian";
import {
  applyAudioOutputSink,
  enumerateAudioDevices,
  LiveMicMonitor,
  playHeadphoneTestTone,
  type AudioDeviceOption,
} from "../audio/AudioDeviceManager";
import { appendIcon } from "./Icons";

export type RecordingMode = "video" | "audio" | "lossless";

export interface RecordingStudioConfig {
  mode: RecordingMode;
  includeAudio: boolean;
  micDeviceId: string;
  outputDeviceId: string;
  monitorDuringRecording: boolean;
}

/**
 * Recording Setup & Live Preview Modal:
 * - Live canvas video preview
 * - Microphone selector + real-time 16-bar VU audio meter
 * - Headphone / audio output selector + Test Tone + Live Sidetone Monitor
 */
export class RecordingStudioModal extends Modal {
  private mode: RecordingMode;
  private micDeviceId: string;
  private outputDeviceId: string;
  private includeAudio = true;
  private previewMonitorOn = false;
  private monitorDuringRecording: boolean;

  private inputs: AudioDeviceOption[] = [];
  private outputs: AudioDeviceOption[] = [];
  private supportsOutputSelection = false;
  private permissionGranted = false;

  private readonly micMonitor = new LiveMicMonitor();
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewPumpHandle: number | null = null;
  private meterRafId: number | null = null;
  private meterBars: HTMLElement[] = [];
  private micStatusEl: HTMLElement | null = null;
  private micSelectEl: HTMLSelectElement | null = null;
  private outSelectEl: HTMLSelectElement | null = null;
  private closed = false;
  private started = false;
  /** Only the newest microphone start may report its result */
  private monitorRun = 0;

  constructor(
    app: App,
    private readonly getSourceCanvas: () => HTMLCanvasElement | null,
    initial: {
      mode?: RecordingMode;
      micDeviceId?: string;
      outputDeviceId?: string;
      monitorDuringRecording?: boolean;
    },
    private readonly onStart: (config: RecordingStudioConfig) => void,
  ) {
    super(app);
    this.mode = initial.mode ?? "video";
    this.micDeviceId = initial.micDeviceId ?? "default";
    this.outputDeviceId = initial.outputDeviceId ?? "default";
    this.monitorDuringRecording = initial.monitorDuringRecording ?? false;
  }

  onOpen(): void {
    this.closed = false;
    this.started = false;
    this.micMonitor.onInputEnded = () => {
      if (!this.closed) this.micStatusEl?.setText("Microphone disconnected. Reconnect it and press Refresh.");
    };
    this.renderShell();
    void this.loadDevicesAndStartPreview(true);
  }

  onClose(): void {
    this.closed = true;
    if (this.previewPumpHandle !== null) {
      window.clearInterval(this.previewPumpHandle);
      this.previewPumpHandle = null;
    }
    if (this.meterRafId !== null) {
      window.cancelAnimationFrame(this.meterRafId);
      this.meterRafId = null;
    }
    this.micMonitor.stop();
    this.contentEl.empty();
  }

  private renderShell(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.addClass("ln-rec-studio-modal");

    // Header
    const head = contentEl.createDiv({ cls: "ln-rec-modal-head" });
    const titleWrap = head.createDiv({ cls: "ln-rec-modal-title" });
    appendIcon(titleWrap, this.mode === "video" ? "video" : "mic", 18);
    titleWrap.createEl("h2", { text: "Recording Studio & Device Preview" });

    // Mode Switcher (Lecture Video vs Ink-Synced Audio)
    const modeRow = contentEl.createDiv({ cls: "ln-rec-mode-row" });
    const vidModeBtn = modeRow.createEl("button", {
      cls: `ln-rec-mode-btn ${this.mode === "video" ? "is-active" : ""}`,
      attr: { type: "button" },
    });
    appendIcon(vidModeBtn, "video", 14);
    vidModeBtn.createSpan({ text: "Lecture Video (Canvas + Mic)" });
    vidModeBtn.addEventListener("click", () => {
      if (this.mode === "video") return;
      this.mode = "video";
      this.renderShell();
      this.populateDeviceSelects();
      void this.restartMicMonitor();
      this.startCanvasPreviewPump();
      this.startMeterLoop();
    });

    const audModeBtn = modeRow.createEl("button", {
      cls: `ln-rec-mode-btn ${this.mode === "audio" ? "is-active" : ""}`,
      attr: { type: "button" },
    });
    appendIcon(audModeBtn, "mic", 14);
    audModeBtn.createSpan({ text: "Audio Only (Ink-Synced)" });
    audModeBtn.addEventListener("click", () => {
      if (this.mode === "audio") return;
      this.mode = "audio";
      this.includeAudio = true;
      this.renderShell();
      this.populateDeviceSelects();
      void this.restartMicMonitor();
      this.startMeterLoop();
    });

    const losslessBtn = modeRow.createEl("button", {
      cls: `ln-rec-mode-btn ${this.mode === "lossless" ? "is-active" : ""}`,
      attr: { type: "button", title: "Vector ink replay + uncompressed 24-bit WAV" },
    });
    appendIcon(losslessBtn, "sparkles", 14);
    losslessBtn.createSpan({ text: "Lossless (Ink Replay + WAV)" });
    losslessBtn.addEventListener("click", () => {
      if (this.mode === "lossless") return;
      this.mode = "lossless";
      this.includeAudio = true;
      this.renderShell();
      this.populateDeviceSelects();
      void this.restartMicMonitor();
      this.startMeterLoop();
    });

    if (this.mode === "lossless") {
      contentEl.createDiv({
        cls: "ln-rec-lossless-note",
        text: "Nothing is compressed. Your board is recorded as vector ink and replayed stroke by stroke, sharp at any zoom, turning pages where you did. Your voice is saved as raw 24-bit WAV, with no noise suppression or auto gain (about 8.6 MB per minute).",
      });
    }

    // Live Canvas Video Preview (shown in video mode)
    if (this.mode === "video") {
      const previewWrap = contentEl.createDiv({ cls: "ln-rec-video-preview-wrap" });
      this.previewCanvas = previewWrap.createEl("canvas", { cls: "ln-rec-video-preview-canvas" });
      this.previewCanvas.width = 480;
      this.previewCanvas.height = 270;

      const badge = previewWrap.createDiv({ cls: "ln-rec-preview-badge" });
      badge.createSpan({ cls: "ln-rec-preview-dot" });
      badge.createSpan({ text: "LIVE BOARD PREVIEW · 30 FPS · OFFLINE WEBM" });
    } else {
      this.previewCanvas = null;
    }

    // ─── Microphone Section + Real-Time VU Meter ────────────────────────────
    const micCard = contentEl.createDiv({ cls: "ln-rec-device-card" });
    const micTop = micCard.createDiv({ cls: "ln-rec-device-head" });
    const micLbl = micTop.createDiv({ cls: "ln-rec-device-lbl" });
    appendIcon(micLbl, "mic", 15);
    micLbl.createSpan({ text: "Microphone (Input)" });

    const refreshBtn = micTop.createEl("button", {
      cls: "ln-rec-mini-btn",
      attr: { type: "button", title: "Refresh connected microphones & headphones" },
    });
    appendIcon(refreshBtn, "refresh", 12);
    refreshBtn.createSpan({ text: "Refresh" });
    refreshBtn.addEventListener("click", () => {
      void this.loadDevicesAndStartPreview(true);
    });

    this.micSelectEl = micCard.createEl("select", { cls: "ln-rec-select" });
    this.micSelectEl.addEventListener("change", () => {
      const val = this.micSelectEl?.value ?? "default";
      if (val === "__none__") {
        this.includeAudio = false;
        this.micMonitor.stop();
        if (this.micStatusEl) this.micStatusEl.setText("Video only (microphone muted)");
      } else {
        this.includeAudio = true;
        this.micDeviceId = val;
        void this.restartMicMonitor();
      }
    });

    // Live 16-bar VU Meter Preview
    const meterWrap = micCard.createDiv({ cls: "ln-rec-meter-wrap" });
    const barsRow = meterWrap.createDiv({ cls: "ln-rec-meter-bars" });
    this.meterBars = [];
    for (let i = 0; i < 16; i++) {
      const bar = barsRow.createDiv({ cls: "ln-rec-meter-bar" });
      this.meterBars.push(bar);
    }
    this.micStatusEl = meterWrap.createDiv({
      cls: "ln-rec-meter-status",
      text: "Checking microphone...",
    });

    // ─── Headphones / Audio Output Section + Test & Monitor ─────────────────
    const outCard = contentEl.createDiv({ cls: "ln-rec-device-card" });
    const outTop = outCard.createDiv({ cls: "ln-rec-device-head" });
    const outLbl = outTop.createDiv({ cls: "ln-rec-device-lbl" });
    appendIcon(outLbl, "headphones", 15);
    outLbl.createSpan({ text: "Headphones / Speaker (Output)" });

    const outBtns = outTop.createDiv({ cls: "ln-rec-out-actions" });

    const testBtn = outBtns.createEl("button", {
      cls: "ln-rec-mini-btn",
      attr: { type: "button", title: "Play a short chime to verify selected headphones" },
    });
    testBtn.createSpan({ text: "Test Sound" });
    testBtn.addEventListener("click", () => {
      void playHeadphoneTestTone(this.outputDeviceId);
      new Notice("Playing headphone test tone...");
    });

    const monitorBtn = outBtns.createEl("button", {
      cls: `ln-rec-mini-btn ${this.previewMonitorOn ? "is-active" : ""}`,
      attr: {
        type: "button",
        title: "Hear your live microphone through the selected headphones (use headphones to avoid echo)",
      },
    });
    monitorBtn.createSpan({ text: this.previewMonitorOn ? "Monitor ON" : "Monitor Mic" });
    monitorBtn.addEventListener("click", () => {
      this.previewMonitorOn = !this.previewMonitorOn;
      monitorBtn.toggleClass("is-active", this.previewMonitorOn);
      monitorBtn.setText(this.previewMonitorOn ? "Monitor ON" : "Monitor Mic");
      void this.micMonitor.setMonitorToHeadphones(this.previewMonitorOn);
    });

    this.outSelectEl = outCard.createEl("select", { cls: "ln-rec-select" });
    this.outSelectEl.addEventListener("change", () => {
      this.outputDeviceId = this.outSelectEl?.value ?? "default";
      void this.micMonitor.setOutputDevice(this.outputDeviceId);
    });

    // Keep headphone monitoring while recording checkbox (video mode)
    if (this.mode === "video") {
      const monRow = outCard.createEl("label", { cls: "ln-rec-check-row" });
      const chk = monRow.createEl("input", { attr: { type: "checkbox" } });
      chk.checked = this.monitorDuringRecording;
      chk.addEventListener("change", () => {
        this.monitorDuringRecording = chk.checked;
      });
      monRow.createSpan({
        text: "Keep headphone sidetone monitor active while recording",
      });
    }

    // Footer Actions
    const footer = contentEl.createDiv({ cls: "ln-rec-modal-footer" });
    const cancelBtn = footer.createEl("button", {
      cls: "ln-rec-cancel-btn",
      text: "Cancel",
      attr: { type: "button" },
    });
    cancelBtn.addEventListener("click", () => this.close());

    const startBtn = footer.createEl("button", {
      cls: "ln-rec-start-btn",
      attr: { type: "button" },
    });
    startBtn.createSpan({ cls: "ln-rec-dot" });
    startBtn.createSpan({
      text: this.mode === "video" ? "Start Video Recording" : this.mode === "lossless" ? "Start Lossless Recording" : "Start Audio Recording",
    });
    startBtn.addEventListener("click", () => {
      if (this.started) return; // double-click
      this.started = true;
      const cfg: RecordingStudioConfig = {
        mode: this.mode,
        includeAudio: this.mode !== "video" ? true : this.includeAudio,
        micDeviceId: this.micDeviceId,
        outputDeviceId: this.outputDeviceId,
        monitorDuringRecording: this.monitorDuringRecording,
      };
      this.close();
      this.onStart(cfg);
    });

    this.startCanvasPreviewPump();
    this.startMeterLoop();
  }

  private async loadDevicesAndStartPreview(requestPermission: boolean): Promise<void> {
    const res = await enumerateAudioDevices(requestPermission);
    if (this.closed) return;
    this.inputs = res.inputs;
    this.outputs = res.outputs;
    this.supportsOutputSelection = res.supportsOutputSelection;
    this.permissionGranted = res.permissionGranted;

    this.populateDeviceSelects();
    await this.restartMicMonitor();
  }

  private populateDeviceSelects(): void {
    if (this.micSelectEl) {
      this.micSelectEl.empty();
      if (this.mode === "video") {
        this.micSelectEl.createEl("option", {
          value: "__none__",
          text: "No Microphone (Canvas Video Only)",
        });
      }
      if (this.inputs.length === 0) {
        this.micSelectEl.createEl("option", {
          value: "default",
          text: "System Default Microphone",
        });
      } else {
        for (const dev of this.inputs) {
          this.micSelectEl.createEl("option", {
            value: dev.deviceId,
            text: dev.label,
          });
        }
      }
      if (!this.includeAudio && this.mode === "video") {
        this.micSelectEl.value = "__none__";
      } else if (this.inputs.some((d) => d.deviceId === this.micDeviceId)) {
        this.micSelectEl.value = this.micDeviceId;
      } else if (this.inputs.length > 0) {
        this.micDeviceId = this.inputs[0].deviceId;
        this.micSelectEl.value = this.micDeviceId;
      } else {
        this.micSelectEl.value = "default";
      }
    }

    if (this.outSelectEl) {
      this.outSelectEl.empty();
      if (this.outputs.length === 0) {
        this.outSelectEl.createEl("option", {
          value: "default",
          text: this.supportsOutputSelection
            ? "System Default Headphones / Speaker"
            : "System Default Output (OS Controlled)",
        });
      } else {
        for (const dev of this.outputs) {
          this.outSelectEl.createEl("option", {
            value: dev.deviceId,
            text: dev.label,
          });
        }
      }
      if (this.outputs.some((d) => d.deviceId === this.outputDeviceId)) {
        this.outSelectEl.value = this.outputDeviceId;
      } else if (this.outputs.length > 0) {
        this.outputDeviceId = this.outputs[0].deviceId;
        this.outSelectEl.value = this.outputDeviceId;
      } else {
        this.outputDeviceId = "default";
        this.outSelectEl.value = "default";
      }
    }
  }

  private async restartMicMonitor(): Promise<void> {
    if (this.closed) return;
    const run = ++this.monitorRun;
    if (!this.includeAudio && this.mode === "video") {
      this.micMonitor.stop();
      if (this.micStatusEl) this.micStatusEl.setText("Video only (microphone muted)");
      return;
    }
    const ok = await this.micMonitor.start(
      this.micDeviceId,
      this.outputDeviceId,
      this.previewMonitorOn,
    );
    if (run !== this.monitorRun || this.closed) return;
    if (this.micStatusEl) {
      if (ok) {
        this.micStatusEl.setText(
          this.permissionGranted
            ? "Live mic preview active — speak to test level"
            : "Mic active — speak to test level",
        );
      } else {
        this.micStatusEl.setText("Microphone unavailable or permission denied");
      }
    }
  }

  private startCanvasPreviewPump(): void {
    if (this.previewPumpHandle !== null) {
      window.clearInterval(this.previewPumpHandle);
      this.previewPumpHandle = null;
    }
    if (!this.previewCanvas) return;

    const paint = () => {
      if (!this.previewCanvas) return;
      const ctx = this.previewCanvas.getContext("2d");
      if (!ctx) return;
      const w = this.previewCanvas.width;
      const h = this.previewCanvas.height;
      ctx.fillStyle = "#0b0d12";
      ctx.fillRect(0, 0, w, h);

      const src = this.getSourceCanvas();
      if (src && src.width > 0 && src.height > 0) {
        const fit = Math.min(w / src.width, h / src.height);
        const dw = src.width * fit;
        const dh = src.height * fit;
        ctx.drawImage(src, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      }
    };

    paint();
    this.previewPumpHandle = window.setInterval(paint, 66);
  }

  private startMeterLoop(): void {
    if (this.meterRafId !== null) {
      window.cancelAnimationFrame(this.meterRafId);
      this.meterRafId = null;
    }

    const tick = () => {
      const { bars } = this.micMonitor.sampleLevels(this.meterBars.length);
      for (let i = 0; i < this.meterBars.length; i++) {
        const val = bars[i] ?? 0;
        const pct = Math.max(8, Math.round(val * 100));
        const el = this.meterBars[i];
        el.style.height = `${pct}%`;
        el.toggleClass("is-hot", val > 0.78);
        el.toggleClass("is-mid", val > 0.42 && val <= 0.78);
      }
      this.meterRafId = window.requestAnimationFrame(tick);
    };

    this.meterRafId = window.requestAnimationFrame(tick);
  }
}

/**
 * Post-Recording Preview Modal:
 * Lets the user watch/listen to their freshly saved recording right away through
 * their chosen headphones, inspect file size/duration/path, or discard it cleanly.
 */
export class RecordingPreviewModal extends Modal {
  private objectUrl: string | null = null;
  private mediaEl: HTMLMediaElement | null = null;
  private outputDeviceId: string;

  constructor(
    app: App,
    private readonly payload: {
      kind: "video" | "audio";
      bytes: Uint8Array;
      mimeType: string;
      vaultPath: string;
      durationLabel: string;
      initialOutputDeviceId: string;
      onDiscard?: () => Promise<void>;
      /** Called once the preview is closed (kept or discarded) */
      onClosed?: () => void;
    },
  ) {
    super(app);
    this.outputDeviceId = payload.initialOutputDeviceId || "default";
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ln-modal");
    contentEl.addClass("ln-rec-preview-modal");

    const head = contentEl.createDiv({ cls: "ln-rec-modal-head" });
    const titleWrap = head.createDiv({ cls: "ln-rec-modal-title" });
    appendIcon(titleWrap, this.payload.kind === "video" ? "video" : "headphones", 18);
    titleWrap.createEl("h2", {
      text: this.payload.kind === "video" ? "Lecture Video Preview" : "Audio Recording Preview",
    });

    // The Blob takes its own copy, so no second one is made here
    const blob = new Blob([this.payload.bytes as Uint8Array<ArrayBuffer>], {
      type: this.payload.mimeType || (this.payload.kind === "video" ? "video/webm" : "audio/webm"),
    });
    this.objectUrl = URL.createObjectURL(blob);

    const playerWrap = contentEl.createDiv({ cls: "ln-rec-player-wrap" });
    if (this.payload.kind === "video") {
      const video = playerWrap.createEl("video", {
        cls: "ln-rec-player-video",
        attr: { controls: "true", playsinline: "true" },
      });
      video.src = this.objectUrl;
      this.mediaEl = video;
    } else {
      const audio = playerWrap.createEl("audio", {
        cls: "ln-rec-player-audio",
        attr: { controls: "true" },
      });
      audio.src = this.objectUrl;
      this.mediaEl = audio;
    }

    void applyAudioOutputSink(this.mediaEl, this.outputDeviceId);

    // Headphone output switcher right inside preview player
    const outRow = contentEl.createDiv({ cls: "ln-rec-preview-out-row" });
    const outLbl = outRow.createDiv({ cls: "ln-rec-device-lbl" });
    appendIcon(outLbl, "headphones", 14);
    outLbl.createSpan({ text: "Playback Headphones" });
    const outSelect = outRow.createEl("select", { cls: "ln-rec-select ln-rec-select-compact" });
    outSelect.createEl("option", { value: "default", text: "System Default Headphones / Speaker" });
    outSelect.addEventListener("change", () => {
      this.outputDeviceId = outSelect.value;
      void applyAudioOutputSink(this.mediaEl, this.outputDeviceId);
    });

    void enumerateAudioDevices(false).then((res) => {
      if (res.outputs.length === 0) return;
      outSelect.empty();
      for (const dev of res.outputs) {
        outSelect.createEl("option", { value: dev.deviceId, text: dev.label });
      }
      if (res.outputs.some((d) => d.deviceId === this.outputDeviceId)) {
        outSelect.value = this.outputDeviceId;
      }
    });

    // Metadata summary
    const sizeKb = this.payload.bytes.byteLength / 1024;
    const sizeText = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(2)} MB` : `${Math.round(sizeKb)} KB`;
    const metaBox = contentEl.createDiv({ cls: "ln-rec-meta-box" });
    metaBox.createDiv({
      cls: "ln-rec-meta-line",
      text: `Duration: ${this.payload.durationLabel}  ·  Size: ${sizeText}`,
    });
    metaBox.createDiv({
      cls: "ln-rec-meta-path",
      text: `Saved to: ${this.payload.vaultPath}`,
    });

    // Footer actions
    const footer = contentEl.createDiv({ cls: "ln-rec-modal-footer" });
    if (this.payload.onDiscard) {
      const discardBtn = footer.createEl("button", {
        cls: "ln-rec-discard-btn",
        attr: { type: "button" },
      });
      appendIcon(discardBtn, "trash", 14);
      discardBtn.createSpan({ text: "Discard & Delete" });
      discardBtn.addEventListener("click", () => void (async () => {
        if (this.mediaEl) this.mediaEl.pause();
        try {
          await this.payload.onDiscard?.();
          new Notice("Recording discarded and removed from vault.");
        } catch (err) {
          new Notice(`Could not delete recording: ${err instanceof Error ? err.message : String(err)}`);
        }
        this.close();
      })());
    }

    const keepBtn = footer.createEl("button", {
      cls: "ln-rec-keep-btn",
      attr: { type: "button" },
    });
    appendIcon(keepBtn, "check", 14);
    keepBtn.createSpan({ text: "Keep & Close" });
    keepBtn.addEventListener("click", () => this.close());
  }

  onClose(): void {
    if (this.mediaEl) {
      this.mediaEl.pause();
      this.mediaEl.src = "";
      this.mediaEl = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.contentEl.empty();
    this.payload.onClosed?.();
  }
}
