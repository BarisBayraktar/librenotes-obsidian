/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: "audioinput" | "audiooutput";
}

export interface EnumeratedAudioDevices {
  inputs: AudioDeviceOption[];
  outputs: AudioDeviceOption[];
  supportsOutputSelection: boolean;
  permissionGranted: boolean;
}

type SinkCapableMediaElement = HTMLMediaElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

/**
 * Checks whether the current runtime (Electron/Chromium/WebView) supports
 * routing HTMLMediaElement output to a specific headphone/speaker device.
 */
export function supportsAudioOutputSelection(): boolean {
  if (typeof document === "undefined") return false;
  const probe = createEl("audio") as SinkCapableMediaElement;
  return typeof probe.setSinkId === "function";
}

/**
 * Routes an `<audio>` or `<video>` element to the chosen headphone/speaker device ID.
 * Falls back safely to system default if unsupported or device disconnected.
 */
export async function applyAudioOutputSink(
  mediaEl: HTMLMediaElement | null,
  deviceId: string,
): Promise<boolean> {
  if (!mediaEl) return false;
  const sinkEl = mediaEl as SinkCapableMediaElement;
  if (typeof sinkEl.setSinkId !== "function") return false;
  try {
    await sinkEl.setSinkId(deviceId || "default");
    return true;
  } catch {
    return false;
  }
}

/**
 * Lists local microphones (`audioinput`) and headphones/speakers (`audiooutput`)
 * completely offline. Optionally requests microphone permission so OS device labels
 * appear instead of generic placeholders.
 */
export async function enumerateAudioDevices(
  requestPermission = false,
): Promise<EnumeratedAudioDevices> {
  const supportsOut = supportsAudioOutputSelection();
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return {
      inputs: [],
      outputs: [],
      supportsOutputSelection: supportsOut,
      permissionGranted: false,
    };
  }

  let permissionGranted = false;
  if (requestPermission && typeof navigator.mediaDevices.getUserMedia === "function") {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionGranted = true;
      for (const track of tempStream.getTracks()) {
        track.stop();
      }
    } catch {
      permissionGranted = false;
    }
  }

  let rawDevices: MediaDeviceInfo[];
  try {
    rawDevices = await navigator.mediaDevices.enumerateDevices();
  } catch {
    rawDevices = [];
  }

  const inputs: AudioDeviceOption[] = [];
  const outputs: AudioDeviceOption[] = [];
  let inIdx = 1;
  let outIdx = 1;

  for (const dev of rawDevices) {
    if (dev.kind === "audioinput") {
      if (dev.label) permissionGranted = true;
      inputs.push({
        deviceId: dev.deviceId,
        label: dev.label || (dev.deviceId === "default" ? "System Default Microphone" : `Microphone ${inIdx}`),
        kind: "audioinput",
      });
      inIdx++;
    } else if (dev.kind === "audiooutput") {
      outputs.push({
        deviceId: dev.deviceId,
        label:
          dev.label ||
          (dev.deviceId === "default" ? "System Default Headphones / Speaker" : `Audio Output ${outIdx}`),
        kind: "audiooutput",
      });
      outIdx++;
    }
  }

  return {
    inputs,
    outputs,
    supportsOutputSelection: supportsOut,
    permissionGranted,
  };
}

/**
 * Plays a gentle two-note chime directly to the selected headphone/output device
 * so the user can verify their headphones before recording.
 */
export async function playHeadphoneTestTone(outputDeviceId: string): Promise<void> {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  const dest = ctx.createMediaStreamDestination();
  const gain = ctx.createGain();
  gain.connect(dest);

  const now = ctx.currentTime;
  const playNote = (freq: number, startOffset: number, dur: number) => {
    const osc = ctx.createOscillator();
    const noteGain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + startOffset);
    noteGain.gain.setValueAtTime(0.0001, now + startOffset);
    noteGain.gain.exponentialRampToValueAtTime(0.16, now + startOffset + 0.03);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
    osc.connect(noteGain);
    noteGain.connect(gain);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + dur + 0.02);
  };

  playNote(523.25, 0, 0.22); // C5
  playNote(659.25, 0.16, 0.3); // E5

  const audioEl = createEl("audio");
  audioEl.srcObject = dest.stream;
  audioEl.volume = 0.85;
  await applyAudioOutputSink(audioEl, outputDeviceId);

  try {
    await audioEl.play();
  } catch {
    // Fallback to direct ctx.destination if media element autoplay is blocked
    gain.connect(ctx.destination);
  }

  window.setTimeout(() => {
    audioEl.pause();
    audioEl.srcObject = null;
    for (const track of dest.stream.getTracks()) {
      track.stop();
    }
    void ctx.close();
  }, 650);
}

