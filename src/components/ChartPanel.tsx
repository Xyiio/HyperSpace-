import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  LineSeries,
  PriceScaleMode,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { fetchCandles, fetchFundingHistory, HLP_LIQUIDATOR, INTERVAL_MS, type Fill, type Interval, type L2Book, type Market, type RawCandle, type Trade } from '../hl/api';
import { hlSocket } from '../hl/ws';
import { HeatmapPrimitive, TimeMapper, TradeBubblesPrimitive } from '../hl/primitives';
import { bookToSnapshot, priceDecimals } from '../hl/stats';
import { bollinger, cvd, ema, macd, rsi, sma, toBars, vwap, type Candle, type IndicatorConfig } from '../hl/indicators';
import { loadSamples, oiSeries, onSamples } from '../hl/recorder';
import { LiquidationPrimitive, LiquidationScanner, bucketLiquidations, niceStep, type LiqStats } from '../hl/liqmap';
import { DRAWING_INFO, DRAW_COLORS, DrawingsPrimitive, loadDrawings, saveDrawings, type Drawing, type DrawingKind, type Pt } from '../hl/drawings';
import { isLight, withAlpha, type ChartStyle } from '../hl/chartStyle';
import { run as runScript } from '../script/hyperscript';
import { GhostCandlePrimitive, bookImbalance, predictNext, type Prediction } from '../hl/predict';
import type { History } from '../hl/history';
import { VolumeProfilePrimitive, loadBookHistory, saveBookHistory, thinSnapshots, volumeProfile } from '../hl/profile';

const SNAPSHOT_EVERY_MS = 1000;

/** A horizontal line on the chart: an order, position entry, liquidation, TP/SL, or a staged level. */
export interface ChartLine {
  id: string;
  price: number;
  color: string;
  title: string;
  style?: 'solid' | 'dashed' | 'dotted';
  width?: 1 | 2;
  /** Drag it to move the order (calls onDragLine on release). */
  draggable?: boolean;
}

/** Handle the terminal uses for screenshots and snapshot links. */
export interface ChartApi {
  screenshot: () => HTMLCanvasElement | null;
  drawings: () => Drawing[];
}
const MAX_BUBBLES = 600;

interface Props {
  market: Market;
  interval: Interval;
  nSigFigs: number | null;
  heatmap: boolean;
  bigTradeUsd: number;
  walletFills: Fill[] | null;
  lines?: ChartLine[];
  onDragLine?: (id: string, price: number) => void;
  /** Chart this market divided by another (e.g. ETH/BTC). */
  ratioWith?: string | null;
  /** Shared drawings from a snapshot link, shown instead of this browser's (read-only). */
  sharedDrawings?: Drawing[] | null;
  onApi?: (api: ChartApi | null) => void;
  onDrawingAlert?: (d: Drawing) => void;
  overlay?: ReactNode;
  indicators: IndicatorConfig[];
  tool: DrawingKind | null;
  onToolDone: () => void;
  clearDrawings: number;
  liqMap: boolean;
  onLiqStats: (s: LiqStats | null) => void;
  onPricePick: (px: number) => void;
  drawColor: string;
  chartStyle: ChartStyle;
  volProfile: boolean;
  prediction: boolean;
  onPrediction: (p: Prediction | null) => void;
  /** Where drawing changes are recorded for undo. Charts without one (mini charts) don't record. */
  history?: History;
  /** Price axis: linear, logarithmic, or percent change from the first visible bar. */
  scaleMode?: ScaleMode;
  onScaleMode?: (m: ScaleMode) => void;
}

export type ScaleMode = 'linear' | 'log' | 'percent';

const toBar = (c: RawCandle) => ({
  time: Math.floor(c.t / 1000) as UTCTimestamp,
  open: Number(c.o),
  high: Number(c.h),
  low: Number(c.l),
  close: Number(c.c),
});

const toCandle = (c: RawCandle): Candle => ({ t: c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v });

const toVol = (c: RawCandle, st: ChartStyle) => ({
  time: Math.floor(c.t / 1000) as UTCTimestamp,
  value: Number(c.v),
  color: withAlpha(Number(c.c) >= Number(c.o) ? st.up : st.down, 0.35),
});

const CLEAR = 'rgba(0,0,0,0)';
type AltSeries = ISeriesApi<'Bar'> | ISeriesApi<'Line'> | ISeriesApi<'Area'>;

