// Alert lists are written by users' browsers and read by the server's shared alerts job, so
// everything in them is checked before it is stored and again before it is used.

export interface Pt {
  t: number;
  p: number;
}
export interface SyncedAlert {
  id: string;
  kind: 'price' | 'drawing' | 'funding' | 'bigTrade' | 'wallet' | 'listing';
  active: boolean;
  repeat: boolean;
  coin?: string;
  op?: 'above' | 'below' | 'cross';
  value?: number;
  refPx?: number;
  line?: { kind: 'hline' | 'trend'; a: Pt; b: Pt };
  address?: string;
  label?: string;
}

/** Server-side caps. The browser's plan limits are lower; these stop a hand-made request. */
export const MAX_ALERTS = 100;
export const MAX_WALLET_WATCHES = 10;

const KINDS = ['price', 'drawing', 'funding', 'bigTrade', 'wallet', 'listing'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const pt = (v: unknown): Pt | null => {
  const t = num((v as Pt | null)?.t);
  const p = num((v as Pt | null)?.p);
  return t === undefined || p === undefined ? null : { t, p };
};

export function cleanAlerts(list: unknown): SyncedAlert[] {
  if (!Array.isArray(list)) return [];
  const out: SyncedAlert[] = [];
  let watches = 0;
  for (const x of list) {
    if (out.length >= MAX_ALERTS) break;
    const a = x as Record<string, unknown> | null;
    if (!a || typeof a !== 'object') continue;
    if (typeof a.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(a.id) || !KINDS.includes(a.kind as string)) continue;
    const kind = a.kind as SyncedAlert['kind'];
    const clean: SyncedAlert = { id: a.id, kind, active: a.active === true, repeat: a.repeat === true };
    if (typeof a.coin === 'string' && /^[A-Za-z0-9:@/_-]{1,32}$/.test(a.coin)) clean.coin = a.coin;
    else if (kind !== 'wallet' && kind !== 'listing') continue; // the others are about one market
    if (a.op === 'above' || a.op === 'below' || a.op === 'cross') clean.op = a.op;
    clean.value = num(a.value);
    clean.refPx = num(a.refPx);
    if (kind === 'drawing') {
      const l = a.line as { kind?: unknown; a?: unknown; b?: unknown } | null | undefined;
      const from = pt(l?.a);
      const to = pt(l?.b);
      if (!from || !to || (l?.kind !== 'hline' && l?.kind !== 'trend')) continue;
      clean.line = { kind: l.kind, a: from, b: to };
    }
    if (kind === 'wallet') {
      if (typeof a.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(a.address) || ++watches > MAX_WALLET_WATCHES) continue;
      clean.address = a.address.toLowerCase();
      if (typeof a.label === 'string') clean.label = a.label.slice(0, 60);
    }
    out.push(clean);
  }
  return out;
}
