// Electron window for the LibreNotes test app. Only loads files from this folder; every
// notebook you make goes to ./vault, never to your real Obsidian vault.
const { app, BrowserWindow, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const smoke = process.env.LN_SMOKE;
app.setPath("userData", path.join(__dirname, "dist", smoke ? "profile-smoke" : "profile"));
if (smoke) app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    show: !smoke,
    title: "LibreNotes test app",
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, spellcheck: false, offscreen: Boolean(smoke) },
  });
  win.setMenu(null); // so Ctrl+W, Ctrl+R… reach the plugin like they do in Obsidian
  // Web links open in the normal browser; this window never leaves its own page
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (ev) => ev.preventDefault());
  // The microphone is used by lecture recordings, the clipboard by copy and paste
  const allowed = new Set(["media", "clipboard-read", "clipboard-sanitized-write", "fullscreen"]);
  win.webContents.session.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  win.webContents.on("before-input-event", (_ev, input) => {
    if (input.type === "keyDown" && input.key === "F12") win.webContents.toggleDevTools();
    if (input.type === "keyDown" && input.key === "F5") win.webContents.reload();
  });

  if (smoke) win.webContents.on("console-message", (ev) => console.log(`[${ev.level}] ${ev.message}`));
  await win.loadFile(path.join(__dirname, "index.html"));
  if (smoke) {
    try {
      const result = await win.webContents.executeJavaScript(fs.readFileSync(smoke, "utf8"));
      console.log("RESULT", JSON.stringify(result, null, 1));
      fs.writeFileSync(`${smoke}.png`, (await win.webContents.capturePage()).toPNG());
    } catch (err) {
      console.log("FAILED", err);
    }
    app.quit();
  }
});
app.on("window-all-closed", () => app.quit());
