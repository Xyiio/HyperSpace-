# Backtest results: HyperSpace ICT Confluence Engine

**Bottom line:** the ICT sweep → MSS → FVG setup on its own has no edge after
fees. Three additions grounded in the framework improve it:

1. **HTF trend grading:** trade only with the weighted higher-timeframe trend,
   with the bigger HTF weighted 60%.
2. **Bigger targets:** about 5R, anchored to a resting-liquidity pool when one
   sits between 4.5R and 5.5R. The setups' edge shows up in the larger moves.
3. Stop beyond the sweep, limit entry at the FVG (unchanged).

Default result: **+0.47R per trade out-of-sample (90% CI +0.25 … +0.70)** and
+0.10R in-sample, over 864 trades, with a win rate of about 20–25%. The
out-of-sample figure is driven mostly by **shorts during the 2026 crypto
downtrend** (shorts +0.87R, longs −0.71R). Read the Caveats before trusting it.

## Method

* **Data:** Hyperliquid public API, 36 liquid perps, 5m / 15m / 1h / 4h / 1D,
  the latest 5,000 candles per series (~800k bars). Weekly and monthly bars are
  built from daily bars.
* **Engine:** `research/engine.py` follows the Pine logic bar by bar. Pivots are
  confirmed `N` bars late, HTF data comes only from the previous **closed** HTF
  bar, limit orders fill only after the signal bar, and if a bar touches both
  stop and target the stop is assumed to come first.
* **Costs:** 0.07% round trip (fees and slippage), charged in R on every trade.
* **Validation:** each series is split 60/40 by time (IS / OOS). Core
  parameters come from a 108-combination grid on IS data only, with one setting
  for every timeframe.
* **Bug caught earlier:** a timestamp-unit error in weekly/monthly resampling
  leaked future HTF data and created a false 4h/1D edge. It is fixed, and an
  assertion guards against it.

## HTF trend-strength grading

Each higher timeframe gets a **trend strength from −100 to +100**, computed on
closed bars:

| Component | Weight |
|---|---|
| Structure direction (last break of structure) | 40% |
| Aggressiveness: consecutive BOS in that direction (capped at 3) | 20% |
| Momentum: 3-bar close change in ATR units | 20% |
| Position in the dealing range (near highs = bullish) | 20% |

A setup's **aligned trend** = direction × (0.6 × bigger-HTF trend + 0.4 ×
nearer-HTF trend). Example: on a 15m chart the bigger HTF is the Weekly (60%) and the nearer is the
4H (40%). The full mapping is in `docs/ICT_DECONSTRUCTION.md`. **A** = with
the trend (> 0), **C** = counter-trend (≤ 0, not traded by default).

The weights and the "> 0" rule were set **before** the test, from the principle
that the higher timeframe matters more. They were not fitted.

### What the data said about the idea (no trend filter, every setup graded)

| Aligned trend bucket | IS n | IS R | OOS n | OOS R |
|---|---|---|---|---|
| C− strongly counter (≤ −30) | 290 | +0.04 | 258 | +0.05 |
| C mildly counter (−30…0) | 266 | **−0.21** | 147 | **−0.34** |
| weak with (0…30) | 217 | −0.03 | 136 | +0.18 |
| healthy with (30…60) | 122 | +0.08 | 73 | +0.38 |
| extended with (> 60) | 135 | +0.12 | 120 | −0.11 |

| Bigger vs nearer HTF | IS R | OOS R |
|---|---|---|
| both with the trade | +0.13 | −0.05 |
| bigger with, nearer against (pullback in the big trend) | −0.26 | +0.13 |
| **bigger against, nearer with** | **−0.21** | **−0.22** |
| both against | +0.22 | +0.10 |

* **Confirmed:** when the **bigger timeframe opposes the trade, the setup
  fails, even if the nearer timeframe agrees.** This is the most consistent
  result in the study (about 400 trades, negative in both halves).
  Mildly counter-trend setups are also reliably bad. Removing these is where
  the improvement comes from.
* **Not confirmed:** "aggressively trending in my direction = best". Extended
  trends (> 60) were flat to negative out-of-sample, probably because entries
  come late in the move. Setups strongly *against* both HTFs were about break-even,
  not the worst. So the script grades A/C by direction and shows strength as a
  tag, without claiming that strength ranks setups.
* The old filter (both HTF structural biases must agree) was the best rule
  in-sample (+0.09R) but went flat out-of-sample (+0.02R). The weighted score is
  more stable. It is still available as an option in the script.

