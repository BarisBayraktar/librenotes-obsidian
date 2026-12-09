#!/usr/bin/env node
/*
 * LibreNotes for Obsidian — Automated Privacy, Network & Security Static Audit
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import fs from "node:fs";
import path from "node:path";

const SRC_DIR = path.resolve("src");

// Only these two strictly opt-in modules (disabled by default) may reference `fetch`
const ALLOWED_NETWORK_FILES = new Set([
  "src/recognition/LocalAiBridge.ts",
  "src/audio/SpeechTranscriber.ts",
]);

const FORBIDDEN_PATTERNS = [
  { name: "XMLHttpRequest", re: /\bXMLHttpRequest\b/ },
  { name: "WebSocket", re: /\bnew\s+WebSocket\b/ },
  { name: "sendBeacon", re: /\bsendBeacon\b/ },
  { name: "eval()", re: /\beval\s*\(/ },
  { name: "new Function()", re: /\bnew\s+Function\s*\(/ },
  { name: "innerHTML assignment", re: /\.innerHTML\s*=/ },
  { name: "outerHTML assignment", re: /\.outerHTML\s*=/ },
  { name: "document.write", re: /\bdocument\.write\b/ },
  { name: "External CDN / analytics URL", re: /https?:\/\/(?:www\.)?(?:google-analytics|mixpanel|sentry|segment|openai\.com|anthropic\.com|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare)/i },
];

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

let failures = 0;
const files = walk(SRC_DIR);

for (const file of files) {
  const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
  const text = fs.readFileSync(file, "utf8");

  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.re.test(text)) {
      console.error(`[PRIVACY/SECURITY FAIL] ${rel}: matched forbidden pattern "${pat.name}"`);
      failures++;
    }
  }

  if (/\bfetch\s*\(/.test(text) || /\brequestUrl\s*\(/.test(text)) {
    if (!ALLOWED_NETWORK_FILES.has(rel)) {
      console.error(`[PRIVACY FAIL] ${rel}: unexpected network call outside opt-in modules`);
      failures++;
    }
  }
}

// Verify default settings disable AI and Speech-to-Text
const settingsText = fs.readFileSync(path.join(SRC_DIR, "types/settings.ts"), "utf8");
if (!/localAi:\s*\{[\s\S]*?enabled:\s*false/.test(settingsText)) {
  console.error("[PRIVACY FAIL] DEFAULT_SETTINGS.localAi.enabled is not false!");
  failures++;
}
if (!/speechToText:\s*\{[\s\S]*?enabled:\s*false/.test(settingsText)) {
  console.error("[PRIVACY FAIL] DEFAULT_SETTINGS.speechToText.enabled is not false!");
  failures++;
}

if (failures > 0) {
  console.error(`Privacy & Security Audit FAILED with ${failures} issue(s).`);
  process.exit(1);
}

console.log(`Privacy & Security Audit PASSED across ${files.length} TypeScript source files.`);
