// The part of Obsidian's API that LibreNotes uses, small enough to read in one go.
// It behaves closely enough to try features out; it is not Obsidian.
import fs from "node:fs";
import path from "node:path";

const VAULT = path.join(__dirname, "vault");

// ─── DOM helpers Obsidian adds to every element ──────────────────────────────
function applyOptions(el, o) {
  if (typeof o === "string") o = { cls: o };
  if (!o) return el;
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
  if (o.text !== undefined) el.append(o.text);
  for (const [k, v] of Object.entries(o.attr ?? {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, String(v));
  for (const k of ["title", "type", "placeholder", "href", "value"]) if (o[k] !== undefined) el[k] = o[k];
  return el;
}
const make = (tag, o, cb) => {
  const el = applyOptions(document.createElement(tag), o);
  cb?.(el);
  return el;
};
Object.assign(Node.prototype, {
  createEl(tag, o, cb) {
    const el = applyOptions(document.createElement(tag), o);
    if (o?.prepend) this.insertBefore(el, this.firstChild);
    else this.appendChild(el);
    cb?.(el);
    return el;
  },
  createDiv(o, cb) { return this.createEl("div", o, cb); },
  createSpan(o, cb) { return this.createEl("span", o, cb); },
  empty() { while (this.firstChild) this.removeChild(this.firstChild); },
  detach() { this.parentNode?.removeChild(this); },
  appendText(t) { this.appendChild(document.createTextNode(t)); },
  instanceOf(type) { return this instanceof type; },
});
Object.defineProperty(Node.prototype, "doc", { get() { return this.ownerDocument ?? document; } });
Object.defineProperty(Node.prototype, "win", { get() { return this.doc.defaultView ?? window; } });
Object.assign(Element.prototype, {
  addClass(...c) { this.classList.add(...c); },
  addClasses(c) { this.classList.add(...c); },
  removeClass(...c) { this.classList.remove(...c); },
  toggleClass(c, on) { for (const x of [c].flat()) this.classList.toggle(x, on); },
  hasClass(c) { return this.classList.contains(c); },
  setText(t) { this.textContent = t; },
  getText() { return this.textContent; },
  setAttr(k, v) { if (v === null) this.removeAttribute(k); else this.setAttribute(k, String(v)); },
  setAttrs(o) { for (const [k, v] of Object.entries(o)) this.setAttr(k, v); },
  setCssStyles(s) { Object.assign(this.style, s); },
  setCssProps(p) { for (const [k, v] of Object.entries(p)) this.style.setProperty(k, v); },
  show() { this.style.display = ""; },
  hide() { this.style.display = "none"; },
});
Object.assign(window, {
  createEl: make,
  createDiv: (o, cb) => make("div", o, cb),
  createSpan: (o, cb) => make("span", o, cb),
  createFragment: (cb) => { const f = document.createDocumentFragment(); cb?.(f); return f; },
  activeDocument: document,
  activeWindow: window,
});

// ─── Small classes ───────────────────────────────────────────────────────────
export class Notice {
  constructor(message, timeout = 4500) {
    this.noticeEl = document.getElementById("notices").createDiv({ cls: "notice" });
    this.setMessage(message);
    if (timeout) setTimeout(() => this.hide(), timeout);
  }
  setMessage(message) { this.noticeEl.replaceChildren(message); return this; }
  hide() { this.noticeEl.remove(); }
}

export class Component {
  #cleanups = [];
  register(fn) { this.#cleanups.push(fn); }
  registerEvent() {}
  registerInterval(id) { this.register(() => clearInterval(id)); return id; }
  registerDomEvent(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    this.register(() => target.removeEventListener(type, fn, options));
  }
  unload() { for (const fn of this.#cleanups.splice(0)) fn(); }
}

export class TAbstractFile {
  constructor(p = "") {
    this.path = p;
    this.name = path.basename(p);
    this.extension = path.extname(p).slice(1);
    this.basename = path.basename(p, path.extname(p));
  }
}
export class TFile extends TAbstractFile {}
export class TFolder extends TAbstractFile {}

export const Platform = { isAndroidApp: false, isIosApp: false, isMobile: false, isMobileApp: false, isDesktop: true, isDesktopApp: true };
export const requireApiVersion = () => false;
export const normalizePath = (p) => p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
export const icons = new Map();
export const addIcon = (id, svg) => void icons.set(id, svg);
export function setIcon(el, id) {
  const svg = icons.get(id);
  if (svg) el.innerHTML = `<svg viewBox="0 0 100 100" width="18" height="18">${svg}</svg>`;
}

let pdfjs = null;
export function loadPdfJs() {
  // Kept as a runtime import: pdf.js ships as a module next to the bundle
  pdfjs ??= new Function("u", "return import(u)")(new URL("dist/pdf.min.mjs", document.baseURI).href).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("dist/pdf.worker.min.mjs", document.baseURI).href;
    return lib;
  });
  return pdfjs;
}

// ─── Views, modals and settings controls ─────────────────────────────────────
export class ItemView extends Component {
  constructor(leaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
    this.containerEl = make("div", { cls: "leaf" });
    this.contentEl = this.containerEl.createDiv({ cls: "view-content" });
  }
  getIcon() { return ""; }
  async onOpen() {}
  async onClose() {}
}

export class Modal {
  constructor(app) {
    this.app = app;
    this.containerEl = make("div", { cls: "modal-container" });
    this.modalEl = this.containerEl.createDiv({ cls: "modal", attr: { role: "dialog", "aria-modal": "true" } });
    this.modalEl.createEl("button", { cls: "modal-close-button", text: "×", attr: { "aria-label": "Close" } }).onclick = () => this.close();
    this.titleEl = this.modalEl.createDiv({ cls: "modal-title" });
    this.contentEl = this.modalEl.createDiv({ cls: "modal-content" });
    this.containerEl.addEventListener("pointerdown", (ev) => { if (ev.target === this.containerEl) this.close(); });
    this.onKey = (ev) => {
      if (ev.key !== "Escape" || document.querySelector(".modal-container:last-of-type") !== this.containerEl) return;
      ev.stopPropagation();
      this.close();
    };
  }
  setTitle(t) { this.titleEl.setText(t); return this; }
  onOpen() {}
  onClose() {}
  open() {
    document.body.append(this.containerEl);
    window.addEventListener("keydown", this.onKey, true);
    this.onOpen();
  }
  close() {
    if (!this.containerEl.isConnected) return;
    window.removeEventListener("keydown", this.onKey, true);
    this.containerEl.remove();
    this.onClose();
  }
}

export class Menu {
  menuEl = make("div", { cls: "menu", attr: { role: "menu" } });
  addItem(build) {
    const el = this.menuEl.createEl("button", { attr: { role: "menuitem", type: "button" } });
    const item = {
      setTitle(t) { el.setText(t); return item; },
      setIcon() { return item; },
      setDisabled(d) { el.disabled = d; return item; },
      onClick: (run) => { el.onclick = () => { this.hide(); run(); }; return item; },
    };
    build(item);
    return this;
  }
  addSeparator() { this.menuEl.createDiv({ cls: "menu-separator" }); return this; }
  showAtPosition({ x, y }) {
    document.querySelector(".menu")?.remove();
    document.body.append(this.menuEl);
    this.menuEl.style.left = `${Math.min(x, innerWidth - this.menuEl.offsetWidth - 6)}px`;
    this.menuEl.style.top = `${Math.min(y, innerHeight - this.menuEl.offsetHeight - 6)}px`;
    this.outside = (ev) => { if (ev.key === "Escape" || (ev.type === "pointerdown" && !this.menuEl.contains(ev.target))) this.hide(); };
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, this.outside, true);
    return this;
  }
  hide() {
    for (const type of ["pointerdown", "keydown"]) window.removeEventListener(type, this.outside, true);
    this.menuEl.remove();
  }
}

export class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = make("div");
  }
}