/**
 * Live Microphone Level Meter & Optional Headphone Sidetone Monitor.
 * Used in RecordingStudioModal before recording starts so the user can test
 * their microphone level and optionally hear themselves through chosen headphones.
 */
export class LiveMicMonitor {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private monitorAudioEl: HTMLAudioElement | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private monitorEnabled = false;
  private outputDeviceId = "default";
  /** Bumped by every start and stop, so a microphone granted too late is released again */
  private generation = 0;
  /** Called when the microphone goes away while the meter is running */
  onInputEnded: (() => void) | null = null;

  async start(inputDeviceId: string, outputDeviceId: string, monitorToHeadphones: boolean): Promise<boolean> {
    this.stop();
    const generation = this.generation;
    this.outputDeviceId = outputDeviceId || "default";
    this.monitorEnabled = monitorToHeadphones;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      return false;
    }

    const audioConstraints: MediaTrackConstraints =
      inputDeviceId && inputDeviceId !== "default"
        ? {
            deviceId: { ideal: inputDeviceId },
            echoCancellation: true,
            noiseSuppression: true,
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
          };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch {
      return false;
    }
    if (generation !== this.generation) {
      for (const track of stream.getTracks()) track.stop();
      return false;
    }
    this.stream = stream;
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", () => {
        if (this.stream !== stream) return;
        this.stop();
        this.onInputEnded?.();
      });
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx && this.stream) {
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.72;
      source.connect(this.analyser);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    }

    await this.syncHeadphoneMonitor();
    return generation === this.generation;
  }

  async setMonitorToHeadphones(enabled: boolean): Promise<void> {
    this.monitorEnabled = enabled;
    await this.syncHeadphoneMonitor();
  }

  async setOutputDevice(outputDeviceId: string): Promise<void> {
    this.outputDeviceId = outputDeviceId || "default";
    if (this.monitorAudioEl) {
      await applyAudioOutputSink(this.monitorAudioEl, this.outputDeviceId);
    }
  }

  /**
   * Returns normalized RMS level (0..1) and 16 visual meter bars (0..1).
   */
  sampleLevels(barCount = 16): { level: number; bars: number[] } {
    if (!this.analyser || !this.dataArray) {
      return { level: 0, bars: new Array<number>(barCount).fill(0) };
    }
    this.analyser.getByteFrequencyData(this.dataArray);
    const len = this.dataArray.length;
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += this.dataArray[i];
    }
    const avg = len > 0 ? sum / (len * 255) : 0;
    const level = Math.min(1, avg * 2.2);

    const bars: number[] = [];
    const usable = Math.max(barCount, Math.floor(len * 0.75));
    const step = usable / barCount;
    for (let b = 0; b < barCount; b++) {
      const start = Math.floor(b * step);
      const end = Math.max(start + 1, Math.floor((b + 1) * step));
      let peak = 0;
      for (let j = start; j < end && j < len; j++) {
        if (this.dataArray[j] > peak) peak = this.dataArray[j];
      }
      bars.push(Math.min(1, (peak / 255) * 1.35));
    }
    return { level, bars };
  }

  stop(): void {
    this.generation++;
    if (this.monitorAudioEl) {
      this.monitorAudioEl.pause();
      this.monitorAudioEl.srcObject = null;
      this.monitorAudioEl = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.analyser = null;
    this.dataArray = null;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  private async syncHeadphoneMonitor(): Promise<void> {
    if (!this.monitorEnabled || !this.stream) {
      if (this.monitorAudioEl) {
        this.monitorAudioEl.pause();
        this.monitorAudioEl.srcObject = null;
        this.monitorAudioEl = null;
      }
      return;
    }

    if (!this.monitorAudioEl) {
      this.monitorAudioEl = createEl("audio");
      this.monitorAudioEl.srcObject = this.stream;
      this.monitorAudioEl.volume = 0.85;
    }
    await applyAudioOutputSink(this.monitorAudioEl, this.outputDeviceId);
    try {
      await this.monitorAudioEl?.play();
    } catch {
      // Ignore autoplay errors
    }
  }
}
