# x402 Bazaar — agent framework plugins

> **Guarded swaps for AI agents.** `safe-swap` (Base + 13 more EVM chains), `sol-safe-swap`, `stock-safe-swap` (tokenized stocks & ETFs, pay USDC or ETH) and `near-swap` (cross-chain) return a ready-to-sign transaction only after the token **and** the route pass checks; a refused swap is not charged. Try it at [402.com.tr/swap](https://402.com.tr/swap).

Drop-in tools that give any AI agent — or any trading bot — the
[x402 Bazaar](https://402.com.tr) **token-verdict**: a one-call pre-trade safety
check (SAFE / CAUTION / AVOID) for any token on **Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana**, paid per
call over [x402](https://x402.org) or via a free daily call.

**Check, then swap.** The plugins also let an agent *act* on the verdict: swap on
Base at the best DEX route (Uniswap, Aerodrome, Balancer, Curve and more; an
unknown token is sellability-checked and a honeypot refused), or cross-chain
through NEAR Intents. AgentKit executes the swap from the agent's own wallet;
LangChain and CrewAI return a ready-to-sign transaction. $0.01 USDC per quote
over x402; funds never pass through us. `safe_swap` does it all in one call: verdict,
your rules (minVerdict, maxTradeUsd, maxSlippageBps, allowTokens) and a guarded
transaction — GO or STOP with the reason ($0.04). It also refuses a token whose owner can still
block selling (raisable tax, pause, blacklist). Base, Arbitrum, Ethereum and Optimism swaps go to the better of **0x** and
**LCX Liberty DEX**; BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain and Robinhood Chain swaps go through **0x**.

**0.7.x (24 Dec 2026):** AgentKit, LangChain and CrewAI attach Builder Code `bc_pa0gqlv1` to every x402 payment (ERC-8021), and every package covers Robinhood Chain.

**Proven on-chain, by an agent's own wallet:**
- 17 Dec 2026: `safe_swap` 1 USDC → ETH on Base, 8/8 transaction checks, via LCX Liberty DEX
  ([tx](https://basescan.org/tx/0xf444f1dfe70df38dfb440d8ac44e52cc86ab61faf6d5279d404d51be5481d77a)); a honeypot in the same run got STOP.
- 18 Dec 2026: `stock_safe_swap` 2 USDC → 0.0149084 NVDA (Coinbase tokenized stock) on Base, 14/14 checks,
  +0.38% vs Chainlink ([tx](https://basescan.org/tx/0x3b3d18c025bde7a263e4aab66d34b133aac78c8cbb0f61b527a592e8e0ee8426)).

**Tokenized stocks** (`stock-safe-swap`, $0.05, non-US only): `stock_safe_swap` in all three packages
(from 0.5.0; `limitPrice` / `maxPremiumBps` from 0.7.0; refused while a corporate action freezes the reference), on the hosted MCP, and over plain HTTP (`https://402.com.tr/api/x402/stock-safe-swap?sell=USDC&buy=NVDA&amount=10&taker=<wallet>&notUsPerson=1`).
Stock checks, price within 1% of Chainlink, and a LiFi transaction that pays only the agent's wallet.
The tool requires an explicit not-a-US-person statement and is refused from US IPs.

| Tool | AgentKit | LangChain | CrewAI |
|---|---|---|---|
| Pre-trade verdict (Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana) | `token_verdict_check` | `token_verdict` | `TokenVerdictTool` |
| **Check, then swap** in one call (14 EVM chains + Solana; your rules, guarded tx) | `safe_swap` (executes, Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain) | `safe_swap` | `SafeSwapTool` |
| **Tokenized stocks**, checked first (Base, non-US only) | `stock_safe_swap` (executes) | `stock_safe_swap` | `StockSafeSwapTool` |
| Swap on Base | `base_swap` (executes) | `base_swap` (ready-to-sign) | `BaseSwapTool` (ready-to-sign) |
| Cross-chain swap (NEAR Intents) | `cross_chain_swap` | `cross_chain_swap` | `CrossChainSwapTool` |

**Any Node bot (no framework):** [`x402-bazaar-verdict`](./sdk) — one line:
```ts
import { isSafeToTrade } from "x402-bazaar-verdict";
if (!(await isSafeToTrade(token))) return "🚫 Failed safety check";
```
Runnable example: a [Telegram trading bot that gates buys](./examples/telegram-safety-gate).

**Agent frameworks:**

| Framework | Package | Path |
|---|---|---|
| Coinbase AgentKit | [`x402-bazaar-agentkit`](./agentkit) | [`agentkit/`](./agentkit) |
| LangChain (Python) | [`langchain-x402bazaar`](./langchain) | [`langchain/`](./langchain) |
| CrewAI (Python) | [`crewai-x402bazaar`](./crewai) | [`crewai/`](./crewai) |
| ElizaOS | [`plugin-x402-bazaar`](./eliza) | [`eliza/`](./eliza) |
| Solana Agent Kit (SendAI) | [`solana-agent-kit-x402bazaar`](./solana-agent-kit) | [`solana-agent-kit/`](./solana-agent-kit) |

Universal SDK + five agent frameworks — Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain and Robinhood Chain ERC-20 and Solana SPL
checks. Each works with **no wallet** by default (1 free call/day per IP) and
upgrades to paid x402 ($0.03 USDC on Base or Solana) when a credit token or funded
wallet is configured. Landing a B2B partner? See [`B2B-OUTREACH.md`](./B2B-OUTREACH.md).

- Marketplace: https://402.com.tr
- Machine catalog: https://402.com.tr/.well-known/x402
- MCP server: https://402.com.tr/mcp · `npx x402-bazaar-mcp`

MIT licensed.
