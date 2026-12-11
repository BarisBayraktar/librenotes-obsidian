/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Lossless recording: microphone samples written as uncompressed PCM WAV (RIFF), mono.
 * 24-bit by default, which keeps the capture's full resolution and plays in every browser.
 */
export function encodeWav(chunks: readonly Float32Array[], sampleRate: number, bitsPerSample: 16 | 24 = 24): Uint8Array {
  const frames = chunks.reduce((n, c) => n + c.length, 0);
  const bytesPerSample = bitsPerSample / 8;
  const dataBytes = frames * bytesPerSample;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };

  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // byte rate
  view.setUint16(32, bytesPerSample, true); // block align
  view.setUint16(34, bitsPerSample, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);

  let o = 44;
  const max = bitsPerSample === 24 ? 0x7fffff : 0x7fff;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      const v = Math.round(s < 0 ? s * (max + 1) : s * max);
      if (bitsPerSample === 16) {
        view.setInt16(o, v, true);
        o += 2;
      } else {
        out[o] = v & 0xff;
        out[o + 1] = (v >> 8) & 0xff;
        out[o + 2] = (v >> 16) & 0xff;
        o += 3;
      }
    }
  }
  return out;
}
