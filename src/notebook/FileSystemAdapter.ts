/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Vault } from "obsidian";
import { joinVaultPath } from "../utils/sanitize";

export interface ListedFiles {
  files: string[];
  folders: string[];
}

/**
 * Platform-independent vault file system abstraction.
 * Works identically on Obsidian Desktop (Electron), Obsidian Mobile (Capacitor),
 * and headless test suites (InMemoryFileSystemAdapter).
 */
export interface FileSystemAdapter {
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  readBinary(path: string): Promise<Uint8Array>;
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  rmdir(path: string, recursive: boolean): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  list(dirPath: string): Promise<ListedFiles>;
  stat(path: string): Promise<{ mtime: number; size: number; type: "file" | "folder" } | null>;
}

/**
 * Obsidian Vault DataAdapter implementation.
 */
export class ObsidianFileSystemAdapter implements FileSystemAdapter {
  constructor(private readonly vault: Vault) {}

  async exists(path: string): Promise<boolean> {
    return this.vault.adapter.exists(path);
  }

  async readText(path: string): Promise<string> {
    return this.vault.adapter.read(path);
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.ensureParentDirs(path);
    await this.vault.adapter.write(path, content);
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const buf = await this.vault.adapter.readBinary(path);
    return new Uint8Array(buf);
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    await this.ensureParentDirs(path);
    // Recordings can be hundreds of megabytes: copy only when `data` is a part of a larger buffer
    const whole = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
    await this.vault.adapter.writeBinary(path, (whole ? data.buffer : data.slice().buffer) as ArrayBuffer);
  }

  async mkdir(path: string): Promise<void> {
    const parts = path.split("/").filter(Boolean);
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!(await this.vault.adapter.exists(current))) {
        try {
          await this.vault.adapter.mkdir(current);
        } catch {
          // Ignore race conditions if folder was concurrently created
        }
      }
    }
  }

  async remove(path: string): Promise<void> {
    if (await this.vault.adapter.exists(path)) {
      await this.vault.adapter.remove(path);
    }
  }

  async rmdir(path: string, recursive: boolean): Promise<void> {
    if (await this.vault.adapter.exists(path)) {
      await this.vault.adapter.rmdir(path, recursive);
    }
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    await this.ensureParentDirs(newPath);
    await this.vault.adapter.rename(oldPath, newPath);
  }

  async list(dirPath: string): Promise<ListedFiles> {
    if (!(await this.vault.adapter.exists(dirPath))) {
      return { files: [], folders: [] };
    }
    const res = await this.vault.adapter.list(dirPath);
    return { files: res.files, folders: res.folders };
  }

  async stat(
    path: string,
  ): Promise<{ mtime: number; size: number; type: "file" | "folder" } | null> {
    const s = await this.vault.adapter.stat(path);
    if (!s) return null;
    return { mtime: s.mtime, size: s.size, type: s.type };
  }

  private async ensureParentDirs(filePath: string): Promise<void> {
    const idx = filePath.lastIndexOf("/");
    if (idx > 0) {
      await this.mkdir(filePath.slice(0, idx));
    }
  }
}

/**
 * High-fidelity in-memory FileSystemAdapter for deterministic unit, crash-recovery,
 * migration, and stress testing.
 */
export class InMemoryFileSystemAdapter implements FileSystemAdapter {
  private readonly files = new Map<string, { data: Uint8Array; mtime: number }>();
  private readonly folders = new Set<string>([""]);
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  /** Optional test hook to simulate mid-write crash/IO failure */
  public failOnPath?: (path: string, op: "write" | "read" | "remove") => boolean;

  private norm(p: string): string {
    return joinVaultPath(p);
  }

  async exists(path: string): Promise<boolean> {
    const n = this.norm(path);
    return this.files.has(n) || this.folders.has(n);
  }

  async readText(path: string): Promise<string> {
    const n = this.norm(path);
    if (this.failOnPath?.(n, "read")) throw new Error(`Simulated read failure: ${n}`);
    const entry = this.files.get(n);
    if (!entry) throw new Error(`File not found: ${n}`);
    return this.decoder.decode(entry.data);
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.writeBinary(path, this.encoder.encode(content));
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const n = this.norm(path);
    if (this.failOnPath?.(n, "read")) throw new Error(`Simulated read failure: ${n}`);
    const entry = this.files.get(n);
    if (!entry) throw new Error(`File not found: ${n}`);
    return entry.data.slice();
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    const n = this.norm(path);
    if (this.failOnPath?.(n, "write")) throw new Error(`Simulated write failure: ${n}`);
    const idx = n.lastIndexOf("/");
    if (idx > 0) {
      await this.mkdir(n.slice(0, idx));
    }
    this.files.set(n, { data: data.slice(), mtime: Date.now() });
  }

  async mkdir(path: string): Promise<void> {
    const n = this.norm(path);
    const parts = n.split("/").filter(Boolean);
    let cur = "";
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      this.folders.add(cur);
    }
  }

  async remove(path: string): Promise<void> {
    const n = this.norm(path);
    if (this.failOnPath?.(n, "remove")) throw new Error(`Simulated remove failure: ${n}`);
    this.files.delete(n);
  }

  async rmdir(path: string, recursive: boolean): Promise<void> {
    const n = this.norm(path);
    if (!recursive) {
      this.folders.delete(n);
      return;
    }
    const prefix = n ? `${n}/` : "";
    for (const key of Array.from(this.files.keys())) {
      if (key.startsWith(prefix)) this.files.delete(key);
    }
    for (const folder of Array.from(this.folders)) {
      if (folder === n || folder.startsWith(prefix)) this.folders.delete(folder);
    }
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    const oldN = this.norm(oldPath);
    const newN = this.norm(newPath);
    if (this.files.has(oldN)) {
      const val = this.files.get(oldN)!;
      await this.writeBinary(newN, val.data);
      this.files.delete(oldN);
      return;
    }
    if (this.folders.has(oldN)) {
      await this.mkdir(newN);
      const prefix = `${oldN}/`;
      for (const [k, v] of Array.from(this.files.entries())) {
        if (k.startsWith(prefix)) {
          const target = `${newN}/${k.slice(prefix.length)}`;
          await this.writeBinary(target, v.data);
          this.files.delete(k);
        }
      }
      for (const f of Array.from(this.folders)) {
        if (f.startsWith(prefix)) {
          this.folders.add(`${newN}/${f.slice(prefix.length)}`);
          this.folders.delete(f);
        }
      }
      this.folders.delete(oldN);
    }
  }

  async list(dirPath: string): Promise<ListedFiles> {
    const n = this.norm(dirPath);
    const prefix = n ? `${n}/` : "";
    const files: string[] = [];
    const folders: string[] = [];

    for (const key of this.files.keys()) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        if (!rest.includes("/")) files.push(key);
      }
    }
    for (const f of this.folders) {
      if (f !== n && f.startsWith(prefix)) {
        const rest = f.slice(prefix.length);
        if (rest.length > 0 && !rest.includes("/")) folders.push(f);
      }
    }
    return { files: files.sort(), folders: folders.sort() };
  }

  async stat(
    path: string,
  ): Promise<{ mtime: number; size: number; type: "file" | "folder" } | null> {
    const n = this.norm(path);
    const file = this.files.get(n);
    if (file) {
      return { mtime: file.mtime, size: file.data.byteLength, type: "file" };
    }
    if (this.folders.has(n)) {
      return { mtime: Date.now(), size: 0, type: "folder" };
    }
    return null;
  }

  /** Helper for inspecting all stored paths in tests */
  allFilePaths(): string[] {
    return Array.from(this.files.keys()).sort();
  }
}
