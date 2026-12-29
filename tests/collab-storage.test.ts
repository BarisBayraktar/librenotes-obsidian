import { describe, expect, it } from "vitest";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { NotebookStore, type LoadedNotebook } from "../src/notebook/NotebookStore";
import { parsePageData, serializePageData } from "../src/notebook/FormatSchema";
import type { Stroke } from "../src/types/ink";
import type { TextElement } from "../src/types/elements";

const DIR = "Notebooks/Shared";

function stroke(id: string, x = 10): Stroke {
  const points = [0, 1, 2].map((i) => ({ x: x + i * 5, y: 20, pressure: 0.5, tiltX: 0, tiltY: 0, timestamp: 1000 + i }));
  return {
    id,
    points,
    style: { brush: "fountain", width: 2, color: "#1a1d24", opacity: 1, smoothing: 0.4, pressureSensitivity: 0.6, tiltSensitivity: 0.4, taperEnds: true },
    bbox: { minX: x, minY: 19, maxX: x + 10, maxY: 21 },
    createdAt: 1000,
    layer: "ink",
  };
}

function textBox(id: string, content: string): TextElement {
  return {
    id, type: "text", content, fontFamily: "sans-serif", fontSize: 14, color: "#000000", backgroundColor: "transparent",
    align: "left", x: 10, y: 10, width: 100, height: 30, rotation: 0, zIndex: 0, createdAt: 1, updatedAt: 1,
  };
}

const ids = (nb: LoadedNotebook, page = 0) =>
  [...nb.pages[page].strokes, ...nb.pages[page].elements].map((i) => i.id).sort();

type Fs = InMemoryFileSystemAdapter;

async function allFiles(fs: Fs, dir = "Notebooks"): Promise<string[]> {
  const { files, folders } = await fs.list(dir);
  return [...files, ...(await Promise.all(folders.map((f) => allFiles(fs, f)))).flat()];
}

/** A plain sync tool: copies whole files; `only` limits it, as when a sync is interrupted. */
async function sync(from: Fs, to: Fs, only: (path: string) => boolean = () => true): Promise<void> {
  for (const f of await allFiles(from)) if (only(f)) await to.writeText(f, await from.readText(f));
}

async function twoDevices() {
  const fsA = new InMemoryFileSystemAdapter();
  const fsB = new InMemoryFileSystemAdapter();
  const a = new NotebookStore(fsA);
  const b = new NotebookStore(fsB);
  a.collabDevice = { id: "dev_a", name: "Baris tablet", color: "#8b5cf6" };
  b.collabDevice = { id: "dev_b", name: "Laptop", color: "#0ea5e9" };
  await a.createNotebook({ title: "Shared", initialPageCount: 2 });
  await sync(fsA, fsB);
  const nbA = await a.loadNotebook(DIR, { opened: true });
  const nbB = await b.loadNotebook(DIR, { opened: true });
  const save = (s: NotebookStore, nb: LoadedNotebook, page = 0) => s.savePage(nb.handle, nb.pages[page], nb.pages, nb.index);
  return { fsA, fsB, a, b, nbA, nbB, save };
}

