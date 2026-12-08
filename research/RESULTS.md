# Backtest results: HyperSpace ICT Confluence Engine

**Bottom line:** the ICT sweep → MSS → FVG setup on its own has no edge after
fees (−0.01R per trade over 1,764 trades). Grading every setup by the
**weighted higher-timeframe trend in its direction** and keeping only
with-trend setups (bigger HTF weighted 60%) gives
**+0.17R per trade out-of-sample (90% CI +0.01 … +0.32)** and +0.05R
in-sample, over 872 trades. That is the best result in this study and is
positive in both halves. It is still a modest edge, and it depends on the
market regime (see below).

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

## Results with the new default (R per trade, net of costs)

```
group seg   n   win    exp    pf     tot    mdd
   5m  IS 135 0.304  0.074 1.093  10.046 23.907
   5m OOS 106 0.406  0.531 1.818  56.247  8.397
  15m  IS 136 0.221 -0.185 0.778 -25.170 40.100
  15m OOS  79 0.316  0.208 1.288  16.445 11.095
   1h  IS 127 0.260  0.003 1.003   0.325 14.070
   1h OOS  84 0.250 -0.032 0.959  -2.682 11.776
   4h  IS  89 0.382  0.517 1.829  46.053  6.078
   4h OOS  75 0.253 -0.001 0.999  -0.076 17.476
   1d  IS  20 0.200 -0.204 0.746  -4.081 11.058
   1d OOS  21 0.143 -0.434 0.497  -9.106 15.094
  ALL OOS 365 0.304  0.167 1.229  60.829 23.773
  ALL  IS 507 0.280  0.054 1.070  27.172 49.171

bootstrap 90% CI of expectancy (R per trade, net of costs)
5m   IS  n= 135 exp=+0.074  CI[-0.184,+0.347]  P(>0)=0.68
5m   OOS n= 106 exp=+0.531  CI[+0.227,+0.860]  P(>0)=1.00
15m  IS  n= 136 exp=-0.185  CI[-0.418,+0.051]  P(>0)=0.09
15m  OOS n=  79 exp=+0.208  CI[-0.144,+0.561]  P(>0)=0.85
1h   IS  n= 127 exp=+0.003  CI[-0.249,+0.280]  P(>0)=0.54
1h   OOS n=  84 exp=-0.032  CI[-0.323,+0.300]  P(>0)=0.44
4h   IS  n=  89 exp=+0.517  CI[+0.159,+0.833]  P(>0)=1.00
4h   OOS n=  75 exp=-0.001  CI[-0.321,+0.319]  P(>0)=0.44
1d   IS  n=  20 exp=-0.204  CI[-0.804,+0.396]  P(>0)=0.20
1d   OOS n=  21 exp=-0.434  CI[-0.815,+0.138]  P(>0)=0.07
ALL  IS  n= 507 exp=+0.054  CI[-0.072,+0.187]  P(>0)=0.75
ALL  OOS n= 365 exp=+0.167  CI[+0.008,+0.323]  P(>0)=0.96
```

| Comparison (all data) | Trades | Exp. R | Win rate |
|---|---|---|---|
| Raw ICT model (no trend filter) | 1764 | −0.014 | 26.1% |
| Old: both HTF biases agree | 436 | +0.060 | 28.0% |
| **New: weighted HTF trend > 0** | **872** | **+0.101** | **29.0%** |
| New, before costs | 872 | +0.161 | – |

## Caveats

1. **The market regime still dominates.** Most of the sample is a crypto
   downtrend. Shorts made +0.16R IS and +0.38R OOS. Longs lost (−0.16R and
   −0.44R) even when the HTF trend was bullish. Expect the long side to need a
   real bull market. Check the on-chart scorecard per symbol.
2. **Results by timeframe don't hold up across periods** (4h: +0.52 IS → 0.00
   OOS; 5m: +0.07 → +0.53). No single timeframe is proven best.
3. **Repeated looks at the out-of-sample data.** This is the third design pass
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
