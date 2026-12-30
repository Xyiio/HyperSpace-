"""
Bar-by-bar Python reference implementation of the HyperSpace ICT Confluence
Engine.  It mirrors the Pine Script logic in ../pine/ so the rules can be
backtested on real data before going live on TradingView.

Everything is evaluated on CLOSED bars only (no look-ahead):
  * pivots are confirmed `pivot_len` bars after they print
  * higher-timeframe (HTF) values come from the previous, completed HTF bar
  * limit orders can only fill on bars AFTER the bar that created them
"""
from __future__ import annotations

import math
import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

NY = ZoneInfo("America/New_York")
DATA = os.path.join(os.path.dirname(__file__), "data")

# --------------------------------------------------------------------------
# Timeframe adaptation (identical table in Pine)
# chart tf (minutes) -> HTF used for bias / dealing range / external liquidity
# --------------------------------------------------------------------------
HTF_MAP = [(1, "15m"), (5, "1h"), (15, "4h"), (60, "1d"), (240, "1w"), (1440, "1M")]


def auto_htf(tf_min: int) -> str:
    for lim, htf in HTF_MAP:
        if tf_min <= lim:
            return htf
    return "1M"


def adaptive(tf_min: int) -> dict:
    """Parameters that scale with the chart timeframe."""
    intraday = tf_min < 60
    return dict(
        htf=auto_htf(tf_min),
        use_killzones=tf_min <= 15,     # sessions only matter on intraday entry TFs
        arm_bars=20 if intraday else 12,   # how long a sweep stays valid waiting for MSS
        fill_bars=20 if intraday else 10,  # how long the FVG limit order lives
    )


