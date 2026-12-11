/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** PNGs are inlined by esbuild as data:image/png;base64 URLs. */
declare module "*.png" {
  const dataUrl: string;
  export default dataUrl;
}
