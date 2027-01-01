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

## Safe-swap check

The `SAFE_SWAP_CHECK` action triggers on a swap request: *"swap 10 USDC for 0x… on
Arbitrum"*, *"sell 0.5 SOL for USDC"*, *"buy <mint> with 25 USDC"*. It asks the chain's
x402 Bazaar safe-swap, which runs the token verdict on what is bought, refuses AVOID and
tokens whose owner can still block selling, and answers **GO** with a guarded best-route
transaction (0x/LCX on EVM chains, Jupiter on Solana) or **STOP** with the failed check.

The plugin holds no keys and **signs nothing**. On GO the unsigned transaction is in the
action result's `data.transaction` for your wallet plugin to sign. Before handing back an
EVM transaction the plugin checks it again: a known swap contract only (0x AllowanceHolder,
or LCX on Base, Arbitrum, Ethereum and Optimism), the right chain id, built for your
wallet, selling exactly the amount asked, no stray native value, approval only for the
token sold. Solana transactions are guarded server-side; for an in-wallet re-check and
simulation of Solana swaps use `sol_safe_swap` in
[`x402-bazaar-agentkit`](https://www.npmjs.com/package/x402-bazaar-agentkit).

Set the wallet that will sign: `X402_BAZAAR_EVM_WALLET` (0x address) and/or
`X402_BAZAAR_SOLANA_WALLET` (or `SOLANA_PUBLIC_KEY`). Free daily tier: one full answer
per day per IP.

`tokenFromText`, `getTokenVerdict`, `swapFromText`, `requestSafeSwap` and
`evmSwapProblem` are exported for use outside the actions.


**0.6.0 (2 Jan 2027):** Every request now has a 65 s time limit, refuses redirects and reads at most 512 KB, and texts are stripped of invisible characters before the agent sees them. A verdict holds only its known fields (`address` or `mint`, `chain`, `verdict`, `confidence`, `headline`, `reasons`, `recommendedMaxSizeUsd`, `cardUrl`, `checkedAt`). An answer without a verdict, as after the free daily call, now throws and the action says the token is not verified.

**0.5.0 (25 Dec 2026):** `SAFE_SWAP_CHECK`: GO / STOP safe-swap check on all 15 chains, unsigned transaction returned after client-side EVM checks. **0.4.1 (24 Dec 2026):** Robinhood Chain ("…on robinhood chain").

Part of [x402 Bazaar](https://402.com.tr) — 284 pay-per-call APIs for AI agents on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana, Robinhood Chain & NEAR. MIT licensed.
