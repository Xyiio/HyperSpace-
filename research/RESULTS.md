# Backtest results: HyperSpace ICT Confluence Engine

**Bottom line:** the ICT sweep → MSS → FVG setup on its own has no edge after
fees. Two additions grounded in the framework improve it:

1. **HTF trend grading:** trade only with the weighted higher-timeframe trend,
   with the bigger HTF weighted 60%.
2. **Resting-liquidity exits:** the target is the nearest opposing buy-side or
   sell-side liquidity pool at least 2R away, not a fixed multiple. A setup with
   no pool in range is skipped.

Default result: **+0.18R per trade out-of-sample (90% CI +0.00 … +0.36)** and
+0.05R in-sample, over 706 trades. It is positive in both halves but modest,
and it depends on the market regime (see Caveats).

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

## Results with the defaults (HTF trend filter + nearest-pool target, R per trade, net of costs)

```
group seg   n   win    exp    pf     tot    mdd
   5m  IS 121 0.322  0.125 1.158  15.065 18.736
   5m OOS  82 0.427  0.621 1.989  50.934  6.425
  15m  IS 100 0.230 -0.227 0.726 -22.710 35.087
  15m OOS  71 0.296  0.063 1.084   4.460 11.926
   1h  IS 114 0.272  0.044 1.058   5.009 16.658
   1h OOS  70 0.271 -0.042 0.944  -2.951 11.053
   4h  IS  66 0.333  0.348 1.516  22.971 10.112
   4h OOS  58 0.293  0.068 1.094   3.922 16.051
   1d  IS   9 0.222 -0.129 0.835  -1.162  4.015
   1d OOS  15 0.200 -0.271 0.663  -4.066  8.906
  ALL OOS 296 0.321  0.177 1.248  52.297 19.692
  ALL  IS 410 0.285  0.047 1.061  19.174 40.573

bootstrap 90% CI of expectancy (R per trade, net of costs)
5m   IS  n= 121 exp=+0.125  CI[-0.170,+0.423]  P(>0)=0.76
5m   OOS n=  82 exp=+0.621  CI[+0.244,+1.022]  P(>0)=1.00
15m  IS  n= 100 exp=-0.227  CI[-0.493,+0.036]  P(>0)=0.08
15m  OOS n=  71 exp=+0.063  CI[-0.281,+0.438]  P(>0)=0.60
1h   IS  n= 114 exp=+0.044  CI[-0.236,+0.334]  P(>0)=0.59
1h   OOS n=  70 exp=-0.042  CI[-0.380,+0.297]  P(>0)=0.42
4h   IS  n=  66 exp=+0.348  CI[-0.057,+0.759]  P(>0)=0.92
4h   OOS n=  58 exp=+0.068  CI[-0.303,+0.457]  P(>0)=0.61
1d   IS  n=   9 exp=-0.129  CI[-1.004,+0.864]  P(>0)=0.33
1d   OOS n=  15 exp=-0.271  CI[-0.801,+0.416]  P(>0)=0.23
ALL  IS  n= 410 exp=+0.047  CI[-0.104,+0.201]  P(>0)=0.69
ALL  OOS n= 296 exp=+0.177  CI[+0.000,+0.356]  P(>0)=0.95
```

| Comparison (all data) | Trades | Exp. R | Win rate |
|---|---|---|---|
| Raw ICT model, fixed 3R, no trend filter | 1764 | −0.014 | 26.1% |
| Old: both HTF biases agree, fixed 3R | 436 | +0.060 | 28.0% |
| Weighted HTF trend > 0, fixed 3R | 872 | +0.101 | 29.0% |
| **Weighted HTF trend > 0, nearest liquidity pool ≥ 2R (default)** | **706** | **+0.101** | **30.0%** |
| Default, before costs | 706 | +0.166 | – |

The trend-grading tables above were measured with the fixed 3R exit.

## Caveats

1. **The market regime still dominates.** Most of the sample is a crypto
   downtrend. With the defaults, shorts made +0.18R IS and +0.41R OOS. Longs lost
   (−0.22R and −0.46R) even when the HTF trend was bullish. Expect the long side to need a
   real bull market. Check the on-chart scorecard per symbol.
2. **Results by timeframe don't hold up across periods** (4h: +0.52 IS → 0.00
   OOS; 5m: +0.07 → +0.53). No single timeframe is proven best.
3. **Repeated looks at the out-of-sample data.** This is the fourth design pass
   evaluated on the same OOS window, so treat the OOS figure as optimistic.
   The cleanest test is to run it forward (paper trade) or on markets not
   tested here (FX, index futures).
4. **Small samples on low timeframes:** Hyperliquid serves only 5,000 candles
   (5m ≈ 17 days).
5. **Win rate around 29% at 3R:** expect losing streaks of 8–12 trades.
6. **The Pine script has not been compiled in TradingView from this
   environment.** It mirrors the Python engine; the broker emulator may resolve a
   bar that touches both stop and target differently.

Reproduce: `python3 research/fetch_data.py && cd research && python3 report.py`