export function ChartPanel({
  market,
  interval,
  nSigFigs,
  heatmap,
  bigTradeUsd,
  walletFills,
  lines,
  onDragLine,
  ratioWith = null,
  sharedDrawings = null,
  onApi,
  onDrawingAlert,
  overlay,
  indicators,
  tool,
  onToolDone,
  clearDrawings,
  liqMap,
  onLiqStats,
  onPricePick,
  drawColor,
  chartStyle,
  volProfile,
  prediction,
  onPrediction,
  history,
  scaleMode = 'linear',
  onScaleMode,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // Set when the chart is torn down, so late timers and other effects' cleanups leave it alone.
  const disposedRef = useRef(false);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const scriptMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const [scriptError, setScriptError] = useState('');
  const scriptErrorRef = useRef('');
  const mapperRef = useRef(new TimeMapper());
  const heatRef = useRef<HeatmapPrimitive | null>(null);
  const bubblesRef = useRef<TradeBubblesPrimitive | null>(null);
  const pickRef = useRef(onPricePick);
  pickRef.current = onPricePick;
  const candlesRef = useRef<Candle[]>([]);
  const indicatorsRef = useRef(indicators);
  indicatorsRef.current = indicators;
  const indSeriesRef = useRef(new Map<string, ISeriesApi<'Line' | 'Histogram'>[]>());
  const drawRef = useRef<DrawingsPrimitive | null>(null);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const toolDoneRef = useRef(onToolDone);
  toolDoneRef.current = onToolDone;
  // Drawings are saved per market, or per pair for ratio charts.
  const chartKey = ratioWith ? `${market.name}/${ratioWith}` : market.name;
  const coinRef = useRef(chartKey);
  coinRef.current = chartKey;
  const sharedRef = useRef(sharedDrawings);
  sharedRef.current = sharedDrawings;
  const linesRef = useRef<{ def: ChartLine; pl: IPriceLine }[]>([]);
  const lineDragRef = useRef<{ id: string; pl: IPriceLine; def: ChartLine } | null>(null);
  const dragLineCb = useRef(onDragLine);
  dragLineCb.current = onDragLine;
  // Taker buy minus sell volume per bar, from the live trade stream (for CVD).
  const deltaRef = useRef<{ from: number; map: Map<number, number> }>({ from: Infinity, map: new Map() });
  const fundingRef = useRef<{ t: number; v: number }[]>([]);
  const oiRef = useRef<{ t: number; v: number }[]>([]);
  const recalcRef = useRef<() => void>(() => {});
  const liqRef = useRef<LiquidationPrimitive | null>(null);
  const liqStatsRef = useRef(onLiqStats);
  liqStatsRef.current = onLiqStats;
  const [status, setStatus] = useState<string>('Loading candles…');
  const styleRef = useRef(chartStyle);
  styleRef.current = chartStyle;
  const drawColorRef = useRef(drawColor);
  drawColorRef.current = drawColor;
  // Bars, line and area styles draw on this extra series; the candle series stays (transparent)
  // because the overlays and drawings are attached to it.
  const altRef = useRef<AltSeries | null>(null);
  const ghostRef = useRef<GhostCandlePrimitive | null>(null);
  const profileRef = useRef<VolumeProfilePrimitive | null>(null);
  const lastBookRef = useRef<L2Book | null>(null);
  const predCbRef = useRef(onPrediction);
  predCbRef.current = onPrediction;
  // The selected drawing (for the colour / delete bar) and the open text editor.
  const [sel, setSel] = useState<Drawing | null>(null);
  const [textEdit, setTextEdit] = useState<{ id: string; x: number; y: number; value: string; isNew: boolean } | null>(null);
  // OHLC legend: the hovered bar, or the latest one.
  const hoverTRef = useRef<number | null>(null);
  const legendSetRef = useRef<((v: LegendBar | null) => void) | null>(null);
  const legendUpdate = useRef(() => {
    const ks = candlesRef.current;
    if (!legendSetRef.current) return;
    if (!ks.length) return legendSetRef.current(null);
    let i = ks.length - 1;
    const t = hoverTRef.current;
    if (t !== null) {
      let lo = 0;
      let hi = ks.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ks[mid].t <= t) lo = mid;
        else hi = mid - 1;
      }
      i = lo;
    }
    legendSetRef.current({ c: ks[i], prev: i > 0 ? ks[i - 1].c : null, live: t === null });
  });
  const onApiRef = useRef(onApi);
  onApiRef.current = onApi;
  const uiRef = useRef({ setSel, setTextEdit });
  uiRef.current = { setSel, setTextEdit };
  const historyRef = useRef(history);
  historyRef.current = history;
  // Record a drawing change for undo: `before` is the list as it was before the change.
  const recordRef = useRef((_label: string, _before: Drawing[], _tag?: string) => {});
  recordRef.current = (label, before, tag) => {
    const h = historyRef.current;
    const draw = drawRef.current;
    if (!h || !draw || sharedRef.current) return;
    const key = coinRef.current;
    const after = structuredClone(draw.drawings);
    const apply = (list: Drawing[]) => {
      const d = drawRef.current;
      if (d && coinRef.current === key && !sharedRef.current) {
        d.drawings = structuredClone(list);
        d.draft = null;
        d.selected = null;
        d.update();
        uiRef.current.setSel(null);
        uiRef.current.setTextEdit(null);
      }
      // Saved even when another market is showing, so undo still reaches the right chart.
      saveDrawings(key, list);
    };
    h.push({ label, tag, undo: () => apply(before), redo: () => apply(after) });
  };
  const record = (label: string, before: Drawing[], tag?: string) => recordRef.current(label, before, tag);

  // Create the chart once.
  useEffect(() => {
    const host = hostRef.current!;
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#0b0f14' },
        textColor: '#8b98a9',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        attributionLogo: true,
      },
      grid: { vertLines: { color: '#141b24' }, horzLines: { color: '#141b24' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#1c2530' },
      timeScale: { borderColor: '#1c2530', timeVisible: true, secondsVisible: false, rightOffset: 8 },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#34d399',
      downColor: '#f87171',
      borderVisible: false,
      wickUpColor: '#34d399',
      wickDownColor: '#f87171',
    });
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' } });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });

    const heat = new HeatmapPrimitive(mapperRef.current);
    const bubbles = new TradeBubblesPrimitive(mapperRef.current);
    series.attachPrimitive(heat);
    series.attachPrimitive(bubbles);
    markersRef.current = createSeriesMarkers(series, []);
    scriptMarkersRef.current = createSeriesMarkers(series, []);
    const draw = new DrawingsPrimitive(mapperRef.current);
    series.attachPrimitive(draw);
    const liq = new LiquidationPrimitive(mapperRef.current);
    series.attachPrimitive(liq);
    liqRef.current = liq;
    const ghost = new GhostCandlePrimitive(mapperRef.current);
    series.attachPrimitive(ghost);
    ghostRef.current = ghost;
    const profile = new VolumeProfilePrimitive(mapperRef.current);
    series.attachPrimitive(profile);
    profileRef.current = profile;

    const toPoint = (x: number, y: number) => {
      const l = chart.timeScale().coordinateToLogical(x);
      const p = series.coordinateToPrice(y);
      const t = l === null ? null : mapperRef.current.timeAt(l);
      return t === null || p === null ? null : { t, p };
    };
    const persist = () => {
      if (!sharedRef.current) saveDrawings(coinRef.current, draw.drawings);
    };

    const select = (id: string | null) => {
      draw.selected = id;
      draw.update();
      uiRef.current.setSel(id ? { ...draw.drawings.find((d) => d.id === id)! } : null);
    };
    const openText = (d: Drawing, isNew: boolean) => {
      const x = draw.x(d.a.t);
      const y = draw.y(d.a.p);
      if (x === null || y === null) return;
      uiRef.current.setTextEdit({ id: d.id, x, y, value: d.text ?? '', isNew });
    };
    const colorFor = (kind: DrawingKind) =>
      kind === 'arrowUp' ? styleRef.current.up : kind === 'arrowDown' ? styleRef.current.down : drawColorRef.current;

    // Pointer handling for drawings, all on native pointer events in the capture phase so we see
    // them before lightweight-charts does:
    //  - two-click and one-click tools: lightweight-charts drops the second of two quick clicks
    //    (double-click detection), so points are placed from pointerup here;
    //  - the pen and dragging a drawing take the gesture away from the chart (no panning), by
    //    stopping the event and cancelling the browser's compatibility mouse events.
    let placedAt = 0;
    let down: { x: number; y: number } | null = null;
    type Drag = { id: string; mode: 'move' | 'a' | 'b'; startL: number; startP: number; orig: Drawing; moved: boolean };
    let drag: Drag | null = null;
    const mapper = mapperRef.current;
    const local = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPricePane = (x: number, y: number) => x >= 0 && x <= chart.timeScale().width() && y >= 0 && y <= chart.panes()[0].getHeight();
    const take = (e: PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
    };
    const shiftT = (t: number, dl: number) => {
      const l = mapper.logical(t);
      return l === null ? t : (mapper.timeAt(l + dl) ?? t);
    };
    const lineAt = (y: number) => {
      for (const l of linesRef.current) {
        if (!l.def.draggable) continue;
        const ly = series.priceToCoordinate(l.def.price);
        if (ly !== null && Math.abs(ly - y) <= 5) return { id: l.def.id, pl: l.pl, def: l.def };
      }
      return null;
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const pos = local(e);
      const kind = toolRef.current;
      down = kind ? pos : null;
      if (!inPricePane(pos.x, pos.y)) return;
      if (kind === 'pen') {
        // Freehand: start a path and follow the pointer until release.
        const pt = toPoint(pos.x, pos.y);
        if (!pt) return;
        take(e);
        lastPen = pos;
        draw.draft = { id: crypto.randomUUID(), kind: 'pen', a: pt, b: pt, color: colorFor('pen'), pts: [pt] };
        draw.update();
        return;
      }
      if (kind) return;
      // No tool: press on a draggable order line to move it.
      const ln = lineAt(pos.y);
      if (ln) {
        take(e);
        lineDragRef.current = ln;
        return;
      }
      // Press on a drawing to drag it (or its end point).
      const hit = (draw.selected && draw.handleAt(draw.selected, pos.x, pos.y) ? draw.selected : null) ?? draw.hit(pos.x, pos.y);
      if (!hit) return;
      const d = draw.drawings.find((x) => x.id === hit)!;
      const l = chart.timeScale().coordinateToLogical(pos.x);
      const p = series.coordinateToPrice(pos.y);
      if (l === null || p === null) return;
      take(e);
      select(hit);
      drag = { id: hit, mode: draw.handleAt(hit, pos.x, pos.y) ?? 'move', startL: l, startP: p, orig: structuredClone(d), moved: false };
    };
    let lastPen = { x: 0, y: 0 };
    const addPen = (x: number, y: number) => {
      if (Math.hypot(x - lastPen.x, y - lastPen.y) < 2) return;
      lastPen = { x, y };
      const pt = toPoint(x, y);
      if (!pt || !draw.draft?.pts) return;
      draw.draft.pts.push(pt);
      draw.draft.b = pt;
    };
    const onMove = (e: PointerEvent) => {
      if (draw.draft?.kind === 'pen' && down) {
        e.stopPropagation();
        // Use every intermediate position the browser recorded, so fast curves stay curved.
        const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        for (const ev of evs.length ? evs : [e]) {
          const { x, y } = local(ev);
          addPen(x, y);
        }
        draw.update();
        return;
      }
      const pos = local(e);
      if (lineDragRef.current) {
        e.stopPropagation();
        const p = series.coordinateToPrice(pos.y);
        const ld = lineDragRef.current;
        if (p !== null) ld.pl.applyOptions({ price: p, title: `${ld.def.title} → ${p.toPrecision(6)}` });
        return;
      }
      if (drag) {
        e.stopPropagation();
        const d = draw.drawings.find((x) => x.id === drag!.id);
        const l = chart.timeScale().coordinateToLogical(pos.x);
        const p = series.coordinateToPrice(pos.y);
        if (!d || l === null || p === null) return;
        const dl = l - drag.startL;
        const dp = p - drag.startP;
        const o = drag.orig;
        drag.moved = true;
        if (drag.mode === 'move') {
          const mv = (q: Pt) => ({ t: shiftT(q.t, dl), p: q.p + dp });
          d.a = mv(o.a);
          d.b = d.kind === 'hline' ? { ...d.a } : mv(o.b);
          if (o.pts) d.pts = o.pts.map(mv);
        } else {
          const pt = toPoint(pos.x, pos.y);
          if (pt) d[drag.mode] = pt;
        }
        draw.update();
        return;
      }
      // Hover feedback when no tool is active.
      if (!toolRef.current && e.buttons === 0) {
        const onHandle = draw.selected && draw.handleAt(draw.selected, pos.x, pos.y);
        host.style.cursor = inPricePane(pos.x, pos.y) && lineAt(pos.y) ? 'ns-resize' : onHandle ? 'crosshair' : draw.hit(pos.x, pos.y) ? 'move' : '';
      }
    };
    const onUp = (e: PointerEvent) => {
      const ld = lineDragRef.current;
      if (ld) {
        lineDragRef.current = null;
        e.stopPropagation();
        placedAt = performance.now();
        const p = series.coordinateToPrice(local(e).y);
        if (p !== null && Math.abs(p - ld.def.price) / ld.def.price > 1e-6) dragLineCb.current?.(ld.id, p);
        else ld.pl.applyOptions({ price: ld.def.price, title: ld.def.title });
        return;
      }
      if (drag) {
        const { moved, id, orig } = drag;
        drag = null;
        e.stopPropagation();
        if (moved) {
          persist();
          record(`move ${DRAWING_INFO[orig.kind].label.toLowerCase()}`, structuredClone(draw.drawings.map((x) => (x.id === id ? orig : x))));
          placedAt = performance.now();
          select(draw.selected);
        }
        return;
      }
      const kind = toolRef.current;
      const start = down;
      down = null;
      if (!kind || !start) return;
      if (kind === 'pen') {
        const d = draw.draft;
        draw.draft = null;
        if (d?.kind === 'pen' && (d.pts?.length ?? 0) > 1) {
          const before = structuredClone(draw.drawings);
          draw.drawings.push(d);
          persist();
          record('pen stroke', before);
          placedAt = performance.now();
          // The pen stays active for more strokes; Esc or the button turns it off.
        }
        draw.update();
        return;
      }
      const { x, y } = local(e);
      // Ignore drags (panning) and clicks outside the main price pane.
      if (Math.hypot(x - start.x, y - start.y) > 5) return;
      if (!inPricePane(x, y)) return;
      const pt = toPoint(x, y);
      if (!pt) return;
      if (draw.draft && draw.draft.kind !== kind) draw.draft = null;
      placedAt = performance.now();
      if (!draw.draft) {
        const d: Drawing = { id: crypto.randomUUID(), kind, a: pt, b: pt, color: colorFor(kind) };
        if (DRAWING_INFO[kind].place === 'one') {
          if (kind === 'text') d.text = '';
          const before = structuredClone(draw.drawings);
          draw.drawings.push(d);
          // A new text box is recorded when its text is committed.
          if (kind === 'text') openText(d, true);
          else {
            persist();
            record(DRAWING_INFO[kind].label.toLowerCase(), before);
          }
          toolDoneRef.current();
        } else draw.draft = d;
      } else {
        draw.draft.b = pt;
        const before = structuredClone(draw.drawings);
        draw.drawings.push(draw.draft);
        persist();
        record(DRAWING_INFO[draw.draft.kind].label.toLowerCase(), before);
        draw.draft = null;
        toolDoneRef.current();
      }
      draw.update();
    };
    const onCancel = () => {
      const ld = lineDragRef.current;
      if (ld) ld.pl.applyOptions({ price: ld.def.price, title: ld.def.title });
      lineDragRef.current = null;
      if (draw.draft?.kind === 'pen') draw.draft = null;
      if (drag) {
        const d = draw.drawings.find((x) => x.id === drag!.id);
        if (d) Object.assign(d, drag.orig);
        drag = null;
      }
      down = null;
      draw.update();
    };
    host.addEventListener('pointerdown', onDown, true);
    host.addEventListener('pointermove', onMove, true);
    host.addEventListener('pointerup', onUp, true);
    host.addEventListener('pointercancel', onCancel, true);

    // With no tool: select a drawing under the cursor, otherwise stage an order at that price.
    chart.subscribeClick((p) => {
      // The click that finished a drawing must not also select something or stage an order.
      if (!p.point || toolRef.current || performance.now() - placedAt < 400) return;
      const hit = draw.hit(p.point.x, p.point.y);
      select(hit);
      if (hit) return;
      const px = series.coordinateToPrice(p.point.y);
      if (px !== null) pickRef.current(px);
    });
    // Double-click a text box to edit it.
    chart.subscribeDblClick((p) => {
      if (!p.point || toolRef.current) return;
      const hit = draw.hit(p.point.x, p.point.y);
      const d = draw.drawings.find((x) => x.id === hit);
      if (d?.kind === 'text') openText(d, false);
    });
    chart.subscribeCrosshairMove((p) => {
      const ht = p.point && p.time !== undefined ? (p.time as number) * 1000 : null;
      if (ht !== hoverTRef.current) {
        hoverTRef.current = ht;
        legendUpdate.current();
      }
    });
    chart.subscribeCrosshairMove((p) => {
      if (!draw.draft || draw.draft.kind === 'pen' || !p.point) return;
      const pt = toPoint(p.point.x, p.point.y);
      if (pt) {
        draw.draft.b = pt;
        draw.update();
      }
    });
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && draw.selected && !sharedRef.current) {
        const before = structuredClone(draw.drawings);
        draw.drawings = draw.drawings.filter((d) => d.id !== draw.selected);
        persist();
        record('delete drawing', before);
        select(null);
      } else if (e.key === 'Escape') {
        draw.draft = null;
        select(null);
        toolDoneRef.current();
      }
    };
    window.addEventListener('keydown', onKey);

    // ?debug exposes internals for the e2e script.
    if (location.search.includes("debug")) (window as any).__hl = { chart, series, mapper: mapperRef.current, heat, bubbles };
    chartRef.current = chart;
    seriesRef.current = series;
    volRef.current = vol;
    heatRef.current = heat;
    bubblesRef.current = bubbles;
    drawRef.current = draw;
    disposedRef.current = false;
    onApiRef.current?.({
      screenshot: () => {
        try {
          return chart.takeScreenshot();
        } catch {
          return null;
        }
      },
      drawings: () => draw.drawings,
    });
    return () => {
      onApiRef.current?.(null);
      window.removeEventListener('keydown', onKey);
      host.removeEventListener('pointerdown', onDown, true);
      host.removeEventListener('pointermove', onMove, true);
      host.removeEventListener('pointerup', onUp, true);
      host.removeEventListener('pointercancel', onCancel, true);
      indSeriesRef.current.clear();
      disposedRef.current = true;
      // React runs the other effects' cleanups after this one, and some of them touch series
      // (price lines, markers). Remove the chart once they have finished.
      queueMicrotask(() => chart.remove());
      chartRef.current = seriesRef.current = volRef.current = heatRef.current = bubblesRef.current = null;
      altRef.current = null;
      markersRef.current = null;
      scriptMarkersRef.current = null;
    };
  }, []);

  // Candles: snapshot then live stream.
  useEffect(() => {
    const series = seriesRef.current!;
    const vol = volRef.current!;
    const mapper = mapperRef.current;
    const ac = new AbortController();
    let unsub: (() => void) | null = null;
    const dec = priceDecimals(Number(market.ctx.markPx), market.szDecimals);
    series.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
    mapper.intervalMs = INTERVAL_MS[interval];
    mapper.barTimesMs = [];
    candlesRef.current = [];
    if (drawRef.current) drawRef.current.candles = candlesRef.current;
    let pending = false;
    let recalcTimer: number | undefined;
    const scheduleRecalc = () => {
      if (pending) return;
      pending = true;
      recalcTimer = window.setTimeout(() => {
        pending = false;
        if (!disposedRef.current) recalcRef.current();
      }, 1000);
    };
    series.setData([]);
    vol.setData([]);
    setAltData(altRef.current, []);
    setStatus('Loading candles…');

    const bars = interval === '1m' ? 1500 : 500;
    const apply = (candles: RawCandle[]) => {
      series.setData(candles.map(toBar));
      vol.setData(candles.map((c) => toVol(c, styleRef.current)));
      setAltData(altRef.current, candles.map(toBar));
      mapper.barTimesMs = candles.map((c) => c.t);
      candlesRef.current = candles.map(toCandle);
      if (drawRef.current) drawRef.current.candles = candlesRef.current;
      recalcRef.current();
      chartRef.current?.timeScale().scrollToRealTime();
      legendUpdate.current();
      setStatus('');
    };
    const onLive = (c: RawCandle) => {
      series.update(toBar(c));
      vol.update(toVol(c, styleRef.current));
      updateAlt(altRef.current, toBar(c));
      const bt = mapper.barTimesMs;
      if (bt.length === 0 || c.t > bt[bt.length - 1]) bt.push(c.t);
      const ks = candlesRef.current;
      if (ks.length && ks[ks.length - 1].t === c.t) ks[ks.length - 1] = toCandle(c);
      else if (!ks.length || c.t > ks[ks.length - 1].t) ks.push(toCandle(c));
      if (hoverTRef.current === null) legendUpdate.current();
      scheduleRecalc();
    };
    if (ratioWith) {
      // Ratio chart: this market's candles divided by the other's, bar by bar.
      const unsubs: (() => void)[] = [];
      Promise.all([fetchCandles(market.name, interval, bars, ac.signal), fetchCandles(ratioWith, interval, bars, ac.signal)])
        .then(([a, b]) => {
          if (ac.signal.aborted) return;
          const A = new Map(a.map((c) => [c.t, c]));
          const B = new Map(b.map((c) => [c.t, c]));
          const ratios = a.flatMap((c) => (B.has(c.t) ? [ratioCandle(c, B.get(c.t)!)] : []));
          if (!ratios.length) return setStatus(`No overlapping candles for ${market.name} and ${ratioWith}.`);
          const r = Number(ratios[ratios.length - 1].c);
          const dec = Math.min(10, Math.max(2, 5 - Math.floor(Math.log10(Math.abs(r) || 1))));
          series.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
          altRef.current?.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
          if (drawRef.current) drawRef.current.decimals = dec;
          apply(ratios);
          const live = (mine: Map<number, RawCandle>, other: Map<number, RawCandle>, first: boolean) => (c: RawCandle) => {
            mine.set(c.t, c);
            const o = other.get(c.t);
            if (o) onLive(first ? ratioCandle(c, o) : ratioCandle(o, c));
          };
          unsubs.push(hlSocket.subscribe({ type: 'candle', coin: market.name, interval }, live(A, B, true)));
          unsubs.push(hlSocket.subscribe({ type: 'candle', coin: ratioWith, interval }, live(B, A, false)));
        })
        .catch((e) => {
          if (!ac.signal.aborted) setStatus(`Could not load candles: ${e.message}`);
        });
      unsub = () => unsubs.forEach((u) => u());
    } else {
      // 1m needs ~1,500 bars so the daily VWAP covers the whole UTC day.
      fetchCandles(market.name, interval, bars, ac.signal)
        .then((candles) => {
          if (ac.signal.aborted) return;
          apply(candles);
          unsub = hlSocket.subscribe({ type: 'candle', coin: market.name, interval }, onLive);
        })
        .catch((e) => {
          if (!ac.signal.aborted) setStatus(`Could not load candles: ${e.message}`);
        });
    }
    return () => {
      ac.abort();
      unsub?.();
      window.clearTimeout(recalcTimer);
    };
  }, [market.name, interval, ratioWith]); // eslint-disable-line react-hooks/exhaustive-deps

  // Order-book heatmap: one column per second. History is saved in this browser per market and
  // grouping, so it keeps building across visits (up to 24 hours).
  useEffect(() => {
    const heat = heatRef.current!;
    heat.snapshots = [];
    heat.update();
    const coin = market.name;
    let alive = true;
    let loaded = false;
    loadBookHistory(coin, nSigFigs).then((hist) => {
      if (!alive) return;
      const first = heat.snapshots[0]?.t ?? Infinity;
      heat.snapshots = [...hist.filter((s) => s.t < first), ...heat.snapshots];
      loaded = true;
      heat.update();
    });
    const save = () => {
      if (loaded && heat.snapshots.length) void saveBookHistory(coin, nSigFigs, heat.snapshots);
    };
    // Thin old columns and save every 30 seconds.
    const timer = window.setInterval(() => {
      heat.snapshots = thinSnapshots(heat.snapshots);
      save();
    }, 30_000);
    let lastT = 0;
    const unsub = hlSocket.subscribe({ type: 'l2Book', coin, nSigFigs }, (book: L2Book) => {
      lastBookRef.current = book;
      const now = Date.now();
      if (now - lastT < SNAPSHOT_EVERY_MS) return;
      lastT = now;
      heat.snapshots.push(bookToSnapshot(book, now));
      heat.update();
    });
    const onHide = () => save();
    window.addEventListener('pagehide', onHide);
    return () => {
      alive = false;
      save();
      unsub();
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
      lastBookRef.current = null;
    };
  }, [market.name, nSigFigs]);

  useEffect(() => {
    const heat = heatRef.current!;
    heat.enabled = heatmap;
    heat.update();
  }, [heatmap]);

  // Large-trade bubbles.
  useEffect(() => {
    const bubbles = bubblesRef.current!;
    bubbles.trades = [];
    bubbles.threshold = bigTradeUsd;
    bubbles.update();
    return hlSocket.subscribe({ type: 'trades', coin: market.name }, (trades: Trade[]) => {
      let added = false;
      for (const t of trades) {
        const notional = Number(t.px) * Number(t.sz);
        if (notional < bigTradeUsd) continue;
        bubbles.trades.push({ t: t.time, px: Number(t.px), notional, buy: t.side === 'B', liq: !!t.users?.includes(HLP_LIQUIDATOR) });
        added = true;
      }
      if (!added) return;
      if (bubbles.trades.length > MAX_BUBBLES) bubbles.trades.splice(0, bubbles.trades.length - MAX_BUBBLES);
      bubbles.update();
    });
  }, [market.name, bigTradeUsd]);

  // Real taker delta per bar for CVD, counted from the first bar that opens after we start watching.
  const wantCvd = indicators.some((i) => i.kind === 'cvd') && !ratioWith;
  useEffect(() => {
    deltaRef.current = { from: Infinity, map: new Map() };
    if (!wantCvd) return;
    const ms = INTERVAL_MS[interval];
    const startBar = Math.floor(Date.now() / ms) * ms + ms;
    deltaRef.current.from = startBar;
    return hlSocket.subscribe({ type: 'trades', coin: market.name }, (trades: Trade[]) => {
      const map = deltaRef.current.map;
      for (const t of trades) {
        const bar = Math.floor(t.time / ms) * ms;
        if (bar < startBar) continue;
        map.set(bar, (map.get(bar) ?? 0) + (t.side === 'B' ? 1 : -1) * Number(t.sz));
      }
    });
  }, [market.name, interval, wantCvd]);

  // Funding history for the funding pane: hourly rates back to the first loaded candle.
  const wantFunding = indicators.some((i) => i.kind === 'funding') && !ratioWith;
  useEffect(() => {
    fundingRef.current = [];
    if (!wantFunding) return;
    const ac = new AbortController();
    const bars = interval === '1m' ? 1500 : 500;
    let start = Math.max(Date.now() - bars * INTERVAL_MS[interval], Date.now() - 365 * 86_400_000);
    (async () => {
      const out: { t: number; v: number }[] = [];
      for (let i = 0; i < 20 && start < Date.now(); i++) {
        const rows = await fetchFundingHistory(market.name, start, undefined, ac.signal);
        if (!rows.length) break;
        out.push(...rows.map((r) => ({ t: r.time, v: Number(r.fundingRate) * 100 })));
        start = rows[rows.length - 1].time + 1;
        if (rows.length < 500) break;
      }
      if (ac.signal.aborted) return;
      fundingRef.current = out;
      recalcRef.current();
    })().catch(() => {});
    return () => ac.abort();
  }, [market.name, interval, wantFunding]);

  // Open interest recorded by HyperSpace while it is open.
  const wantOi = indicators.some((i) => i.kind === 'oi') && !ratioWith;
  useEffect(() => {
    oiRef.current = [];
    if (!wantOi) return;
    const load = () =>
      loadSamples().then((s) => {
        oiRef.current = oiSeries(s, market.name);
        recalcRef.current();
      });
    void load();
    return onSamples(() => void load());
  }, [market.name, wantOi]);

  // Indicators: rebuild series when the list changes; recompute values on new candles.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const map = indSeriesRef.current;
    map.forEach((list) => list.forEach((s) => chart.removeSeries(s)));
    map.clear();
    // Drop panes left empty by removed oscillators (pane 0 holds the candles).
    for (const pane of [...chart.panes()].reverse()) {
      if (pane.paneIndex() > 0 && pane.getSeries().length === 0) chart.removePane(pane.paneIndex());
    }
    let nextPane = 1;
    const line = (pane: number, color: string, width: 1 | 2 = 1, title = '') =>
      chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title }, pane);
    for (const cfg of indicators) {
      const list: ISeriesApi<'Line' | 'Histogram'>[] = [];
      if (cfg.kind === 'sma' || cfg.kind === 'ema' || cfg.kind === 'vwap') list.push(line(0, cfg.color, 2));
      else if (cfg.kind === 'bb') list.push(line(0, cfg.color), line(0, cfg.color, 1), line(0, cfg.color));
      else if (cfg.kind === 'rsi') {
        const pane = nextPane++;
        const s = line(pane, cfg.color, 2, `RSI ${cfg.params[0]}`);
        s.createPriceLine({ price: 70, color: '#3a4655', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
        s.createPriceLine({ price: 30, color: '#3a4655', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
        list.push(s);
      } else if (cfg.kind === 'cvd' || cfg.kind === 'oi') {
        list.push(line(nextPane++, cfg.color, 2, cfg.kind === 'cvd' ? 'CVD' : 'Open interest $'));
      } else if (cfg.kind === 'funding') {
        list.push(chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: true, title: 'Funding %/h', priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } }, nextPane++));
      } else if (cfg.kind === 'macd') {
        const pane = nextPane++;
        list.push(
          chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane),
          line(pane, cfg.color, 2, 'MACD'),
          line(pane, '#94a3b8', 1, 'Signal'),
        );
      } else if (cfg.kind === 'script' && cfg.code) {
        // Run once on no data to learn the plots, then create a series for each.
        let shape;
        try {
          shape = runScript(cfg.code, [], cfg.inputs);
        } catch {
          shape = null;
        }
        if (shape) {
          const pane = shape.overlay ? 0 : nextPane++;
          for (const pl of shape.plots) {
            list.push(
              pl.style === 'histogram'
                ? chart.addSeries(HistogramSeries, { color: pl.color, priceLineVisible: false, lastValueVisible: false, title: pl.title }, pane)
                : chart.addSeries(
                    LineSeries,
                    { color: pl.color, lineWidth: pl.width as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title: shape.overlay ? '' : pl.title },
                    pane,
                  ),
            );
          }
          if (list[0]) for (const h of shape.hlines) list[0].createPriceLine({ price: h.value, color: h.color, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: h.title });
        }
      }
      map.set(cfg.id, list);
    }
    for (const pane of chart.panes()) if (pane.paneIndex() > 0) pane.setHeight(110);
    recalcRef.current();
  }, [indicators]);

  recalcRef.current = () => {
    if (disposedRef.current) return;
    const ks = candlesRef.current;
    if (!ks.length) return;
    const ghost = ghostRef.current;
    if (ghost?.enabled) {
      const book = lastBookRef.current;
      const mid = ks[ks.length - 1].c;
      const imb = book ? bookImbalance(book.levels[0].map((l) => [+l.px, +l.sz]), book.levels[1].map((l) => [+l.px, +l.sz]), mid) : 0;
      ghost.prediction = predictNext(ks, INTERVAL_MS[interval], imb);
      ghost.update();
      predCbRef.current(ghost.prediction);
    }
    const prof = profileRef.current;
    if (prof?.enabled) {
      prof.profile = volumeProfile(ks);
      prof.update();
    }
    const closes = ks.map((k) => k.c);
    const time = (i: number) => (ks[i].t / 1000) as UTCTimestamp;
    const toLine = (vals: number[]) => vals.map((v, i) => (Number.isFinite(v) ? { time: time(i), value: v } : { time: time(i) }));
    const shapeMarkers: SeriesMarker<Time>[] = [];
    const errors: string[] = [];
    for (const cfg of indicatorsRef.current) {
      const list = indSeriesRef.current.get(cfg.id);
      if (!list) continue;
      if (cfg.kind === 'script') {
        try {
          const outp = runScript(cfg.code ?? '', ks, cfg.inputs);
          outp.plots.forEach((pl, i) => {
            const s = list[i];
            if (!s) return;
            if (pl.style === 'histogram')
              s.setData(Array.from(pl.values, (v, j) => (Number.isFinite(v) ? { time: time(j), value: v, color: withAlpha(pl.color, v >= 0 ? 0.7 : 0.4) } : { time: time(j) })));
            else s.setData(toLine(Array.from(pl.values)));
          });
          for (const sh of outp.shapes)
            for (const bi of sh.bars)
              shapeMarkers.push({
                time: time(bi),
                position: sh.dir === 'up' ? 'belowBar' : 'aboveBar',
                shape: sh.dir === 'up' ? 'arrowUp' : 'arrowDown',
                color: sh.color,
                text: sh.title,
              });
        } catch (e) {
          errors.push(`${cfg.name ?? 'Script'}: ${(e as Error).message}`);
        }
        continue;
      }
      const [a, b, c] = cfg.params;
      if (cfg.kind === 'sma') list[0].setData(toLine(sma(closes, a)));
      else if (cfg.kind === 'ema') list[0].setData(toLine(ema(closes, a)));
      else if (cfg.kind === 'vwap') list[0].setData(toLine(vwap(ks)));
      else if (cfg.kind === 'bb') {
        const r = bollinger(closes, a, b);
        list[0].setData(toLine(r.upper));
        list[1].setData(toLine(r.mid));
        list[2].setData(toLine(r.lower));
      } else if (cfg.kind === 'rsi') list[0].setData(toLine(rsi(closes, a)));
      else if (cfg.kind === 'cvd') list[0].setData(toLine(cvd(ks, deltaRef.current.map, deltaRef.current.from)));
      else if (cfg.kind === 'oi') list[0].setData(toLine(toBars(ks.map((k) => k.t), INTERVAL_MS[interval], oiRef.current, 'last')));
      else if (cfg.kind === 'funding') {
        const vals = toBars(ks.map((k) => k.t), INTERVAL_MS[interval], fundingRef.current, 'sum');
        list[0].setData(vals.map((v, i) => (Number.isFinite(v) ? { time: time(i), value: v, color: v >= 0 ? withAlpha(styleRef.current.up, 0.7) : withAlpha(styleRef.current.down, 0.7) } : { time: time(i) })));
      }
      else if (cfg.kind === 'macd') {
        const r = macd(closes, a, b, c);
        list[0].setData(
          r.hist.map((v, i) =>
            Number.isFinite(v) ? { time: time(i), value: v, color: v >= 0 ? 'rgba(52,211,153,0.6)' : 'rgba(248,113,113,0.6)' } : { time: time(i) },
          ),
        );
        list[1].setData(toLine(r.line));
        list[2].setData(toLine(r.signal));
      }
    }
    shapeMarkers.sort((x, y) => (x.time as number) - (y.time as number));
    scriptMarkersRef.current?.setMarkers(shapeMarkers);
    const err = errors.join(' · ');
    if (err !== scriptErrorRef.current) {
      scriptErrorRef.current = err;
      setScriptError(err);
    }
  };

  // Liquidation map: scan wallets seen trading this market while the toggle is on.
  useEffect(() => {
    const prim = liqRef.current;
    if (!prim) return;
    prim.enabled = liqMap;
    prim.buckets = [];
    prim.update();
    if (!liqMap) {
      liqStatsRef.current(null);
      return;
    }
    prim.step = niceStep(Number(market.ctx.markPx));
    let pending = false;
    let liqTimer: number | undefined;
    let stopped = false;
    const scanner = new LiquidationScanner(market.name, market.dex, () => {
      if (pending || stopped) return;
      pending = true;
      liqTimer = window.setTimeout(() => {
        pending = false;
        if (disposedRef.current || stopped) return;
        prim.buckets = bucketLiquidations(scanner.positions.values(), prim.step);
        prim.update();
        let longs = 0;
        let shorts = 0;
        scanner.positions.forEach((p) => (p.szi > 0 ? (longs += p.notional) : (shorts += p.notional)));
        // Largest cluster within 10% on each side of the last close.
        const last = candlesRef.current.at(-1)?.c ?? Number(market.ctx.markPx);
        const near = prim.buckets.filter((b) => Math.abs(b.px - last) / last <= 0.1);
        const below = near.filter((b) => b.px < last).sort((a, b) => b.longs - a.longs)[0];
        const above = near.filter((b) => b.px > last).sort((a, b) => b.shorts - a.shorts)[0];
        liqStatsRef.current({
          wallets: scanner.walletsSeen,
          scanned: scanner.scanned,
          positions: scanner.positions.size,
          longs,
          shorts,
          below: below?.longs ? { px: below.px, usd: below.longs, pct: ((below.px - last) / last) * 100 } : null,
          above: above?.shorts ? { px: above.px, usd: above.shorts, pct: ((above.px - last) / last) * 100 } : null,
        });
      }, 500);
    });
    scanner.start();
    liqStatsRef.current({ wallets: 0, scanned: 0, positions: 0, longs: 0, shorts: 0, below: null, above: null });
    return () => {
      stopped = true;
      scanner.stop();
      window.clearTimeout(liqTimer);
    };
  }, [market.name, liqMap]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drawings: load per market, keep price labels at the market's precision.
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw) return;
    draw.drawings = sharedDrawings ? structuredClone(sharedDrawings) : loadDrawings(chartKey);
    draw.draft = null;
    draw.selected = null;
    if (!ratioWith) draw.decimals = priceDecimals(Number(market.ctx.markPx), market.szDecimals);
    draw.update();
  }, [chartKey, sharedDrawings]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const draw = drawRef.current;
    if (!draw || clearDrawings === 0) return;
    const before = structuredClone(draw.drawings);
    draw.drawings = [];
    if (before.length) record('remove all drawings', before);
    draw.draft = null;
    draw.selected = null;
    if (!sharedRef.current) saveDrawings(chartKey, []);
    draw.update();
  }, [clearDrawings]); // eslint-disable-line react-hooks/exhaustive-deps

  // Price axis mode.
  useEffect(() => {
    chartRef.current
      ?.priceScale('right')
      .applyOptions({ mode: scaleMode === 'log' ? PriceScaleMode.Logarithmic : scaleMode === 'percent' ? PriceScaleMode.Percentage : PriceScaleMode.Normal });
  }, [scaleMode]);

  // Where the axis buttons sit (beside the price axis, on the time axis row), and whether the
  // price axis still fits itself to the data. Checked twice a second; cheap and avoids extra hooks.
  const [axis, setAxis] = useState({ ps: 60, ts: 28, auto: true });
  useEffect(() => {
    if (!onScaleMode) return;
    const t = window.setInterval(() => {
      const c = chartRef.current;
      if (!c || disposedRef.current) return;
      const next = { ps: c.priceScale('right').width(), ts: c.timeScale().height(), auto: c.priceScale('right').options().autoScale };
      setAxis((a) => (a.ps === next.ps && a.ts === next.ts && a.auto === next.auto ? a : next));
    }, 500);
    return () => window.clearInterval(t);
  }, [onScaleMode]);

  // Switching or leaving a tool cancels a half-placed drawing.
  useEffect(() => {
    const draw = drawRef.current;
    if (draw?.draft && draw.draft.kind !== tool) {
      draw.draft = null;
      draw.update();
    }
    if (hostRef.current) hostRef.current.style.cursor = tool ? 'crosshair' : '';
  }, [tool]);

  // Overlay a wallet's real fills on the chart as markers.
  useEffect(() => {
    const markers = markersRef.current;
    if (!markers) return;
    const ms = INTERVAL_MS[interval];
    const list: SeriesMarker<Time>[] = (walletFills ?? [])
      .filter((f) => f.coin === market.name)
      .sort((a, b) => a.time - b.time)
      .map((f) => {
        const buy = f.side === 'B';
        const pnl = Number(f.closedPnl);
        return {
          time: (Math.floor(f.time / ms) * ms) / 1000 as UTCTimestamp,
          position: buy ? 'belowBar' : 'aboveBar',
          shape: buy ? 'arrowUp' : 'arrowDown',
          color: f.liquidation ? '#facc15' : buy ? '#34d399' : '#f87171',
          text: f.liquidation ? 'LIQ' : pnl ? `${pnl > 0 ? '+' : ''}${pnl.toFixed(0)}` : f.dir.replace('Open ', '').replace('Close ', 'x'),
        };
      });
    markers.setMarkers(list);
  }, [walletFills, market.name, interval]);

  // Order, position and staged lines. Rebuilt only when they change, and never mid-drag.
  const lineSig = JSON.stringify(lines ?? []);
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (lineDragRef.current) return;
    const styleOf = (st?: ChartLine['style']) => (st === 'dotted' ? 1 : st === 'dashed' ? 2 : 0);
    const made = (lines ?? []).map((def) => ({
      def,
      pl: series.createPriceLine({
        price: def.price,
        color: def.color,
        lineWidth: def.width ?? 1,
        lineStyle: styleOf(def.style),
        axisLabelVisible: true,
        title: def.title,
      }),
    }));
    linesRef.current = made;
    return () => {
      if (disposedRef.current) return;
      made.forEach((l) => series.removePriceLine(l.pl));
      if (linesRef.current === made) linesRef.current = [];
    };
  }, [lineSig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chart style: colours, background, grid, and the candle type.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    const st = chartStyle;
    const light = isLight(st.bg);
    const border = light ? '#d7dce3' : '#1c2530';
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: st.bg }, textColor: light ? '#4b5563' : '#8b98a9' },
      grid: { vertLines: { color: st.gridColor, visible: st.grid }, horzLines: { color: st.gridColor, visible: st.grid } },
      rightPriceScale: { borderColor: border },
      timeScale: { borderColor: border },
    });
    if (st.type === 'candles' || st.type === 'hollow') {
      const hollow = st.type === 'hollow';
      series.applyOptions({
        upColor: hollow ? CLEAR : st.up,
        downColor: st.down,
        borderVisible: hollow,
        borderUpColor: st.up,
        borderDownColor: st.down,
        wickUpColor: st.wickUp,
        wickDownColor: st.wickDown,
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: '',
      });
    } else {
      series.applyOptions({
        upColor: CLEAR,
        downColor: CLEAR,
        borderVisible: false,
        wickUpColor: CLEAR,
        wickDownColor: CLEAR,
        lastValueVisible: false,
        priceLineVisible: false,
      });
    }
    // Rebuild the alternative series for bars, line and area.
    if (altRef.current) {
      chart.removeSeries(altRef.current);
      altRef.current = null;
    }
    const common = { priceLineVisible: true, lastValueVisible: true };
    if (st.type === 'bars') altRef.current = chart.addSeries(BarSeries, { ...common, upColor: st.up, downColor: st.down, thinBars: false });
    else if (st.type === 'line') altRef.current = chart.addSeries(LineSeries, { ...common, color: st.up, lineWidth: 2 });
    else if (st.type === 'area')
      altRef.current = chart.addSeries(AreaSeries, { ...common, lineColor: st.up, topColor: withAlpha(st.up, 0.35), bottomColor: withAlpha(st.up, 0.02), lineWidth: 2 });
    if (altRef.current) {
      const dec = priceDecimals(Number(market.ctx.markPx), market.szDecimals);
      altRef.current.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 10 ** -dec } });
      setAltData(altRef.current, candlesRef.current.map((k) => ({ time: (k.t / 1000) as UTCTimestamp, open: k.o, high: k.h, low: k.l, close: k.c })));
    }
    // Volume and overlay colours follow the candle colours.
    volRef.current?.setData(
      candlesRef.current.map((k) => ({ time: (k.t / 1000) as UTCTimestamp, value: k.v, color: withAlpha(k.c >= k.o ? st.up : st.down, 0.35) })),
    );
    for (const p of [ghostRef.current, profileRef.current]) {
      if (!p) continue;
      p.up = st.up;
      p.down = st.down;
      p.update();
    }
  }, [chartStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Next-candle prediction and volume profile toggles.
  useEffect(() => {
    const g = ghostRef.current;
    if (!g) return;
    g.enabled = prediction;
    if (!prediction) {
      g.prediction = null;
      predCbRef.current(null);
    }
    g.update();
    recalcRef.current();
  }, [prediction, market.name, interval]);

  useEffect(() => {
    const p = profileRef.current;
    if (!p) return;
    p.enabled = volProfile;
    if (!volProfile) p.profile = null;
    p.update();
    recalcRef.current();
  }, [volProfile]);

  // Freehand needs the pointer: stop the chart panning while the pen is active.
  useEffect(() => {
    chartRef.current?.applyOptions({ handleScroll: tool !== 'pen', handleScale: tool !== 'pen' });
    // Stop touch and pen input from scrolling the page while drawing freehand.
    if (hostRef.current) hostRef.current.style.touchAction = tool === 'pen' ? 'none' : '';
  }, [tool]);

  // Edit the selected drawing.
  const mutateSelected = (fn: (d: Drawing) => void) => {
    const draw = drawRef.current;
    if (!draw || !sel) return;
    const d = draw.drawings.find((x) => x.id === sel.id);
    if (!d) return;
    const before = structuredClone(draw.drawings);
    fn(d);
    if (!sharedDrawings) saveDrawings(chartKey, draw.drawings);
    record('colour change', before, `color:${d.id}`);
    draw.update();
    setSel({ ...d });
  };
  const deleteSelected = () => {
    const draw = drawRef.current;
    if (!draw || !sel) return;
    const before = structuredClone(draw.drawings);
    draw.drawings = draw.drawings.filter((x) => x.id !== sel.id);
    draw.selected = null;
    if (!sharedDrawings) saveDrawings(chartKey, draw.drawings);
    record('delete drawing', before);
    draw.update();
    setSel(null);
  };
  const commitText = (cancel = false) => {
    const draw = drawRef.current;
    const te = textEdit;
    setTextEdit(null);
    if (!draw || !te) return;
    const d = draw.drawings.find((x) => x.id === te.id);
    if (!d) return;
    const text = te.value.trim();
    // A new box wasn't on the chart before; an edited one had its old text.
    const before = te.isNew ? structuredClone(draw.drawings.filter((x) => x.id !== te.id)) : structuredClone(draw.drawings);
    const oldText = d.text;
    if ((cancel && te.isNew) || !text) {
      if (cancel && !te.isNew) return;
      draw.drawings = draw.drawings.filter((x) => x.id !== te.id);
    } else if (!cancel) d.text = text;
    if (!sharedDrawings) saveDrawings(chartKey, draw.drawings);
    if (!te.isNew || draw.drawings.some((x) => x.id === te.id)) {
      if (te.isNew) record('text', before);
      else if (d.text !== oldText || !draw.drawings.includes(d)) record(draw.drawings.includes(d) ? 'edit text' : 'delete text', before);
    }
    draw.update();
  };

  // Clear selection state when the market changes.
  useEffect(() => {
    setSel(null);
    setTextEdit(null);
  }, [chartKey]);

  const hint = tool
    ? DRAWING_INFO[tool].place === 'two'
      ? 'click two points'
      : DRAWING_INFO[tool].place === 'drag'
        ? 'press and drag to draw'
        : tool === 'text'
          ? 'click where the text goes'
          : 'click a price'
    : '';

  return (
    <div className="chart-wrap">
      <div ref={hostRef} className="chart-host" />
      <OhlcLegend
        title={ratioWith ? `${market.name} / ${ratioWith}` : market.name}
        interval={interval}
        dec={ratioWith ? 6 : priceDecimals(Number(market.ctx.markPx), market.szDecimals)}
        up={chartStyle.up}
        down={chartStyle.down}
        register={(f) => {
          legendSetRef.current = f;
          if (f) legendUpdate.current();
        }}
      />
      {onScaleMode && (
        <div className="axis-btns" style={{ right: axis.ps + 4, height: axis.ts, background: `linear-gradient(90deg, ${withAlpha(chartStyle.bg, 0)}, ${chartStyle.bg} 12px)` }} onPointerDown={(e) => e.stopPropagation()}>
          <button
            className={scaleMode === 'percent' ? 'on' : ''}
            onClick={() => onScaleMode(scaleMode === 'percent' ? 'linear' : 'percent')}
            title="Percent scale: change from the first bar in view (Alt+P)"
          >
            %
          </button>
          <button className={scaleMode === 'log' ? 'on' : ''} onClick={() => onScaleMode(scaleMode === 'log' ? 'linear' : 'log')} title="Log scale (Alt+L)">
            log
          </button>
          <button
            className={axis.auto ? 'on' : ''}
            onClick={() => {
              chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
              setAxis((a) => ({ ...a, auto: true }));
            }}
            title="Auto-fit the price axis to the bars in view (turns off when you drag the axis)"
          >
            auto
          </button>
        </div>
      )}
      {status && <div className="chart-status">{status}</div>}
      {overlay && !status && <div className="chart-overlay">{overlay}</div>}
      {scriptError && !status && <div className="chart-status error-text">{scriptError}</div>}
      {tool && (
        <div className="chart-tool-hint">
          {DRAWING_INFO[tool].label}: {hint} · Esc to cancel
        </div>
      )}
      {sel && !tool && (
        <div className="draw-edit" onPointerDown={(e) => e.stopPropagation()}>
          <span className="muted small">{DRAWING_INFO[sel.kind].label}</span>
          {DRAW_COLORS.map((c) => (
            <button key={c} className={`swatch${sel.color === c ? ' on' : ''}`} style={{ background: c }} title={c} onClick={() => mutateSelected((d) => (d.color = c))} />
          ))}
          <input type="color" title="Custom colour" value={sel.color} onChange={(e) => mutateSelected((d) => (d.color = e.target.value))} />
          {sel.kind === 'text' && (
            <button
              onClick={() => {
                const draw = drawRef.current!;
                const d = draw.drawings.find((x) => x.id === sel.id);
                const x = d && draw.x(d.a.t);
                const y = d && draw.y(d.a.p);
                if (d && x != null && y != null) setTextEdit({ id: d.id, x, y, value: d.text ?? '', isNew: false });
              }}
            >
              Edit text
            </button>
          )}
          {onDrawingAlert && (sel.kind === 'hline' || sel.kind === 'trend') && !sharedDrawings && (
            <button onClick={() => onDrawingAlert(sel)} title="Alert me when price crosses this line">
              🔔 Alert
            </button>
          )}
          <button className="danger" onClick={deleteSelected} title="Delete this drawing (Delete key)">
            Delete
          </button>
        </div>
      )}
      {textEdit && (
        <textarea
          className="text-edit"
          autoFocus
          style={{ left: textEdit.x, top: textEdit.y }}
          value={textEdit.value}
          placeholder="Type, Enter to place"
          rows={Math.max(1, textEdit.value.split('\n').length)}
          onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitText();
            } else if (e.key === 'Escape') commitText(true);
          }}
          onBlur={() => commitText()}
        />
      )}
    </div>
  );
}

