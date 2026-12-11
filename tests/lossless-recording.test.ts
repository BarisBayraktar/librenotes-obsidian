import { describe, expect, it } from "vitest";
import { encodeWav } from "../src/audio/WavEncoder";

describe("lossless WAV encoder", () => {
  it("writes a valid 24-bit mono PCM header and exact samples", () => {
    const wav = encodeWav([new Float32Array([0, 1, -1]), new Float32Array([0.5])], 48000, 24);
    const v = new DataView(wav.buffer);
    const text = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect(text(0)).toBe("RIFF");
    expect(text(8)).toBe("WAVE");
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint16(34, true)).toBe(24);
    expect(v.getUint32(40, true)).toBe(4 * 3);
    expect(wav.length).toBe(44 + 12);
    const s24 = (i: number) => {
      const o = 44 + i * 3;
      const u = wav[o] | (wav[o + 1] << 8) | (wav[o + 2] << 16);
      return u & 0x800000 ? u - 0x1000000 : u;
    };
    expect([s24(0), s24(1), s24(2), s24(3)]).toEqual([0, 0x7fffff, -0x800000, Math.round(0.5 * 0x7fffff)]);
  });

  it("clips out-of-range samples and supports 16-bit", () => {
    const wav = encodeWav([new Float32Array([2, -2])], 44100, 16);
    const v = new DataView(wav.buffer);
    expect(v.getInt16(44, true)).toBe(32767);
    expect(v.getInt16(46, true)).toBe(-32768);
    expect(v.getUint32(28, true)).toBe(44100 * 2);
  });
});
