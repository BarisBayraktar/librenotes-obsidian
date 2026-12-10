# Architecture Overview

LibreNotes for Obsidian is organized into clean, decoupled modules with strict TypeScript types and zero circular dependencies:

```text
src/
├── types/          # Core data contracts: ink, elements, notebook, settings
├── utils/          # IDs, geometry/math, FNV-1a64 checksums, path/XML/URL sanitization
├── ink/            # PressureCurve, StylusInputManager (S Pen/Wacom/Palm Rejection),
│                   # StrokeEngine, BrushEngine (incl. OneNote effect inks), EraserEngine
├── templates/      # 16 pure-vector paper templates & paper tints
├── canvas/         # SpatialIndex (12k+ stroke culling), Viewport, GestureEngine,
│                   # PageRenderer, TileRenderer (offscreen static layer caching)
├── tools/          # ShapeRecognizer, RulerTool, LassoTool, StickerLibrary
├── history/        # Command-pattern UndoManager + persistent VersionHistoryManager
├── notebook/       # FileSystemAdapter, FormatSchema (v0->v1 + salvage), RecoveryJournal,
│                   # MarkdownBridge (.note.md), NotebookStore (.trash/, CRUD)
├── audio/          # AudioSyncEngine (stroke<->audio sync) & opt-in SpeechTranscriber
├── recognition/    # InkPrototypes, offline HandwritingRecognizer + trainer,
│                   # 2D spatial MathRecognizer -> LaTeX, MarkdownConverter
├── search/         # Vault-wide offline inverted search index with bbox jump targets
├── pdf/            # PdfImporter, PdfMacroParser (links/tabs/widgets/outlines), PdfAnnotator, pure-JS vector PdfExporter
├── export/         # SvgExporter, MarkdownExporter, PNG helper
├── import/         # ArchiveImporter (.librenote, Xournal++ editable ink, FineNotes, Noteshelf, Goodnotes, Notability, Samsung Notes/OneNote portable exports, PDF, images; preservation reporting)
├── obsidian/       # ObsidianIntegration (wikilinks, ```librenotes``` embeds), SettingsTab
├── ui/             # CoverArt (Astro/Composition/Band/Horizon/Custom), LibraryView, CanvasView, Modals
└── main.ts         # LibreNotesPlugin entry point
```

## Rendering & Input Pipeline

```text
PointerEvent (S Pen / Wacom / Touch / Mouse)
  └─► StylusInputManager (getCoalescedEvents + 4-layer Palm Rejection + tail/barrel detection)
        ├─► rejected-palm ──► ignored
        ├─► gesture-only  ──► GestureEngine (pinch zoom, pan, 2/3-finger undo/redo) ──► Viewport
        └─► draw / erase / lasso
              ├─► RulerTool (optional edge lock)
              ├─► StrokeEngine (stabilization + PressureCurve + AudioSyncEngine timestamp)
              ├─► EraserEngine (stroke / precision vector split / highlighter-only)
              └─► TileRenderer ──► PageRenderer (SpatialIndex culling + BrushEngine + Overlays)
```