## Exits: resting liquidity as the target

The stops of traders who are wrong rest just beyond obvious levels. **Buy-side
liquidity** (stops of shorts, breakout buy orders) sits above swing highs.
**Sell-side liquidity** (stops of longs) sits below swing lows. The engine
infers these pools from structure. Neither TradingView nor historical data
exposes real resting orders.

| Pool | Strength |
|---|---|
| Unswept swing high / low | 1 |
| Previous HTF bar high / low (e.g. PDH/PDL on a 1H chart) | 2 |
| HTF dealing-range high / low, bigger-HTF bar and range levels | 3 |
| Equal highs / lows: levels within 0.25 ATR merge into one pool at the far edge | strongest member + 1 per extra level |

For each setup, the pools beyond the entry are sorted nearest first. The
setup's own risk (entry → stop beyond the sweep) turns each pool into an R
multiple, so **the target depends on the setup**:

| Exit mode | Rule | IS R | OOS R | Win rate (OOS) | Avg target |
|---|---|---|---|---|---|
| Fixed 3R (old) | entry ± 3 × risk | +0.054 | +0.167 | 30% | 3.0R |
| **Nearest pool ≥ 2R (default)** | first pool 2–8R away | +0.047 | +0.177 | 32% | 3.2R |
| Strong pool ≥ 1.5R | first equal-high/low or HTF pool | −0.005 | +0.298 | 33% | 3.4R |
| Strong pool ≥ 2R | same, at least 2R | −0.011 | +0.421 | 31% | 3.9R |
| Scale out | ½ at first pool ≥ 1R, stop to breakeven, rest at next strong pool | +0.007 | +0.125 | 39% | 3.6R |

What this shows:

* **Nearest pool ≥ 2R** was the best liquidity mode in-sample, so it is the
  default. It performs like fixed 3R, but every target is a real level from
  the setup's structure, and about 20% of setups are skipped because no pool
  gives enough room. That is the ICT rule "no draw on liquidity, no trade".
* **Strong pools** looked best out-of-sample (+0.42R), but were flat in-sample.
  The gain came almost entirely from **shorts during the held-back crash**
  (+0.80R): distant HTF pools get reached when a market trends hard in your
  direction. Longs did worse with these targets. Use them when the HTF trend is
  strong and clean, not as a default.
* **Scale-out** lifts the win rate from about 30% to about 39% (easier to
  execute and to sit through) for similar expectancy.

### Bigger targets (current default)

The excursion analysis below showed the setups only beat random entries on
moves of 4R or more, so the nearest-pool exit (about 3R) was cutting the
winners short. Farther targets, chosen on **in-sample data only**:

| Exit | IS R | OOS R (90% CI) | Win rate IS / OOS | Long / short (all) |
|---|---|---|---|---|
| Nearest pool ≥ 2R (previous default) | +0.047 | +0.177 [−0.00, +0.36] | 29% / 32% | −0.31 / +0.28 |
| Nearest pool ≥ 4R | −0.097 | +0.340 [+0.06, +0.63] | 16% / 23% | −0.44 / +0.33 |
| Strong pool ≥ 4R | −0.115 | +0.545 [+0.20, +0.90] | 14% / 23% | −0.51 / +0.48 |
| Scale: ½ at pool ≥ 2R, runner to strong pool ≥ 4R | −0.011 | +0.240 [+0.04, +0.45] | 27% / 30% | −0.39 / +0.31 |
| Fixed 4R | +0.079 | +0.338 [+0.15, +0.53] | 23% / 28% | −0.26 / +0.38 |
| Fixed 5R | +0.109 | +0.466 [+0.25, +0.70] | 20% / 25% | −0.33 / +0.51 |
| Fixed 6R | +0.113 | +0.635 [+0.38, +0.89] | 17% / 24% | −0.26 / +0.58 |
| **Anchored: pool in 4.5–5.5R, else 5R (default)** | **+0.103** | **+0.468 [+0.25, +0.70]** | **20% / 25%** | **−0.33 / +0.50** |

* In-sample expectancy is **flat from 5R to 7R** (+0.10 to +0.11): a plateau,
  not a sharp peak. 5R sits in the middle and matches the excursion curve. 6R
  looked better out-of-sample, but choosing on that would be peeking.
