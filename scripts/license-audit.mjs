#!/usr/bin/env node
/*
 * LibreNotes for Obsidian — Dependency License Compatibility Audit (GPL-3.0-or-later)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import fs from "node:fs";
import path from "node:path";

const COMPATIBLE_LICENSES = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "Unlicense",
  "CC0-1.0",
  "MPL-2.0",
  "LGPL-3.0-or-later",
  "GPL-3.0-or-later",
  "Zlib",
  "Python-2.0",
  "BlueOak-1.0.0",
]);

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const runtimeDeps = Object.keys(pkg.dependencies || {});
const devDeps = Object.keys(pkg.devDependencies || {});

let failures = 0;

function inspectDep(depName, scope) {
  const depPkgPath = path.join("node_modules", depName, "package.json");
  if (!fs.existsSync(depPkgPath)) {
    console.error(`[LICENSE FAIL] Missing package.json for ${scope} dep "${depName}"`);
    failures++;
    return;
  }
  const meta = JSON.parse(fs.readFileSync(depPkgPath, "utf8"));
  const lic = typeof meta.license === "string" ? meta.license : meta.license?.type || "UNKNOWN";
  const ok =
    COMPATIBLE_LICENSES.has(lic) ||
    lic.split(/\s+OR\s+/i).some((part) => COMPATIBLE_LICENSES.has(part.replace(/[()]/g, "").trim()));

  if (!ok) {
    console.error(`[LICENSE FAIL] ${scope} dep "${depName}" has incompatible/unknown license: ${lic}`);
    failures++;
  } else {
    console.log(`  [OK] ${scope.padEnd(7)} ${depName}@${meta.version} — ${lic}`);
  }
}

console.log("Auditing dependencies for GPL-3.0-or-later compatibility:");
for (const d of runtimeDeps) inspectDep(d, "runtime");
for (const d of devDeps) inspectDep(d, "dev");

if (failures > 0) {
  console.error(`License Audit FAILED with ${failures} issue(s).`);
  process.exit(1);
}

console.log("License Audit PASSED.");
