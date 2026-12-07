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
| 1 | **Higher-timeframe bias / order flow** | Which side should I trade at all? | HTF market structure: bias = **bull** after an HTF close above the last confirmed HTF swing high, **bear** after a close below the last HTF swing low. Uses the *previous closed* HTF bar only. |
| 2 | **Top-down alignment** | Do the bigger timeframes agree? | A 2nd HTF (the HTF's own HTF) must have the same bias. Example: 15m chart → 4H bias → Weekly bias. |
| 3 | **Dealing range, premium / discount** | Is price cheap or expensive? | HTF range = last HTF swing high to swing low. 50% = equilibrium. Shown on the dashboard and scored. Off as a hard filter by default (see results). |
| 4 | **Liquidity: buy-side / sell-side, draw on liquidity** | Where are the stops resting? Where is price going? | Internal liquidity = unswept swing highs/lows (`pivot` bars each side). External liquidity = previous HTF bar high/low (PDH/PDL on a 1H chart). Drawn as dotted lines until taken. |
| 5 | **Liquidity sweep / raid (stop hunt)** | Has the "Judas" move happened? | A wick trades through one or more liquidity levels, and the bar **closes back** on the other side. Taking HTF liquidity scores higher. |
| 6 | **Market structure shift (MSS / CHoCH) with displacement** | Has smart money actually reversed? | Within `N` bars of the sweep, price must **close** beyond the last opposite swing. The move must contain a candle with body ≥ `1.6 × ATR`. A slow, overlapping break is rejected. |
| 7 | **Fair value gap (FVG) entry** | Where exactly do I get in? | Newest 3-candle imbalance created by the displacement leg (gap ≥ 0.1 ATR). A limit order sits at the FVG edge (first touch, default) or the CE (50%). The order expires after `N` bars. |
| 8 | **OTE (optimal trade entry)** | Is the entry deep enough? | Checks whether the entry is at or beyond a 50% retracement of the sweep→MSS leg. Scored on swing timeframes. |
| 9 | **Killzones** (London 02–05, NY AM 07–10, NY PM 13:30–16, NY time) | When does the setup tend to happen? | Shaded on charts of 15m and below. Scored, and optionally required. |
| 10 | **Risk: stop beyond the sweep, target the opposing liquidity** | Where am I wrong? Where do I get paid? | Stop = sweep extreme ± 0.1 ATR. Target = fixed R multiple (default 3R). Risk must be 0.3–4 ATR, otherwise the setup is skipped. |

### Confluence score (0–100)

| Factor | Points |
|---|---|
| HTF bias agrees | 30 |
| Entry on the correct side of HTF equilibrium (discount for longs, premium for shorts) | 20 |
| Swept **external** (previous HTF bar) liquidity | 15 |
| Strong displacement (body ≥ 2 ATR) | 15 |
| Intraday: sweep happened in the London / NY AM killzone. Swing TFs: entry at or past the 50% OTE retracement | 20 |

Grades: **A+** ≥ 80, **A** ≥ 65, **B** ≥ 50, **C** below 50.

> In the backtest the grades did **not** rank outcomes (see `research/RESULTS.md`).
> Treat the score as a checklist readout, not as a probability.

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