* **Targeting the first pool ≥ 4R was worse than a fixed distance.** That pool
  is often much farther (5.8–6.5R on average), so the win rate collapses.
* **Anchoring to a pool within 4.5–5.5R neither helped nor hurt.** It is the
  default because it puts the exit on real resting liquidity when one is
  available, at no measurable cost.
* **Bigger targets amplify the regime.** Shorts went from +0.28R to +0.50R per
  trade, while longs stayed negative.


## Does the liquidity grab itself carry the edge? (`research/excursion.py`)

To separate "the setup has edge" from "the exit leaves edge behind", every
qualified setup was filled and then **held with no target** until its stop (or
500 bars). The question: how often does price reach +X R before −1R?

Two benchmarks:
* **Random walk:** P = 1 / (1 + X).
* **Random entries:** same coin, timeframe, **same side** and same stop size in
  ATR, at a random time. This isolates the *timing* (sweep → MSS → FVG) from the
  *direction*, which the HTF trend filter chooses.

| +X R before −1R | Random walk | Random entries, same side | Setups | Setups IS | Setups OOS | Net EV if target = X |
|---|---|---|---|---|---|---|
| 1R | 50.0% | 51.6% | 49.4% | 51.0% | 47.2% | −0.08R |
| 2R | 33.3% | 36.1% | 35.3% | 35.0% | 35.6% | −0.01R |
| 3R | 25.0% | 28.5% | 28.6% | 27.8% | 29.7% | +0.08R |
| 4R | 20.0% | 23.2% | 25.0% | 23.4% | 27.2% | **+0.19R** |
| 5R | 16.7% | 18.8% | 21.0% | 18.8% | 24.1% | **+0.20R** |
| 7R | 12.5% | 13.3% | 15.2% | 12.3% | 19.1% | +0.15R |
| 10R | 9.1% | 7.6% | 8.7% | 5.8% | 12.5% | −0.11R |

751 setups, 2,253 random controls. 16% of setups were never stopped within 500 bars.

What this says:

1. **Most of the edge is the direction, not the timing.** Random entries on the
   same side as the HTF trend do almost as well as the setups. Up to 3R the
   sweep → MSS → FVG timing adds nothing measurable.
2. **The timing helps a little on bigger moves.** At 4–7R the setups beat
   same-side random entries by 1.5–2 percentage points (for example 21.0% vs
   18.8% at 5R). This fits the idea that a real stop run sometimes starts an
   expansion leg, but it is not statistically significant with this sample.
3. **The nearest-pool exit (about 3R) leaves money on the table.** If the edge
   lives in the larger moves, targets of about 4–5R capture more: +0.19–0.20R
   per trade across all data and +0.11R in-sample at 4R, versus +0.05R in-sample
   for the default.
4. **About half of all setups never reach +1R.** On these charts, a swing being
   swept is mostly noise. The model cannot tell a real institutional stop run
   from an ordinary wick using price alone.

## Stop-run confirmation with volume (rejected)

The idea: if a sweep really hits resting stops, those stops execute as market
orders, so the sweep candle should show a volume spike. Each default trade was
tagged with its sweep-candle volume relative to the previous 20 bars.

| Sweep-candle volume | IS n | IS R | OOS n | OOS R |
|---|---|---|---|---|
| < 1× average | 256 | +0.25 | 162 | +0.47 |
| 1–1.5× | 72 | −0.05 | 64 | +0.45 |
| 1.5–2× | 51 | +0.47 | 42 | +0.37 |
| 2–3× | 45 | −0.27 | 37 | +0.73 |
| > 3× | 69 | −0.29 | 53 | +0.31 |

Requiring a spike (≥ 2×) made in-sample results **worse** (−0.28R vs +0.22R)
and changed nothing out-of-sample. A big-volume push through a level is often
real initiative flow (a breakout), not a stop run that reverses. The filter
stays in the engine as `min_rvol_sweep` (off) and is not in the Pine script.

**Open interest and liquidations, the direct evidence of forced exits, could
not be tested.** Hyperliquid's public API serves only current open interest,
and no historical liquidation feed was reachable. Per-minute history exists in
Hyperliquid's requester-pays S3 archive (`asset_ctxs`), which needs an AWS
account.

## Results with the defaults (HTF trend filter + liquidity-anchored 5R target, R per trade, net of costs)

