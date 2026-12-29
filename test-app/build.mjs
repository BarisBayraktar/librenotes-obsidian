// Bundles the plugin's current source with the stand-in for Obsidian's API.
import esbuild from "esbuild";
import { cpSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "dist");
mkdirSync(out, { recursive: true });
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  cpSync(path.join(here, "node_modules/pdfjs-dist/build", file), path.join(out, file));
}
cpSync(path.join(here, "../styles.css"), path.join(out, "styles.css"));
await esbuild.build({
  entryPoints: [path.join(here, "app.js")],
  outfile: path.join(out, "app.js"),
  bundle: true,
  format: "iife",
  target: "es2022",
  sourcemap: "inline",
  loader: { ".png": "dataurl" },
  external: ["node:fs", "node:path"],
  platform: "browser",
  alias: { obsidian: path.join(here, "obsidian-shim.js") },
  logLevel: "warning",
});
console.log("Built the LibreNotes test app.");
