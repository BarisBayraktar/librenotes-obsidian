import { describe, expect, it } from "vitest";
import { GestureEngine } from "../src/canvas/GestureEngine";
import { Viewport } from "../src/canvas/Viewport";
import { VersionHistoryManager } from "../src/history/VersionHistory";
import { InMemoryFileSystemAdapter } from "../src/notebook/FileSystemAdapter";
import { parseNotebookMetadata, parsePageData, serializePageData } from "../src/notebook/FormatSchema";
import { NotebookStore, type LoadedNotebook } from "../src/notebook/NotebookStore";
import type { DiagramConnectorElement, ImageElement, TextElement } from "../src/types/elements";
import type { Stroke } from "../src/types/ink";
import { StylusInputManager, type NormalizedPointerInput } from "../src/ink/StylusInputManager";
import { DEFAULT_SETTINGS } from "../src/types/settings";

const DIR = "Notebooks/Shared";
type Fs = InMemoryFileSystemAdapter;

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

const box = { x: 10, y: 10, width: 100, height: 30, rotation: 0, zIndex: 0, createdAt: 1, updatedAt: 1 };
const textBox = (id: string, content: string): TextElement => ({
  ...box, id, type: "text", content, fontFamily: "sans-serif", fontSize: 14, color: "#000000", backgroundColor: "transparent", align: "left",
});
const ids = (nb: LoadedNotebook, page = 0) => [...nb.pages[page].strokes, ...nb.pages[page].elements].map((i) => i.id).sort();

async function allFiles(fs: Fs, dir = "Notebooks"): Promise<string[]> {
  const { files, folders } = await fs.list(dir);
  return [...files, ...(await Promise.all(folders.map((f) => allFiles(fs, f)))).flat()];
}
async function sync(from: Fs, to: Fs, only: (path: string) => boolean = () => true): Promise<void> {
  for (const f of await allFiles(from)) if (only(f) && !f.includes("/.")) await to.writeBinary(f, await from.readBinary(f));
}

async function twoDevices(collab = true, pages = 2) {
  const fsA = new InMemoryFileSystemAdapter();
  const fsB = new InMemoryFileSystemAdapter();
  const a = new NotebookStore(fsA);
  const b = new NotebookStore(fsB);
  a.deviceId = "dev_a";
  b.deviceId = "dev_b";
  if (collab) {
    a.collabDevice = { id: "dev_a", name: "Tablet", color: "#8b5cf6" };
    b.collabDevice = { id: "dev_b", name: "Laptop", color: "#0ea5e9" };
  }
  await a.createNotebook({ title: "Shared", initialPageCount: pages });
  await sync(fsA, fsB);
  const nbA = await a.loadNotebook(DIR, { opened: true });
  const nbB = await b.loadNotebook(DIR, { opened: true });
  const save = (s: NotebookStore, nb: LoadedNotebook, page = 0) => s.savePage(nb.handle, nb.pages[page], nb.pages, nb.index);
  const open = (s: NotebookStore) => s.loadNotebook(DIR, { opened: true });
  return { fsA, fsB, a, b, nbA, nbB, save, open };
}

