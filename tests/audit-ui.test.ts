import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioSyncEngine } from "../src/audio/AudioSyncEngine";
import { LiveMicMonitor } from "../src/audio/AudioDeviceManager";
import { SpeechTranscriber } from "../src/audio/SpeechTranscriber";
import { markdownToParagraphs } from "../src/canvas/MarkdownRich";
import { resetSettingsToDefaults } from "../src/obsidian/SettingsTab";
import { DEFAULT_SETTINGS } from "../src/types/settings";
import { twoStepClick } from "../src/ui/CreateItemModal";
import { markdownFromPaste } from "../src/ui/RichTextEditor";

class FakeTrack {
  stopped = false;
  private ended: (() => void)[] = [];
  addEventListener(_type: string, fn: () => void) {
    this.ended.push(fn);
  }
  stop() {
    this.stopped = true;
  }
  end() {
    for (const fn of this.ended) fn();
  }
}

class FakeStream {
  track = new FakeTrack();
  getTracks() {
    return [this.track];
  }
}

class FakeRecorder {
  static last: FakeRecorder;
  static fail = false;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() {
    if (FakeRecorder.fail) throw new Error("no encoder");
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  chunk(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
  /** Like browsers: the state changes at once, the last chunk and "stop" follow */
  stop() {
    this.state = "inactive";
    setTimeout(() => {
      this.chunk("end");
      this.onstop?.();
    }, 5);
  }
}

const text = (bytes?: Uint8Array) => new TextDecoder().decode(bytes);

describe("audio recording is never lost", () => {
  let grants: ((s: FakeStream) => void)[];
  let getUserMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    grants = [];
    FakeRecorder.fail = false;
    getUserMedia = vi.fn(async () => new FakeStream());
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: (...a: unknown[]) => getUserMedia(...a) } });
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => vi.unstubAllGlobals());

  const deferGrants = () => {
    getUserMedia = vi.fn(() => new Promise<FakeStream>((resolve) => grants.push(resolve)));
  };

  it("still returns the audio after the microphone ended by itself", async () => {
    const engine = new AudioSyncEngine();
    await engine.startRecording("Lecture", "p1");
    FakeRecorder.last.chunk("captured-");
    FakeRecorder.last.stop();
    await new Promise((r) => setTimeout(r, 20));

    expect(engine.isRecording()).toBe(true);
    expect(engine.getLiveStrokeBinding()).toBeNull();
    await expect(engine.startRecording("Next", "p1")).rejects.toThrow(/already in progress/);
    const done = await engine.stopRecording();
    expect(text(done?.bytes)).toBe("captured-end");
    expect(engine.isRecording()).toBe(false);
    await engine.startRecording("Next", "p1");
  });

  it("hands one recording over once, even when closing races with Stop", async () => {
    const engine = new AudioSyncEngine();
    await engine.startRecording("Lecture", "p1");
    FakeRecorder.last.chunk("a-");
    const first = engine.stopRecording();
    const second = engine.stopRecording();
    engine.destroy();
    expect(await second).toBeNull();
    expect(text((await first)?.bytes)).toBe("a-end");
  });

  it("opens one microphone for a double-clicked Record, and none after closing", async () => {
    deferGrants();
    const engine = new AudioSyncEngine();
    const first = engine.startRecording("Lecture", "p1");
    await expect(engine.startRecording("Lecture", "p1")).rejects.toThrow(/already in progress/);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    engine.destroy();
    const stream = new FakeStream();
    grants[0](stream);
    await expect(first).rejects.toThrow(/cancelled/);
    expect(stream.track.stopped).toBe(true);
    expect(engine.isRecording()).toBe(false);
  });

  it("releases the microphone when the recorder cannot start", async () => {
    const stream = new FakeStream();
    getUserMedia = vi.fn(async () => stream);
    FakeRecorder.fail = true;
    const engine = new AudioSyncEngine();
    await expect(engine.startRecording("Lecture", "p1")).rejects.toThrow("no encoder");
    expect(stream.track.stopped).toBe(true);
    expect(engine.isRecording()).toBe(false);
  });

  it("the level meter releases a microphone granted after it was stopped or restarted", async () => {
    deferGrants();
    const monitor = new LiveMicMonitor();
    const a = monitor.start("default", "default", false);
    const b = monitor.start("default", "default", false);
    const [one, two] = [new FakeStream(), new FakeStream()];
    grants[0](one);
    grants[1](two);
    expect(await a).toBe(false);
    expect(await b).toBe(true);
    expect([one.track.stopped, two.track.stopped]).toEqual([true, false]);

    const late = monitor.start("default", "default", false);
    monitor.stop();
    const three = new FakeStream();
    grants[2](three);
    expect(await late).toBe(false);
    expect([two.track.stopped, three.track.stopped]).toEqual([true, true]);
  });
});

