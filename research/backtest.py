"""Walk-forward style evaluation of the confluence engine on Hyperliquid data.

usage: python3 backtest.py [variant ...]
Splits every series 60/40 by time: the first 60% is in-sample (IS, used to
choose filters/weights), the last 40% is out-of-sample (OOS, untouched)."""
import sys
from dataclasses import replace

import numpy as np
import pandas as pd

from engine import Params, TF_MIN, adaptive, load, load_htf, run, stats

import os
COINS = sorted({f.split("_")[0] for f in os.listdir(os.path.join(os.path.dirname(__file__), "data"))})
TFS = ["5m", "15m", "1h", "4h", "1d"]
SPLIT = 0.6


def collect(base: Params, tfs=TFS, coins=COINS):
    rows = []
    for tf in tfs:
        for coin in coins:
            df = load(coin, tf)
            htf = adaptive(TF_MIN[tf])["htf"]
            hdf = load_htf(coin, htf)
            htf2 = adaptive(TF_MIN[htf])["htf"] if TF_MIN[htf] < 43200 else None
            hdf2 = load_htf(coin, htf2) if htf2 else None
            p = replace(base, tf_min=TF_MIN[tf])
            trades, _ = run(df, hdf, p, hdf2)
            cut = int(len(df) * SPLIT)
            for tr in trades:
                rows.append(dict(tf=tf, coin=coin, side=tr.side, r=tr.r, score=tr.score,
                                 oos=tr.sig_bar >= cut, bars=tr.exit_bar - tr.fill_bar,
                                 **{k: v for k, v in tr.feats.items()}))
    return pd.DataFrame(rows)


def table(df: pd.DataFrame, by="tf"):
    out = []
    for key, g in df.groupby(by, sort=False):
        for seg, gg in (("IS", g[~g.oos]), ("OOS", g[g.oos])):
            s = stats(list(gg.r))
            out.append(dict(group=key, seg=seg, **s))
    s = stats(list(df[df.oos].r))
    out.append(dict(group="ALL", seg="OOS", **s))
    s = stats(list(df[~df.oos].r))
    out.append(dict(group="ALL", seg="IS", **s))
    return pd.DataFrame(out)


VARIANTS = {
    # raw ICT model: sweep -> MSS w/ displacement -> FVG entry, no context filters
    "raw": Params(require_bias=False),
    # + HTF structural bias must agree
    "bias": Params(require_bias=True),
    # + full confluence score gate
    "score60": Params(require_bias=False, min_score=60),
    "score70": Params(require_bias=False, min_score=70),
    "bias_pd": Params(require_bias=True, require_pd=True),
}

if __name__ == "__main__":
    pd.set_option("display.width", 200)
    names = sys.argv[1:] or list(VARIANTS)
    for name in names:
        df = collect(VARIANTS[name])
        print(f"\n===== {name} =====")
        print(table(df).round(3).to_string(index=False))
        df.to_csv(f"/tmp/claude-0/s/515982657616/scratchpad/trades_{name}.csv", index=False)
