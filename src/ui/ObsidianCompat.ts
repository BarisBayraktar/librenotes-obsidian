/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { requireApiVersion, type ButtonComponent } from "obsidian";

/**
 * Styles a button as destructive: `setDestructive()` on Obsidian 1.13+, and the
 * equivalent `mod-warning` class on older versions (minAppVersion is below 1.13).
 */
export function styleDestructive(btn: ButtonComponent): ButtonComponent {
  if (requireApiVersion("1.13.0")) {
    btn.setDestructive();
  } else {
    btn.buttonEl.addClass("mod-warning");
  }
  return btn;
}
