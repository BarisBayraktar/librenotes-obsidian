// Starts the real plugin inside the test window and adds a few sample notebooks.
import fs from "node:fs";
import path from "node:path";
import { App, Modal, Notice, adapter } from "obsidian";
import { PDFDocument, StandardFonts } from "pdf-lib";
import LibreNotesPlugin from "../src/main";
import manifest from "../manifest.json";
import { PdfImporter } from "../src/pdf/PdfImporter";
import { renderLibreNotesSettings } from "../src/obsidian/SettingsTab";
import { VIEW_TYPE_LIBRENOTES_LIBRARY } from "../src/ui/LibraryView";

const $ = (id) => document.getElementById(id);
const app = new App();
const plugin = new LibreNotesPlugin(app, manifest);
window.ln = { app, plugin };
window.addEventListener("unhandledrejection", (ev) => new Notice(`Error: ${ev.reason?.message ?? ev.reason}`, 9000));
window.addEventListener("error", (ev) => new Notice(`Error: ${ev.message}`, 9000));

// ─── Tabs ────────────────────────────────────────────────────────────────────
app.workspace.changed = () => {
  $("tabs").replaceChildren();
  for (const leaf of app.workspace.leaves) {
    if (!leaf.view) continue;
    const tab = $("tabs").createDiv({ cls: `tab ${leaf === app.workspace.active ? "is-active" : ""}` });
    const name = leaf.view.getDisplayText().replace(/^LibreNotes: /, "");
    tab.createEl("button", { cls: "tab-title", text: name, title: name }).onclick = () => app.workspace.activate(leaf);
    tab.createEl("button", { text: "×", title: "Close tab", attr: { "aria-label": `Close ${name}` } }).onclick = async () => {
      await leaf.detach();
      if (app.workspace.leaves.length === 0) await newTab();
    };
  }
};
// Notebook titles change without an event, so keep the tab names fresh
setInterval(() => {
  const shown = [...document.querySelectorAll(".tab-title")].map((t) => t.title).join("|");
  const now = app.workspace.leaves.filter((l) => l.view).map((l) => l.view.getDisplayText().replace(/^LibreNotes: /, "")).join("|");
  if (shown !== now) app.workspace.changed();
}, 500);
async function newTab() {
  await app.workspace.getLeaf("tab").setViewState({ type: VIEW_TYPE_LIBRENOTES_LIBRARY, active: true });
}
$("new-tab").onclick = () => void newTab();

// ─── Command palette & settings ──────────────────────────────────────────────
class Palette extends Modal {
  onOpen() {
    this.modalEl.addClass("palette");
    const usable = app.commands.filter((c) => (c.checkCallback ? c.checkCallback(true) : true));
    const input = this.contentEl.createEl("input", { attr: { type: "text", placeholder: "Search commands…" } });
    const list = this.contentEl.createDiv({ cls: "palette-list" });
    let shown = [];
    let at = 0;
    const run = (command) => {
      this.close();
      if (command.checkCallback) command.checkCallback(false);
      else command.callback?.();
    };
    const draw = () => {
      list.empty();
      shown.forEach((c, i) => {
        const btn = list.createEl("button", { text: c.name, cls: i === at ? "is-selected" : "" });
        btn.onclick = () => run(c);
        if (i === at) btn.scrollIntoView({ block: "nearest" });
      });
    };
    const filter = () => {
      const words = input.value.toLowerCase().split(/\s+/);
      shown = usable.filter((c) => words.every((w) => c.name.toLowerCase().includes(w)));
      at = 0;
      draw();
    };
    input.addEventListener("input", filter);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && shown[at]) run(shown[at]);
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      ev.preventDefault();
      at = Math.max(0, Math.min(shown.length - 1, at + (ev.key === "ArrowDown" ? 1 : -1)));
      draw();
    });
    filter();
    input.focus();
  }
}
class SettingsWindow extends Modal {
  onOpen() {
    const show = (section) => renderLibreNotesSettings(this.contentEl, app, plugin, section, show);
    show("home");
  }
}
$("open-commands").onclick = () => new Palette(app).open();
$("open-settings").onclick = () => new SettingsWindow(app).open();
window.addEventListener("keydown", (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "p") {
    ev.preventDefault();
    if (!document.querySelector(".modal-container")) new Palette(app).open();
  }
});
$("toggle-theme").onclick = () => {
  const dark = document.body.classList.toggle("theme-dark");
  document.body.classList.toggle("theme-light", !dark);
  $("toggle-theme").textContent = dark ? "Light" : "Dark";
};

// ─── Test note: shows pasted snips the way a Markdown note would ─────────────
$("toggle-note").onclick = () => {
  $("note").hidden = !$("note").hidden;
  window.dispatchEvent(new Event("resize"));
};
$("note-text").addEventListener("input", async () => {
  const links = [...$("note-text").value.matchAll(/!\[\[([^\]|]+\.png)\]\]/g)].map((m) => m[1]);
  const pictures = [];
  for (const link of links) {
    if (!(await adapter.exists(link))) continue;
    const img = document.createElement("img");
    img.alt = link;
    img.src = URL.createObjectURL(new Blob([await adapter.readBinary(link)], { type: "image/png" }));
    pictures.push(img);
  }
  $("note-preview").replaceChildren(...pictures);
});

// ─── Sample notebooks, made once ─────────────────────────────────────────────
async function samplePdf() {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const page = doc.addPage([595, 842]);
  page.drawText("Stellar Structure", { x: 60, y: 765, size: 24, font: bold });
  const column = (x, lines) => lines.forEach((t, i) => t && page.drawText(t, { x, y: 725 - i * 15, size: 11, font: body }));
  column(60, [
    "Stars are held together by gravity and sup-", "ported by pressure from hot gas. In hydro-", "static equilibrium these forces balance at",
    "every radius inside the star.", "", "Three things to try on this page:", "1. Drag across this text to select it.", "2. Copy it into the test note.",
    "3. Highlight it, then select it again to", "remove the highlight.",
  ]);
  column(320, [
    "The luminosity of a main sequence star rises", "steeply with its mass, so massive stars burn", "through their fuel much sooner than small", "ones do.",
  ]);
  const second = doc.addPage([595, 842]);
  second.drawText("A diagram to snip", { x: 60, y: 765, size: 24, font: bold });
  second.drawEllipse({ x: 300, y: 520, xScale: 150, yScale: 90, borderWidth: 2 });
  second.drawText("Core", { x: 285, y: 516, size: 14, font: body });
  return doc.save();
}
async function addSamples() {
  if (await adapter.exists(".samples-made")) return;
  const store = plugin.store;
  await new PdfImporter().importPdfAsNewNotebook(store, await samplePdf(), "Sample PDF.pdf");
  await store.createNotebook({ title: "Ink playground", initialPageCount: 3, template: { kind: "grid-5mm", paperTint: "cream" } });
  await store.createNotebook({ title: "Infinite board", pageMode: "infinite", pageSize: "infinite", template: { kind: "dot-grid", paperTint: "white" } });
  await adapter.write(".samples-made", "Delete the vault folder to start over.\n");
}

window.ready = (async () => {
  await plugin.onload();
  await addSamples();
  await plugin.activateSidebarView(false);
  await newTab();
})();
window.ready.catch((err) => new Notice(`Could not start: ${err.stack ?? err}`, 0));