class Control {
  constructor(el, event = "input") {
    this.el = el;
    this.inputEl = this.selectEl = this.sliderEl = this.toggleEl = this.buttonEl = el;
    this.event = event;
  }
  getValue() { return this.el.type === "checkbox" ? this.el.checked : this.el.type === "range" ? Number(this.el.value) : this.el.value; }
  setValue(v) { if (this.el.type === "checkbox") this.el.checked = v; else this.el.value = v; return this; }
  onChange(fn) { this.el.addEventListener(this.event, () => fn(this.getValue())); return this; }
  setDisabled(d) { this.el.disabled = d; return this; }
  setTooltip(t) { this.el.title = t; return this; }
  setPlaceholder(t) { this.el.placeholder = t; return this; }
  setLimits(min, max, step) { const v = this.el.value; Object.assign(this.el, { min, max, step }); this.el.value = v; return this; }
  setDynamicTooltip() { return this; }
  addOption(value, text) { this.el.createEl("option", { value, text }); return this; }
  addOptions(all) { for (const [v, t] of Object.entries(all)) this.addOption(v, t); return this; }
  setButtonText(t) { this.el.setText(t); return this; }
  setIcon(id) { setIcon(this.el, id); return this; }
  setCta() { this.el.addClass("mod-cta"); return this; }
  setWarning() { this.el.addClass("mod-warning"); return this; }
  setDestructive() { return this.setWarning(); }
  setClass(c) { this.el.addClass(c); return this; }
  onClick(fn) { this.el.addEventListener("click", fn); return this; }
}

