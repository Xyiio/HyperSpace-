import { describe, expect, it, vi } from 'vitest';
import { History, undoKey } from '../history';
import { INTERVALS, INTERVAL_MS, intervalName } from '../api';

describe('History', () => {
  const counter = () => {
    const s = { v: 0 };
    const set = (h: History, next: number, tag?: string) => {
      const prev = s.v;
      h.push({ label: `set ${next}`, tag, undo: () => (s.v = prev), redo: () => (s.v = next) });
      s.v = next;
    };
    return { s, set };
  };

  it('undoes and redoes in order', () => {
    const h = new History();
    const { s, set } = counter();
    set(h, 1);
    set(h, 2);
    expect(h.undoLabel).toBe('set 2');
    h.undo();
    expect(s.v).toBe(1);
    h.undo();
    expect(s.v).toBe(0);
    expect(h.undo()).toBe(false);
    h.redo();
    expect(s.v).toBe(1);
    expect(h.redoLabel).toBe('set 2');
  });

  it('drops the redo list after a new change', () => {
    const h = new History();
    const { s, set } = counter();
    set(h, 1);
    h.undo();
    set(h, 5);
    expect(h.redoLabel).toBeNull();
    expect(h.redo()).toBe(false);
    expect(s.v).toBe(5);
  });

  it('merges quick steps with the same tag into one', () => {
    vi.useFakeTimers();
    const h = new History();
    const { s, set } = counter();
    set(h, 1, 'len');
    set(h, 2, 'len');
    set(h, 3, 'len');
    h.undo();
    expect(s.v).toBe(0);
    h.redo();
    expect(s.v).toBe(3);
    vi.advanceTimersByTime(1500);
    set(h, 4, 'len');
    h.undo();
    expect(s.v).toBe(3);
    vi.useRealTimers();
  });
});

describe('undoKey', () => {
  const ev = (key: string, mods: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods }) as KeyboardEvent;
  it('reads the usual shortcuts', () => {
    expect(undoKey(ev('z', { ctrlKey: true }))).toBe('undo');
    expect(undoKey(ev('z', { metaKey: true }))).toBe('undo');
    expect(undoKey(ev('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo');
    expect(undoKey(ev('y', { ctrlKey: true }))).toBe('redo');
    expect(undoKey(ev('z'))).toBeNull();
  });
});

describe('intervals', () => {
  it('covers every Hyperliquid interval with a length and a name', () => {
    expect(INTERVALS).toEqual(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '8h', '12h', '1d', '3d', '1w', '1M']);
    for (const i of INTERVALS) expect(INTERVAL_MS[i]).toBeGreaterThan(0);
    expect(intervalName('4h')).toBe('4 hours');
    expect(intervalName('1M')).toBe('1 month');
    expect(intervalName('1w')).toBe('1 week');
  });
});
