import { describe, expect, it } from 'vitest';
import { cleanAlerts, MAX_ALERTS, MAX_WALLET_WATCHES } from '../../../supabase/functions/_shared/alerts';
import { ideaLevelError, scoreIdea } from '../../../supabase/functions/_shared/ideas';
import { run, EXAMPLES } from '../../script/hyperscript';
import { cleanDrawings } from '../drawings';
import { decodeSnapshot, encodeSnapshot } from '../snapshot';

const bars = Array.from({ length: 1500 }, (_, i) => ({ t: i * 60_000, o: 1, h: 2, l: 1, c: 1.5 + Math.sin(i), v: 1 }));

describe('HyperScript limits', () => {
  it('stops a script written to be slow', () => {
    expect(() => run(`x = ${Array(1000).fill('wma(close,700)').join('+')}\nplot(x)`, bars)).toThrow(/too heavy/);
    expect(() => run(`x = close${'+1'.repeat(9000)}\nx2 = x${'+x'.repeat(10)}`, Array(5000).fill(bars[0]))).toThrow();
  });
  it('runs every example well inside the budget, even on 5,000 bars', () => {
    for (const ex of EXAMPLES) expect(run(ex.code, Array.from({ length: 5000 }, (_, i) => bars[i % 1500])).plots.length).toBeGreaterThan(0);
    expect(run('plot(highest(high, 500))\nplot(wma(close, 200))\nplot(stdev(close, 200))', bars).plots).toHaveLength(3);
  });
  it('treats JavaScript names as unknown names', () => {
    for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) expect(() => run(`plot(${n})`, bars)).toThrow(/Unknown name/);
    for (const n of ['constructor', 'eval', 'fetch', 'close.constructor']) expect(() => run(`${n}("alert(1)")`, bars)).toThrow(/Unknown function/);
  });
});

describe('shared chart links', () => {
  const ok = { id: 'a', kind: 'trend' as const, a: { t: 1, p: 2 }, b: { t: 3, p: 4 }, color: '#fff' };
  it('drops malformed drawings and keeps good ones', () => {
    expect(cleanDrawings([null, 1, { id: 'x', kind: 'trend' }, { ...ok, kind: 'constructor' }, { ...ok, a: { t: 'x', p: 1 } }, ok])).toEqual([ok]);
    expect(cleanDrawings({})).toEqual([]);
  });
  it('round-trips a real snapshot and refuses an oversized one', async () => {
    const code = await encodeSnapshot({ coin: 'BTC', vs: null, interval: '1h', drawings: [ok], indicators: [] });
    expect((await decodeSnapshot(code))?.drawings).toEqual([ok]);
    const bomb = await encodeSnapshot({ coin: 'x'.repeat(20_000_000), vs: null, interval: '1h', drawings: [], indicators: [] });
    expect(bomb.length).toBeLessThan(100_000);
    expect(await decodeSnapshot(bomb)).toBeNull();
  });
});

describe('synced alerts', () => {
  const price = { id: 'a1', kind: 'price', active: true, repeat: false, coin: 'BTC', op: 'above', value: 1, refPx: 0.5 };
  it('drops entries that would break the shared job', () => {
    expect(cleanAlerts([null, 'x', { ...price, coin: { a: 1 } }, { ...price, coin: undefined }, { ...price, id: '__proto__' }, { id: 'd', kind: 'drawing', coin: 'BTC', line: {} }, { id: 'w', kind: 'wallet', address: 'nope' }, price])).toEqual([price]);
  });
  it('caps how much work one wallet can create', () => {
    const w = (i: number) => ({ id: `w${i}`, kind: 'wallet', active: true, repeat: true, address: `0x${'a'.repeat(40)}` });
    expect(cleanAlerts(Array.from({ length: 500 }, (_, i) => w(i)))).toHaveLength(MAX_WALLET_WATCHES);
    expect(cleanAlerts(Array.from({ length: 500 }, (_, i) => ({ ...price, id: `p${i}` })))).toHaveLength(MAX_ALERTS);
  });
});

describe('trade idea scoring', () => {
  const long = { direction: 'long' as const, target: 110, stop: 90 };
  it('refuses levels that are already reached or within noise', () => {
    expect(ideaLevelError(long, 100)).toBeNull();
    expect(ideaLevelError({ ...long, target: 1 }, 100)).toMatch(/above/);
    expect(ideaLevelError({ ...long, target: 100.1 }, 100)).toMatch(/0.5%/);
    expect(ideaLevelError({ ...long, stop: 101 }, 100)).toMatch(/below/);
    expect(ideaLevelError({ direction: 'short', target: 90, stop: 110 }, 100)).toBeNull();
  });
  it('ignores prices from before the post', async () => {
    const H = 3_600_000;
    const posted = 10 * H + 30 * 60_000 + 5;
    const flat = { h: '100', l: '100' };
    const hist = async (iv: string) => (iv === '1h' ? [{ t: 10 * H, h: '200', l: '100' }, { t: 11 * H, ...flat }, { t: 12 * H, h: '111', l: '100' }] : [{ t: 10 * H + 30 * 60_000, h: '200', l: '100' }, { t: 10 * H + 31 * 60_000, ...flat }]);
    expect(await scoreIdea(long, posted, 13 * H, '1h', hist)).toEqual({ hit: 'target', t: 12 * H });
  });
  it('still sees a stop hit soon after posting', async () => {
    const H = 3_600_000;
    const hist = async (iv: string) => (iv === '1h' ? [{ t: 11 * H, h: '120', l: '100' }] : [{ t: 10 * H + 60_000, h: '100', l: '89' }]);
    expect(await scoreIdea(long, 10 * H + 5, 12 * H, '1h', hist)).toEqual({ hit: 'stop', t: 10 * H + 60_000 });
  });
});