/** One bar of A divided by B. Open and close are exact; high and low are estimated from B's midpoint. */
function ratioCandle(a: RawCandle, b: RawCandle): RawCandle {
  const o = Number(a.o) / Number(b.o);
  const c = Number(a.c) / Number(b.c);
  const mid = (Number(b.o) + Number(b.c)) / 2;
  const h = Math.max(o, c, Number(a.h) / mid);
  const l = Math.min(o, c, Number(a.l) / mid);
  return { ...a, o: String(o), c: String(c), h: String(h), l: String(l) };
}

function setAltData(alt: AltSeries | null, bars: ReturnType<typeof toBar>[]) {
  if (!alt) return;
  const type = alt.seriesType();
  if (type === 'Bar') (alt as ISeriesApi<'Bar'>).setData(bars);
  else (alt as ISeriesApi<'Line'>).setData(bars.map((b) => ({ time: b.time, value: b.close })));
}

function updateAlt(alt: AltSeries | null, bar: ReturnType<typeof toBar>) {
  if (!alt) return;
  if (alt.seriesType() === 'Bar') (alt as ISeriesApi<'Bar'>).update(bar);
  else (alt as ISeriesApi<'Line'>).update({ time: bar.time, value: bar.close });
}

interface LegendBar {
  c: Candle;
  prev: number | null;
  live: boolean;
}

