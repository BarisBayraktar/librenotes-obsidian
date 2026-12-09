/*
 * LibreNotes for Obsidian
 * Copyright (C) 2026 Barış Bayraktar & LibreNotes Contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface UndoCommand {
  readonly label: string;
  readonly timestamp: number;
  execute(): void;
  undo(): void;
}

/**
 * Deep command-pattern Undo/Redo manager supporting batch transactions and bounded memory.
 */
export class UndoManager {
  private undoStack: UndoCommand[] = [];
  private redoStack: UndoCommand[] = [];
  private listeners = new Set<() => void>();

  constructor(private maxSteps = 150) {}

  setMaxSteps(limit: number): void {
    this.maxSteps = Math.max(10, limit);
    this.trim();
  }

  /**
   * Executes a command and pushes it onto the undo stack, clearing redo history.
   */
  execute(command: UndoCommand): void {
    command.execute();
    this.pushExecuted(command);
  }

  /**
   * Records a command that has already been applied to state.
   */
  pushExecuted(command: UndoCommand): void {
    this.undoStack.push(command);
    this.redoStack = [];
    this.trim();
    this.notify();
  }

  /**
   * Groups multiple sub-commands into a single atomic undo/redo entry.
   */
  executeBatch(label: string, commands: UndoCommand[]): void {
    if (commands.length === 0) return;
    const composite: UndoCommand = {
      label,
      timestamp: Date.now(),
      execute: () => {
        for (const cmd of commands) cmd.execute();
      },
      undo: () => {
        for (let i = commands.length - 1; i >= 0; i--) {
          commands[i].undo();
        }
      },
    };
    this.execute(composite);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): UndoCommand | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    cmd.undo();
    this.redoStack.push(cmd);
    this.notify();
    return cmd;
  }

  redo(): UndoCommand | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    cmd.execute();
    this.undoStack.push(cmd);
    this.notify();
    return cmd;
  }

  peekUndoLabel(): string | null {
    return this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1].label : null;
  }

  peekRedoLabel(): string | null {
    return this.redoStack.length > 0 ? this.redoStack[this.redoStack.length - 1].label : null;
  }

  undoDepth(): number {
    return this.undoStack.length;
  }

  redoDepth(): number {
    return this.redoStack.length;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private trim(): void {
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.splice(0, this.undoStack.length - this.maxSteps);
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
