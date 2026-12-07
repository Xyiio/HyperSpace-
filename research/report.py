"""Produce the final evaluation of the default settings (research/RESULTS.md numbers).
usage: python3 research/report.py"""
import numpy as np
import pandas as pd

from backtest import collect, table
from engine import Params

pd.set_option("display.width", 200)
rng = np.random.default_rng(0)


def ci(r):
    if len(r) < 2:
        return np.nan, np.nan, np.nan
    bs = np.array([rng.choice(r, len(r)).mean() for _ in range(5000)])
    return np.percentile(bs, 5), np.percentile(bs, 95), (bs > 0).mean()


if __name__ == "__main__":
    P = Params()
    print("defaults:", P)
    df = collect(P)
    print(table(df).round(3).to_string(index=False))
    print("\nbootstrap 90% CI of expectancy (R per trade, net of costs)")
    for tf in ["5m", "15m", "1h", "4h", "1d", "ALL"]:
        for seg, m in (("IS", ~df.oos), ("OOS", df.oos)):
            g = df[m] if tf == "ALL" else df[m & (df.tf == tf)]
            lo, hi, p = ci(g.r.values)
            print(f"{tf:4s} {seg:3s} n={len(g):4d} exp={g.r.mean():+.3f}  CI[{lo:+.3f},{hi:+.3f}]  P(>0)={p:.2f}")
    print("\nby side:")
    print(df.pivot_table(index="side", columns="oos", values="r", aggfunc=["count", "mean"]).round(3))
    print("\nby score grade (all data):")
    df["grade"] = pd.cut(df.score, [-1, 49, 64, 79, 100], labels=["C", "B", "A", "A+"])
    print(df.groupby("grade", observed=True).r.agg(["count", "mean", lambda s: (s > 0).mean()]).round(3))
    print("\nkillzone (intraday):")
    d = df[df.tf.isin(["5m", "15m"])]
    print(d.groupby(d.kz.fillna("-")).r.agg(["count", "mean"]).round(3))
    raw = collect(Params(require_bias=False, require_bias2=False))
    print(f"\nraw model (no bias filters): n={len(raw)} exp={raw.r.mean():+.3f} win={(raw.r>0).mean():.3f}")
    print(f"filtered (defaults):        n={len(df)} exp={df.r.mean():+.3f} win={(df.r>0).mean():.3f}")
    gross = collect(Params(cost_pct=0))
    print(f"defaults before costs:      n={len(gross)} exp={gross.r.mean():+.3f}")