describe("Collaboration through a synced vault", () => {
  it("merges ink written on two devices at once, although sync keeps only one page file", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save } = await twoDevices();
    nbA.pages[0].strokes.push(stroke("from-a"));
    nbB.pages[0].strokes.push(stroke("from-b", 50));
    await save(a, nbA);
    await save(b, nbB);
    await sync(fsB, fsA); // B's 001.ink replaces A's
    await sync(fsA, fsB);

    expect(await a.pullChanges(nbA.handle, nbA.pages[0])).toBe(true);
    expect(await b.pullChanges(nbB.handle, nbB.pages[0])).toBe(true);
    expect(ids(nbA)).toEqual(["from-a", "from-b"]);
    expect(ids(nbB)).toEqual(["from-a", "from-b"]);
    expect(nbA.pages[0].strokes.find((s) => s.id === "from-b")!.by).toBe("dev_b");
    expect(nbB.pages[0].strokes.find((s) => s.id === "from-a")!.by).toBe("dev_a");
    // Reopened from disk it is the same, and pulling again changes nothing
    expect(ids(await a.loadNotebook(DIR))).toEqual(["from-a", "from-b"]);
    expect(await a.pullChanges(nbA.handle, nbA.pages[0])).toBe(false);
    expect(a.hasUnsavedChanges(nbA.pages[0])).toBe(false);
  });

  it("keeps a deletion deleted, also when an old page file comes back", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save } = await twoDevices();
    nbA.pages[0].strokes.push(stroke("keep"), stroke("gone", 60));
    nbA.pages[0].elements.push(textBox("note", "hi"));
    await save(a, nbA);
    await sync(fsA, fsB);
    await b.pullChanges(nbB.handle, nbB.pages[0]);
    const old = await fsB.readText(`${DIR}/pages/001.ink`);

    nbB.pages[0].strokes = nbB.pages[0].strokes.filter((s) => s.id !== "gone");
    nbB.pages[0].elements = [];
    await save(b, nbB);
    await sync(fsB, fsA);
    await fsA.writeText(`${DIR}/pages/001.ink`, old);
    await a.pullChanges(nbA.handle, nbA.pages[0]);
    expect(ids(nbA)).toEqual(["keep"]);

    nbA.pages[0].strokes.push(stroke("later", 90));
    await save(a, nbA);
    expect(ids(nbA)).toEqual(["keep", "later"]);
    expect(ids(await a.loadNotebook(DIR))).toEqual(["keep", "later"]);
  });

  it("does not overwrite an edit that is not saved yet, and the newest edit wins everywhere", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save } = await twoDevices();
    nbA.pages[0].elements.push(textBox("t", "first"));
    await save(a, nbA);
    await sync(fsA, fsB);
    await b.pullChanges(nbB.handle, nbB.pages[0]);

    (nbB.pages[0].elements[0] as TextElement).content = "from B";
    await save(b, nbB);
    (nbA.pages[0].elements[0] as TextElement).content = "typing on A";
    await sync(fsB, fsA, (f) => f.includes("/collab/"));
    await a.pullChanges(nbA.handle, nbA.pages[0]);
    expect((nbA.pages[0].elements[0] as TextElement).content).toBe("typing on A");
    await save(a, nbA);
    await sync(fsA, fsB);
    await b.pullChanges(nbB.handle, nbB.pages[0]);
    expect((nbB.pages[0].elements[0] as TextElement).content).toBe("typing on A");
  });

  it("shares paper changes and undone deletions", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save } = await twoDevices();
    const s = stroke("s");
    nbA.pages[0].strokes.push(s);
    nbA.pages[0].template.kind = "graph" as never;
    await save(a, nbA);
    nbA.pages[0].strokes = [];
    await save(a, nbA);
    nbA.pages[0].strokes = [s];
    await save(a, nbA);
    await sync(fsA, fsB, (f) => f.includes("/collab/"));
    await b.pullChanges(nbB.handle, nbB.pages[0]);
    expect(ids(nbB)).toEqual(["s"]);
    expect(nbB.pages[0].template.kind).toBe("graph");
    expect(save).toBeTypeOf("function");
  });

  it("brings in pages added on another device and does not drop them from notebook.json", async () => {
    const { fsA, fsB, a, b, nbA, nbB } = await twoDevices();
    const added = await b.addPage(nbB.handle, nbB.pages, { insertIndex: 1 });
    await sync(fsB, fsA);
    await a.saveMetadata(DIR, nbA.handle.metadata);
    expect(JSON.parse(await fsA.readText(`${DIR}/notebook.json`)).pageOrder).toContain(added.id);
    expect(await a.pullPages(nbA.handle, nbA.pages)).toBe(1);
    expect(nbA.pages.map((p) => p.id)).toEqual(nbB.pages.map((p) => p.id));
    expect(nbA.handle.metadata.pageOrder).toEqual(nbA.pages.map((p) => p.id));
    expect(await a.pullPages(nbA.handle, nbA.pages)).toBe(0);
  });

  it("ignores half-synced and hostile change files, and lists device names", async () => {
    const { fsA, a, nbA } = await twoDevices();
    const dir = `${DIR}/collab/${nbA.pages[0].id}`;
    await fsA.writeText(`${dir}/half.json`, '{"device":"x","items":{"a":{"t":1,');
    await fsA.writeText(`${dir}/bad.json`, JSON.stringify({ device: "x", items: { a: null, b: { t: "9", v: {} }, c: { t: 5, kind: "element", v: { id: "c", type: "script" } } } }));
    expect(await a.pullChanges(nbA.handle, nbA.pages[0])).toBe(false);
    await a.writePresence(nbA.handle, nbA.pages[1].id);
    await fsA.writeText(`${DIR}/collab/devices/z.json`, JSON.stringify({ id: "z", name: "Phone", color: "url(x)", lastSeen: 5 }));
    const devices = await a.listDevices(DIR);
    expect(devices.map((d) => d.name)).toEqual(["Baris tablet", "Phone"]);
    expect(devices[1].color).toBe("#8b5cf6");
  });

  it("writes no collaboration files while it is off", async () => {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs);
    const nb = await store.createNotebook({ title: "Shared" });
    nb.pages[0].strokes.push(stroke("s"));
    await store.savePage(nb.handle, nb.pages[0]);
    await store.writePresence(nb.handle);
    expect((await allFiles(fs)).some((f) => f.includes("/collab/"))).toBe(false);
    expect(nb.pages[0].strokes[0].by).toBeUndefined();
  });
});

