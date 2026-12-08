# HyperSpace

A Hyperliquid-native charting and trading terminal.

## HyperSpace ICT Confluence Engine (TradingView)

A Pine Script v6 indicator and matching strategy. They turn the ICT framework
(from Trader Mayne's *"ICT Made Easy: The Entire Framework, Fully Explained"*)
into objective, non-repainting rules, and adapt to whatever timeframe you chart.

**Model:** weighted HTF trend strength (the bigger timeframe counts more) →
liquidity sweep with rejection → market-structure shift with displacement →
limit entry at the FVG → stop beyond the sweep → **target at the nearest
opposing resting-liquidity pool** (buy-side above for longs, sell-side below
for shorts) at least 2R away. Setups are graded
**A** (with the HTF trend) or **C** (counter-trend, dropped by default).

| File | What it is |
|---|---|
| `pine/hyperspace_ict_indicator.pine` | Chart tool: liquidity pools, HTF dealing range and equilibrium, killzones, sweep/MSS markers, trade plan boxes, dashboard, live scorecard, alerts (including a JSON webhook alert for bots) |
| `pine/hyperspace_ict_strategy.pine` | Same engine as a `strategy()` for TradingView's Strategy Tester and webhook automation; risk-based position size |
| `pine/src/` | Shared sources. Run `python3 pine/build.py` after editing |
| `docs/ICT_DECONSTRUCTION.md` | Each ICT concept → the rule that encodes it, and the timeframe mapping |
| `research/` | Python version of the engine, data download, backtests |
| `research/RESULTS.md` | **Read this first:** out-of-sample results and limitations |

### Install

1. TradingView → Pine Editor → New → paste `pine/hyperspace_ict_indicator.pine` → Save → Add to chart.
2. For automated trading, add `pine/hyperspace_ict_strategy.pine`, open Strategy Tester, and create an alert on the strategy with the message `{{strategy.order.alert_message}}`.
   For the indicator's webhook, create an alert on "Any alert() function call".
3. Set alerts to **Once per bar close**. All signals are confirmed on bar close.

### Reading the dashboard

* **HTF trend / Bigger HTF trend:** −100…+100 strength per timeframe (AGGRESSIVE ≥ 60).
* **Buy-side / sell-side liquidity:** the nearest pools above and below price, their type (swing, equal/HTF, HTF/strong) and distance in ATR.
* **Weighted trend → trade:** the side to trade (bigger HTF 60%, nearer 40%) with a weak / healthy / extended tag. **NONE:** stand aside.
* **Setup state:** waiting for sweep → swept, waiting for MSS → MSS, waiting for FVG → limit order live → in trade.
* **Scorecard:** trades, win rate, profit factor and net expectancy of the engine on the current symbol and timeframe. If it's negative where you trade, don't trade it there.

### Honest performance summary

Out-of-sample across 36 Hyperliquid perps and 5 timeframes, the defaults
(weighted HTF trend filter + nearest-liquidity target) made **+0.18R per trade
net (90% CI +0.00…+0.36)**, about a 32% win rate. In-sample they made +0.05R.
The raw ICT model loses slightly after fees. The edge is modest and depends on
the market regime: shorts carried the downtrend sample, and longs lost. Details
and caveats are in `research/RESULTS.md`.
