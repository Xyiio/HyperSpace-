# Deconstructing the source video into rules

**Source:** *"ICT Made Easy: The Entire Framework, Fully Explained"*, by Trader Mayne
(<https://youtu.be/T837nD2xfE0>).

> **How this was built:** the build environment could get the video's title and
> channel. YouTube blocked the transcript (bot check), so nobody here watched the
> video. The rules below come from the ICT (Inner Circle Trader) framework that
> the video says it explains in full. They are the standard, widely taught
> building blocks. If the video gives specific numbers (session times, swing
> lengths, R:R), compare them to the inputs in the Pine script. Everything listed
> below can be changed in the script settings.

The framework is a **top-down narrative**. Each step answers one question, and
a trade is only taken when every step agrees.

| # | ICT concept | Question it answers | How the engine encodes it (objective, non-repainting) |
|---|-------------|---------------------|--------------------------------------------------------|
| 1 | **Higher-timeframe bias / order flow** | Which side should I trade at all? | Each HTF gets a **trend strength from −100 to +100**: structure direction (last break of structure) 40%, consecutive BOS (aggressiveness) 20%, 3-bar momentum in ATR 20%, position in the dealing range 20%. Uses the *previous closed* HTF bar only. |
| 2 | **Top-down: the higher timeframe outranks the lower one** | Do the bigger timeframes support this setup? | Aligned trend = direction × (0.6 × bigger HTF + 0.4 × nearer HTF). **A** = with the weighted trend, **C** = counter-trend (dropped by default). Example: 15m chart → 4H (40%) + Weekly (60%). |
| 3 | **Dealing range, premium / discount** | Is price cheap or expensive? | HTF range = last HTF swing high to swing low. 50% = equilibrium. Shown on the dashboard and scored. Off as a hard filter by default (see results). |
| 4 | **Liquidity: buy-side / sell-side, draw on liquidity** | Where are the stops resting? Where is price going? | Internal liquidity = unswept swing highs/lows (`pivot` bars each side). External liquidity = previous HTF bar high/low (PDH/PDL on a 1H chart). Drawn as dotted lines until taken. |
| 5 | **Liquidity sweep / raid (stop hunt)** | Has the "Judas" move happened? | A wick trades through one or more liquidity levels, and the bar **closes back** on the other side. Taking HTF liquidity scores higher. |
| 6 | **Market structure shift (MSS / CHoCH) with displacement** | Has smart money actually reversed? | Within `N` bars of the sweep, price must **close** beyond the last opposite swing. The move must contain a candle with body ≥ `1.6 × ATR`. A slow, overlapping break is rejected. |
| 7 | **Fair value gap (FVG) entry** | Where exactly do I get in? | Newest 3-candle imbalance created by the displacement leg (gap ≥ 0.1 ATR). A limit order sits at the FVG edge (first touch, default) or the CE (50%). The order expires after `N` bars. |
| 8 | **OTE (optimal trade entry)** | Is the entry deep enough? | Checks whether the entry is at or beyond a 50% retracement of the sweep→MSS leg. Scored on swing timeframes. |
| 9 | **Killzones** (London 02–05, NY AM 07–10, NY PM 13:30–16, NY time) | When does the setup tend to happen? | Shaded on charts of 15m and below. Scored, and optionally required. |
| 10 | **Risk: stop beyond the sweep, target the opposing liquidity (draw on liquidity)** | Where am I wrong? Where do I get paid? | Stop = sweep extreme ± 0.1 ATR. **Target = the nearest opposing resting-liquidity pool at least 2R away** (buy-side above for longs, sell-side below for shorts): unswept swings, equal highs/lows (merged), previous HTF bar high/low, HTF range high/low and bigger-HTF levels. No pool within 2–8R → no trade. Options: strong pool, scale out (½ at first pool, breakeven, runner to next strong pool), fixed R. |

### Setup grade (HTF trend alignment)

| Grade | Rule | Tag shown |
|---|---|---|
| **A** | Weighted HTF trend in the trade's direction > 0 | weak (0–30), healthy (30–60), extended (> 60) |
| **C** | Counter-trend (≤ 0). Not traded unless `Min aligned trend score` is set below 0 | same |

Backtest evidence (`research/RESULTS.md`): when the bigger HTF opposed the
trade, results were reliably poor, even if the nearer HTF agreed. A stronger
with-trend reading did **not** reliably mean a better trade. Extended trends
tended to give late entries.

### Checklist score (informational)

Bias 30, premium/discount 20, external sweep 15, strong displacement 15,
killzone or OTE 20. It is sent in the webhook as `checklist`. It did **not**
predict outcomes in the backtest, so `Min confluence score` defaults to 0.

### Timeframe adaptation

| Chart | HTF (bias, range, external liquidity) | 2nd HTF | Killzones | Sweep→MSS window / order life |
|---|---|---|---|---|
| ≤ 1m | 15m | 4H | yes | 20 / 20 bars |
| 2–5m | 1H | D | yes | 20 / 20 |
| 6–15m | 4H | W | yes | 20 / 20 |
| 16m–1H | D | M | no | 20 / 20 |
| 2H–4H | W | M | no | 12 / 10 |
| > 4H | M | – | no | 12 / 10 |

ATR scales every distance threshold (displacement, FVG size, stop buffer,
risk limits), so the same settings work on any instrument and timeframe.