describe("Saving never loses what is on disk", () => {
  async function one(pages = 1) {
    const fs = new InMemoryFileSystemAdapter();
    const store = new NotebookStore(fs);
    const nb = await store.createNotebook({ title: "Shared", initialPageCount: pages });
    return { fs, store, nb, ink: `${DIR}/pages/001.ink` };
  }

  it("does not rewrite an unchanged page over newer synced ink, and merges when both changed", async () => {
    const { fs, store, nb, ink } = await one();
    const other = parsePageData(await fs.readText(ink)).data;
    other.strokes.push(stroke("synced"));
    await fs.writeText(ink, serializePageData(other));
    expect(store.hasUnsavedChanges(nb.pages[0])).toBe(false);
    nb.pages[0].strokes.push(stroke("mine", 80));
    await store.savePage(nb.handle, nb.pages[0]);
    expect(ids(await store.loadNotebook(DIR))).toEqual(["mine", "synced"]);
  });

  it("never touches files when indexing, and keeps damaged files before replacing them", async () => {
    const { fs, store, nb, ink } = await one();
    nb.pages[0].strokes.push(stroke("a"), stroke("b", 60));
    await store.savePage(nb.handle, nb.pages[0]);
    const cut = (await fs.readText(ink)).slice(0, -300);
    const cutMeta = (await fs.readText(`${DIR}/notebook.json`)).slice(0, 200);
    await fs.writeText(ink, cut);
    await fs.writeText(`${DIR}/notebook.json`, cutMeta);
    await store.loadNotebook(DIR);
    expect(await fs.readText(ink)).toBe(cut);
    expect(await fs.readText(`${DIR}/notebook.json`)).toBe(cutMeta);

    const opened = await store.loadNotebook(DIR, { opened: true });
    expect(await fs.readText(`${DIR}/notebook.json`)).toBe(cutMeta);
    opened.pages[0].strokes.push(stroke("c", 120));
    await store.savePage(opened.handle, opened.pages[0]);
    await store.saveMetadata(DIR, opened.handle.metadata);
    const kept = await Promise.all((await fs.list(`${DIR}/.recovery`)).files.map((f) => fs.readText(f)));
    expect(kept).toContain(cut);
    expect(kept).toContain(cutMeta);
  });

  it("puts the ink of a sync conflict copy on the page and keeps the copy", async () => {
    const { fs, store, nb, ink } = await one();
    const other = { ...nb.pages[0], strokes: [stroke("other-device")] };
    await fs.writeText(ink.replace(".ink", ".sync-conflict-20261229-ABC.ink"), serializePageData(other));
    nb.pages[0].strokes.push(stroke("here", 70));
    await store.savePage(nb.handle, nb.pages[0]);
    const opened = await store.loadNotebook(DIR, { opened: true });
    expect(opened.pages).toHaveLength(1);
    expect(ids(opened)).toEqual(["here", "other-device"]);
    const again = await store.loadNotebook(DIR, { opened: true });
    expect(ids(again)).toEqual(["here", "other-device"]);
    expect(again.warnings).toEqual([]);
  });

  it("gives a copied page file its own id instead of sharing one", async () => {
    const { fs, store, ink } = await one();
    await fs.writeText(ink.replace("001", "copy"), await fs.readText(ink));
    const opened = await store.loadNotebook(DIR, { opened: true });
    expect(new Set(opened.pages.map((p) => p.id)).size).toBe(2);
    expect((await store.loadNotebook(DIR)).pages.map((p) => p.id)).toEqual(opened.pages.map((p) => p.id));
  });

  it("deletes a folder only when nothing else is in it, going by where notebooks really are", async () => {
    const { fs, store } = await one();
    const nb = await store.createNotebook({ title: "Inside", folder: "Uni" });
    const meta = JSON.parse(await fs.readText("Notebooks/Uni/Inside/notebook.json"));
    await fs.writeText("Notebooks/Uni/Inside/notebook.json", JSON.stringify({ ...meta, folder: "Elsewhere" }));
    await fs.writeText("Notebooks/Uni/my note.md", "text");
    const res = await store.deleteFolder("Uni");
    expect(res).toMatchObject({ movedCount: 1, folderKept: true });
    expect(await fs.readText("Notebooks/Uni/my note.md")).toBe("text");
    expect((await store.loadNotebook("Notebooks/Inside")).handle.metadata.id).toBe(nb.handle.metadata.id);
    await fs.remove("Notebooks/Uni/my note.md");
    expect((await store.deleteFolder("Uni")).folderKept).toBe(false);
    expect(await fs.exists("Notebooks/Uni")).toBe(false);
  });

  it("replays the crash journal only when it is newer, and keeps it when writing fails", async () => {
    const { fs, store, nb, ink } = await one();
    const page = nb.pages[0];
    const old = serializePageData({ ...page, strokes: [stroke("old")], updatedAt: 1 });
    page.strokes.push(stroke("new"));
    await store.savePage(nb.handle, page);
    const journal = `${DIR}/.recovery/${page.id}.journal.json`;
    await fs.writeText(journal, JSON.stringify({ targetPath: ink, payload: old }));
    expect(ids(await store.loadNotebook(DIR))).toEqual(["new"]);

    const newer = serializePageData({ ...page, strokes: [stroke("crash")], updatedAt: Date.now() + 1000 });
    await fs.writeText(journal, JSON.stringify({ targetPath: "Notebooks/Old name/pages/../pages/001.ink", payload: newer }));
    fs.failOnPath = (p, op) => op === "write" && p === ink;
    await store.loadNotebook(DIR);
    expect(await fs.exists(journal)).toBe(true);
    fs.failOnPath = undefined;
    expect(ids(await store.loadNotebook(DIR))).toEqual(["crash"]);
    expect(await fs.exists(journal)).toBe(false);
  });

  it("restores a page into the renamed notebook without replacing another page", async () => {
    const { fs, store, nb } = await one(2);
    nb.pages[1].strokes.push(stroke("precious"));
    await store.savePage(nb.handle, nb.pages[1]);
    const entry = (await store.trashPage(nb.handle, nb.pages, nb.pages[1].id))!;
    const added = await store.addPage(nb.handle, nb.pages); // takes 002.ink again
    added.strokes.push(stroke("newer"));
    await store.savePage(nb.handle, added);
    const renamed = await store.renameNotebook(nb.handle, "Renamed");
    await store.restoreFromTrash(entry.id);
    const loaded = await store.loadNotebook(renamed.dirPath);
    expect(loaded.pages.map((p) => p.strokes.map((s) => s.id).join())).toEqual(["", "newer", "precious"]);
    expect(await fs.exists(DIR)).toBe(false);
  });

  it("keeps an unreadable Trash list, and never overwrites attachments or recordings", async () => {
    const { fs, store, nb } = await one(2);
    await fs.writeText("Notebooks/.trash/manifest.json", '[{"id":"x"');
    await store.trashPage(nb.handle, nb.pages, nb.pages[1].id);
    expect((await fs.list("Notebooks/.trash/.recovery")).files).toHaveLength(1);

    const bytes = (...n: number[]) => new Uint8Array(n);
    expect(await store.saveAttachment(DIR, "a.png", bytes(1, 2))).toBe("attachments/a.png");
    expect(await store.saveAttachment(DIR, "a.png", bytes(1, 2))).toBe("attachments/a.png");
    expect(await store.saveAttachment(DIR, "a.png", bytes(3, 4))).toBe("attachments/a 2.png");
    const rec = (id: string) => ({ id, title: "Lecture 01", mimeType: "audio/webm", createdAt: 1, durationMs: 1, startPageId: nb.pages[0].id });
    await store.saveAudioRecording(nb.handle, rec("r1"), bytes(1));
    const second = await store.saveAudioRecording(nb.handle, rec("r2"), bytes(2));
    expect(second.filePath).toBe("audio/Lecture 01 2.webm");
  });

  it("renaming with an old copy from the Library keeps recordings added since", async () => {
    const { store, nb } = await one();
    const cached = (await store.listNotebooks())[0];
    await store.saveAudioRecording(nb.handle, { id: "r", title: "L", mimeType: "audio/webm", createdAt: 1, durationMs: 1, startPageId: "" }, new Uint8Array([1]));
    const moved = await store.renameNotebook(cached, "New");
    expect((await store.loadNotebook(moved.dirPath)).handle.metadata.audioRecordings).toHaveLength(1);
  });
});
