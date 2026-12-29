# LibreNotes Open File Format Specification (v1)

LibreNotes stores every notebook as ordinary, human-readable, sync-friendly files directly inside your Obsidian vault so your notes remain accessible and recoverable even without the plugin.

## Directory Layout

```text
Notebooks/<OptionalFolder>/<NotebookTitle>/
├── <NotebookTitle>.note.md   # Obsidian companion Markdown file
├── notebook.json             # Notebook metadata (JSON v1)
├── pages/
│   ├── 001.ink               # Page 1 vector ink & elements (JSON v1 + checksum)
│   └── 002.ink               # Page 2 ...
├── index/
│   └── handwriting.json      # Offline handwriting/math search index
├── audio/
│   └── lecture-001.webm      # Synchronized Opus/WebM audio recordings
├── attachments/              # Imported PDFs, images, custom cover images
├── templates/                # Custom page templates
├── .history/<pageId>/        # Immutable page version snapshots
└── .recovery/                # Transient write-ahead crash recovery journal
```

Deleted pages and notebooks are moved to `Notebooks/.trash/` with a `manifest.json` so they can be restored cleanly.

## `.ink` Page Schema (`formatVersion: 1`)

Each `pages/<NNN>.ink` file is UTF-8 formatted JSON:

```json
{
  "formatVersion": 1,
  "id": "pg_...",
  "pageNumber": 1,
  "width": 595.28,
  "height": 841.89,
  "orientation": "portrait",
  "sizePreset": "a4",
  "template": {
    "kind": "ruled-college",
    "paperTint": "cream",
    "lineSpacingPt": 24,
    "marginLeftPt": 64
  },
  "rotation": 0,
  "strokes": [
    {
      "id": "str_...",
      "layer": "ink",
      "createdAt": 1765315200000,
      "audioId": "aud_...",
      "audioStartMs": 12450,
      "audioEndMs": 13120,
      "style": {
        "brush": "fountain",
        "width": 2.4,
        "color": "#1a1d24",
        "effect": "galaxy",
        "opacity": 1,
        "smoothing": 0.45,
        "pressureSensitivity": 0.75,
        "tiltSensitivity": 0.6,
        "nibAngle": 42,
        "taperEnds": true
      },
      "bbox": { "minX": 40, "minY": 60, "maxX": 180, "maxY": 120 },
      "points": [
        { "x": 40.0, "y": 60.0, "pressure": 0.62, "tiltX": 12, "tiltY": 8, "timestamp": 1765315200000, "audioTimeMs": 12450 }
      ]
    }
  ],
  "elements": [],
  "pdfLinks": [
    {
      "id": "pdfl_...",
      "bbox": { "minX": 551.46, "minY": 0, "maxX": 612, "maxY": 78.24 },
      "action": { "kind": "goto", "pdfPageNumber": 31 },
      "label": "Jump to Page 31",
      "sourceSubtype": "Link"
    }
  ],
  "createdAt": 1765315200000,
  "updatedAt": 1765315205000,
  "checksum": "fnv1a64:..."
}
```

### Integrity, Migration & Recovery
- **Checksum:** `checksum` is a deterministic `fnv1a64` digest over the canonical JSON body (excluding `checksum`). External edits or sync conflicts trigger a non-destructive warning while still loading all valid data.
- **Schema Migration:** Legacy v0 flat-stroke objects are automatically upgraded to v1 on load.
- **Truncated / Corrupted File Salvage:** If JSON parsing fails, `FormatSchema.ts` scans the `"strokes"` array and salvages every intact stroke object rather than discarding the page.
- **Write-Ahead Crash Recovery:** Before overwriting a page file, `RecoveryJournal.ts` persists a validated journal entry inside `.recovery/` and removes it only after the destination write succeeds.

## Portable `.librenote` Archive

A `.librenote` file is a standard ZIP archive containing `notebook.json`, `pages/*.ink`, `index/`, `attachments/`, `audio/`, and `templates/` (excluding transient `.recovery/`, `.history/`, and `.trash/`).

## Collaboration files (`collab/`, optional)

Written only while collaboration is on. Each device writes only its own files, so a sync tool never has to merge them.

- `collab/devices/<deviceId>.json`: `{ id, name, color, lastSeen, pageId? }`
- `collab/<pageId>/<deviceId>.json`: `{ device, items: { <itemId>: { t, kind, v } } }`, the newest change this device made to each item. `kind` is `stroke`, `element` or `meta` (key `@meta`: page settings), `t` is the time in ms, and `v` is the item, or `null` when it was deleted.

For each item the change with the highest `t` wins (then the highest device id). Strokes and elements carry an optional `by`: the id of the device that added them. The `.ink` files stay complete on their own and can be read without this folder.
