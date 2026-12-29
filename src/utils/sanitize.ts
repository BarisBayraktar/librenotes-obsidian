/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Replaces ASCII control characters (U+0000–U+001F) without a control-character regex. */
function replaceControlChars(input: string, replacement: string): string {
  let out = "";
  for (const ch of input) out += ch.charCodeAt(0) < 0x20 ? replacement : ch;
  return out;
}

/**
 * Sanitizes a user-provided notebook or folder title for cross-platform vault filenames
 * (Linux, macOS, Windows, Android, iOS). Prevents path traversal.
 */
export function sanitizeFilename(name: string, fallback = "Untitled"): string {
  const cleaned = replaceControlChars(name, " ")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\.\.+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned.slice(0, 120);
}

/**
 * Sanitizes a relative vault folder path ("University/Astrophysics") and strips any traversal attempts.
 */
export function sanitizeVaultPath(rawPath: string): string {
  const segments = rawPath
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..")
    .map((s) => sanitizeFilename(s, "Folder"));
  return segments.join("/");
}

/** A path inside a notebook as read from a file: ".." must not lead out of the notebook. */
export function withoutTraversal(path: string): string {
  if (!/(^|[\\/])\.\.([\\/]|$)/.test(path)) return path;
  return path
    .split(/[\\/]+/)
    .filter((part) => part !== "..")
    .join("/");
}

/** True for a name that can be used as one file or folder name (no separators, not "." or ".."). */
export function isPlainName(name: string): boolean {
  return name.length > 0 && !/[\\/]/.test(name) && name !== "." && name !== "..";
}

/**
 * Joins vault path segments cleanly using forward slashes.
 */
export function joinVaultPath(...parts: string[]): string {
  return parts
    .map((p) => p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""))
    .filter((p) => p.length > 0)
    .join("/");
}

/**
 * Escapes XML/SVG text and attribute values to prevent XSS/injection in exported SVGs.
 */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Escapes YAML double-quoted strings safely.
 */
export function escapeYamlString(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " "));
}

/**
 * Validates whether a URL points strictly to a local loopback address.
 * Used as a privacy guardrail for the opt-in local Whisper endpoint.
 */
export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}

/**
 * Validates CSS hex color strings (#RGB, #RRGGBB, #RRGGBBAA).
 */
export function sanitizeHexColor(color: string, fallback = "#1a1d24"): string {
  if (typeof color !== "string") return fallback;
  const trimmed = color.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed === "transparent") return "transparent";
  return fallback;
}

/**
 * Validates external/Obsidian URIs extracted from PDF link annotations or user input.
 * Blocks dangerous schemes like `javascript:`, `vbscript:`, `data:`, and `file:`.
 */
export function sanitizeLinkUri(rawUri: string): string | null {
  if (typeof rawUri !== "string") return null;
  const trimmed = rawUri.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto === "https:" || proto === "http:" || proto === "mailto:" || proto === "obsidian:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
