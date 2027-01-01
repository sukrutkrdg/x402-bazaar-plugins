# langchain-x402bazaar

A [LangChain](https://python.langchain.com) tool for [x402 Bazaar](https://402.com.tr) —
a **pre-trade token safety verdict** for any Base ERC-20, for AI agents.

`token_verdict` returns one **SAFE / CAUTION / AVOID / UNKNOWN** answer with the
reasons behind it and a recommended max position size, distilling the full
pre-trade stack (honeypot, sell-tax, owner powers, exit-liquidity, deployer, B20
seize/freeze). Paid per call over [x402](https://x402.org) ($0.03 USDC on Base),
or **1 free call/day per IP** — no wallet needed to start.

## Install

```bash
pip install langchain-x402bazaar
# optional, to pay per call with your own wallet instead of the free tier:
pip install "langchain-x402bazaar[pay]"
```

## Use

```python
from langchain_x402bazaar import token_verdict

# Works with no wallet (free daily call):
print(token_verdict.invoke({"address": "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed"}))

# In an agent:
from langchain.agents import create_tool_calling_agent
agent = create_tool_calling_agent(llm, [token_verdict, ...], prompt)
```

### Swaps: check, then swap

`safe_swap` is the one to reach for: verdict on the token bought, your rules
(`min_verdict`, `max_trade_usd`, `max_slippage_bps`, `allow_tokens`), then a guarded
best-route transaction on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain (`chain="arbitrum"`, `"ethereum"`, `"optimism"`, `"bsc"`, `"polygon"`, `"avalanche"`, `"linea"`, `"unichain"`, `"sonic"`, `"scroll"`, `"berachain"`, `"worldchain"`, `"robinhood"`) or Solana — GO, or STOP with the reason ($0.04).

`stock_safe_swap` buys or sells a **Coinbase tokenized stock** (NVDA, AAPL, GOOGL…) on Base,
checked first, and returns a transaction checked to go only to the LiFi Diamond and pay only
the taker. **Non-US persons only**: requires `not_us_person=True`; US requests are refused ($0.05).

```python
from langchain_x402bazaar import token_verdict, safe_swap, stock_safe_swap, base_swap, cross_chain_swap_tool

tools = [token_verdict, safe_swap, stock_safe_swap, base_swap, cross_chain_swap_tool]
```

`base_swap` returns a ready-to-sign Base swap for the `taker` wallet (best route
across Base DEXes, approval step if needed, minimum out, fees); an unknown token is
sellability-checked first and a honeypot refused. `cross_chain_swap` returns a NEAR
Intents deposit address for any-chain swaps. Both cost $0.01 USDC per quote over x402,
so set `X402_EVM_PRIVATE_KEY` and install the `pay` extra. Funds never pass through us.
The client signs only payments to x402 Bazaar (payTo 0x973a…12d6), in USDC on Base, at or under `X402_MAX_PRICE_USD` (default 0.05). Before an EVM `safe_swap` GO is returned, the tool checks the transaction targets a known swap contract on that chain, is for that chain id and taker, sells exactly the amount asked, and approves only the swap contract; otherwise it returns `unsafe_quote`.

### Paying per call

Set a funded EVM wallet (USDC on Base) and install the `pay` extra:

```bash
export X402_EVM_PRIVATE_KEY=0x...
```

When present, each call pays $0.03 USDC over x402; otherwise the tool uses the
free daily call.

## Output

```json
{
  "address": "0x4ed4…efed",
  "verdict": "CAUTION",
  "confidence": "high",
  "headline": "Tradeable, but with real risks — size down and stay exit-ready.",
  "reasons": ["[owner-powers] mutable owner controls remain: is_mintable", "…"],
  "recommendedMaxSizeUsd": 3992,
  "cardUrl": "https://402.com.tr/brand/verdict?v=CAUTION&…"
}
```


**0.8.0 (2 Jan 2027):** Every request now has a 65 s time limit, refuses redirects and reads at most 512 KB, and texts are stripped of invisible characters before the agent sees them. A verdict holds only its known fields (`address` or `mint`, `chain`, `verdict`, `confidence`, `headline`, `reasons`, `recommendedMaxSizeUsd`, `cardUrl`, `checkedAt`). An answer without a verdict, as after the free daily call, is `{"error": "no_verdict"}`, and an HTTP error is `{"error": "request_failed"}` instead of an exception.

**0.7.1 (24 Dec 2026):** Robinhood Chain (`chain="robinhood"`). **0.7.0:** Builder Code on every x402 payment (`pip install langchain-x402bazaar[pay]` pulls `x402[extensions]`), `limit_price` / `max_premium_bps` on `stock_safe_swap`.

Part of [x402 Bazaar](https://402.com.tr) — 284 pay-per-call APIs for AI agents on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana, Robinhood Chain & NEAR. MIT licensed.
