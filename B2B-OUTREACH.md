# B2B outreach — token-verdict as the pre-trade safety layer

**Thesis:** a few deep integrations where we're called every buy beat broad shallow
adoption. One Telegram trading bot or launchpad that gates every trade with us =
hundreds of recurring calls/day.

## The one-line pitch
> "Add one call before every buy so your users never ape into a honeypot —
> SAFE / CAUTION / AVOID for any Base, Solana or Arbitrum token. Free to trial, no
> wallet, no signup. $0.03/call at volume, onchain-attributed."

## Why it's zero-friction to trial
- **One line, any Node bot:** `npm i x402-bazaar-verdict`
  ```ts
  import { isSafeToTrade } from "x402-bazaar-verdict";
  if (!(await isSafeToTrade(tokenAddress))) return reply("🚫 Failed safety check.");
  ```
- **No wallet, no signup:** free daily tier works immediately. At volume, buy one
  credit pack and pass `creditToken` — no wallet in the hot path.
- Also available as: framework plugins (AgentKit / LangChain / CrewAI / ElizaOS /
  Solana Agent Kit), MCP (`npx x402-bazaar-mcp`), or plain REST
  (`GET /api/x402/token-verdict?address=…&free=1`).

**Working reference to fork:** [`examples/telegram-safety-gate`](./examples/telegram-safety-gate)
— a runnable Telegram trading bot that gates `/buy` with the one-line check. Point
partners at it: "here's the whole integration, fork it."

## Targets (where every user makes trades)
1. **Telegram trading bots** (Base/Solana Maestro/Banana/Trojan equivalents) — the
   "🛡️ safety check" shown before a buy. ← highest fit (plain Node, buy flow).
2. **Agent launchpads / frameworks** (Virtuals, etc.) — default safety tool.
3. **Wallets / Base App mini-apps** — pre-approve / pre-swap warning.
4. **DEX / swap front-ends & aggregators** (LCX Liberty is already inbound).

## Commercial
- Free tier to trial → $0.03/call paid at volume.
- Whale partners: revenue-share or flat monthly for unlimited; a referral/affiliate
  cut can seed partners.
- Every paid call is ERC-8021 attributed on Base → also lifts Agent Charts rank.

## DM / email template
> Hi — I run x402 Bazaar. We give trading bots a one-call pre-trade safety check:
> SAFE/CAUTION/AVOID for any Base, Solana or Arbitrum token (honeypot, sell-tax,
> mint/freeze/owner powers, LP-lock, holder concentration) with the reasons and a
> max safe size.
>
> It's one line to trial — `npm i x402-bazaar-verdict`, free daily tier, no wallet:
> ```
> if (!(await isSafeToTrade(token))) return "🚫 Failed safety check";
> ```
> Could we add it as the safety gate before your users' buys? Happy to set up a
> free unlimited trial for your volume. Docs: https://402.com.tr/embed

---

# The feed play (the ax1.vc model — where the money actually is)

**What the market shows (Agent Charts, Nov 2026):** in "Data & feeds", one seller
(ax1.vc) does **$76k/mo — 93% of the whole category** — on a single **fresh-launch
feed a sniper polls every block** (3.9M calls/mo @ $0.02). Revenue in x402 is
driven by **one high-frequency feed buyer**, not breadth. We now ship that exact
product, loop-grade, on **Base and Solana**.

## The product (now loop-grade)
- `new-tokens` (Base), `sol-new-pairs` (Solana) — freshest DEX pools: address, age,
  liquidity, 24h volume, price. **$0.01.**
- `sol-safe-launches` (Solana) — same feed with a built-in **clean/risky/danger**
  mint-level screen so a bot skips obvious rugs. **$0.02.**
- **Delta polling:** pass `since=<cursor>`, get **only pools created since your last
  poll**, and read `cursor` back. A tight loop = one cheap call; safe-launches
  screens only the new mints. No key, no signup, free tier to trial.

## The one-line pitch (feed)
> "Source fresh launches over x402: our Base + Solana new-pairs feed, built for a
> poll loop — `?since=<cursor>` returns only what's new since your last call, from
> $0.01. Safe-launches tags each clean/risky/danger so you skip the rugs. No key."

## Targets (buyers who poll a launch feed in a loop)
1. **Sniper bots** (Base/Solana new-pair snipers) — poll `sol-safe-launches` /
   `new-tokens` every few seconds; the screen filters their candidate set. ← best fit.
2. **New-pair alert channels / launch scanners** — our feed is their data source.
3. **MEV / arb bots** — fresh-pool discovery for early liquidity.
4. **Agent frameworks' trading agents** (AgentKit/LangChain/SendAI, where we're
   already embedded) — add the feed as the discovery step before the verdict step.

## Why this beats casual adoption
One sniper looping `sol-safe-launches` every 5s pays ~17k calls/day ≈ $340/day —
more than our entire current monthly revenue. **Landing one looping buyer is the
whole game.** Pitch the feed + verdict together: feed finds it, verdict clears it.

## DM template (feed)
> Hi — x402 Bazaar. We run a fresh-launch feed for Base & Solana built for a poll
> loop: `GET /api/x402/sol-safe-launches?since=<cursor>` returns only pools created
> since your last poll, each tagged clean/risky/danger, from $0.01, no key/signup.
> Perfect as a sniper's candidate source — and `token-verdict` clears the ones you
> like before you buy. Free tier to trial. Discovery: https://402.com.tr/.well-known/x402
