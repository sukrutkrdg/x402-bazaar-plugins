# plugin-x402-bazaar

An [ElizaOS](https://elizaos.ai) plugin for [x402 Bazaar](https://402.com.tr) — a
**pre-trade token safety verdict** on Base, Arbitrum, Ethereum, Optimism, BNB
Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain
and Solana.

The `TOKEN_VERDICT_CHECK` action triggers when a user mentions a token address
(an EVM `0x…` address or a Solana mint) and asks whether it is safe. The chain
named in the message is used ("on Arbitrum", "on BNB Chain"); a `0x…` address
defaults to Base and a base58 mint is read as Solana. It returns a **SAFE / CAUTION /
AVOID / UNKNOWN** verdict with the reasons behind it and a recommended max
position size, distilling the full pre-trade stack (honeypot, sell-tax, owner
powers, exit-liquidity, deployer, B20 seize/freeze).

Uses the free daily tier (1 call/day per IP) — no wallet or config needed. For
per-call paid x402, use the AgentKit provider
([`x402-bazaar-agentkit`](https://www.npmjs.com/package/x402-bazaar-agentkit)) or
the [x402 Bazaar MCP server](https://402.com.tr/mcp).

## Install

```bash
npm i plugin-x402-bazaar
```

## Use

```ts
import x402BazaarPlugin from "plugin-x402-bazaar";

// Register the plugin with your ElizaOS agent/character:
const character = {
  name: "MyAgent",
  plugins: [x402BazaarPlugin],
  // ...
};
```

Then: *"Is 0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed safe to buy?"* (Base) or
*"Is 0x55d398326f99059fF775485246999027B3197955 safe on BNB Chain?"* →
`TOKEN_VERDICT_CHECK` runs and replies with the chain and the verdict.

`tokenFromText(text)` and `getTokenVerdict(address, amountUsd, chain)` are
exported for use outside the action.


**0.4.1 (24 Dec 2026):** Robinhood Chain ("…on robinhood chain").

Part of [x402 Bazaar](https://402.com.tr) — 284 pay-per-call APIs for AI agents on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana, Robinhood Chain & NEAR. MIT licensed.