```
group seg   n   win    exp    pf     tot    mdd
   5m  IS 132 0.212  0.133 1.147  17.512 22.890
   5m OOS 104 0.365  1.103 2.597 114.717  8.397
  15m  IS 138 0.145 -0.204 0.777 -28.187 49.799
  15m OOS  83 0.265  0.524 1.671  43.486 15.430
   1h  IS 127 0.197  0.126 1.152  16.011 20.125
   1h OOS  79 0.165 -0.048 0.945  -3.774 20.474
   4h  IS  89 0.258  0.537 1.717  47.820  8.096
   4h OOS  71 0.225  0.334 1.425  23.720 18.382
   1d  IS  19 0.158 -0.057 0.933  -1.079  9.058
   1d OOS  22 0.091 -0.461 0.495 -10.147 20.107
  ALL OOS 359 0.253  0.468 1.598 168.004 22.686
  ALL  IS 505 0.196  0.103 1.120  52.078 63.751

bootstrap 90% CI of expectancy (R per trade, net of costs)
5m   IS  n= 132 exp=+0.133  CI[-0.211,+0.489]  P(>0)=0.73
5m   OOS n= 104 exp=+1.103  CI[+0.639,+1.564]  P(>0)=1.00
15m  IS  n= 138 exp=-0.204  CI[-0.475,+0.100]  P(>0)=0.14
15m  OOS n=  83 exp=+0.524  CI[+0.030,+1.021]  P(>0)=0.97
1h   IS  n= 127 exp=+0.126  CI[-0.205,+0.457]  P(>0)=0.69
1h   OOS n=  79 exp=-0.048  CI[-0.431,+0.401]  P(>0)=0.43
4h   IS  n=  89 exp=+0.537  CI[+0.070,+1.000]  P(>0)=0.97
4h   OOS n=  71 exp=+0.334  CI[-0.165,+0.838]  P(>0)=0.85
1d   IS  n=  19 exp=-0.057  CI[-0.689,+0.890]  P(>0)=0.36
1d   OOS n=  22 exp=-0.461  CI[-1.005,+0.085]  P(>0)=0.13
ALL  IS  n= 505 exp=+0.103  CI[-0.066,+0.281]  P(>0)=0.83
ALL  OOS n= 359 exp=+0.468  CI[+0.240,+0.684]  P(>0)=1.00
```

| Comparison (all data) | Trades | Exp. R | Win rate |
|---|---|---|---|
| Raw ICT model, fixed 3R, no trend filter | 1764 | −0.014 | 26.1% |
| Old: both HTF biases agree, fixed 3R | 436 | +0.060 | 28.0% |
| Weighted HTF trend > 0, fixed 3R | 872 | +0.101 | 29.0% |
| Weighted HTF trend > 0, nearest pool ≥ 2R | 706 | +0.101 | 30.0% |
| **Weighted HTF trend > 0, liquidity-anchored 5R (default)** | **864** | **+0.253** | **22.0%** |
| Default, before costs | 864 | +0.314 | – |

The trend-grading tables above were measured with the fixed 3R exit.

## Caveats

1. **The market regime dominates, and bigger targets amplify it.** Most of
   the sample is a crypto downtrend. With the defaults, shorts made +0.21R IS
   and +0.87R OOS. Longs made −0.12R IS and **−0.71R OOS**, even when the HTF
   trend was bullish. The OOS headline is largely shorts riding the late-2026
   crash. In a choppy or bullish market, expect far less.
2. **Low win rate, long losing streaks.** About 1 trade in 4–5 wins. The
   longest losing streak in the test was **26 trades in a row**. At 1% risk
   that is a −26% drawdown before the next winner, so 0.25–0.5% risk per
   trade is more realistic.
3. **Results by timeframe don't hold up across periods.** 15m went from −0.20R
   IS to +0.52R OOS, and 1h from +0.13R to −0.05R. 1D is negative but has only
   about 40 trades. No single timeframe is proven best.
4. **Repeated looks at the out-of-sample data.** This is the fifth design pass
   evaluated on the same OOS window, so treat the OOS figure as optimistic.
   The cleanest test is to run it forward (paper trade) or on markets not
   tested here (FX, index futures).
5. **Small samples on low timeframes:** Hyperliquid serves only 5,000 candles
   (5m ≈ 17 days).
6. **The Pine script has not been compiled in TradingView from this
   environment.** It mirrors the Python engine; the broker emulator may resolve a
   bar that touches both stop and target differently.

Reproduce: `python3 research/fetch_data.py && cd research && python3 report.py && python3 excursion.py`
