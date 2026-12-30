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
    print("\nby HTF-trend grade of the taken trades:")
    df["grade"] = pd.cut(df.trend_al, [0, 30, 60, 101], labels=["B weak (0-30)", "A healthy (30-60)", "B extended (>60)"])
    for seg, m in (("IS", ~df.oos), ("OOS", df.oos)):
        print(seg, df[m].groupby("grade", observed=True).r.agg(["count", "mean"]).round(3).to_dict("index"))

    nf = collect(Params(min_trend=-999))
    print("\nNO trend filter: every setup graded by aligned HTF trend (bigger HTF weighted 60%)")
    nf["grade"] = pd.cut(nf.trend_al, [-101, -30, 0, 30, 60, 101],
                         labels=["C- strong counter", "C counter", "B weak with", "A healthy with", "B extended with"])
    for seg, m in (("IS", ~nf.oos), ("OOS", nf.oos)):
        print(seg, nf[m].groupby("grade", observed=True).r.agg(["count", "mean"]).round(3).to_dict("index"))
    t2 = nf.t2.fillna(nf.t1)
    print("\nbigger vs nearer HTF disagreement (no trend filter):")
    for nm, mm in (("both with", (nf.t1 > 0) & (t2 > 0)), ("bigger with, nearer against", (t2 > 0) & (nf.t1 <= 0)),
                   ("bigger against, nearer with", (t2 <= 0) & (nf.t1 > 0)), ("both against", (nf.t1 <= 0) & (t2 <= 0))):
        print(f"  {nm:28s} IS n={(mm & ~nf.oos).sum():4d} {nf[mm & ~nf.oos].r.mean():+.3f} | OOS n={(mm & nf.oos).sum():4d} {nf[mm & nf.oos].r.mean():+.3f}")
    old = collect(Params(require_bias=True, require_bias2=True, min_trend=-999))
    print(f"\nold filter (both biases agree): IS {old[~old.oos].r.mean():+.3f} (n={(~old.oos).sum()})  OOS {old[old.oos].r.mean():+.3f} (n={old.oos.sum()})")
    print("\nkillzone (intraday):")
    d = df[df.tf.isin(["5m", "15m"])]
    print(d.groupby(d.kz.fillna("-")).r.agg(["count", "mean"]).round(3))
    print("\nEXIT MODES (same entries; nearest/strong/scale skip setups with no pool in their window)")
    for nm, kw in (("fixed 3R", dict(target_mode="fixed", rr=3)),
                   ("nearest pool >=2R", dict(target_mode="nearest", min_rr=2.0, max_rr=8)),
                   ("nearest pool >=4R", dict(target_mode="nearest", min_rr=4.0, max_rr=12)),
                   ("strong pool >=4R", dict(target_mode="strong", min_rr=4.0, max_rr=12)),
                   ("scale 1/2 @>=2R, runner >=4R", dict(target_mode="scale", tp1_min_rr=2, min_rr=4, max_rr=12, single_min_rr=2)),
                   ("fixed 4R", dict(target_mode="fixed", rr=4)),
                   ("fixed 5R", dict(target_mode="fixed", rr=5)),
                   ("fixed 6R", dict(target_mode="fixed", rr=6)),
                   ("anchored 4.5-5.5R else 5R (default)", dict())):
        d = collect(Params(**kw))
        line = [f"{nm:36s}"]
        for seg, m in (("IS", ~d.oos), ("OOS", d.oos)):
            lo, hi, _ = ci(d[m].r.values)
            line.append(f"{seg} n={m.sum():4d} exp={d[m].r.mean():+.3f} win={(d[m].r > 0).mean():.2f} CI[{lo:+.3f},{hi:+.3f}]")
        sides = d.groupby("side").r.mean()
        line.append(f"avg target {d.tp_rr.mean():.2f}R | long {sides.get(1, float('nan')):+.2f} short {sides.get(-1, float('nan')):+.2f}")
        print("  " + " | ".join(line))
    raw = collect(Params(min_trend=-999))
    print(f"\nraw model (no bias filters): n={len(raw)} exp={raw.r.mean():+.3f} win={(raw.r>0).mean():.3f}")
    print(f"filtered (defaults):        n={len(df)} exp={df.r.mean():+.3f} win={(df.r>0).mean():.3f}")
    gross = collect(Params(cost_pct=0))
    print(f"defaults before costs:      n={len(gross)} exp={gross.r.mean():+.3f}")
