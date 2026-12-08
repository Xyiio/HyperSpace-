"""How far do sweep -> MSS -> FVG setups run before the stop?  Compared with
random entries (same coin, timeframe, side and stop size in ATR) and with the
driftless random-walk benchmark P(+X before -1R) = 1/(1+X).

usage: python3 research/excursion.py
"""
import numpy as np
import pandas as pd

from backtest import COINS, TFS, SPLIT
from engine import Params, TF_MIN, adaptive, atr, load, load_htf, run

HORIZON = 500          # bars to follow a trade if the stop is never hit
LEVELS = [1, 1.5, 2, 3, 4, 5, 7, 10]
rng = np.random.default_rng(7)


def mfe_before_stop(h, l, side, start, entry, stop, horizon=HORIZON):
    """Max favourable excursion (in R) before the stop is touched.  The fill bar
    counts only against us (stop first), exactly like the backtest."""
    risk = abs(entry - stop)
    best = 0.0
    end = min(len(h), start + horizon)
    for j in range(start, end):
        if (l[j] <= stop) if side == 1 else (h[j] >= stop):
            return best, True
        if j > start:
            fav = (h[j] - entry) if side == 1 else (entry - l[j])
            best = max(best, fav / risk)
    return best, False


def main():
    real, rand = [], []
    for tf in TFS:
        for coin in COINS:
            df = load(coin, tf)
            htf = adaptive(TF_MIN[tf])["htf"]
            htf2 = adaptive(TF_MIN[htf])["htf"] if TF_MIN[htf] < 43200 else None
            p = Params(tf_min=TF_MIN[tf])
            sigs = []
            run(df, load_htf(coin, htf), p, load_htf(coin, htf2) if htf2 else None, sig_log=sigs)
            h, l, c = df.h.values, df.l.values, df.c.values
            a = atr(h, l, c, 14)
            cut = int(len(df) * SPLIT)
            fill_bars = adaptive(TF_MIN[tf])["fill_bars"]
            for sg in sigs:
                side, e0, st0 = sg["side"], sg["entry"], sg["stop"]
                fill = None
                for j in range(sg["sig_bar"] + 1, min(len(df), sg["sig_bar"] + fill_bars + 2)):
                    if (l[j] <= e0) if side == 1 else (h[j] >= e0):
                        fill = j; break
                    if (h[j] >= sg["tp1"]) if side == 1 else (l[j] <= sg["tp1"]):
                        break  # ran to target without us, order cancelled (as in the backtest)
                if fill is None:
                    continue
                risk_atr = abs(e0 - st0) / a[sg["sig_bar"]]
                cost_r = Params().cost_pct / 100 * e0 / abs(e0 - st0)
                m, stopped = mfe_before_stop(h, l, side, fill, e0, st0)
                real.append(dict(tf=tf, coin=coin, oos=sg["sig_bar"] >= cut, mfe=m, stopped=stopped,
                                 cost_r=cost_r, trend=sg["trend"], side=side))
                tr = type("T", (), dict(side=side))
                for _ in range(3):  # 3 random controls per trade
                    k = int(rng.integers(50, len(df) - 2))
                    e = c[k]
                    s = e - tr.side * risk_atr * a[k]
                    m2, st2 = mfe_before_stop(h, l, tr.side, k + 1, e, s)
                    rand.append(dict(tf=tf, coin=coin, oos=k >= cut, mfe=m2, stopped=st2))
    R, C = pd.DataFrame(real), pd.DataFrame(rand)
    print(f"setups followed: {len(R)}  (no target; held until stop or {HORIZON} bars)   random controls: {len(C)}")
    print("\nP(price reaches +X R before the -1R stop)")
    rows = []
    for x in LEVELS:
        rows.append(dict(X=x, random_walk=1 / (1 + x), random_entries=(C.mfe >= x).mean(),
                         setups=(R.mfe >= x).mean(), setups_IS=(R[~R.oos].mfe >= x).mean(),
                         setups_OOS=(R[R.oos].mfe >= x).mean(),
                         EV_net_if_target_X=(R.mfe >= x).mean() * x - (R.mfe < x).mean() - R.cost_r.mean()))
    print(pd.DataFrame(rows).round(3).to_string(index=False))
    print("\nby timeframe: P(reach 3R) | P(reach 5R) | median MFE before stop (R)")
    for tf in TFS:
        g, gc = R[R.tf == tf], C[C.tf == tf]
        print(f"  {tf:4s} setups {(g.mfe>=3).mean():.2f} | {(g.mfe>=5).mean():.2f} | {g.mfe.median():.2f}"
              f"    random {(gc.mfe>=3).mean():.2f} | {(gc.mfe>=5).mean():.2f} | {gc.mfe.median():.2f}   n={len(g)}")
    print(f"\nshare of setups stopped out before reaching +1R: {(R.mfe < 1).mean():.2f}   (random entries: {(C.mfe < 1).mean():.2f})")
    print(f"average cost per trade: {R.cost_r.mean():.3f}R")
    print(f"setups never stopped within {HORIZON} bars: {(~R.stopped).mean():.2f}")
    print("\nby side: P(reach 3R)  setups vs random")
    for sd in (1, -1):
        print(f"  {'long ' if sd == 1 else 'short'} {(R[R.side == sd].mfe >= 3).mean():.2f} (n={(R.side == sd).sum()})")


if __name__ == "__main__":
    main()