TF_MIN = {"5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440, "1w": 10080, "1M": 43200}


# --------------------------------------------------------------------------
def load(coin: str, tf: str) -> pd.DataFrame:
    df = pd.read_csv(os.path.join(DATA, f"{coin}_{tf}.csv"))
    df["t"] = df["t"].astype("int64")
    return df.reset_index(drop=True)


def resample(df: pd.DataFrame, rule: str) -> pd.DataFrame:
    x = df.copy()
    x.index = pd.to_datetime(x["t"], unit="ms", utc=True)
    if rule == "1w":
        g = x.resample("W-MON", label="left", closed="left")
    else:
        g = x.resample("MS")
    o = g.agg({"t": "first", "o": "first", "h": "max", "l": "min", "c": "last", "v": "sum"}).dropna()
    o["t"] = (o.index.as_unit("ms").asi8).astype("int64")
    return o.reset_index(drop=True)


def load_htf(coin: str, htf: str) -> pd.DataFrame:
    if htf in ("1w", "1M"):
        return resample(load(coin, "1d"), htf)
    return load(coin, htf)


# --------------------------------------------------------------------------
def rma(x: np.ndarray, n: int) -> np.ndarray:
    out = np.full_like(x, np.nan, dtype=float)
    if len(x) < n:
        return out
    out[n - 1] = np.nanmean(x[:n])
    a = 1.0 / n
    for i in range(n, len(x)):
        out[i] = out[i - 1] + a * (x[i] - out[i - 1])
    return out


def atr(h, l, c, n=14):
    pc = np.r_[np.nan, c[:-1]]
    tr = np.nanmax(np.vstack([h - l, np.abs(h - pc), np.abs(l - pc)]), axis=0)
    tr[0] = h[0] - l[0]
    return rma(tr, n)


def pivots(h, l, n):
    """Returns arrays ph/pl holding the pivot price on the CONFIRMATION bar
    (i.e. n bars after the pivot), NaN elsewhere.  Mirrors ta.pivothigh."""
    N = len(h)
    ph = np.full(N, np.nan)
    pl = np.full(N, np.nan)
    for i in range(2 * n, N):
        p = i - n
        wh = h[p - n : i + 1]
        wl = l[p - n : i + 1]
        if h[p] == wh.max() and (h[p - n : p] < h[p]).all():
            ph[i] = h[p]
        if l[p] == wl.min() and (l[p - n : p] > l[p]).all():
            pl[i] = l[p]
    return ph, pl


# --------------------------------------------------------------------------
def htf_context(hdf: pd.DataFrame, piv: int = 2, mom_len: int = 3) -> pd.DataFrame:
    """Per HTF bar (evaluated at its close): structural bias, dealing range,
    the bar's own high/low (previous-bar liquidity for the next bar), and a
    TREND STRENGTH score in [-100, 100]:

        40%  structure direction (last break of structure)
        20%  aggressiveness: consecutive BOS in that direction (capped at 3)
        20%  momentum: close change over `mom_len` bars in ATR units
        20%  position inside the dealing range (near highs = bullish)
    """
    h, l, c = hdf.h.values, hdf.l.values, hdf.c.values
    n = len(c)
    ph, pl = pivots(h, l, piv)
    a = atr(h, l, c, 14)
    bias = np.zeros(n)
    streak = np.zeros(n)
    last_h = last_l = np.nan
    h_used = l_used = True
    b = 0
    st = 0
    for i in range(n):
        if not math.isnan(ph[i]):
            last_h, h_used = ph[i], False
        if not math.isnan(pl[i]):
            last_l, l_used = pl[i], False
        if not math.isnan(last_h) and c[i] > last_h:
            if not h_used:
                st = st + 1 if b == 1 else 1
                h_used = True
            b = 1
        elif not math.isnan(last_l) and c[i] < last_l:
            if not l_used:
                st = st + 1 if b == -1 else 1
                l_used = True
            b = -1
        bias[i] = b
        streak[i] = st if b != 0 else 0
    rng_h = pd.Series(ph).ffill().values
    rng_l = pd.Series(pl).ffill().values
    mom = np.full(n, np.nan)
    mom[mom_len:] = (c[mom_len:] - c[:-mom_len]) / (a[mom_len:] * math.sqrt(mom_len))
    mom = np.clip(np.nan_to_num(mom), -1, 1)
    width = rng_h - rng_l
    pos = np.where(width > 0, (c - rng_l) / np.where(width > 0, width, 1) * 2 - 1, 0)
    pos = np.clip(np.nan_to_num(pos), -1, 1)
    trend = 100 * np.clip(0.4 * bias + 0.2 * bias * np.minimum(streak, 3) / 3 + 0.2 * mom + 0.2 * pos, -1, 1)
    return pd.DataFrame(dict(t=hdf.t.values, bias=bias, rh=rng_h, rl=rng_l, ph=h, pl=l,
                             streak=streak, mom=mom, pos=pos, trend=trend))


def map_htf(ltf_t: np.ndarray, ctx: pd.DataFrame) -> pd.DataFrame:
    """For each LTF bar take values of the last COMPLETED HTF bar
    (= request.security(htf, x[1], lookahead_on))."""
    assert ctx.t.values[-1] > 1e12 and abs(ctx.t.values[-1] - ltf_t[-1]) < 40 * 86400e3, "HTF timestamps misaligned"
    j = np.searchsorted(ctx.t.values, ltf_t, side="right") - 1  # HTF bar containing t
    k = j - 1
    valid = k >= 0
    out = ctx.iloc[np.clip(k, 0, None)].reset_index(drop=True)
    out.loc[~valid, :] = np.nan
    return out


# --------------------------------------------------------------------------
def killzone(t_ms: int) -> str:
    d = datetime.fromtimestamp(t_ms / 1000, tz=timezone.utc).astimezone(NY)
    m = d.hour * 60 + d.minute
    if 2 * 60 <= m < 5 * 60:
        return "london"
    if 7 * 60 <= m < 10 * 60:
        return "nyam"
    if 13 * 60 + 30 <= m < 16 * 60:
        return "nypm"
    if 20 * 60 <= m < 24 * 60:
        return "asia"
    return ""


# --------------------------------------------------------------------------
@dataclass
class Params:
    pivot_len: int = 3
    disp_mult: float = 1.6       # displacement body >= disp_mult * ATR
    min_fvg_atr: float = 0.10    # FVG must be at least this * ATR tall
    entry_mode: str = "edge"     # 'ce' (50% of FVG) or 'edge' (first touch)
    stop_buf_atr: float = 0.10
    rr: float = 5.0              # fixed target, and the fallback of target_mode="anchored"
    target_mode: str = "anchored" # fixed | nearest | strong | scale | anchored
    min_rr: float = 4.5          # liquidity target window: closest pool allowed (in R)
    max_rr: float = 5.5          # liquidity target window: farthest pool allowed (in R)
    tp1_min_rr: float = 1.0      # scale mode: first partial needs at least this
    runner_strength: int = 2     # scale mode: min pool strength for the runner target
    single_min_rr: float = -1.0  # scale mode: if no runner pool, trade tp1 alone when >= this (-1 = use min_rr)
    eq_tol_atr: float = 0.25     # swings within this * ATR count as equal highs/lows
    min_risk_atr: float = 0.30
    max_risk_atr: float = 4.0
    require_bias: bool = False   # legacy filter: HTF structure must agree
    require_bias2: bool = False  # legacy filter: the HTF's own HTF must agree too
    w_big: float = 0.6           # weight of the bigger HTF in the aligned trend score
    min_rvol_sweep: float = 0.0  # stop-run confirmation: sweep-bar volume >= this x 20-bar average (0 = off)
    min_trend: float = 0.0       # minimum aligned HTF trend strength (-100..100); -999 = off
    require_pd: bool = False     # require HTF premium/discount alignment
    require_kz: bool = False     # intraday: only arm setups inside London / NY AM
    min_score: int = 0
    max_liq: int = 10            # unswept swing levels tracked per side
    cost_pct: float = 0.07       # round-trip fees + slippage, % of price
    tf_min: int = 15
    htf_override: str | None = None


@dataclass
class Trade:
    side: int
    sig_bar: int
    fill_bar: int = -1
    exit_bar: int = -1
    entry: float = 0.0
    stop: float = 0.0
    target: float = 0.0
    r: float = 0.0
    score: int = 0
    cost_r: float = 0.0
    risk: float = 0.0
    tp2: float = float("nan")    # scale mode: runner target (NaN = single target)
    cur_stop: float = 0.0
    frac: float = 1.0
    tp1_done: bool = False
    realized: float = 0.0
    feats: dict = field(default_factory=dict)


def liquidity_pools(side, entry, tol, swings, htf_levels):
    """Opposing resting liquidity beyond `entry`, nearest first.

    side=1 (long)  -> buy-side liquidity ABOVE entry: stops of shorts / breakout buys
    side=-1 (short)-> sell-side liquidity BELOW entry: stops of longs
    swings      : unswept swing prices on that side (strength 1, +1 per equal level)
    htf_levels  : [(price, strength)] previous-HTF-bar extremes (2), HTF range extremes (3)
    Levels within `tol` of each other merge into one pool (equal highs/lows),
    strength = strongest member + 1 per extra member.
    """
    raw = [(x, 1) for x in swings] + [(x, s) for x, s in htf_levels if not math.isnan(x)]
    raw = [(x, s) for x, s in raw if (x > entry if side == 1 else x < entry)]
    raw.sort(key=lambda z: side * (z[0] - entry))
    pools = []
    for x, st in raw:
        if pools and abs(x - pools[-1][0]) <= tol:
            px, ps, n = pools[-1]
            # the far edge of the cluster is where the stops rest
            pools[-1] = (max(px, x) if side == 1 else min(px, x), max(ps, st), n + 1)
        else:
            pools.append((x, st, 1))
    return [(x, st + (n - 1)) for x, st, n in pools]


def pick_targets(p, side, entry, risk, pools):
    """Return (tp1, tp2) or None if the setup has no worthwhile draw on liquidity."""
    rr = lambda x: side * (x - entry) / risk
    if p.target_mode == "fixed":
        return entry + side * p.rr * risk, float("nan")
    ok = [(x, st) for x, st in pools if rr(x) <= p.max_rr]
    if p.target_mode == "anchored":
        # nearest pool inside [min_rr, max_rr] if there is one, otherwise a fixed rr multiple
        c = [x for x, st in pools if p.min_rr <= rr(x) <= p.max_rr]
        return (c[0] if c else entry + side * p.rr * risk), float("nan")
    if p.target_mode == "nearest":
        c = [x for x, st in ok if rr(x) >= p.min_rr]
        return (c[0], float("nan")) if c else None
    if p.target_mode == "strong":
        c = [x for x, st in ok if rr(x) >= p.min_rr and st >= 2]
        return (c[0], float("nan")) if c else None
    if p.target_mode == "scale":
        c1 = [x for x, st in ok if rr(x) >= p.tp1_min_rr]
        if not c1:
            return None
        tp1 = c1[0]
        c2 = [x for x, st in ok if st >= p.runner_strength and rr(x) >= max(p.min_rr, rr(tp1)) and x != tp1]
        if c2:
            return tp1, c2[0]
        single = p.min_rr if p.single_min_rr < 0 else p.single_min_rr
        return (tp1, float("nan")) if rr(tp1) >= single else None
    raise ValueError(p.target_mode)


def score_setup(f: dict, use_kz: bool) -> int:
    """0-100 confluence score (same weights in Pine)."""
    s = 0
    s += 30 if f["bias_ok"] else 0
    s += 20 if f["pd_ok"] else 0
    s += 15 if f["ext_sweep"] else 0
    s += 15 if f["strong_disp"] else 0
    if use_kz:
        s += 20 if f["kz"] in ("london", "nyam") else 0
    else:  # on swing TFs the session weight moves to the FVG/OTE overlap
        s += 20 if f["ote"] else 0
    return s


def run(df: pd.DataFrame, hdf: pd.DataFrame, p: Params, hdf2: pd.DataFrame | None = None,
        sig_log: list | None = None):
    o, h, l, c, t = (df[k].values.astype(float) for k in "ohlct")
    v = df.v.values.astype(float)
    # relative volume vs the previous 20 bars (= volume / ta.sma(volume, 20)[1])
    vma = pd.Series(v).rolling(20).mean().shift(1).values
    rvol = np.where(vma > 0, v / np.where(vma > 0, vma, 1), np.nan)
    t = df.t.values
    N = len(c)
    a = atr(h, l, c, 14)
    ph, pl = pivots(h, l, p.pivot_len)
    ad = adaptive(p.tf_min)
    use_kz = ad["use_killzones"]
    H = map_htf(t, htf_context(hdf))
    hb, hrh, hrl, hph, hpl = (H[k].values for k in ("bias", "rh", "rl", "ph", "pl"))
    ht1 = np.nan_to_num(H["trend"].values)
    hb2 = np.zeros(N)
    ht2 = np.zeros(N)
    h2ph = h2pl = h2rh = h2rl = np.full(N, np.nan)
    has2 = hdf2 is not None
    if has2:
        H2 = map_htf(t, htf_context(hdf2))
        hb2 = H2.bias.values
        ht2 = np.nan_to_num(H2.trend.values)
        h2ph, h2pl, h2rh, h2rl = (H2[k].values for k in ("ph", "pl", "rh", "rl"))

    highs: list[list] = []  # [price, bar]
    lows: list[list] = []
    piv_hist_h: list[tuple] = []  # (bar_of_pivot, price)
    piv_hist_l: list[tuple] = []

    # setup state per side: dict or None
    setup = {1: None, -1: None}
    order = None   # pending limit order (Trade)
    pos = None     # open trade
    trades: list[Trade] = []
    signals = 0
    skipped_no_liq = 0

    for i in range(N):
        if math.isnan(a[i]):
            continue
        # ---------- manage open position ----------
        if pos is not None and i > pos.fill_bar:
            sd = pos.side
            done = False
            # stop first (conservative when a bar touches both)
            if (l[i] <= pos.cur_stop) if sd == 1 else (h[i] >= pos.cur_stop):
                pos.realized += pos.frac * sd * (pos.cur_stop - pos.entry) / pos.risk
                done = True
            else:
                tgt = pos.tp2 if pos.tp1_done else pos.target
                if (h[i] >= tgt) if sd == 1 else (l[i] <= tgt):
                    if not pos.tp1_done and not math.isnan(pos.tp2):
                        # partial at the first pool, runner to the next strong pool, stop to breakeven
                        pos.realized += 0.5 * sd * (pos.target - pos.entry) / pos.risk
                        pos.frac, pos.tp1_done, pos.cur_stop = 0.5, True, pos.entry
                    else:
                        pos.realized += pos.frac * sd * (tgt - pos.entry) / pos.risk
                        done = True
            if done:
                pos.r = pos.realized - pos.cost_r
                pos.exit_bar = i
                trades.append(pos)
                pos = None
        # ---------- manage pending order ----------
        if order is not None and i > order.sig_bar:
            filled = (l[i] <= order.entry) if order.side == 1 else (h[i] >= order.entry)
            ran = (h[i] >= order.target) if order.side == 1 else (l[i] <= order.target)
            if filled and pos is None:
                order.fill_bar = i
                pos = order
                order = None
                # conservative: stop can be hit on the fill bar itself
                stop_now = (l[i] <= pos.stop) if pos.side == 1 else (h[i] >= pos.stop)
                if stop_now:
                    pos.r = -1.0 - pos.cost_r
                    pos.exit_bar = i
                    trades.append(pos)
                    pos = None
            elif ran or i - order.sig_bar > ad["fill_bars"]:
                order = None

        # ---------- pivots / liquidity pools ----------
        if not math.isnan(ph[i]):
            highs.append([ph[i], i - p.pivot_len])
            highs = highs[-p.max_liq:]
            piv_hist_h.append((i - p.pivot_len, ph[i]))
        if not math.isnan(pl[i]):
            lows.append([pl[i], i - p.pivot_len])
            lows = lows[-p.max_liq:]
            piv_hist_l.append((i - p.pivot_len, pl[i]))

        # ---------- sweeps ----------
        for side in (1, -1):
            pool = lows if side == 1 else highs
            taken = [x for x in pool if (l[i] < x[0] if side == 1 else h[i] > x[0])]
            ext_level = hpl[i] if side == 1 else hph[i]
            ext_taken = not math.isnan(ext_level) and (l[i] < ext_level if side == 1 else h[i] > ext_level)
            if taken:
                for x in taken:
                    pool.remove(x)
            if not taken and not ext_taken:
                continue
            levels = [x[0] for x in taken] + ([ext_level] if ext_taken else [])
            deepest = min(levels) if side == 1 else max(levels)
            rejected = c[i] > deepest if side == 1 else c[i] < deepest
            if not rejected:
                continue
            # structure point that must break for the MSS: most recent opposite
            # pivot that printed before this bar
            hist = piv_hist_h if side == 1 else piv_hist_l
            prior = [x for x in hist if x[0] < i]
            if not prior:
                continue
            mss_lvl = prior[-1][1]
            if (side == 1 and mss_lvl <= c[i]) or (side == -1 and mss_lvl >= c[i]):
                continue
            if p.require_kz and use_kz and killzone(t[i]) not in ("london", "nyam"):
                continue
            setup[side] = dict(bar=i, rvol=rvol[i], ext=l[i] if side == 1 else h[i], lvl=deepest,
                               mss=mss_lvl, ext_sweep=ext_taken, kz=killzone(t[i]),
                               mss_bar=-1)

        # ---------- MSS + displacement + FVG ----------
        for side in (1, -1):
            s = setup[side]
            if s is None:
                continue
            # extend sweep extreme while waiting
            if s["mss_bar"] < 0:
                s["ext"] = min(s["ext"], l[i]) if side == 1 else max(s["ext"], h[i])
                # invalidate: closes back through the swept level
                if (side == 1 and c[i] < s["lvl"]) or (side == -1 and c[i] > s["lvl"]):
                    setup[side] = None
                    continue
                if i - s["bar"] > ad["arm_bars"]:
                    setup[side] = None
                    continue
                broke = c[i] > s["mss"] if side == 1 else c[i] < s["mss"]
                if not broke:
                    continue
                body = np.abs(c[s["bar"]: i + 1] - o[s["bar"]: i + 1]) / a[s["bar"]: i + 1]
                disp = body.max()
                if disp < p.disp_mult:
                    setup[side] = None
                    continue
                s["mss_bar"] = i
                s["disp"] = disp
            # look for FVG in the leg (allow 2 bars after MSS for the 3rd candle)
            if i - s["mss_bar"] > 2:
                setup[side] = None
                continue
            fvg = None
            for k in range(i, max(s["bar"] + 2, 2) - 1, -1):
                if side == 1 and l[k] > h[k - 2] and l[k] - h[k - 2] >= p.min_fvg_atr * a[k]:
                    fvg = (h[k - 2], l[k]); break
                if side == -1 and h[k] < l[k - 2] and l[k - 2] - h[k] >= p.min_fvg_atr * a[k]:
                    fvg = (h[k], l[k - 2]); break
            if fvg is None:
                continue
            bot, top = fvg
            if side == 1:
                entry = (bot + top) / 2 if p.entry_mode == "ce" else top
                stop = s["ext"] - p.stop_buf_atr * a[i]
                leg_hi = h[s["bar"]: i + 1].max()
                risk = entry - stop
                ote = (leg_hi - entry) / max(leg_hi - s["ext"], 1e-12) >= 0.5
            else:
                entry = (bot + top) / 2 if p.entry_mode == "ce" else bot
                stop = s["ext"] + p.stop_buf_atr * a[i]
                leg_lo = l[s["bar"]: i + 1].min()
                risk = stop - entry
                ote = (entry - leg_lo) / max(s["ext"] - leg_lo, 1e-12) >= 0.5
            setup[side] = None
            if not (p.min_risk_atr * a[i] <= risk <= p.max_risk_atr * a[i]):
                continue
            # price must not already be through the entry on the signal bar close
            if (side == 1 and c[i] <= entry) or (side == -1 and c[i] >= entry):
                continue
            eq = (hrh[i] + hrl[i]) / 2 if not (math.isnan(hrh[i]) or math.isnan(hrl[i])) else np.nan
            f = dict(
                bias_ok=(hb[i] == side),
                bias2_ok=(hb2[i] == side) or not has2,
                t1=side * ht1[i],                       # HTF trend strength in trade direction
                t2=side * ht2[i] if has2 else np.nan,   # 2nd (bigger) HTF
                trend_al=side * (p.w_big * ht2[i] + (1 - p.w_big) * ht1[i]) if has2 else side * ht1[i],
                pd_ok=(not math.isnan(eq)) and ((entry < eq) if side == 1 else (entry > eq)),
                ext_sweep=s["ext_sweep"],
                strong_disp=s["disp"] >= 2.0,
                kz=s["kz"],
                ote=ote,
                rvol_sweep=s["rvol"],                                  # stops filled on the sweep bar?
                rvol_leg=float(np.nanmax(np.r_[rvol[s["bar"]: i + 1], -1.0])),  # biggest volume in sweep->MSS leg (-1 = no data)
            )
            sc = score_setup(f, use_kz)
            if p.require_bias and not f["bias_ok"]:
                continue
            if p.require_bias2 and not f["bias2_ok"]:
                continue
            if p.min_trend > -999 and (f["trend_al"] < p.min_trend or f["trend_al"] == 0):
                continue
            if not (f["rvol_sweep"] >= p.min_rvol_sweep):   # NaN (no volume history) fails when enabled
                if p.min_rvol_sweep > 0:
                    continue
            if p.require_pd and not f["pd_ok"]:
                continue
            if sc < p.min_score:
                continue
            signals += 1
            if side == 1:
                htf_lv = [(hph[i], 2), (hrh[i], 3)] + ([(h2ph[i], 3), (h2rh[i], 3)] if has2 else [])
                swings = [x[0] for x in highs]
            else:
                htf_lv = [(hpl[i], 2), (hrl[i], 3)] + ([(h2pl[i], 3), (h2rl[i], 3)] if has2 else [])
                swings = [x[0] for x in lows]
            pools = liquidity_pools(side, entry, p.eq_tol_atr * a[i], swings, htf_lv)
            tps = pick_targets(p, side, entry, risk, pools)
            if tps is None:
                skipped_no_liq += 1
                continue
            tp1, tp2 = tps
            if sig_log is not None:  # every qualified setup, independent of open positions
                sig_log.append(dict(side=side, sig_bar=i, entry=entry, stop=stop, tp1=tp1,
                                    rvol_sweep=f["rvol_sweep"], rvol_leg=f["rvol_leg"],
                                    trend=f["trend_al"]))
            if order is not None or pos is not None:
                continue
            final = tp2 if not math.isnan(tp2) else tp1
            f["tp_rr"] = side * (final - entry) / risk
            f["tp1_rr"] = side * (tp1 - entry) / risk
            cost_r = (p.cost_pct / 100.0) * entry / risk
            tr = Trade(side=side, sig_bar=i, entry=entry, stop=stop, target=tp1, tp2=tp2,
                       score=sc, feats=f, cost_r=cost_r, risk=risk, cur_stop=stop)
            order = tr
    return trades, signals


def stats(rs: list[float]) -> dict:
    if not rs:
        return dict(n=0, win=np.nan, exp=np.nan, pf=np.nan, tot=0.0, mdd=0.0)
    r = np.array(rs)
    eq = np.cumsum(r)
    mdd = float((np.maximum.accumulate(np.r_[0, eq]) - np.r_[0, eq]).max())
    gw, gl = r[r > 0].sum(), -r[r < 0].sum()
    return dict(n=len(r), win=float((r > 0).mean()), exp=float(r.mean()),
                pf=float(gw / gl) if gl > 0 else np.inf, tot=float(r.sum()), mdd=mdd)
