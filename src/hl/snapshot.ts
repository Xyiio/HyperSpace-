// Chart snapshot links: the market, timeframe, drawings and built-in indicators packed into
// the URL (deflate + base64url), so a shared link opens the same chart in HyperSpace with no
// backend. HyperScript indicators are left out to keep links short.
import type { Interval } from './api';
import { cleanDrawings, type Drawing } from './drawings';
import type { IndicatorConfig } from './indicators';

export interface Snapshot {
  v: 1;
  coin: string;
  vs: string | null;
  interval: Interval;
  drawings: Drawing[];
  indicators: IndicatorConfig[];
  at: number;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Largest snapshot we unpack. A tiny link can otherwise expand to gigabytes. */
const MAX_BYTES = 2_000_000;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      void reader.cancel();
      throw new Error('Snapshot too large');
    }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}

async function pipe(data: Uint8Array, stream: CompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Rounds coordinates so links stay short. */
function slim(d: Drawing): Drawing {
  const r = (p: { t: number; p: number }) => ({ t: Math.round(p.t), p: Number(p.p.toPrecision(7)) });
  return { ...d, a: r(d.a), b: r(d.b), ...(d.pts ? { pts: d.pts.filter((_, i, all) => all.length < 200 || i % Math.ceil(all.length / 200) === 0).map(r) } : {}) };
}

export async function encodeSnapshot(s: Omit<Snapshot, 'v' | 'at'>): Promise<string> {
  const body: Snapshot = { v: 1, at: Date.now(), ...s, drawings: s.drawings.map(slim), indicators: s.indicators.filter((i) => i.kind !== 'script') };
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return b64url(await pipe(bytes, new CompressionStream('deflate-raw')));
}

export async function decodeSnapshot(code: string): Promise<Snapshot | null> {
  try {
    const json = new TextDecoder().decode(await inflate(fromB64url(code)));
    const s = JSON.parse(json) as Snapshot;
    if (s?.v !== 1 || typeof s.coin !== 'string') return null;
    return { ...s, vs: typeof s.vs === 'string' ? s.vs : null, at: Number(s.at) || 0, drawings: cleanDrawings(s.drawings) };
  } catch {
    return null;
  }
}

export function snapshotUrl(code: string, coin: string) {
  return `${location.origin}${location.pathname}#/trade/${encodeURIComponent(coin)}?snap=${code}`;
}