describe("Ink is never lost or brought back", () => {
  it("records ink drawn while the page is being written", async () => {
    const { fsA, fsB, a, b, nbA, save, open } = await twoDevices();
    const write = fsA.writeText.bind(fsA);
    let drawn = false;
    fsA.writeText = async (path, text) => {
      if (!drawn) {
        drawn = true;
        nbA.pages[0].strokes.push(stroke("during"));
      }
      await write(path, text);
    };
    nbA.pages[0].strokes.push(stroke("first"));
    await save(a, nbA);
    expect(a.hasUnsavedChanges(nbA.pages[0])).toBe(true);
    await save(a, nbA);
    await sync(fsA, fsB, (p) => p.includes("/collab/")); // only the log arrives
    expect(ids(await open(b))).toEqual(["during", "first"]);
  });

  it("does not bring back what was erased here when an older page file syncs in", async () => {
    const { fsA, fsB, a, nbA, save } = await twoDevices(false);
    nbA.pages[0].strokes.push(stroke("keep"), stroke("oops"));
    await save(a, nbA);
    await sync(fsA, fsB);
    nbA.pages[0].strokes = nbA.pages[0].strokes.filter((s) => s.id !== "oops");
    await save(a, nbA);
    await sync(fsB, fsA, (p) => p.endsWith(".ink"));
    nbA.pages[0].strokes.push(stroke("next"));
    await save(a, nbA);
    expect(ids(nbA)).toEqual(["keep", "next"]);
  });

  it("drops recorded deletions from a sync conflict copy", async () => {
    const { fsA, a, nbA, save, open } = await twoDevices();
    nbA.pages[0].strokes.push(stroke("keep"), stroke("oops"));
    await save(a, nbA);
    const file = `${DIR}/pages/001.ink`;
    const old = await fsA.readText(file);
    nbA.pages[0].strokes = nbA.pages[0].strokes.filter((s) => s.id !== "oops");
    await save(a, nbA);
    await fsA.writeText(`${DIR}/pages/001.sync-conflict-20261229.ink`, old);
    expect(ids(await open(a))).toEqual(["keep"]);
  });

  it("keeps ink from before collaboration was switched on when another device saves an older page", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save, open } = await twoDevices(false);
    nbA.pages[0].strokes.push(stroke("before"));
    await save(a, nbA); // not synced to B
    a.collabDevice = { id: "dev_a", name: "Tablet", color: "#8b5cf6" };
    b.collabDevice = { id: "dev_b", name: "Laptop", color: "#0ea5e9" };
    await a.pullChanges(nbA.handle, nbA.pages[0]);
    nbB.pages[0].strokes.push(stroke("late"));
    await save(b, nbB);
    await sync(fsB, fsA); // B's page file, without "before", replaces A's
    expect(ids(await open(a))).toEqual(["before", "late"]);
  });

  it("does not let recorded old text replace a newer version", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save } = await twoDevices(false);
    nbA.pages[0].elements.push(textBox("t", "old"));
    await save(a, nbA);
    nbB.pages[0].elements.push({ ...textBox("t", "new"), updatedAt: 5 });
    await save(b, nbB);
    a.collabDevice = { id: "dev_a", name: "Tablet", color: "#8b5cf6" };
    b.collabDevice = { id: "dev_b", name: "Laptop", color: "#0ea5e9" };
    await a.pullChanges(nbA.handle, nbA.pages[0]);
    await sync(fsA, fsB, (p) => p.includes("/collab/"));
    await b.pullChanges(nbB.handle, nbB.pages[0]);
    expect((nbB.pages[0].elements[0] as TextElement).content).toBe("new");
  });

  it("keeps recording edits while collaboration is off", async () => {
    const { a, nbA, save, open } = await twoDevices();
    nbA.pages[0].strokes.push(stroke("one"), stroke("two"));
    await save(a, nbA);
    a.collabDevice = null;
    nbA.pages[0].strokes = nbA.pages[0].strokes.filter((s) => s.id !== "two");
    await save(a, nbA);
    a.collabDevice = { id: "dev_a", name: "Tablet", color: "#8b5cf6" };
    expect(ids(await open(a))).toEqual(["one"]);
  });
});

describe("Two devices adding things at once", () => {
  it("gives new pages, pictures and recordings different names", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save, open } = await twoDevices();
    const pa = await a.addPage(nbA.handle, nbA.pages);
    pa.strokes.push(stroke("a"));
    await save(a, nbA, 2);
    const pb = await b.addPage(nbB.handle, nbB.pages);
    pb.strokes.push(stroke("b"));
    await save(b, nbB, 2);
    const imgA = await a.saveAttachment(DIR, "image.png", new Uint8Array([1]));
    const imgB = await b.saveAttachment(DIR, "image.png", new Uint8Array([2]));
    expect(imgA).not.toBe(imgB);
    const rec = { title: "Lecture", durationMs: 1, createdAt: 1, mimeType: "audio/webm", bookmarks: [] };
    const recA = await a.saveAudioRecording(nbA.handle, { ...rec, id: "aud_aaaaaa" } as never, new Uint8Array([1]));
    const recB = await b.saveAudioRecording(nbB.handle, { ...rec, id: "aud_bbbbbb" } as never, new Uint8Array([2]));
    expect(recA.filePath).not.toBe(recB.filePath);
    await sync(fsA, fsB);
    const merged = await open(b);
    expect(merged.pages.flatMap((p) => p.strokes.map((s) => s.id)).sort()).toEqual(["a", "b"]);
  });
});

describe("Pages in Trash", () => {
  it("leave other devices too, and come back when restored", async () => {
    const { fsA, fsB, a, b, nbA, nbB, open } = await twoDevices(true, 3);
    const gone = nbA.pages[1].id;
    const entry = await a.trashPage(nbA.handle, nbA.pages, gone);
    await sync(fsA, fsB); // the file on B stays: this sync does not delete
    let around = 0;
    await b.pullPages(nbB.handle, nbB.pages, (insert) => {
      around++;
      insert();
    });
    expect(around).toBe(1);
    expect(nbB.pages.map((p) => p.id)).not.toContain(gone);
    await b.saveMetadata(DIR, nbB.handle.metadata);
    const reopened = await open(b);
    expect(reopened.pages.map((p) => p.id)).toEqual(nbA.pages.map((p) => p.id));

    await a.restoreFromTrash(entry!.id);
    await sync(fsA, fsB);
    expect((await open(b)).pages.map((p) => p.id)).toContain(gone);
  });

  it("stay on a device that has unsaved ink on them", async () => {
    const { fsA, fsB, a, b, nbA, nbB, save, open } = await twoDevices(true, 3);
    const id = nbA.pages[1].id;
    await a.trashPage(nbA.handle, nbA.pages, id);
    await sync(fsA, fsB);
    nbB.pages[1].strokes.push(stroke("unsaved"));
    await b.pullPages(nbB.handle, nbB.pages);
    expect(nbB.pages[1].id).toBe(id);
    await save(b, nbB, 1);
    await b.saveMetadata(DIR, nbB.handle.metadata);
    expect(ids(await open(b), 1)).toEqual(["unsaved"]);
  });
});

