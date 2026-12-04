// Undo / redo for chart actions: drawings, indicators and chart style.
import { useSyncExternalStore } from 'react';

export interface HistoryEntry {
  /** Shown in the button tooltip, e.g. "Undo add trend line". */
  label: string;
  undo: () => void;
  redo: () => void;
  /** Steps with the same tag that arrive close together are merged (dragging a colour slider, typing a length). */
  tag?: string;
}

const MERGE_MS = 1000;
const LIMIT = 100;

export class History {
  private past: (HistoryEntry & { at: number })[] = [];
  private future: HistoryEntry[] = [];
  private listeners = new Set<() => void>();
  private version = 0;

  push(e: HistoryEntry) {
    const last = this.past[this.past.length - 1];
    const now = Date.now();
    if (e.tag && last?.tag === e.tag && now - last.at < MERGE_MS) {
      // Keep the oldest undo, take the newest redo.
      last.redo = e.redo;
      last.at = now;
    } else {
      this.past.push({ ...e, at: now });
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.future = [];
    this.emit();
  }

  undo() {
    const e = this.past.pop();
    if (!e) return false;
    e.undo();
    this.future.push(e);
    this.emit();
    return true;
  }

  redo() {
    const e = this.future.pop();
    if (!e) return false;
    e.redo();
    this.past.push({ ...e, at: 0 });
    this.emit();
    return true;
  }

  get undoLabel() {
    return this.past[this.past.length - 1]?.label ?? null;
  }
  get redoLabel() {
    return this.future[this.future.length - 1]?.label ?? null;
  }

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };
  getVersion = () => this.version;

  private emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
}

/** Re-render when the history changes; returns the labels for the buttons. */
export function useHistory(h: History) {
  useSyncExternalStore(h.subscribe, h.getVersion);
  return { undo: h.undoLabel, redo: h.redoLabel };
}

/** True for Ctrl/Cmd+Z (undo) or Ctrl+Y / Ctrl/Cmd+Shift+Z (redo); null otherwise. */
export function undoKey(e: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
}
