# Backtest results: HyperSpace ICT Confluence Engine

**Bottom line:** turned into strict, objective rules, the ICT sweep → MSS → FVG
model shows **no statistically reliable edge after fees** on Hyperliquid crypto
perps in this test (2020–2026 depending on timeframe). The higher-timeframe
filters remove about 75% of signals and raise expectancy from slightly negative
to slightly positive. The remaining edge (+0.02R per trade out-of-sample) is
within noise. Use the tool as a **disciplined context and execution framework**,
not as a proven money machine. Its on-chart scorecard shows its live record on
each symbol and timeframe.

## Method

* **Data:** Hyperliquid public API, 36 liquid perps (BTC, ETH, SOL, HYPE, …),
  5m / 15m / 1h / 4h / 1D. The latest 5,000 candles per series (~180 series,
  ~800k bars). Weekly and monthly bars are built from daily bars.
* **Engine:** `research/engine.py` follows the Pine logic bar by bar. Pivots are
  confirmed `N` bars late, HTF data comes only from the previous **closed** HTF bar,
  limit orders fill only on bars after the signal, and if a bar touches both stop
  and target the stop is assumed to come first (including on the fill bar).
* **Costs:** 0.07% round trip (fees and slippage), converted into R for every trade.
* **Validation:** each series is split 60/40 by time. Parameters were chosen from
  a 108-combination grid **on the in-sample 60% only**, using one setting for
  every timeframe. The out-of-sample 40% was used for evaluation only.
* **A bug I caught:** an earlier run showed a strong 4h/1D edge (+0.3R OOS). It was
  caused by a timestamp-unit bug in the weekly/monthly resampling that leaked
  future HTF data. With the fix plus an assertion guarding against it, that edge
  disappeared. All numbers below are after the fix.

## Default settings (chosen in-sample)

3R target, entry at the FVG edge (first touch), 3-bar swings, displacement body
≥ 1.6 ATR, HTF **and** second-HTF bias must agree. Premium/discount and killzones
are not required.

## Results (R per trade, net of costs)

```
group seg   n   win    exp    pf     tot    mdd
   5m  IS  70 0.343  0.221 1.290  15.466 12.524
   5m OOS  66 0.394  0.501 1.770  33.044  6.334
  15m  IS  53 0.208 -0.244 0.714 -12.924 18.705
  15m OOS  32 0.188 -0.310 0.641  -9.933  9.933
   1h  IS  58 0.224 -0.141 0.824  -8.196 15.238
   1h OOS  34 0.294  0.147 1.202   5.009  8.219
   4h  IS  48 0.417  0.655 2.111  31.462  6.073
   4h OOS  39 0.154 -0.400 0.534 -15.590 17.362
   1d  IS  15 0.200 -0.204 0.746  -3.056  8.041
   1d OOS  21 0.143 -0.434 0.497  -9.106 15.094
  ALL OOS 192 0.266  0.018 1.023   3.424 33.650
  ALL  IS 244 0.291  0.093 1.123  22.752 28.501

bootstrap 90% CI of expectancy (R per trade, net of costs)
5m   IS  n=  70 exp=+0.221  CI[-0.154,+0.594]  P(>0)=0.82
5m   OOS n=  66 exp=+0.501  CI[+0.092,+0.918]  P(>0)=0.98
15m  IS  n=  53 exp=-0.244  CI[-0.613,+0.137]  P(>0)=0.12
15m  OOS n=  32 exp=-0.310  CI[-0.696,+0.192]  P(>0)=0.13
1h   IS  n=  58 exp=-0.141  CI[-0.485,+0.206]  P(>0)=0.22
1h   OOS n=  34 exp=+0.147  CI[-0.326,+0.728]  P(>0)=0.71
4h   IS  n=  48 exp=+0.655  CI[+0.236,+1.155]  P(>0)=0.99
4h   OOS n=  39 exp=-0.400  CI[-0.709,+0.010]  P(>0)=0.07
1d   IS  n=  15 exp=-0.204  CI[-0.737,+0.596]  P(>0)=0.35
1d   OOS n=  21 exp=-0.434  CI[-0.815,+0.138]  P(>0)=0.06
ALL  IS  n= 244 exp=+0.093  CI[-0.101,+0.289]  P(>0)=0.78
ALL  OOS n= 192 exp=+0.018  CI[-0.190,+0.228]  P(>0)=0.54
```

`exp` = average R per trade, `pf` = profit factor, `mdd` = maximum drawdown in R.

| Comparison (all data) | Trades | Exp. R | Win rate |
|---|---|---|---|
| Raw ICT model (no bias filters) | 1764 | −0.014 | 26.1% |
| Defaults (two-HTF top-down filter) | 436 | +0.060 | 28.0% |
| Defaults before costs | 436 | +0.119 | – |

## What the evidence says

1. **The top-down HTF filter is the one component that consistently helped.**
   Averaged over the grid it was the best filter choice in-sample and
   out-of-sample. It also removes about 75% of signals: this is the noise filter.
2. **Results by timeframe don't hold up across periods.** 4h was the best
   in-sample timeframe (+0.66R) and the worst out-of-sample (−0.40R). 5m did the
   reverse. Tuning each timeframe separately would be curve-fitting (in-sample vs
   out-of-sample correlation 0.08–0.43), so the script uses one rule set and adapts
   through its HTF mapping and ATR scaling.
3. **The confluence score and grades do not predict outcomes.** A+ setups averaged
   −0.22R and A setups +0.42R, with no order. Treat the score as a checklist
   readout. `Min confluence score` is 0 by default for this reason.
4. **Killzones / premium-discount:** no consistent effect in crypto. They stay
   available as optional filters.
5. **The market regime dominates.** Most of the test period was a crypto downtrend.
   Shorts made +0.15R in-sample and +0.12R out-of-sample. Longs made −0.01R and
   −0.31R. The bias filter keeps you on the right side of a trend, but the setup
   adds little beyond that.
6. **Costs matter.** Fees and slippage take about half of the gross edge. Use
   limit (maker) entries, and avoid symbols with wide spreads.
7. **Win rate is around 28% at 3R.** This is a low-win-rate, larger-payoff profile.
   Expect losing streaks of 8–12 trades.

## Limitations

* Hyperliquid serves only 5,000 candles, so 5m covers about 17 days and 15m about
  52 days. Lower-timeframe samples are small (30–70 trades per half).
* Only crypto was tested. FX, index futures and equities, which ICT mostly
  teaches on, have real session structure and may behave differently. Run the
  strategy script through TradingView's Strategy Tester on your own markets before
  trusting it.
* The Pine script mirrors the Python model but has not been compiled in
  TradingView from this environment. TradingView's order simulator may resolve a
  bar that touches both stop and target differently.

Reproduce: `python3 research/fetch_data.py && cd research && python3 report.py`