describe("Notebook files", () => {
  it("duplicates a page with its title and bookmark, sharing nothing with the original", async () => {
    const { a, nbA } = await twoDevices();
    const src = nbA.pages[0];
    src.title = "Heading";
    src.bookmark = { id: "bm", title: "Mark", color: "#f59e0b", createdAt: 1 };
    const line: DiagramConnectorElement = {
      ...box, id: "line", type: "connector", fromElementId: "t", startPoint: { x: 0, y: 0 }, endPoint: { x: 9, y: 9 },
      strokeColor: "#000000", strokeWidth: 1, arrowStart: false, arrowEnd: true, lineStyle: "straight",
    };
    src.elements.push({ ...textBox("t", "hello"), paragraphs: [{ runs: [{ text: "hello" }] }], by: "dev_b" }, line);
    const copy = (await a.duplicatePage(nbA.handle, nbA.pages, src.id))!;
    expect(copy.title).toBe("Heading");
    expect(copy.bookmark?.title).toBe("Mark");
    const [text, connector] = copy.elements as [TextElement, DiagramConnectorElement];
    expect(text.by).toBe("dev_a");
    expect(connector.fromElementId).toBe(text.id);
    text.paragraphs![0].runs[0].text = "changed";
    expect((src.elements[0] as TextElement).paragraphs![0].runs[0].text).toBe("hello");
  });

  it("still opens page versions after the notebook was renamed", async () => {
    const { fsA, a, nbA } = await twoDevices();
    const history = new VersionHistoryManager(fsA);
    const page = nbA.pages[0];
    page.strokes.push(stroke("v1"));
    await history.createSnapshot(DIR, page, "Manual");
    const renamed = await a.renameNotebook(nbA.handle, "Renamed");
    const [entry] = await history.listSnapshots(renamed.dirPath, page.id);
    expect(entry.snapshotPath.startsWith("Notebooks/Renamed/")).toBe(true);
    expect(await fsA.exists(entry.snapshotPath)).toBe(true);
  });

  it("does not write into a folder whose notebook.json has not synced yet", async () => {
    const { fsA, a } = await twoDevices();
    const before = await fsA.readText(`${DIR}/pages/001.ink`);
    await fsA.remove(`${DIR}/notebook.json`);
    const made = await a.createNotebook({ title: "Shared" });
    expect(made.handle.dirPath).toBe("Notebooks/Shared 2");
    expect(await fsA.readText(`${DIR}/pages/001.ink`)).toBe(before);
  });

  it("reads hand-edited files without leading out of the notebook or breaking on wrong types", async () => {
    const { nbA } = await twoDevices();
    const page = JSON.parse(serializePageData(nbA.pages[0]));
    page.elements = [
      { ...box, id: "i", type: "image", src: "../../../secret.png", opacity: 1 } satisfies ImageElement,
      { ...textBox("t", ""), content: 42 },
      { ...box, id: "w", type: "wikilink", color: "#000000" },
    ];
    page.pdfBackground = { pdfPath: "../x.pdf", pdfPageNumber: 1, rotation: 0 };
    const read = parsePageData(JSON.stringify(page)).data;
    expect((read.elements[0] as ImageElement).src).toBe("secret.png");
    expect((read.elements[1] as TextElement).content).toBe("");
    expect(read.elements[2]).toMatchObject({ target: "" });
    expect(read.pdfBackground?.pdfPath).toBe("x.pdf");
    const meta = parseNotebookMetadata(
      JSON.stringify({ ...nbA.handle.metadata, pageFiles: { a: "../../x.ink", b: "ok.ink" }, audioRecordings: [null, { id: "r", filePath: "../a.webm" }] }),
    ).data;
    expect(meta.pageFiles).toEqual({ b: "ok.ink" });
    expect(meta.audioRecordings.map((r) => r.filePath)).toEqual(["a.webm"]);
  });
});

describe("Pinch zoom", () => {
  it("zooms around the fingers when the canvas is not in the window's corner", () => {
    const viewport = new Viewport();
    const engine = new GestureEngine(viewport, new StylusInputManager(DEFAULT_SETTINGS.stylus), {
      onViewportChanged: () => undefined, onTwoFingerUndo: () => undefined, onThreeFingerRedo: () => undefined,
      onDoubleTapZoom: () => undefined, canvasOrigin: () => ({ x: 200, y: 100 }),
    });
    const at = (pointerId: number, clientX: number) => ({ pointerId, clientX, clientY: 300, pointerType: "touch" }) as NormalizedPointerInput;
    engine.onTouchDown(at(1, 400));
    engine.onTouchDown(at(2, 600));
    const before = viewport.screenToWorld(300, 200);
    engine.onTouchMove(at(1, 350), false);
    engine.onTouchMove(at(2, 650), false);
    const after = viewport.screenToWorld(300, 200);
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.y).toBeCloseTo(before.y, 3);
  });
});
