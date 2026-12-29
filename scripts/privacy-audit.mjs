#!/usr/bin/env node
/*
 * LibreNotes for Obsidian — Automated Privacy, Network & Security Static Audit
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Reads the sources, the built main.js and styles.css. It catches network code written plainly,
 * not code that hides it (names assembled from pieces).
 */

import fs from "node:fs";
import path from "node:path";
import { transformSync } from "esbuild";

// The only network call: the opt-in Whisper server, which the module restricts to this machine
const WHISPER_FILE = "src/audio/SpeechTranscriber.ts";
const WHISPER_DEFAULT = /window\.fetch\.bind\(window\)/g;
const WHISPER_CALL = /\bfetcher\(settings\.localEndpointUrl,\{method:"POST",body:form,redirect:"error"\}\)/g;

/** Addresses that may appear: XML namespaces, the local Whisper default, links the reader taps */
const ALLOWED_URLS = [
  /^http:\/\/www\.w3\.org\//,
  /^http:\/\/127\.0\.0\.1:8178\/inference$/,
  /^https:\/\/codefloe\.com\/BarisBayraktar\/librenotes-obsidian(\/[\w/-]*)?$/,
  /^https:\/\/github\.com\/Hopding\/pdf-lib$/, // in one of pdf-lib's error messages
];

const FORBIDDEN_PATTERNS = [
  { name: "fetch", re: /\bfetch\b/ },
  { name: "Obsidian requestUrl / request", re: /\brequestUrl\b|\brequest\s*\(|\{[^{}]*\brequest\b[^{}]*\}\s*from\s*"obsidian"/ },
  { name: "XMLHttpRequest", re: /\bXMLHttpRequest\b/ },
  { name: "WebSocket", re: /\bWebSocket\b/ },
  { name: "EventSource", re: /\bEventSource\b/ },
  { name: "WebRTC / WebTransport", re: /\b(RTCPeerConnection|WebTransport)\b/ },
  { name: "sendBeacon", re: /\bsendBeacon\b/ },
  { name: "worker script loading", re: /\bimportScripts\b|\bserviceWorker\b/ },
  { name: "dynamic import of a non-local module", re: /(?<![\w.$])import\s*\((?!\s*["'`]\.)/ },
  { name: "Node / Electron network module", re: /(\bfrom|\bimport|\brequire\s*\()\s*["'](node:)?(https?|http2|net|tls|dgram|dns|child_process|electron)["']/ },
  { name: "window.require", re: /\bwindow\.require\b/ },
  { name: "remote resource address", re: /(\bsrc\s*[:=]|\bnew\s+(Audio|Image|Worker)\s*\(|\burl\(|@import)\s*\\?["'`]?\s*(https?:|wss?:)?\/\/[\w-]/i },
  { name: "remote resource address", re: /setAttribute\(\s*["'](src|srcset|poster|data)["']\s*,\s*["'`](https?:|wss?:)?\/\/[\w-]/i },
  { name: "protocol-relative address", re: /(["'`]|\b(src|href)=\\?["']?)\/\/[\w-]+\.[\w.-]+/ },
  { name: "eval()", re: /\beval\s*\(/ },
  { name: "new Function()", re: /\bnew\s+Function\s*\(/ },
  { name: "HTML string injection", re: /\.(inner|outer)HTML\s*\+?=|\binsertAdjacentHTML\b|\bsrcdoc\b|\bdocument\.write(ln)?\b/ },
  { name: "script element", re: /\bcreate(El|Element)\(\s*["']script["']/ },
];

// Opening a link the reader tapped is allowed only where the address is checked first
const OPEN_FILE = "src/ui/CanvasView.ts";
const OPEN_WINDOW = /\bwindow\.open\s*\(|\bopenExternal\b/;

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

/** The code without comments (which may name addresses) and without embedded pictures. */
function codeOf(file) {
  const loader = /\.tsx$/.test(file) ? "tsx" : /\.[cm]?ts$/.test(file) ? "ts" : "js";
  const { code } = transformSync(fs.readFileSync(file, "utf8"), { loader, minifyWhitespace: true, legalComments: "none", charset: "utf8" });
  return code.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, "data:");
}

let failures = 0;
const fail = (where, what) => {
  console.error(`[PRIVACY/SECURITY FAIL] ${where}: ${what}`);
  failures++;
};

function check(rel, code) {
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.re.test(code)) fail(rel, `matched forbidden pattern "${pat.name}"`);
  }
  for (const [url] of code.matchAll(/\b(?:https?|wss?|ftp):\/\/[^\s"'`)<>\\]*/gi)) {
    if (!ALLOWED_URLS.some((re) => re.test(url))) fail(rel, `address not on the allow list: ${url}`);
  }
}

const files = walk(path.resolve("src"));
for (const file of files) {
  const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
  let code = codeOf(file);
  if (rel === WHISPER_FILE) {
    const calls = code.match(WHISPER_CALL)?.length ?? 0;
    if (calls !== 1 || (code.match(/\bfetcher\(/g)?.length ?? 0) !== 1) {
      fail(rel, "the Whisper upload is no longer the one call to the configured endpoint that refuses redirects");
    }
    if (!code.includes("isLocalhostUrl(settings.localEndpointUrl)")) fail(rel, "the localhost check is missing");
    code = code.replace(WHISPER_DEFAULT, "");
  }
  if (rel !== OPEN_FILE && OPEN_WINDOW.test(code)) fail(rel, "opens an external window");
  check(rel, code);
}

// The bundle also holds the dependencies
if (fs.existsSync("main.js")) {
  const bundle = codeOf(path.resolve("main.js"));
  if ((bundle.match(WHISPER_DEFAULT)?.length ?? 0) > 1) fail("main.js", "more than the Whisper upload reaches for fetch");
  check("main.js", bundle.replace(WHISPER_DEFAULT, ""));
} else {
  console.log("main.js is not built: only the sources were checked.");
}

if (fs.existsSync("styles.css")) {
  const css = fs.readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  if (/(url\(|@import)\s*["']?\s*(https?:)?\/\/[\w-]/i.test(css)) fail("styles.css", "loads a remote resource");
}

// Verify default settings disable Speech-to-Text
const settingsText = fs.readFileSync(path.resolve("src/types/settings.ts"), "utf8");
if (!/speechToText:\s*\{[\s\S]*?enabled:\s*false/.test(settingsText)) {
  fail("src/types/settings.ts", "DEFAULT_SETTINGS.speechToText.enabled is not false!");
}

if (failures > 0) {
  console.error(`Privacy & Security Audit FAILED with ${failures} issue(s).`);
  process.exit(1);
}

console.log(`Privacy & Security Audit PASSED across ${files.length} source files.`);