describe("offline transcription", () => {
  it("refuses redirects, which could carry audio off the machine", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ text: "hi" })));
    await new SpeechTranscriber().transcribeAudio(
      new Uint8Array([1]),
      "audio/webm",
      { enabled: true, localEndpointUrl: "http://127.0.0.1:8178/inference", language: "en" },
      fetcher as unknown as typeof fetch,
    );
    expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: "error" }));
  });
});

describe("pasting text", () => {
  const pasted = (s: string) => {
    const md = markdownFromPaste(s);
    return md === null ? null : markdownToParagraphs(md).map((p) => p.runs.map((r) => r.text).join(""));
  };

  it("leaves formulas, comparisons and links exactly as copied", () => {
    for (const s of ["a**2 + b**2 = c**2", "2**(n+1) - 3**(m)", "x==1 and y==2", "see [docs](https://e.org/a_b_c)"]) {
      expect(markdownFromPaste(s)).toBeNull();
    }
  });

  it("keeps them inside real Markdown too, and still formats that", () => {
    expect(pasted("# Title\n- a**2 + b**2\n- see [docs](https://e.org/_a_)")).toEqual([
      "Title",
      "a**2 + b**2",
      "see docs (https://e.org/_a_)",
    ]);
    expect(pasted("```\n[a](b) x**2\n```")).toEqual(["[a](b) x**2"]);
    const [p] = markdownToParagraphs(markdownFromPaste("some **bold** and ~~old~~ text")!);
    expect(p.runs.find((r) => r.text === "bold")?.bold).toBe(true);
    expect(p.runs.find((r) => r.text === "old")?.strike).toBe(true);
    expect(pasted("* one\n* two")).toEqual(["one", "two"]);
  });
});

describe("destructive buttons and settings", () => {
  it("run only on a second click, and go back to normal when left alone", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    try {
      const run = vi.fn();
      let label = "Delete";
      const click = twoStepClick((t) => (label = t), { idle: "Delete", confirm: "Sure?" }, run);
      await click();
      expect(run).not.toHaveBeenCalled();
      expect(label).toBe("Sure?");
      vi.advanceTimersByTime(4000);
      expect(label).toBe("Delete");
      await click();
      expect(run).not.toHaveBeenCalled();
      await click();
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Reset Defaults keeps stamps, folder looks and the root folder", () => {
    const current = structuredClone(DEFAULT_SETTINGS);
    current.notebooksRoot = "Uni";
    current.leftHandedMode = true;
    current.folderColors = { Physics: "#ff0000" };
    current.folderStyles = { Physics: { icon: "atom" } };
    current.myStamps = [{ id: "s1" }] as unknown as typeof current.myStamps;
    const next = resetSettingsToDefaults(current);
    expect(next).toMatchObject({
      notebooksRoot: "Uni",
      leftHandedMode: false,
      folderColors: { Physics: "#ff0000" },
      folderStyles: { Physics: { icon: "atom" } },
      myStamps: [{ id: "s1" }],
    });
    expect(next.penPresets[0].style).not.toBe(DEFAULT_SETTINGS.penPresets[0].style);
  });
});