const fmtVol = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : v.toFixed(2));

/** Top-left readout of the hovered (or latest) bar, updated without re-rendering the chart. */
function OhlcLegend({ title, interval, dec, up, down, register }: { title: string; interval: string; dec: number; up: string; down: string; register: (f: ((v: LegendBar | null) => void) | null) => void }) {
  const [bar, setBar] = useState<LegendBar | null>(null);
  const regRef = useRef(register);
  regRef.current = register;
  useEffect(() => {
    regRef.current(setBar);
    return () => regRef.current(null);
  }, []);
  const c = bar?.c;
  const base = c ? (bar.prev ?? c.o) : 0;
  const chg = c ? c.c - base : 0;
  const col = chg >= 0 ? up : down;
  const f = (x: number) => x.toFixed(dec);
  return (
    <div className="ohlc">
      <span className="ohlc-title">
        {title} <span className="muted">· {interval} · Hyperliquid</span>
      </span>
      {c && (
        <span className="ohlc-vals" style={{ color: col }}>
          <span><i>O</i>{f(c.o)}</span>
          <span><i>H</i>{f(c.h)}</span>
          <span><i>L</i>{f(c.l)}</span>
          <span><i>C</i>{f(c.c)}</span>
          <span>
            {chg >= 0 ? '+' : ''}
            {f(chg)} ({chg >= 0 ? '+' : ''}
            {base ? ((chg / base) * 100).toFixed(2) : '0.00'}%)
          </span>
          <span><i>Vol</i>{fmtVol(c.v)}</span>
        </span>
      )}
    </div>
  );
}
