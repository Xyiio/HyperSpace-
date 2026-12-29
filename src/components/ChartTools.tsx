import { useEffect, useRef, useState } from 'react';
import { INDICATOR_INFO, PALETTE, shortName, type BuiltinKind, type IndicatorConfig } from '../hl/indicators';
import { useScriptLibrary, type SavedScript } from '../script/library';
import { run } from '../script/hyperscript';
import { DRAWING_INFO, DRAW_COLORS, type DrawingKind } from '../hl/drawings';
import { Icon } from './Icons';
import { Popover } from './Popover';
import { DEFAULT_STYLE, STYLE_LABELS, STYLE_PRESETS, type CandleStyle, type ChartStyle } from '../hl/chartStyle';

/** useState that is saved in localStorage under `key`. */
export function usePersistent<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* not persisted */
    }
  }, [key, v]);
  return [v, setV] as const;
}

const KEY = 'hs.indicators';
export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  { id: 'd-ema50', kind: 'ema', params: [50], color: PALETTE[0] },
  { id: 'd-ema200', kind: 'ema', params: [200], color: PALETTE[1] },
];

export function useIndicators() {
  const [list, setList] = useState<IndicatorConfig[]>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as IndicatorConfig[]) : DEFAULT_INDICATORS;
    } catch {
      return DEFAULT_INDICATORS;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* not persisted */
    }
  }, [list]);
  return [list, setList] as const;
}

interface IndicatorsProps {
  indicators: IndicatorConfig[];
  onIndicators: (l: IndicatorConfig[]) => void;
}

/** "Indicators" button in the chart header: what's on the chart, and what can be added. */
export function IndicatorsMenu({ indicators, onIndicators }: IndicatorsProps) {
  const [scripts] = useScriptLibrary();
  const nextColor = () => {
    const used = new Set(indicators.map((i) => i.color));
    return PALETTE.find((c) => !used.has(c)) ?? PALETTE[indicators.length % PALETTE.length];
  };
  const add = (kind: BuiltinKind) =>
    onIndicators([...indicators, { id: crypto.randomUUID(), kind, params: INDICATOR_INFO[kind].params.map((p) => p.def), color: nextColor() }]);
  const addScript = (sc: SavedScript) =>
    onIndicators([...indicators, { id: crypto.randomUUID(), kind: 'script', params: [], color: nextColor(), name: sc.name, code: sc.code, scriptId: sc.id, inputs: {} }]);
  const scriptInputs = (code: string) => {
    try {
      return run(code, []).inputs;
    } catch {
      return [];
    }
  };
  const update = (id: string, i: number, v: number) =>
    onIndicators(indicators.map((c) => (c.id === id ? { ...c, params: c.params.map((p, j) => (j === i ? v : p)) } : c)));
  const remove = (id: string) => onIndicators(indicators.filter((c) => c.id !== id));

  return (
    <Popover
      title="Indicators"
      label={
        <>
          <Icon name="fx" /> <span className="tb-text">Indicators</span>
          {indicators.length > 0 && <span className="count">{indicators.length}</span>}
        </>
      }
    >
      <div className="menu-body ind-body">
        {indicators.length > 0 && <div className="menu-label">On the chart</div>}
        {indicators.map((c) => (
          <div key={c.id} className="ind-row">
            <span className="sw" style={{ background: c.color }} />
            <span className={c.kind === 'script' ? 'ind-name script' : 'ind-name'} title={shortName(c)}>
              {c.kind === 'script' ? c.name : c.kind.toUpperCase()}
            </span>
            {c.kind === 'script' &&
              scriptInputs(c.code ?? '').map((inp) => (
                <input
                  key={inp.name}
                  className="num tiny"
                  title={inp.name}
                  type="number"
                  value={c.inputs?.[inp.name] ?? inp.def}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) onIndicators(indicators.map((x) => (x.id === c.id ? { ...x, inputs: { ...x.inputs, [inp.name]: v } } : x)));
                  }}
                />
              ))}
            {c.kind !== 'script' &&
              INDICATOR_INFO[c.kind].params.map((p, i) => (
                <input
                  key={p.name}
                  className="num tiny"
                  title={p.name}
                  type="number"
                  min={1}
                  step={c.kind === 'bb' && i === 1 ? 0.5 : 1}
                  value={c.params[i]}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0 && v <= 1000) update(c.id, i, v);
                  }}
                />
              ))}
            <button className="icon-btn" onClick={() => remove(c.id)} title={`Remove ${shortName(c)}`} aria-label={`Remove ${shortName(c)}`}>
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
        <div className="menu-label">Built in</div>
        <div className="ind-grid">
          {(Object.keys(INDICATOR_INFO) as BuiltinKind[]).map((k) => (
            <button key={k} className="ind-add" onClick={() => add(k)}>
              + {INDICATOR_INFO[k].label}
            </button>
          ))}
        </div>
        <div className="menu-label">My HyperScripts</div>
        {scripts.map((sc) => (
          <button key={sc.id} className="ind-add" onClick={() => addScript(sc)}>
            + {sc.name} {sc.origin === 'market' && <span className="muted small">· market</span>}
          </button>
        ))}
        <a className="ind-add small" href="#/studio">
          {scripts.length ? 'Open the Studio to write or edit scripts →' : 'Write your own in the Studio, or install one from the Market →'}
        </a>
      </div>
    </Popover>
  );
}

