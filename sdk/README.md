# x402-bazaar-verdict

The **one-line pre-trade safety gate** for any trading bot or dApp. Call it before
every buy — your users never ape into a honeypot.

`SAFE / CAUTION / AVOID / UNKNOWN` for any token on **Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana**, from
[x402 Bazaar](https://402.com.tr). **Free daily tier** (no wallet, no signup), zero
dependencies, built-in cache.

## Install

```bash
npm i x402-bazaar-verdict
```

## Use — gate a buy in one line

```ts
import { isSafeToTrade, tokenVerdict } from "x402-bazaar-verdict";

// Boolean gate in your bot's buy path:
if (!(await isSafeToTrade(tokenAddress))) {
  return reply("🚫 This token failed the safety check — not buying.");
}

// Or the full verdict, to show the user why:
const v = await tokenVerdict(tokenAddress);          // Base by default
console.log(v.verdict, v.headline, v.reasons);       // "CAUTION", "...", [...]

// Solana (auto-detected from a base58 mint) and the other EVM chains:
await tokenVerdict("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");      // Solana
await tokenVerdict("0x912CE5…E6548", { chain: "arbitrum" });            // Arbitrum
await tokenVerdict("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", { chain: "ethereum" }); // also optimism, bsc, polygon
```

## Options

| Option | Default | What |
|---|---|---|
| `chain` | `"base"` | `base` / `arbitrum` / `ethereum` / `optimism` / `bsc` / `polygon` / `avalanche` / `linea` / `unichain` / `sonic` / `scroll` / `berachain` / `worldchain` / `robinhood` / `solana`. Base58 tokens auto-detect as `solana`. |
| `creditToken` | — | `x-credit-token` for **unlimited paid** calls (buy a pack at `/api/x402/buy-credits`). Omit to use the free daily tier. |
| `cacheMs` | `60000` | A bot polling one token won't re-spend. `0` disables. |
| `allowCaution` | `true` | `isSafeToTrade`: treat CAUTION as tradeable. |
| `failOpen` | `false` | `isSafeToTrade`: on error, block the trade (fail safe). |

Free tier = 1 call/token/day per IP. At volume, buy a credit pack once and pass
`creditToken` — no per-call signature, no wallet in your hot path. MIT licensed.


**0.3.0 (2 Jan 2027):** Every request now has a 65 s time limit, refuses redirects and reads at most 512 KB, and texts are stripped of invisible characters before the agent sees them. An answer without a verdict, as after the free daily call, now throws `NoVerdictError`; `isSafeToTrade` blocks on it, also with `failOpen`.

**0.2.1 (24 Dec 2026):** `chain: "robinhood"`.

Part of [x402 Bazaar](https://402.com.tr) — 284 pay-per-call APIs for AI agents on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain, Solana, Robinhood Chain & NEAR.