export class Setting {
  constructor(host) {
    this.settingEl = host.createDiv({ cls: "setting-item" });
    this.infoEl = this.settingEl.createDiv({ cls: "setting-item-info" });
    this.nameEl = this.infoEl.createDiv({ cls: "setting-item-name" });
    this.descEl = this.infoEl.createDiv({ cls: "setting-item-description" });
    this.controlEl = this.settingEl.createDiv({ cls: "setting-item-control" });
  }
  #add(tag, attr, cb, event) { cb(new Control(this.controlEl.createEl(tag, { attr }), event)); return this; }
  setName(t) { this.nameEl.replaceChildren(t); return this; }
  setDesc(t) { this.descEl.replaceChildren(t); return this; }
  setClass(c) { this.settingEl.addClass(c); return this; }
  setHeading() { this.nameEl.style.fontWeight = "600"; return this; }
  addText(cb) { return this.#add("input", { type: "text" }, cb); }
  addTextArea(cb) { return this.#add("textarea", {}, cb); }
  addToggle(cb) { return this.#add("input", { type: "checkbox" }, cb, "change"); }
  addSlider(cb) { return this.#add("input", { type: "range" }, cb, "change"); }
  addDropdown(cb) { return this.#add("select", {}, cb, "change"); }
  addColorPicker(cb) { return this.#add("input", { type: "color" }, cb); }
  addButton(cb) { return this.#add("button", { type: "button" }, cb); }
  addExtraButton(cb) { return this.addButton(cb); }
}

// ─── Vault: real files, kept inside test-app/vault ───────────────────────────
function onDisk(p) {
  const full = path.resolve(VAULT, normalizePath(p));
  if (full !== VAULT && !full.startsWith(VAULT + path.sep)) throw new Error(`Outside the test vault: ${p}`);
  return full;
}
const fsp = fs.promises;
export const adapter = {
  exists: async (p) => fs.existsSync(onDisk(p)),
  read: (p) => fsp.readFile(onDisk(p), "utf8"),
  write: (p, text) => fsp.writeFile(onDisk(p), text),
  async readBinary(p) { const b = await fsp.readFile(onDisk(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  writeBinary: (p, data) => fsp.writeFile(onDisk(p), new Uint8Array(data)),
  mkdir: (p) => fsp.mkdir(onDisk(p), { recursive: true }),
  remove: (p) => fsp.unlink(onDisk(p)),
  rmdir: (p, recursive) => (onDisk(p) === VAULT ? Promise.reject(new Error("Refusing to delete the vault")) : recursive ? fsp.rm(onDisk(p), { recursive: true }) : fsp.rmdir(onDisk(p))),
  rename: (a, b) => fsp.rename(onDisk(a), onDisk(b)),
  async list(p) {
    const entries = await fsp.readdir(onDisk(p), { withFileTypes: true });
    const at = (e) => normalizePath(`${p}/${e.name}`);
    return { files: entries.filter((e) => e.isFile()).map(at), folders: entries.filter((e) => e.isDirectory()).map(at) };
  },
  async stat(p) {
    const s = await fsp.stat(onDisk(p)).catch(() => null);
    return s && { type: s.isDirectory() ? "folder" : "file", size: s.size, mtime: s.mtimeMs, ctime: s.ctimeMs };
  },
};
fs.mkdirSync(VAULT, { recursive: true });

const fileAt = (p) => (p && fs.existsSync(onDisk(p)) && fs.statSync(onDisk(p)).isFile() ? new TFile(normalizePath(p)) : null);
function findLink(link) {
  const target = link.split("#")[0].split("|")[0];
  return fileAt(target) ?? fileAt(`${target}.md`);
}

// ─── Workspace: tabs in the main area, one fixed pane on the left ────────────
export class WorkspaceLeaf {
  constructor(app, host) {
    this.app = app;
    this.host = host;
    this.view = null;
  }
  async setViewState({ type, active }) {
    await this.#close();
    const create = this.app.viewTypes.get(type);
    if (!create) throw new Error(`Unknown view: ${type}`);
    this.view = create(this);
    this.host.append(this.view.containerEl);
    if (active !== false || this.app.workspace.active === this) this.app.workspace.activate(this);
    await this.view.onOpen();
    this.app.workspace.changed();
  }
  async #close() {
    const old = this.view;
    this.view = null;
    if (!old) return;
    await old.onClose();
    old.unload();
    old.containerEl.remove();
  }
  async detach() {
    await this.#close();
    this.app.workspace.forget(this);
  }
}

class Workspace {
  leaves = [];
  active = null;
  left = null;
  changed = () => {};
  constructor(app) { this.app = app; }
  #open() {
    const leaf = new WorkspaceLeaf(this.app, document.getElementById("views"));
    this.leaves.push(leaf);
    return leaf;
  }
  getLeaf(where) { return where || !this.active ? this.#open() : this.active; }
  getLeftLeaf() { return (this.left ??= new WorkspaceLeaf(this.app, document.getElementById("left"))); }
  getLeavesOfType(type) { return [this.left, ...this.leaves].filter((l) => l?.view?.getViewType() === type); }
  getActiveViewOfType(type) { return this.active?.view instanceof type ? this.active.view : null; }
  getActiveFile() { return null; }
  activate(leaf) {
    if (leaf === this.left) return;
    this.active = leaf;
    for (const l of this.leaves) if (l.view) l.view.containerEl.hidden = l !== leaf;
    window.dispatchEvent(new Event("resize")); // a canvas in a hidden tab had no size
    this.changed();
  }
  forget(leaf) {
    this.leaves = this.leaves.filter((l) => l !== leaf);
    if (this.active === leaf) {
      this.active = null;
      const next = this.leaves.at(-1);
      if (next) this.activate(next);
    }
    this.changed();
  }
  async revealLeaf(leaf) { this.activate(leaf); }
  openPopoutLeaf() { throw new Error("Not available in the test app"); }
  async openLinkText(link) {
    const file = findLink(link);
    new Notice(file ? `Obsidian would open: ${file.path}` : `Obsidian would create the note: ${link}`);
  }
  onLayoutReady(fn) { fn(); }
  on() { return {}; }
}

export class App {
  viewTypes = new Map();
  commands = [];
  workspace = new Workspace(this);
  vault = {
    adapter,
    getAbstractFileByPath: (p) => fileAt(p),
    cachedRead: (file) => adapter.read(file.path),
    read: (file) => adapter.read(file.path),
  };
  metadataCache = { getFirstLinkpathDest: (link) => findLink(link) };
  fileManager = { generateMarkdownLink: (file, _from, sub = "", alias = "") => `[[${file.path.replace(/\.md$/, "")}${sub}${alias ? `|${alias}` : ""}]]` };
}

const DATA = path.join(VAULT, ".librenotes-settings.json");
export class Plugin extends Component {
  constructor(app, manifest) {
    super();
    this.app = app;
    this.manifest = manifest;
  }
  async loadData() { return fs.existsSync(DATA) ? JSON.parse(await fsp.readFile(DATA, "utf8")) : null; }
  async saveData(data) { await fsp.writeFile(DATA, JSON.stringify(data, null, 2)); }
  registerView(type, create) { this.app.viewTypes.set(type, create); }
  registerMarkdownCodeBlockProcessor() {}
  addRibbonIcon() { return make("div"); }
  addSettingTab() {}
  addCommand(command) { this.app.commands.push(command); return command; }
}
