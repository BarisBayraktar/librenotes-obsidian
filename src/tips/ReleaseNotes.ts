/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * What changed in each version, for the "What's new" dialog. Newest first.
 * Part of the plugin itself, so showing it needs no network. A test fails when the version in
 * manifest.json has no entry here.
 */

export interface ReleaseNote {
  /** Shown in bold before the text */
  title?: string;
  text: string;
}

export interface ReleaseNotes {
  version: string;
  headline: string;
  /** Something to do or know before going on, shown first */
  important?: string;
  sections: { heading: string; notes: ReleaseNote[] }[];
}

export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: "0.2.8",
    headline: "A small code cleanup",
    sections: [
      {
        heading: "Fixed",
        notes: [{ title: "Under the hood", text: "Fixed a leftover warning from Obsidian's automated plugin review. Nothing changes in how LibreNotes works." }],
      },
    ],
  },
  {
    version: "0.2.7",
    headline: "Fixes from Obsidian's plugin review",
    sections: [
      {
        heading: "Fixed",
        notes: [
          { title: "Links in pop-out windows", text: "Clicking a link to a handwritten page in a separate Obsidian window opens the page itself, not its Markdown note." },
          { title: "Saving a recording again", text: "Double-tapping “Tap here to try again” no longer saves the recording twice." },
          { title: "Under the hood", text: "Cleaned up the code after Obsidian's automated plugin review." },
        ],
      },
    ],
  },
  {
    version: "0.2.6",
    headline: "What's new, and Collaboration easier to find",
    important:
      "If you share a vault, update LibreNotes on every device. Using collaboration? Turn it on on every device and leave it on: switching it on and off can lose ink.",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "What's new", text: "This dialog opens once after an update. Open it again with the command “Show what's new”, which also lists older versions, or turn it off below." },
          { title: "Collaboration has its own place in settings", text: "It shows whether it is on and what this device is called. It used to be under Troubleshooting." },
        ],
      },
      {
        heading: "Fixed",
        notes: [{ title: "Small windows", text: "Settings and other dialogs scroll to the end instead of being cut off." }],
      },
    ],
  },
  {
    version: "0.2.5",
    headline: "Collaboration, Nova ink and safer saving",
    important:
      "If you share a vault, update LibreNotes on every device. Using collaboration? Turn it on on every device and leave it on: switching it on and off can lose ink.",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "Collaboration through a synced vault", text: "Ink, text and new pages from every device are merged instead of overwritten. Name each device and see who wrote what. Off by default; find it in Settings → LibreNotes → Collaboration." },
          { title: "Nova ink", text: "Black, navy blue, maroon, gold and cosmic latte in one pen." },
          { title: "Shapes in special inks", text: "They keep their gradient and sparkles, also in PDF and SVG exports." },
        ],
      },
      {
        heading: "Safer saving",
        notes: [
          { text: "Ink that arrives through sync is merged with yours instead of being written over." },
          { text: "Damaged or half-synced files are kept as a copy before anything replaces them." },
          { text: "A recording that cannot be written stays in memory, with a notice to try again." },
          { text: "Deleting a folder no longer deletes other files or notebooks inside it." },
          { text: "Permanent deletes and version restores ask for a second click." },
        ],
      },
      {
        heading: "Fixed",
        notes: [
          { title: "Exports", text: "PDF and SVG match the page on screen, including Turkish and other non-Latin text, pictures and turned pages." },
          { title: "Turned pages", text: "Pen, lasso, eraser, text and snips line up with the page as you see it." },
          { title: "Imports", text: "Page order, Word tables and equations, footnotes and text boxes. Imports now say what they had to leave out." },
          { title: "Undo", text: "Also covers text highlights, sticker colors, links and everything done in the text editor." },
        ],
      },
    ],
  },
  {
    version: "0.2.4",
    headline: "Right-click in the lasso",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "Right-click with the lasso tool", text: "Copy, Cut, Paste here and Delete. Paste here puts the copied ink where you clicked, also from another page or notebook." },
        ],
      },
    ],
  },
  {
    version: "0.2.3",
    headline: "PDF text, snips and hotkeys",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "PDF text", text: "Drag across printed text, or tap a word, to copy, highlight, underline or strike it." },
          { title: "Snip", text: "Drag a box around part of a page to save it as a picture and copy an embed link for your notes." },
          { title: "Shapes", text: "Hold to snap also recognizes pentagon, hexagon, octagon and star. Keep the pen down to resize and turn the shape." },
          { title: "Cut, copy and paste", text: "Ctrl+X, Ctrl+C and Ctrl+V work across pages, tabs and notebooks." },
          { title: "Hotkeys", text: "Tools, pen presets, ink color and size can be given their own keys in Settings → Hotkeys." },
        ],
      },
    ],
  },
  {
    version: "0.2.2",
    headline: "A clearer create dialog",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "Live preview", text: "The create dialog shows your notebook, planner or folder as you build it." },
          { title: "Lecture covers", text: "Lectures get the full choice of covers: patterns, gallery, a plain color or your own picture." },
        ],
      },
    ],
  },
  {
    version: "0.2.1",
    headline: "Page links and backlinks",
    sections: [
      {
        heading: "New",
        notes: [
          { title: "Link to any handwritten page", text: "Copy a normal Obsidian link to a page. Clicking it opens the ink page, and it keeps working when pages are reordered." },
        ],
      },
    ],
  },
];

/** Negative when `a` is older than `b`, 0 when they are the same version. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * The notes to show after starting version `current` on a device that last ran `lastSeen`.
 * Without a `lastSeen` (it ran a version that did not record it yet) only the current ones.
 */
export function releaseNotesSince(
  lastSeen: string | null,
  current: string,
  all: readonly ReleaseNotes[] = RELEASE_NOTES,
): ReleaseNotes[] {
  return all.filter((r) =>
    lastSeen === null
      ? compareVersions(r.version, current) === 0
      : compareVersions(r.version, lastSeen) > 0 && compareVersions(r.version, current) <= 0,
  );
}
