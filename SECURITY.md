# Security Policy & Threat Model

## Defenses Built Into LibreNotes

- **Path Traversal Prevention (`src/utils/sanitize.ts`):** All user-supplied notebook titles, folder paths, attachment filenames, and imported ZIP archive entry keys are sanitized (`sanitizeFilename`, `sanitizeVaultPath`, rejection of `..` segments).
- **XSS & SVG/XML Injection Prevention:**
  - Zero use of `innerHTML`, `outerHTML`, `eval()`, `new Function()`, or `document.write()` across the entire codebase (verified by `npm run audit:privacy`).
  - All SVG exports escape user text and attributes via `escapeXml()`.
  - Embedded SVGs rendered inside Obsidian UI are parsed via `DOMParser` (`image/svg+xml`) and imported safely as DOM nodes.
- **Network & SSRF Guardrails:**
  - `isLocalhostUrl()` enforces strict loopback validation (`localhost`, `127.0.0.1`, `::1`, `*.localhost`) for opt-in local Whisper and local AI endpoints.
- **Data Integrity & Corruption Resilience:**
  - Write-ahead crash recovery journal (`RecoveryJournal.ts`), deterministic checksums (`checksum.ts`), schema validation, and malformed-JSON stroke salvage prevent data loss on abrupt crashes or partial syncs.
- **Dependency Hygiene:**
  - Only two minimal, pure-JS, MIT-licensed runtime dependencies (`pdf-lib`, `fflate`), audited automatically by `npm run audit:licenses`.

## Reporting a Vulnerability

Please report security issues privately or via the repository issue tracker at [https://codefloe.com/BarisBayraktar/librenotes-obsidian/issues](https://codefloe.com/BarisBayraktar/librenotes-obsidian/issues).
