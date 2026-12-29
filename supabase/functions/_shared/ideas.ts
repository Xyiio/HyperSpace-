// Scoring for trade ideas, shared by the browser's idea cards and the server's hourly job.
// An idea's record is public and earns points, so it may only count what happened after posting.

export interface IdeaLevels {
  direction: 'long' | 'short';
  target: number | null;
  stop: number | null;
}
interface Bar {
  t: number;
  h: string;
  l: string;
}
type Interval = '1m' | '15m' | '1h';

/** A target closer than this to the price when posting would be "hit" by noise. */
export const MIN_TARGET_MOVE = 0.005;

/** Checks levels against the price at posting; returns an error message or null. */
export function ideaLevelError(i: IdeaLevels, mark: number): string | null {
  const dir = i.direction === 'long' ? 1 : -1;
  if (i.target !== null && ((i.target - mark) / mark) * dir < MIN_TARGET_MOVE)
    return `The target must be at least ${MIN_TARGET_MOVE * 100}% ${dir > 0 ? 'above' : 'below'} the current price (${mark}).`;
  if (i.stop !== null && (i.stop - mark) * dir >= 0) return `The stop must be ${dir > 0 ? 'below' : 'above'} the current price (${mark}).`;
  return null;
}

/** First level reached, or null. A bar that reaches both counts as stopped (the cautious reading). */
export function firstHit(i: IdeaLevels, bars: Bar[]): { hit: 'target' | 'stop'; t: number } | null {
  const long = i.direction === 'long';
  for (const c of bars) {
    const hi = Number(c.h);
    const lo = Number(c.l);
    if (i.stop !== null && (long ? lo <= i.stop : hi >= i.stop)) return { hit: 'stop', t: c.t };
    if (i.target !== null && (long ? hi >= i.target : lo <= i.target)) return { hit: 'target', t: c.t };
  }
  return null;
}

/**
 * Walks prices from the first full minute after posting. Hyperliquid returns the bar already open at
 * the start time, whose high and low include prices from before the post, so 1-minute bars cover the
 * gap up to the first full `interval` bar.
 */
export async function scoreIdea(i: IdeaLevels, postedAt: number, now: number, interval: '15m' | '1h', fetchBars: (interval: Interval, start: number, end: number) => Promise<Bar[]>) {
  if (i.target === null && i.stop === null) return null;
  const step = interval === '1h' ? 3_600_000 : 900_000;
  const from = Math.ceil(postedAt / 60_000) * 60_000;
  const whole = Math.ceil(from / step) * step;
  const between = (bars: Bar[], a: number, b: number) => bars.filter((c) => c.t >= a && c.t < b);
  const first = whole > from && now > from ? firstHit(i, between(await fetchBars('1m', from, Math.min(whole - 1, now)), from, whole)) : null;
  if (first || now <= whole) return first;
  return firstHit(i, between(await fetchBars(interval, whole, now), whole, Infinity));
}
