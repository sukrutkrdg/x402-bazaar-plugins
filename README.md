# x402 Bazaar — agent framework plugins

Drop-in tools that give any AI agent — or any trading bot — the
[x402 Bazaar](https://402.com.tr) **token-verdict**: a one-call pre-trade safety
check (SAFE / CAUTION / AVOID) for any **Base, Solana or Arbitrum** token, paid per
call over [x402](https://x402.org) or via a free daily call.

**Check, then swap.** The plugins also let an agent *act* on the verdict: swap on
Base at the best DEX route (Uniswap, Aerodrome, Balancer, Curve and more; an
unknown token is sellability-checked and a honeypot refused), or cross-chain
through NEAR Intents. AgentKit executes the swap from the agent's own wallet;
LangChain and CrewAI return a ready-to-sign transaction. $0.01 USDC per quote
over x402; funds never pass through us. `safe_swap` does it all in one call: verdict,
your rules (minVerdict, maxTradeUsd, maxSlippageBps, allowTokens) and a guarded
transaction — GO or STOP with the reason ($0.04).

| Tool | AgentKit | LangChain | CrewAI |
|---|---|---|---|
| Pre-trade verdict (Base, Arbitrum, Solana) | `token_verdict_check` | `token_verdict` | `TokenVerdictTool` |
| **Check, then swap** in one call (Base + Solana, your rules, guarded tx) | `safe_swap` (executes, Base) | `safe_swap` | `SafeSwapTool` |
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

Universal SDK + five agent frameworks — Base + Arbitrum ERC-20 and Solana SPL
checks. Each works with **no wallet** by default (1 free call/day per IP) and
upgrades to paid x402 ($0.03 USDC on Base or Solana) when a credit token or funded
wallet is configured. Landing a B2B partner? See [`B2B-OUTREACH.md`](./B2B-OUTREACH.md).

- Marketplace: https://402.com.tr
- Machine catalog: https://402.com.tr/.well-known/x402
- MCP server: https://402.com.tr/mcp · `npx x402-bazaar-mcp`

MIT licensed.
