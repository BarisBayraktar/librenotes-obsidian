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
  return wavFromPcm(
    chunks.map((c) => floatToPcm(c, bitsPerSample)),
    sampleRate,
    bitsPerSample,
  );
}

/** Little-endian PCM for one block of samples, so a recording is held in its final format only. */
export function floatToPcm(samples: Float32Array, bitsPerSample: 16 | 24 = 24): Uint8Array {
  const out = new Uint8Array(samples.length * (bitsPerSample / 8));
  const view = new DataView(out.buffer);
  const max = bitsPerSample === 24 ? 0x7fffff : 0x7fff;
  let o = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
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
  return out;
}

/**
 * Builds the WAV file from PCM blocks. With `release`, each block is freed as soon as it is in the
 * file (the array is emptied), so a long recording is not held twice. Release only blocks that
 * nothing else reads.
 */
export function wavFromPcm(
  blocks: Uint8Array[],
  sampleRate: number,
  bitsPerSample: 16 | 24 = 24,
  release = false,
): Uint8Array {
  const bytesPerSample = bitsPerSample / 8;
  const dataBytes = blocks.reduce((n, b) => n + b.length, 0);
  // Allocated before anything is released: if this throws, the recording is still whole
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
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    out.set(block, o);
    o += block.length;
    if (release) {
      // transfer() returns the memory at once; older WebViews leave it to the garbage collector
      (block.buffer as ArrayBuffer & { transfer?: (length: number) => ArrayBuffer }).transfer?.(0);
      blocks[i] = new Uint8Array(0);
    }
  }
  if (release) blocks.length = 0;
  return out;
}
