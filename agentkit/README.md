# x402-bazaar-agentkit

A [Coinbase AgentKit](https://github.com/coinbase/agentkit) action provider for
[x402 Bazaar](https://402.com.tr) — a **pre-trade token safety verdict** for any
Base ERC-20.

The `token_verdict_check` action returns one **SAFE / CAUTION / AVOID / UNKNOWN**
answer with confidence, the reasons behind it, and a recommended max position
size — distilling the full pre-trade stack (honeypot, sell-tax, owner powers,
exit-liquidity, deployer, B20 seize/freeze). Paid per call over
[x402](https://x402.org) ($0.03 USDC on Base), or **1 free call/day per IP** — no
wallet needed to start.

## Install

```bash
npm i x402-bazaar-agentkit
# optional, only if you want to pay per call instead of the free tier:
npm i @x402/fetch @x402/core @x402/evm viem
# and for sol_safe_swap from a Solana wallet (pays in USDC on Solana):
npm i @x402/svm
```

## Use

```ts
import { AgentKit, getLangChainTools } from "@coinbase/agentkit";
import { x402BazaarActionProvider } from "x402-bazaar-agentkit";

const agentKit = await AgentKit.from({
  cdpApiKeyId: process.env.CDP_API_KEY_ID,
  cdpApiKeySecret: process.env.CDP_API_KEY_SECRET,
  actionProviders: [
    // Free tier (no wallet needed to try):
    x402BazaarActionProvider(),

    // …or pay $0.03/call with your own EVM wallet:
    // x402BazaarActionProvider({ enablePayment: true, evmPrivateKey: process.env.EVM_PRIVATE_KEY }),
  ],
});

const tools = await getLangChainTools(agentKit);
```

The agent can now call `token_verdict_check({ address, amountUsd? })` before it
buys or approves any Base token.

## Swaps

- `safe_swap` — **check, then swap** in one step: verdict on the token bought, your
  rules (`minVerdict`, `maxTradeUsd`, `maxSlippageBps`, `allowTokens`), then a guarded
  best-route transaction this wallet approves and sends. STOP sends nothing. $0.04.
  Works on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain and Robinhood Chain (`chain: "ethereum"` etc., or the wallet's network).
  The returned transaction is checked again in the plugin (target contract, chain id, payout to this wallet, amount sold)
  before the wallet signs; on chains without LCX (BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain) only 0x's AllowanceHolder is accepted.
- `sol_safe_swap` — the same **check, then swap** on **Solana** from an AgentKit Solana wallet
  (`SolanaKeypairWalletProvider` and other `SvmWalletProvider`s on `solana-mainnet`): Solana token
  verdict on the mint bought, your rules, then a Jupiter transaction. Before signing, the plugin
  decodes it and checks it again: you pay the fee and are the only signer, only Jupiter and
  system programs run, no transfer, approval or authority change outside the route, it sells
  exactly the amount asked, the output lands in your own token account, slippage and our
  fee (30 bps on a USDC leg, paid to x402 Bazaar's account only) within limits, and it
  simulates cleanly. Any failed check signs nothing. Tokens: SOL, USDC, USDT or a mint. $0.04,
  paid in USDC on Solana.
- `stock_safe_swap` — buy or sell a **Coinbase tokenized stock** (NVDA, AAPL, GOOGL…) on
  Base, checked first: stock checks, price vs Chainlink, a LiFi transaction checked to go
  only to the LiFi Diamond and pay only this wallet. **Non-US persons only**: requires
  `notUsPerson: true`; US requests are refused. $0.05.

Two more actions, paid by the AgentKit wallet itself over x402 ($0.01 USDC per
quote, no separate key; install `@x402/fetch @x402/core @x402/evm`):

- `base_swap` — swap on Base at the best route across Base DEXes. Approves the
  exact amount if needed, sends the swap from the agent's wallet and returns the
  tx hash. Buying an unknown token runs a sellability check first; a honeypot is
  refused. Pair it with `token_verdict_check`: check, then swap.
- `cross_chain_swap` — a binding NEAR Intents quote with a deposit address
  (NEAR, Base, Ethereum, Arbitrum, Solana, Bitcoin…).

```
"Check 0x4ed4…efed, and if it is SAFE, swap 25 USDC into it."
```

## Notes

- **Free by default.** With no wallet config the action uses the free daily call.
- **Payment is lazy.** The x402 client packages are optional peer deps, loaded
  only when `enablePayment` + `evmPrivateKey` are set — so the package installs
  and runs with zero x402 dependencies.
- **Payment is pinned.** Every payment goes only to x402 Bazaar's payTo, in USDC on Base, at or under `maxPriceUsd` (default 0.05). Before signing a swap the wallet also checks the token sold and the exact base units approved (from the token's on-chain decimals).
- **Base mainnet** (`eip155:8453`), settled in USDC.


**0.10.0 (2 Jan 2027):** Every request now has a 65 s time limit, refuses redirects and reads at most 512 KB, and texts are stripped of invisible characters before the agent sees them. A verdict holds only its known fields (`address` or `mint`, `chain`, `verdict`, `confidence`, `headline`, `reasons`, `recommendedMaxSizeUsd`, `cardUrl`, `checkedAt`). An answer without a verdict, as after the free daily call, is `{ error: "no_verdict" }`, and a network error is `{ error: "request_failed" }` instead of an exception.

**0.8.0 (25 Dec 2026):** `sol_safe_swap`: guarded Jupiter swaps from a Solana wallet, re-checked and simulated in the wallet before signing; the provider now also loads on `solana-mainnet`. **0.7.1 (24 Dec 2026):** Robinhood Chain (`chain: "robinhood"`, id 4663) for `token_verdict_check` and `safe_swap`; the verdict flags fake USDG. **0.7.0:** Builder Code `bc_pa0gqlv1` on every x402 payment (install `@x402/extensions`), `limitPrice` / `maxPremiumBps` on `stock_safe_swap`.

Part of [x402 Bazaar](https://402.com.tr) — 284 pay-per-call APIs for AI agents on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana, Robinhood Chain & NEAR. MIT licensed.
