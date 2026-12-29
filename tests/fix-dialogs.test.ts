import { afterEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore } from "../src/notebook/NotebookStore";
import { SearchEngine } from "../src/search/SearchEngine";
import { renderLibreNotesSettings, resetSettingsToDefaults } from "../src/obsidian/SettingsTab";
import { DEFAULT_SETTINGS } from "../src/types/settings";
import { calculatorToLatex, evaluateExpression, formatLatexForCanvas } from "../src/tools/ScientificCalculator";
import { allTips } from "../src/tips/TipsContent";
import { CalculatorPanel } from "../src/ui/CalculatorPanel";
import { CreateItemModal } from "../src/ui/CreateItemModal";
import { needsPdfCover } from "../src/ui/LibraryView";
import {
  claimExportStem,
  HandwritingTrainerModal,
  ImportFileModal,
  MoveToFolderModal,
  reindexNotebooks,
  TrashRecoveryModal,
} from "../src/ui/Modals";
import { PadPointer } from "../src/ui/StampDrawModal";

vi.mock("../src/ui/Icons", async (original) => ({
  ...(await original<typeof import("../src/ui/Icons")>()),
  appendIcon: () => null,
  appendFolderIcon: () => null,
}));

vi.mock("../src/ui/ObsidianCompat", () => ({ styleDestructive: (btn: unknown) => btn }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Just enough of an element for the dialogs under test. */
class El {
  children: El[] = [];
  listeners: Record<string, ((ev: unknown) => unknown)[]> = {};
  text = "";
  value = "";
  files: unknown = null;
  style = { setProperty: () => undefined };
  constructor(public tag = "div", o: { text?: string; value?: string; attr?: Record<string, string> } = {}) {
    this.text = o.text ?? "";
    this.value = o.value ?? o.attr?.value ?? "";
  }
  createEl(tag: string, o = {}) {
    const el = new El(tag, o);
    this.children.push(el);
    return el;
  }
  createDiv(o = {}) {
    return this.createEl("div", o);
  }
  createSpan(o = {}) {
    return this.createEl("span", o);
  }
  addEventListener(type: string, fn: (ev: unknown) => unknown) {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, ev: object = {}) {
    for (const fn of this.listeners[type] ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
  }
  empty() {
    this.children = [];
  }
  addClass() {}
  removeClass() {}
  toggleClass() {}
  setText(t: string) {
    this.text = t;
  }
  appendChild() {}
  all(): El[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  find(tag: string, text?: string): El {
    const el = this.all().find((c) => c.tag === tag && (text === undefined || c.text === text));
    if (!el) throw new Error(`no ${tag} ${text ?? ""}`);
    return el;
  }
}

/** Records what `new Setting(…)` rows are given, since the mock drops it. */
function recordControls() {
  const texts: ((v: string) => unknown)[] = [];
  const shown: string[] = [];
  const dropdowns: ((v: string) => unknown)[] = [];
  const toggles: ((v: boolean) => unknown)[] = [];
  const buttons: { label: string; click: () => unknown }[] = [];
  const control = (onChange: (fn: never) => void) => {
    const c: Record<string, unknown> = {
      inputEl: { focus() {}, select() {}, addEventListener() {} },
      buttonEl: { addClass() {} },
    };
    for (const name of ["setValue", "setPlaceholder", "addOption", "setLimits", "setCta", "setDestructive"]) c[name] = () => c;
    c.onChange = (fn: never) => (onChange(fn), c);
    return c;
  };
  const p = Setting.prototype as unknown as Record<string, (cb: (c: unknown) => void) => unknown>;
  const spy = (name: string, make: () => unknown) =>
    vi.spyOn(p, name).mockImplementation(function (this: unknown, cb) {
      cb(make());
      return this;
    });
  spy("addText", () => {
    const c = control((fn) => texts.push(fn));
    const setValue = c.setValue as () => unknown;
    c.setValue = (v: string) => (shown.push(v), setValue());
    return c;
  });
  spy("addDropdown", () => control((fn) => dropdowns.push(fn)));
  spy("addToggle", () => control((fn) => toggles.push(fn)));
  spy("addSlider", () => control(() => undefined));
  spy("addButton", () => {
    const button = { label: "", click: () => undefined as unknown };
    buttons.push(button);
    const c = control(() => undefined);
    c.setButtonText = (t: string) => ((button.label = t), c);
    c.onClick = (fn: () => unknown) => ((button.click = fn), c);
    return c;
  });
  return { texts, shown, dropdowns, toggles, buttons };
}

function mount<T>(modal: T): El {
  const el = new El();
  Object.assign(modal as object, { contentEl: el, modalEl: new El() });
  return el;
}

function vault() {
  const fs = new InMemoryFileSystemAdapter();
  const store = new NotebookStore(fs, "Notebooks");
  const searchEngine = new SearchEngine();
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as typeof DEFAULT_SETTINGS;
  const plugin = { fsAdapter: fs, store, searchEngine, settings, pendingLectureStart: null };
  return { fs, store, searchEngine, settings, plugin: plugin as never };
}

async function createLecture(plugin: never, fields: object) {
  let made: import("../src/notebook/NotebookStore").LoadedNotebook | undefined;
  const modal = new CreateItemModal({} as never, plugin, { tab: "lecture", onNotebook: (l) => (made = l) });
  mount(modal);
  Object.assign(modal, fields);
  await (modal as unknown as { createLecture(): Promise<void> }).createLecture();
  return made!;
}

const notes = async (fs: InMemoryFileSystemAdapter, dir: string) => (await fs.list(dir)).files.filter((f) => f.endsWith(".note.md"));

describe("calculator", () => {
  const ctx = { angleUnit: "DEG" as const, ans: 0 };
  const value = (s: string) => evaluateExpression(s, ctx);

  it("inserts whole exponents", () => {
    const shown = (s: string) => formatLatexForCanvas(calculatorToLatex(s));
    expect(shown("2^10 = 1024")).toBe("2¹⁰ = 1024");
    expect(shown("10^(3) = 1000")).toBe("10³ = 1000");
    expect(shown("2^(-1) = 0.5")).toBe("2⁻¹ = 0.5");
    expect(shown("2^-12")).toBe("2⁻¹²");
    expect(shown("x^2 + 1")).toBe("x² + 1");
    expect(calculatorToLatex("2^sin30 + 1")).toBe("2^{sin30} + 1");
    expect(calculatorToLatex("2^(1+2^(3))")).toBe("2^{1+2^{3}}");
    expect(calculatorToLatex("2^")).toBe("2^");
  });

  it("reads digits after a function name as its argument", () => {
    expect(value("sin30")).toBeCloseTo(0.5);
    expect(value("cos60")).toBeCloseTo(0.5);
    expect(value("sqrt9")).toBe(3);
    expect(value("log2(8)")).toBe(3);
    expect(value("log10(100)")).toBe(2);
    expect(value("log100")).toBe(2);
    expect(value("2log2(8)")).toBe(6);
    expect(value("2e3")).toBe(2000);
    expect(value("7 mod 3")).toBe(1);
  });

  it("evaluates deriv and integ inside larger expressions", () => {
    expect(value("2+deriv(x^2,3)")).toBeCloseTo(8);
    expect(value("deriv(x^2, 3)+1")).toBeCloseTo(7);
    expect(value("2*integ(x^2, 0, 3)")).toBeCloseTo(18);
    expect(value("integ(nroot(2, x), 0, 1) + 1")).toBeCloseTo(1 + 2 / 3, 2);
    expect(value("integ(deriv(x^2, x), 0, 1)")).toBeCloseTo(1);
    expect(() => value("integ(x, 1)")).toThrow();
  });

  it("keeps a reused result as one number", () => {
    const inserted: string[] = [];
    const panel = new CalculatorPanel({ onInsertEquation: (e) => inserted.push(e), onInsertAnswer: () => {}, onClose: () => {} });
    const root = new El();
    panel.mount(root as never);
    const key = (label: string) => root.find("button", label).fire("click");
    for (const k of ["0", "−", "3", "="]) key(k);
    for (const k of ["x²", "="]) key(k);
    expect(root.find("input").value).toBe("9");
    for (const k of ["AC", "0", "−", "3", "=", "EXP", "2", "="]) key(k);
    expect(root.find("input").value).toBe("(-300)");
    for (const k of ["AC", "2", "÷", "3"]) key(k);
    key("a/b");
    for (const k of ["=", "x²", "="]) key(k);
    expect(root.find("input").value).toBe("(4/9)");
    for (const k of ["AC", "2", "xʸ", "1", "0"]) key(k);
    key("Insert");
    expect(inserted).toEqual(["2^{10}"]);
  });
});

describe("creating a lecture", () => {
  const deck = () => ({ name: "deck.md", bytes: new TextEncoder().encode("# Slide\n\nText") });
  const fields = () => ({ course: "PHY 310", topic: "Forces", lectureNumber: 1, lectureMode: "slides", slideLayout: "annotate", lectureFile: deck() });

  it("keeps one companion note for imported slides", async () => {
    const { fs, store, plugin } = vault();
    const made = await createLecture(plugin, fields());
    const again = await store.loadNotebook(made.handle.dirPath, { opened: true });
    await store.syncMarkdownBridge(again.handle, again.pages, again.index);
    expect(await notes(fs, made.handle.dirPath)).toEqual([again.handle.markdownPath]);
    expect(again.handle.metadata.title).toBe("PHY 310 · Lecture 01 — Forces");
    expect(again.handle.metadata.lecture?.course).toBe("PHY 310");
  });

  it("keeps one companion note when the title is taken", async () => {
    const { fs, store, plugin } = vault();
    for (const mode of [{ lectureMode: "live", lectureFile: undefined }, {}]) {
      await createLecture(plugin, { ...fields(), ...mode });
      const made = await createLecture(plugin, { ...fields(), ...mode });
      const again = await store.loadNotebook(made.handle.dirPath, { opened: true });
      await store.syncMarkdownBridge(again.handle, again.pages, again.index);
      expect(await notes(fs, made.handle.dirPath)).toEqual([again.handle.markdownPath]);
    }
  });

  it("dates it with the local day", () => {
    vi.useFakeTimers();
    const zone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      vi.setSystemTime(new Date("2026-12-30T03:00:00Z"));
      const modal = new CreateItemModal({} as never, vault().plugin, { tab: "lecture" });
      expect((modal as unknown as { lectureDate: string }).lectureDate).toBe("2026-12-29");
    } finally {
      process.env.TZ = zone;
    }
  });
});

describe("library", () => {
  it("draws a PDF cover only over the untouched default one", async () => {
    const { store } = vault();
    const pdf = await store.createNotebook({ title: "Paper", tags: ["pdf"] });
    const meta = pdf.handle.metadata;
    expect(needsPdfCover(meta)).toBe(true);
    expect(needsPdfCover({ ...meta, cover: { ...meta.cover, style: "pattern-graph" } })).toBe(false);
    expect(needsPdfCover({ ...meta, cover: { ...meta.cover, style: "custom", customColor: "#ef4444" } })).toBe(false);
    expect(needsPdfCover({ ...meta, lecture: { course: "PHY", date: "2026-12-29", topic: "", mode: "slides", markers: [] } })).toBe(false);
    expect(needsPdfCover({ ...meta, tags: [] })).toBe(false);
  });

  it("finds a renamed notebook at its new place and forgets a trashed one", async () => {
    const { store, searchEngine, plugin } = vault();
    const made = await store.createNotebook({ title: "Mechanics" });
    searchEngine.indexNotebook(made.handle.dirPath, made.handle.metadata, made.pages, made.index);
    const renamed = await store.renameNotebook(made.handle, "Dynamics");
    await reindexNotebooks(plugin, [renamed.metadata.id]);
    expect(searchEngine.search("Dynamics").map((h) => h.notebookDir)).toEqual([renamed.dirPath]);
    await store.trashNotebook(renamed);
    await reindexNotebooks(plugin, [renamed.metadata.id]);
    expect(searchEngine.search("Dynamics")).toEqual([]);
  });
});

describe("dialogs", () => {
  it("moves to the chosen folder once a typed path is erased", () => {
    const controls = recordControls();
    const moved: string[] = [];
    const modal = new MoveToFolderModal({} as never, ["A", "B"], "A", "N", (f) => moved.push(f));
    const el = mount(modal);
    modal.onOpen();
    controls.dropdowns[0]("B");
    controls.texts[0]("abc");
    controls.texts[0]("a");
    controls.texts[0]("");
    el.find("button", "Move Notebook").fire("click");
    controls.texts[0]("New/Place");
    el.find("button", "Move Notebook").fire("click");
    expect(moved).toEqual(["B", "New/Place"]);
  });

  it("reports the file that failed when another one is imported", async () => {
    const { plugin } = vault();
    const shown: string[] = [];
    vi.stubGlobal("window", globalThis);
    const modal = new ImportFileModal({} as never, plugin, () => undefined);
    const el = mount(modal);
    (modal as unknown as { render(): void }).render();
    const loaded = { handle: { dirPath: "d", metadata: { id: "i", title: "Ok", folder: "", tags: [], audioRecordings: [] } }, pages: [], index: undefined };
    vi.spyOn((modal as unknown as { importer: { importFile: () => unknown } }).importer, "importFile").mockImplementation(
      (async (_s: unknown, _f: unknown, name: string) => {
        if (name === "bad.pdf") throw new Error("broken");
        return { notebook: loaded, preservation: "full", importedEditableStrokeCount: 0, flattenedItemCount: 0 };
      }) as never,
    );
    vi.spyOn(modal, "close").mockImplementation(() => {
      shown.push(el.all().map((c) => c.text).join("\n"));
    });
    const input = el.find("input");
    input.files = ["bad.pdf", "ok.pdf"].map((name) => ({ name, arrayBuffer: async () => new ArrayBuffer(1) }));
    input.value = "C:/bad.pdf";
    input.fire("change");
    await vi.waitFor(() => expect(shown).toHaveLength(1));
    expect(shown[0]).toContain('Import failed for "bad.pdf": broken');
    expect(input.value).toBe("");
  });

  it("deletes only old trash, and only on the second click", async () => {
    vi.stubGlobal("window", globalThis);
    const controls = recordControls();
    const day = 86_400_000;
    const items = [
      { id: "old", kind: "notebook", title: "Old", deletedAt: Date.now() - 40 * day },
      { id: "new", kind: "notebook", title: "New", deletedAt: Date.now() - day },
    ];
    const emptied: string[] = [];
    const plugin = {
      settings: { trashRetentionDays: 30 },
      store: { listTrash: async () => items, emptyTrashItem: async (id: string) => void emptied.push(id) },
    };
    const modal = new TrashRecoveryModal({} as never, plugin as never, () => undefined);
    mount(modal);
    await modal.onOpen();
    const bulk = controls.buttons.find((b) => b.label === "Delete 1 item older than 30 days")!;
    expect(emptied).toEqual([]);
    await bulk.click();
    expect(emptied).toEqual([]);
    await bulk.click();
    expect(emptied).toEqual(["old"]);
  });

  it("does not give another character the LaTeX of alpha", () => {
    const controls = recordControls();
    const modal = new HandwritingTrainerModal({} as never, {} as never);
    const el = mount(modal);
    const canvas = { getContext: () => ({ fillRect() {} }), addEventListener() {} };
    const createEl = el.createEl.bind(el);
    el.createEl = (tag: string, o = {}) => (tag === "canvas" ? (canvas as unknown as El) : createEl(tag, o));
    modal.onOpen();
    const state = modal as unknown as { latex: string };
    expect(state.latex).toBe("\\alpha");
    controls.texts[0]("a");
    expect(state.latex).toBe("");
    controls.texts[1]("\\beta");
    controls.texts[0]("b");
    expect(state.latex).toBe("\\beta");
  });

  it("lets the pen take over from a palm and ignores palms afterwards", () => {
    const pad = new PadPointer();
    const palm = { pointerId: 1, pointerType: "touch" };
    const pen = { pointerId: 2, pointerType: "pen" };
    expect(pad.down(palm)).toBe("start");
    expect(pad.down(pen)).toBe("replace");
    expect(pad.owns(palm)).toBe(false);
    expect(pad.up(palm)).toBe(false);
    expect(pad.down({ pointerId: 3, pointerType: "touch" })).toBeNull();
    expect(pad.up(pen)).toBe(true);
    expect(pad.down({ pointerId: 4, pointerType: "touch" })).toBeNull();
  });
});

describe("exports", () => {
  const svg = (stem: string) => [`${stem}.pdf`];
  const claim = (fs: InMemoryFileSystemAdapter, id: string, titleIsShared: boolean) =>
    claimExportStem(fs, "E", { id, title: "Notes", titleIsShared }, svg);
  const write = async (fs: InMemoryFileSystemAdapter, id: string, shared: boolean) => {
    const c = await claim(fs, id, shared);
    await fs.writeText(`E/${c.stem}.pdf`, id);
    await c.record();
    return c.stem;
  };

  it("gives namesakes their own files and replaces a notebook's own", async () => {
    const fs = new InMemoryFileSystemAdapter();
    expect(await write(fs, "one", false)).toBe("Notes");
    expect(await write(fs, "two", true)).toBe("Notes 2");
    expect(await write(fs, "one", true)).toBe("Notes");
    expect(await write(fs, "two", false)).toBe("Notes 2");
  });

  it("replaces an export from an older version only when no namesake could have made it", async () => {
    const fs = new InMemoryFileSystemAdapter();
    await fs.writeText("E/Notes.pdf", "old");
    expect((await claim(fs, "one", false)).stem).toBe("Notes");
    expect((await claim(fs, "one", true)).stem).toBe("Notes 2");
  });
});

describe("settings", () => {
  it("keeps collaboration on through a reset", () => {
    expect(resetSettingsToDefaults({ ...DEFAULT_SETTINGS, collabEnabled: true }).collabEnabled).toBe(true);
  });

  it("hands stylus changes to open notebooks", async () => {
    const controls = recordControls();
    const apply = vi.fn();
    const plugin = { settings: vault().settings, saveSettings: async () => {}, applySettingsToOpenViews: apply };
    renderLibreNotesSettings(new El() as never, {} as never, plugin as never, "writing", () => {});
    await controls.toggles[0](false);
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe("tips", () => {
  const body = (id: string) => allTips().find(({ tip }) => tip.id === id)!.tip.body;

  it("claims only what the app does", () => {
    expect(body("export-formats")).not.toContain("PNG");
    expect(body("pages-options")).not.toContain("move it up or down");
    expect(body("start-autosave")).toContain("at most the last few seconds");
    expect(body("priv-collab")).toContain("Settings → Troubleshooting → Collaboration");
  });
});
