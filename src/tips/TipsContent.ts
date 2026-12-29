/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Content of the Tips page: every feature, gesture and shortcut, grouped by topic.
 * `keys` are shown as keyboard chips; `level` marks what to learn first.
 */

export type TipLevel = "start" | "everyday" | "pro";

export interface Tip {
  id: string;
  title: string;
  body: string;
  keys?: string[];
  level?: TipLevel;
}

export interface TipSection {
  id: string;
  title: string;
  icon: string;
  intro: string;
  tips: Tip[];
}

export const TIP_SECTIONS: TipSection[] = [
  {
    id: "start",
    title: "First five minutes",
    icon: "sparkles",
    intro: "The handful of things that make LibreNotes feel natural from the first page.",
    tips: [
      {
        id: "start-library",
        title: "Everything starts in the Library",
        body: "Open it from the LibreNotes ribbon icon or the command “Open notebook library”. New → Notebook, Lecture, Planner or Folder creates things; the bookshelf shows covers, the list view shows details, and Favorites, Recents, Tags and Trash sit in the sidebar.",
        level: "start",
      },
      {
        id: "start-files",
        title: "Your notebooks are ordinary files in your vault",
        body: "Each notebook is a folder under Notebooks/ with open JSON pages, a notebook.json and a companion <Name>.note.md. Sync them with Obsidian Sync, Syncthing, Git or Nextcloud; nothing is uploaded anywhere and there is no account.",
        level: "start",
      },
      {
        id: "start-pen-finger",
        title: "Pen draws, fingers navigate",
        body: "With Palm Rejection on, only a stylus writes: one finger pans, two fingers pinch to zoom, a two-finger tap undoes and a three-finger tap redoes. Turn it off (Page options → Palm Rejection) when you want to draw with a finger or mouse.",
        level: "start",
      },
      {
        id: "start-undo",
        title: "Undo is always one tap away",
        body: "The two arrows at the top of the floating left dock are Undo and Redo. On a keyboard use Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y); on a tablet tap with two fingers (undo) or three fingers (redo).",
        keys: ["Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Y"],
        level: "start",
      },
      {
        id: "start-autosave",
        title: "There is no Save button",
        body: "Your strokes are autosaved a moment after you lift the pen, and at least every few seconds while you keep writing, with a write-ahead recovery journal: a crash or a closed laptop loses at most the last few seconds. Older states of each page are kept in Page Version History.",
        level: "start",
      },
      {
        id: "start-tips",
        title: "Come back here any time",
        body: "Open this page from the lightbulb in the Library header or the command “Open tips & shortcuts”. Type in the search box to find a tip by any word.",
        level: "start",
      },
    ],
  },
  {
    id: "writing",
    title: "Pens, highlighters & ink",
    icon: "pen",
    intro: "Five pen types, three highlighters and special-effect inks, all vector and pressure sensitive.",
    tips: [
      {
        id: "pen-types",
        title: "Pick the pen by how it feels",
        body: "Fountain (calligraphic nib that reacts to tilt), Ballpoint (even line), Felt marker (bold, flat), Calligraphy brush (expressive) and 2B pencil (paper-grain texture and tilt shading). Tap a pen in the top bar to use it; tap it again for colour, width and smoothing.",
        level: "everyday",
      },
      {
        id: "pen-dock",
        title: "Your favourite pens live in the left dock",
        body: "The floating dock on the left holds your saved pens and highlighters for one-tap switching mid-sentence. Press + to save the current pen or highlighter as a favourite; edit the dock to reorder or delete presets.",
        level: "everyday",
      },
      {
        id: "pen-highlighter",
        title: "Highlighters never cover your writing",
        body: "Highlighters draw on a layer under the ink with multiply blending, so dark ink and PDF text stay crisp. Tap the highlighter again to choose Chisel, Round or Straight (it snaps to a straight line) and its colour.",
        level: "everyday",
      },
      {
        id: "pen-effects",
        title: "Special-effect inks",
        body: "Rainbow, Galaxy, Nova, Lava, Ocean and Metallic Gold, Silver and Bronze inks have multi-colour gradients and shimmer. They export to SVG as real gradients, not pictures.",
        level: "pro",
      },
      {
        id: "pen-shapes",
        title: "Hold to snap a shape",
        body: "Draw a rough line, arrow, circle, ellipse, triangle, rectangle, pentagon, hexagon, octagon or star and keep the pen still at the end: it snaps into a clean shape. Do not lift yet: moving the pen now resizes and turns the shape (or swings the end of a line). Turn this off in Settings → Hold-to-snap geometric shapes if you prefer free drawing.",
        level: "everyday",
      },
      {
        id: "pen-pressure",
        title: "Tune pressure to your hand",
        body: "Settings → Pressure curve gamma changes how quickly lines thicken as you press. Lower values give thick lines with a light touch; higher values need firmer pressure.",
        level: "pro",
      },
      {
        id: "pen-left",
        title: "Left-handed?",
        body: "Settings → Left-handed toolbar layout moves the dock and controls to the side your hand does not cover.",
        level: "everyday",
      },
    ],
  },
  {
    id: "stylus",
    title: "S Pen, Wacom & palm rejection",
    icon: "palm",
    intro: "Made for real styluses: hover, buttons, tilt and a palm that can rest on the glass.",
    tips: [
      {
        id: "stylus-palm",
        title: "Rest your palm on the screen",
        body: "Palm rejection has four layers: touches are ignored while the pen hovers, for a short cooldown after you lift it (Settings → Post-pen palm cooldown), when the contact is palm-sized, and entirely in pen-only mode.",
        level: "start",
      },
      {
        id: "stylus-spen-erase",
        title: "S Pen: hold the side button to erase",
        body: "Hold the S Pen button and move over ink: the hover ring turns red and the eraser is active. A quick click of the button toggles eraser/pen instead. Known Android limit: when the nib touches the glass with the button already held, erasing starts after about a second.",
        level: "everyday",
      },
      {
        id: "stylus-wacom",
        title: "Wacom: flip the pen to erase",
        body: "The tail eraser on Wacom pens (Intuos, Cintiq, One, EMR/AES) erases automatically. Both barrel buttons can be set to Eraser or Lasso in Settings.",
        level: "everyday",
      },
      {
        id: "stylus-hover",
        title: "Hover ring",
        body: "While the pen hovers, a ring shows where and how wide the line will be (red for the eraser). Turn it off in Settings → Stylus hover cursor ring.",
        level: "pro",
      },
      {
        id: "stylus-debug",
        title: "Something odd with your pen?",
        body: "Settings → Stylus input debugger (or Page options → S Pen Debug) shows the raw pen signals on the canvas. Copy the log into a bug report.",
        level: "pro",
      },
    ],
  },
  {
    id: "tools",
    title: "Eraser, lasso, ruler & tools",
    icon: "lasso",
    intro: "Everything in the top toolbar, and what each tool does when you tap it again.",
    tips: [
      {
        id: "tool-eraser",
        title: "Three erasers",
        body: "Precision erases only what you rub out (it splits strokes cleanly), Whole stroke removes entire strokes, and Highlighter only leaves your ink alone. Choose the default in Settings → Default eraser mode.",
        keys: ["E"],
        level: "everyday",
      },
      {
        id: "tool-lasso",
        title: "Lasso: circle, tap or drag",
        body: "Draw around ink to select it, or just tap an element to select it. Drag the selection to move it; use the handles to resize and rotate.",
        keys: ["L"],
        level: "everyday",
      },
      {
        id: "tool-lasso-actions",
        title: "What a selection can do",
        body: "The selection bar copies, cuts, pastes, snips to a picture, rotates (+15°), resizes (Larger/Smaller), duplicates, groups, recolours, highlights, saves the selection as a stamp, deletes, and converts handwriting into → Markdown, → LaTeX, → [[Link]], → Heading or → #Tag.",
        keys: ["Ctrl+C", "Ctrl+X", "Ctrl+V", "Delete"],
        level: "everyday",
      },
      {
        id: "tool-lasso-paste",
        title: "Paste ink into another notebook",
        body: "Copied ink stays on the LibreNotes clipboard, so you can paste it on another page, in another tab or in another notebook. Pictures in the selection are copied into the notebook you paste into; links to a recording stay behind. With a mouse, right-click in the lasso tool for Copy, Cut, Paste here and Delete.",
        keys: ["Ctrl+C", "Ctrl+V"],
        level: "everyday",
      },
      {
        id: "tool-snip",
        title: "Snip part of a page into a note",
        body: "Page options → Snip, then drag a box around a diagram, a derivation or part of a PDF. It is saved as a PNG in the notebook's attachments and an embed link is copied, ready to paste into any Markdown note. “Snip” in the selection bar does the same for lassoed ink.",
        level: "everyday",
      },
      {
        id: "tool-hotkeys",
        title: "Give any tool or pen its own hotkey",
        body: "With a notebook open, the command palette lists every tool, pen presets 1–4, highlighter presets 1–4, next ink color, next ink size, zoom to fit and more. Assign keys to them in Settings → Hotkeys (search for LibreNotes); handy for tablet express keys too.",
        level: "pro",
      },
      {
        id: "tool-ruler",
        title: "A ruler you can put anywhere",
        body: "Press R (or the ruler button). Drag its middle to move it, drag its ends to rotate (it snaps every 15°), or scroll the mouse wheel over it to turn it 5° at a time. Lines drawn along it come out perfectly straight.",
        keys: ["R"],
        level: "everyday",
      },
      {
        id: "tool-space",
        title: "Make room without moving everything by hand",
        body: "The Add Space tool: drag down from a point to push everything below it down, or drag up to close a gap. Undo puts it all back.",
        level: "pro",
      },
      {
        id: "tool-tape",
        title: "Study tape hides answers",
        body: "Draw study tape over a definition or answer. Tap the tape to reveal what is under it, tap again to hide it, and test yourself while revising.",
        level: "everyday",
      },
      {
        id: "tool-stickers-stamps",
        title: "Stickers and stamps",
        body: "Stickers come in categories and can be tinted. Stamps (checkmark, star, arrow…) use your pen colour; make your own from a picture, by drawing one, or from a lasso selection (“Save as stamp”). Tap a stamp to drop it in the middle of the page or drag it into place.",
        level: "everyday",
      },
      {
        id: "tool-math",
        title: "Equations and a calculator",
        body: "The Σ tool places a LaTeX equation box with a live preview and quick buttons (fractions, roots, integrals, Greek letters). The calculator panel is a scientific calculator that slides over the page.",
        level: "pro",
      },
      {
        id: "tool-laser",
        title: "Laser pointer",
        body: "Point at something without leaving ink: the laser trail fades within a second. It is also in Instructor mode.",
        level: "everyday",
      },
      {
        id: "tool-keys",
        title: "One-key tool switching",
        body: "On a keyboard: P pen, E eraser, L lasso, T text, R ruler.",
        keys: ["P", "E", "L", "T", "R"],
        level: "pro",
      },
    ],
  },
  {
    id: "text",
    title: "Typing & Markdown",
    icon: "text",
    intro: "Type straight onto the paper like OneNote, with full formatting and Markdown.",
    tips: [
      {
        id: "text-anywhere",
        title: "Tap anywhere and type",
        body: "With the Text tool, tap any spot: the cursor appears right there in a frameless box. It grows as you type and wraps at the page edge. Tap somewhere else to finish; boxes you never typed in disappear.",
        keys: ["T"],
        level: "start",
      },
      {
        id: "text-move",
        title: "Move and size a text box",
        body: "While editing, a thin grey bar sits on top of the box: drag it to move the box, or tap its trash icon to delete it. Drag the right edge to fix a width; from then on the box wraps there.",
        level: "everyday",
      },
      {
        id: "text-format",
        title: "Full formatting",
        body: "The bar above the box sets font, size, bold, italic, underline, strikethrough, highlight and text colours, headings, quote and code styles, bullet, numbered and checkbox lists, indentation, alignment, line spacing and box fill.",
        keys: ["Ctrl+B", "Ctrl+I", "Ctrl+U", "Tab", "Shift+Tab"],
        level: "everyday",
      },
      {
        id: "text-md-type",
        title: "Markdown as you type",
        body: "At the start of a line: “# ”, “## ”, “### ” for headings, “- ” for bullets, “1. ” for numbers, “[ ] ” for a checkbox, “> ” for a quote, ``` for code. Inside a line: **bold**, *italic*, ~~strike~~, ==highlight==, `code`. Each conversion is one undo step, so Ctrl+Z brings the raw characters back.",
        level: "everyday",
      },
      {
        id: "text-md-paste",
        title: "Paste Markdown, get formatting",
        body: "Pasting a Markdown note converts headings, emphasis, lists, tasks, quotes, code blocks, links and Obsidian callouts (> [!note]) into formatted text. Plain text stays plain.",
        level: "everyday",
      },
      {
        id: "text-md-out",
        title: "Your text goes back to Obsidian as Markdown",
        body: "Text boxes appear in the notebook's .note.md as real Markdown, so Obsidian search, backlinks and graph see them.",
        level: "pro",
      },
      {
        id: "text-sticky",
        title: "Sticky notes",
        body: "Sticky notes have five colours and fold up to a strip when you need the space underneath.",
        level: "everyday",
      },
      {
        id: "text-escape",
        title: "Finish with Escape",
        body: "Escape closes the box you are typing in, the same as tapping elsewhere.",
        keys: ["Esc"],
        level: "pro",
      },
    ],
  },
  {
    id: "pages",
    title: "Pages, paper & navigation",
    icon: "pages",
    intro: "Paper types, page tools, and getting around big notebooks quickly.",
    tips: [
      {
        id: "pages-modes",
        title: "Pages, scroll or infinite canvas",
        body: "Choose per notebook: fixed pages (A4, Letter, Legal, A5, B5, 16:9 or custom), one continuous vertical scroll, or an infinite canvas with no edges.",
        level: "start",
      },
      {
        id: "pages-paper",
        title: "Paper for every subject",
        body: "Ruled (narrow, college, wide), Cornell, Lecture, 5 mm / 10 mm / engineering grids, dot grid, millimetre, isometric, hexagonal, polar sky chart, semi-log graph, music staff, calligraphy and planners, on white, cream, vintage, dark, blueprint or any custom paper colour.",
        level: "everyday",
      },
      {
        id: "pages-add",
        title: "Adding pages",
        body: "+ Page in the bottom bar adds a page after the current one. The + menu lets you choose its paper, add a picture, or import a PDF into this notebook.",
        level: "everyday",
      },
      {
        id: "pages-options",
        title: "Page options",
        body: "The sliders button opens page options: change this page's paper and tint, open its version history, toggle palm rejection and record audio or video. Rotate, duplicate and trash pages from the page sidebar.",
        level: "everyday",
      },
      {
        id: "pages-nav",
        title: "Jump around",
        body: "Arrow keys turn pages. The pages button (with the page count) opens thumbnails, a page-number jump box and the PDF outline. Bookmark a page with the bookmark button to find it again.",
        keys: ["←", "→"],
        level: "everyday",
      },
      {
        id: "pages-zoom",
        title: "Zoom and pan",
        body: "Pinch with two fingers, use − / Fit / + in the bottom bar, or Ctrl + mouse wheel. The wheel alone scrolls. Double-tap with a finger to zoom (Settings → Double-tap to zoom).",
        keys: ["Ctrl+Wheel"],
        level: "everyday",
      },
      {
        id: "pages-read",
        title: "Read mode",
        body: "The book button hides every tool so you can read or present without touching anything by accident.",
        level: "everyday",
      },
      {
        id: "pages-search",
        title: "Search inside a notebook",
        body: "Ctrl+F searches handwriting (recognised offline), typed text, LaTeX and audio transcripts, and highlights the hits on the page.",
        keys: ["Ctrl+F"],
        level: "everyday",
      },
      {
        id: "pages-history",
        title: "Every page has a history",
        body: "Page options → Version History lists earlier snapshots of the page; restore one if you erased something you needed. Deleted pages and notebooks go to a recoverable Trash first.",
        level: "pro",
      },
    ],
  },
  {
    id: "pdf",
    title: "PDFs, imports & exports",
    icon: "import",
    intro: "Bring in coursepacks and other apps' notebooks, and get your work back out in open formats.",
    tips: [
      {
        id: "pdf-import",
        title: "Annotate any PDF",
        body: "Import a PDF (even 800+ pages) and write on its pages. Its outline, table-of-contents links, tabs and buttons keep working: tap them with a finger, click them in pan mode, or Ctrl+click with any tool.",
        keys: ["Ctrl+Click"],
        level: "everyday",
      },
      {
        id: "pdf-text",
        title: "Copy or highlight the PDF's own text",
        body: "On a PDF page, pick Select PDF text in the toolbar and drag across the words with the pen or mouse (or tap one word). A small bar lets you copy, highlight in five colors, underline or strike out; select marked text again to remove the mark. Scanned pages have no text to select.",
        keys: ["Ctrl+C"],
        level: "everyday",
      },
      {
        id: "pdf-links",
        title: "See where the links are",
        body: "The PDF-links button outlines every link and tab on the page. Alt+← and Alt+→ jump back and forward after following a link.",
        keys: ["Alt+←", "Alt+→"],
        level: "pro",
      },
      {
        id: "import-apps",
        title: "Moving from another app",
        body: "Import Noteshelf (handwriting stays editable), OneNote sections (.one: ink and text stay editable), Xournal++ (.xopp), Goodnotes, Notability and Samsung Notes exports, LibreOffice and Word documents, EPUB, Markdown, LaTeX, pictures and .librenote archives. Every import runs locally and ends with a report of what stayed editable.",
        level: "everyday",
      },
      {
        id: "import-tested",
        title: "What has been tested on real notebooks",
        body: "Noteshelf and OneNote. Other formats work on test files; check the result after importing and report anything that is missing.",
        level: "pro",
      },
      {
        id: "export-formats",
        title: "Export in open formats",
        body: "The export button saves a vector PDF (links kept, with an invisible searchable text layer), SVG, Markdown with SVGs, or a .librenote archive that another LibreNotes can open losslessly.",
        level: "everyday",
      },
    ],
  },
  {
    id: "audio",
    title: "Audio, video & lossless recording",
    icon: "mic",
    intro: "Recordings are tied to your ink, so your notes become an index into the lecture.",
    tips: [
      {
        id: "audio-sync",
        title: "Tap your writing to hear that moment",
        body: "While you record, every stroke is timestamped. Later, use the audio-seek tool and tap any handwriting to play the recording from when you wrote it. During playback, ink written later is dimmed and ink being written lights up.",
        level: "everyday",
      },
      {
        id: "audio-study",
        title: "Notes taken while listening are linked too",
        body: "Ink you write while a recording plays is tied to the playback position, so reviewing a lecture adds timestamped notes as well.",
        level: "pro",
      },
      {
        id: "audio-lossless",
        title: "Lossless recording",
        body: "Record → Lossless (Ink Replay + WAV), or the one-tap Record button in Instructor mode, saves your board as vector ink that replays stroke by stroke (turning pages where you did) and your voice as uncompressed 24-bit WAV with no noise suppression. About 8.6 MB per minute.",
        level: "everyday",
      },
      {
        id: "audio-replay",
        title: "Replay the ink",
        body: "In the audio bar, Replay ink makes strokes appear as they were written while the recording plays; it is on by default for lossless recordings and works for older recordings too. Tap the timeline to jump; markers on it are clickable.",
        level: "everyday",
      },
      {
        id: "audio-video",
        title: "Record a lecture video",
        body: "The Recording Studio records the board plus your microphone as a .webm video, with a live preview, microphone level meter and headphone monitoring.",
        level: "everyday",
      },
      {
        id: "audio-transcribe",
        title: "Transcribe offline (optional)",
        body: "Turn on offline speech-to-text in Settings and point it at a whisper.cpp or faster-whisper server running on your own computer. Transcripts become searchable. Nothing leaves your device.",
        level: "pro",
      },
    ],
  },
  {
    id: "lectures",
    title: "Courses & lectures",
    icon: "presentation",
    intro: "A Lecture is its own type: course, number, mode, markers, timeline and an overview.",
    tips: [
      {
        id: "lec-create",
        title: "Creating a lecture",
        body: "New → Lecture: pick the course (existing courses are offered), and the next lecture number, the course colour and the Courses/<course> folder fill in, with the previous lecture shown. Then choose Live, Slides + notes, Study or Instructor.",
        level: "start",
      },
      {
        id: "lec-modes",
        title: "Four ways to use a lecture",
        body: "Live: write while listening, optionally recording from the start. Slides + notes: annotate slides directly, put notes beside each slide, or a notes page after every slide. Study: review a recording and take timestamped notes. Instructor: opens straight into Instructor mode.",
        level: "everyday",
      },
      {
        id: "lec-paper",
        title: "The Lecture paper",
        body: "Header, notes area, Key ideas | Questions boxes and a summary. Handwriting recognised in those boxes lands under the same headings in the lecture's Markdown note.",
        level: "everyday",
      },
      {
        id: "lec-markers",
        title: "Mark moments without stopping",
        body: "The lecture bar has big buttons for ★ Important, ? Question, ! Exam, ✓ Understand, ↺ Review and Example. Each marks the current page and moment of the recording; they appear on the audio timeline.",
        level: "everyday",
      },
      {
        id: "lec-overview",
        title: "Lecture overview and after-class review",
        body: "Opening a lecture shows its recording length, pages and markers; type a note on each marker and tick off answered questions. When a recording stops, “Review now” adds a review page built from your markers (no AI).",
        level: "everyday",
      },
      {
        id: "lec-nav",
        title: "Previous and next lecture",
        body: "The arrows beside the course name in the lecture bar open the previous or next lecture of the same course.",
        level: "everyday",
      },
      {
        id: "lec-course",
        title: "Everything marked Exam in a course",
        body: "Command “Show lecture markers across a course” lists, for example, every Exam marker in PHY 310; tap one to open that lecture at that moment. Each lecture's Markdown note also has course, lecture, date and topic in its frontmatter for Obsidian queries.",
        level: "pro",
      },
    ],
  },
  {
    id: "instructor",
    title: "Teaching & presenting",
    icon: "spotlight",
    intro: "Instructor mode turns the canvas into a clean teaching board.",
    tips: [
      {
        id: "ins-enter",
        title: "Enter and leave Instructor mode",
        body: "The presentation button in the top bar hides all chrome and shows a compact teaching bar. Escape (or Exit) returns to normal.",
        keys: ["Esc"],
        level: "everyday",
      },
      {
        id: "ins-tools",
        title: "Teaching tools",
        body: "Pen, highlighter, laser, spotlight (dims everything except where you point), eraser, undo, a lecture timer (click to start/pause, double-click to reset), page arrows and + for a blank board page between slides.",
        level: "everyday",
      },
      {
        id: "ins-reveal",
        title: "Reveal a derivation step by step",
        body: "Prepare the solution on a page, then press the lightbulb: the ink hides, and each Space (or Next step) shows the next group of strokes. Strokes written within a second of each other, or lasso-grouped, appear together.",
        keys: ["Space"],
        level: "pro",
      },
      {
        id: "ins-notes",
        title: "Private presenter notes",
        body: "In a lecture, the sticky-note button opens notes for the current page that only you see: they are never drawn on the board, exported or recorded. The next page's note is previewed underneath.",
        level: "pro",
      },
      {
        id: "ins-audience",
        title: "Second screen for the projector",
        body: "On desktop, the audience-window button opens a separate window showing only the board, following your page, live ink, laser, spotlight and reveal. Drag it to the projector and make it full screen; your tools and notes stay on your screen.",
        level: "pro",
      },
      {
        id: "ins-record",
        title: "Record the class losslessly",
        body: "The Record button in the teaching bar starts a lossless recording (ink replay + WAV) in one tap and shows the elapsed time.",
        level: "everyday",
      },
    ],
  },
  {
    id: "obsidian",
    title: "Obsidian integration",
    icon: "wikilink",
    intro: "Handwritten notebooks that take part in your vault like any other note.",
    tips: [
      {
        id: "obs-companion",
        title: "The companion .note.md",
        body: "Every notebook keeps a Markdown file with frontmatter, tags, bookmarks, wikilinks, LaTeX, audio links, your typed text and recognised handwriting, so Obsidian Search, Backlinks and Graph View include your handwritten notes. Even without the plugin it stays readable.",
        level: "everyday",
      },
      {
        id: "obs-links",
        title: "Link from handwriting",
        body: "Lasso a handwritten word and choose → [[Link]] or → #Tag. Wikilinks on the page are clickable and show up as real links in Obsidian.",
        level: "everyday",
      },
      {
        id: "obs-embed",
        title: "Embed a handwritten page in any note",
        body: "Use a librenotes code block with notebook: and page: lines, for example notebook: Notebooks/Astrophysics and page: 1. The page renders inside your Markdown note.",
        level: "pro",
      },
      {
        id: "obs-open",
        title: "Open a notebook from its Markdown file",
        body: "Right-click a .note.md → Open in LibreNotes Canvas, or run “Open current notebook (.note.md) in canvas” while it is open.",
        level: "pro",
      },
    ],
  },
  {
    id: "recognition",
    title: "Handwriting & math recognition",
    icon: "trainer",
    intro: "Everything runs offline on your device and learns your handwriting.",
    tips: [
      {
        id: "rec-search",
        title: "Your handwriting is searchable",
        body: "Handwriting is indexed offline as you write (Settings → Auto-index handwriting offline), so both the notebook search and the Library search find written words.",
        level: "everyday",
      },
      {
        id: "rec-trainer",
        title: "Teach it your handwriting",
        body: "The Handwriting Trainer asks you to write a few samples and learns your letters locally. Recognition and conversions get noticeably better afterwards.",
        level: "everyday",
      },
      {
        id: "rec-math",
        title: "Handwritten math to LaTeX",
        body: "Lasso an equation and choose → LaTeX: fractions, powers, indices, roots, integrals, sums and Greek letters are recognised from their layout on the page.",
        level: "pro",
      },
    ],
  },
  {
    id: "library",
    title: "Library, covers & planners",
    icon: "library",
    intro: "Keep hundreds of notebooks tidy and good-looking.",
    tips: [
      {
        id: "lib-folders",
        title: "Folders with character",
        body: "Create nested folders, then customise each with an icon, colour and pattern. Use Move to Folder on a notebook to file it.",
        level: "everyday",
      },
      {
        id: "lib-covers",
        title: "Covers",
        body: "Choose from patterns, marble composition books, sci-fi, astro, STEM, leather and more, or a plain colour with its own spine colour. Add your own pictures or PDFs once under My covers (kept in Notebooks/_covers) and reuse them on any notebook.",
        level: "everyday",
      },
      {
        id: "lib-planner",
        title: "Planners that link to themselves",
        body: "New → Planner builds a calendar or academic year of linked year, month, week and day pages in your language and week start. Tap a date to jump to it.",
        level: "everyday",
      },
      {
        id: "lib-organise",
        title: "Favorites, tags and trash",
        body: "Star notebooks to pin them in Favorites, filter by tag, and restore anything from Trash. Nothing there is deleted on its own; items older than Settings → Trash retention can be cleared together.",
        level: "everyday",
      },
    ],
  },
  {
    id: "privacy",
    title: "Privacy, safety & troubleshooting",
    icon: "wrench",
    intro: "What LibreNotes does with your data, and what to do when something goes wrong.",
    tips: [
      {
        id: "priv-offline",
        title: "No network, no telemetry",
        body: "LibreNotes makes no network requests by default. The only optional connection is offline speech-to-text, to a server on your own computer, and only when you turn it on.",
        level: "start",
      },
      {
        id: "priv-recovery",
        title: "After a crash",
        body: "Unsaved strokes are recovered from the recovery journal the next time the notebook opens, and damaged page files are repaired from what can be read. A note at the top tells you when this happened.",
        level: "pro",
      },
      {
        id: "priv-collab",
        title: "Work together on one notebook",
        body: "Share the vault with Obsidian Sync, Syncthing or similar, then turn on Settings → Troubleshooting → Collaboration on every device and name each one. Ink from all devices is merged after each sync, and Page options → Collaborate shows who wrote what.",
      },
      {
        id: "priv-reindex",
        title: "Search missing something?",
        body: "Settings → Re-index offline search library rebuilds the search index for every notebook.",
        level: "pro",
      },
      {
        id: "priv-slow",
        title: "Very large notebooks",
        body: "Only the strokes on screen are drawn and PDF pages are rendered on demand, so 800-page PDFs and pages with thousands of strokes stay smooth. Closing the page sidebar and the calculator panel frees a little more room on small tablets.",
        level: "pro",
      },
    ],
  },
];

export function allTips(): { section: TipSection; tip: Tip }[] {
  return TIP_SECTIONS.flatMap((section) => section.tips.map((tip) => ({ section, tip })));
}

/** Case- and accent-insensitive search over titles, bodies, keys and section names. */
export function searchTips(query: string): { section: TipSection; tip: Tip }[] {
  const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return allTips();
  return allTips().filter(({ section, tip }) => {
    const hay = fold([section.title, tip.title, tip.body, ...(tip.keys ?? [])].join(" "));
    return words.every((w) => hay.includes(w));
  });
}