interface RailProps {
  tool: DrawingKind | null;
  onTool: (t: DrawingKind | null) => void;
  onClearDrawings: () => void;
  drawColor: string;
  onDrawColor: (c: string) => void;
  /** What undo / redo would do next, or null when there is nothing to undo / redo. */
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo?: () => void;
  onRedo?: () => void;
}

const RAIL_GROUPS: DrawingKind[][] = [['trend', 'hline', 'rect', 'fib'], ['pen', 'text', 'arrowUp', 'arrowDown'], ['avwap']];

/** Vertical drawing toolbar on the left edge of the chart, like most charting apps. */
export function DrawingRail({ tool, onTool, onClearDrawings, drawColor, onDrawColor, undoLabel = null, redoLabel = null, onUndo, onRedo }: RailProps) {
  // Keyboard shortcuts for drawing tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      // Shift is left for the trading hotkeys.
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const k = (Object.keys(DRAWING_INFO) as DrawingKind[]).find((d) => DRAWING_INFO[d].key === e.key.toUpperCase());
      if (k) onTool(tool === k ? null : k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, onTool]);

  return (
    <nav className="rail" aria-label="Drawing tools">
      <button className={`rail-btn${tool === null ? ' on' : ''}`} onClick={() => onTool(null)} title="Cursor (Esc)" aria-label="Cursor">
        <Icon name="cursor" />
      </button>
      {RAIL_GROUPS.map((g, i) => (
        <div key={i} className="rail-group">
          {g.map((k) => (
            <button
              key={k}
              className={`rail-btn${tool === k ? ' on' : ''}${k === 'arrowUp' ? ' up' : k === 'arrowDown' ? ' down' : ''}`}
              onClick={() => onTool(tool === k ? null : k)}
              title={`${DRAWING_INFO[k].label} (${DRAWING_INFO[k].key})`}
              aria-label={DRAWING_INFO[k].label}
            >
              {k === 'fib' ? <span className="rail-glyph">Fib</span> : <Icon name={k} />}
            </button>
          ))}
        </div>
      ))}
      {onUndo && onRedo && (
        <div className="rail-group">
          <button className="rail-btn" onClick={onUndo} disabled={!undoLabel} title={undoLabel ? `Undo ${undoLabel} (Ctrl+Z)` : 'Nothing to undo'} aria-label="Undo">
            <Icon name="undo" />
          </button>
          <button className="rail-btn" onClick={onRedo} disabled={!redoLabel} title={redoLabel ? `Redo ${redoLabel} (Ctrl+Y)` : 'Nothing to redo'} aria-label="Redo">
            <Icon name="redo" />
          </button>
        </div>
      )}
      <div className="rail-group">
        <ColorPick value={drawColor} onChange={onDrawColor} title="Colour for new drawings" />
        <button className="rail-btn" onClick={onClearDrawings} title="Remove every drawing on this market" aria-label="Remove all drawings">
          <Icon name="trash" />
        </button>
      </div>
    </nav>
  );
}

function ColorPick({ value, onChange, title }: { value: string; onChange: (c: string) => void; title: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="color-pick" ref={ref}>
      <button className="rail-btn" title={title} aria-label={title} onClick={() => setOpen((o) => !o)}>
        <span className="sw big" style={{ background: value }} />
      </button>
      {open && (
        <div className="menu swatches">
          {DRAW_COLORS.map((c) => (
            <button
              key={c}
              className={`swatch${value === c ? ' on' : ''}`}
              style={{ background: c }}
              title={c}
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
            />
          ))}
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} title="Custom colour" />
        </div>
      )}
    </div>
  );
}

export function StyleMenu({ style, onChange }: { style: ChartStyle; onChange: (s: ChartStyle) => void }) {
  const set = (patch: Partial<ChartStyle>) => onChange({ ...style, ...patch });
  const color = (label: string, key: keyof ChartStyle) => (
    <label className="style-row">
      <span>{label}</span>
      <input type="color" value={style[key] as string} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );
  return (
    <Popover title="Chart style" label={<><Icon name="style" /> <span className="tb-text">Style</span></>}>
        <div className="menu-body style-menu">
          <label className="style-row">
            <span>Type</span>
            <select value={style.type} onChange={(e) => set({ type: e.target.value as CandleStyle })}>
              {(Object.keys(STYLE_LABELS) as CandleStyle[]).map((k) => (
                <option key={k} value={k}>
                  {STYLE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          {color('Up candles', 'up')}
          {color('Down candles', 'down')}
          {color('Up wicks', 'wickUp')}
          {color('Down wicks', 'wickDown')}
          {color('Background', 'bg')}
          <label className="style-row">
            <span>Grid</span>
            <span>
              <input type="checkbox" checked={style.grid} onChange={(e) => set({ grid: e.target.checked })} />{' '}
              <input type="color" value={style.gridColor} onChange={(e) => set({ gridColor: e.target.value })} disabled={!style.grid} />
            </span>
          </label>
          <div className="muted small">Presets</div>
          <div className="presets">
            {STYLE_PRESETS.map((p) => (
              <button key={p.name} onClick={() => onChange({ ...DEFAULT_STYLE, ...p.style, type: style.type })}>
                <span className="sw" style={{ background: p.style.up ?? DEFAULT_STYLE.up }} />
                <span className="sw" style={{ background: p.style.down ?? DEFAULT_STYLE.down }} /> {p.name}
              </button>
            ))}
          </div>
        </div>
    </Popover>
  );
}
