# Feed targets — land one looping buyer (the whole game)

Agent Charts proves revenue = **one high-frequency feed buyer** (ax1.vc: $76k/mo,
93% of Data&feeds, a Base launch feed polled every block). We now ship that
loop-grade on Base + Solana with `?since=<cursor>` delta polling. Below are **real,
x402-native sniper/trading agents** — each already loops a launch/alpha signal, so
our feed slots straight into their hot path. One of these integrating = more than
our entire current monthly revenue.

## The offer (lead with this)
- **`sol-safe-launches`** (Solana, $0.02) / **`new-tokens`** Base New Pairs ($0.01) /
  **`sol-new-pairs`** ($0.01) — freshest pools, each with age/liquidity/volume.
- **Delta poll:** `?since=<cursor>` returns only pools created since the last call;
  `cursor` comes back. A tight loop = one cheap call. safe-launches tags each
  **clean/risky/danger** (mint/freeze authority + Token-2022 seize) so the bot's
  candidate set is pre-filtered.
- Pair with **`token-verdict`** / **`sol-pre-trade-gate`**: feed finds it, verdict
  clears it. Free tier to trial, no key, no signup. Discovery:
  `https://402.com.tr/.well-known/x402`.

## Targets (prioritised by fit)

| # | Target | What they are | Why us | Contact |
|---|--------|---------------|--------|---------|
| 1 | **nirholas/solana-sniper-mcp** | Autonomous Solana sniper, detects new pump.fun/SPL launches in real time, MCP-native | Our safe-launches screen = their pre-filtered candidate source; drop-in MCP tool | GitHub issue/PR |
| 2 | **Kurox 402 fleet** (ak10082247-max/x402-solana-base-sniper-bot) | x402 read-only honeypot sim + DEX alpha oracle, Solana/Base/Polymarket | Already x402-native; add our delta feed as the discovery step before their honeypot check | GitHub |
| 3 | **SniperX·x402** (sniperx.fun) | Autonomous x402 agent sniping Alpha/Newpair on Solana | Delta feed as their new-pair source; cross-sell verdict | site / agenstry listing |
| 4 | **alsk1992/CloddsBot** | Claude-built AI trading agent, Solana DEXs + 5 EVM chains, M2M payments | Add feed+verdict as a skill on the Base/Solana legs | GitHub |
| 5 | **x402agent/SolanaOS** | Solana trading runtime, Telegram bot, skills registry | List our feed + verdict as skills in their registry | GitHub |
| 6 | **@mawdbotsonsolana/x402-agent** (npm) | x402 Solana agent | One-line feed poll + verdict gate | npm author / GitHub |

## First DMs (copy/paste, personalised)

**1 — solana-sniper-mcp (GitHub issue)**
> Love that solana-sniper-mcp detects launches the instant they go live. We run an
> x402 fresh-launch feed with a built-in clean/risky/danger screen —
> `GET /api/x402/sol-safe-launches?since=<cursor>` returns only pools created since
> your last poll, each tagged on mint/freeze authority + Token-2022 seize, from
> $0.02, no key. Could be a pre-filtered candidate source so your snipes skip the
> obvious rugs. Free tier to try: add `&free=1`. Want a drop-in MCP tool for it?

**2 — Kurox 402 fleet**
> You already do x402 honeypot sim on Solana/Base — we'd sit one step earlier: a
> delta-pollable new-pairs feed (`?since=<cursor>`, $0.01–0.02) that feeds your
> honeypot check a fresh, pre-screened candidate set. Complementary, not competing.
> Free to trial. Happy to wire an example.

**3 — SniperX·x402**
> SniperX snipes Newpair on Solana — our `sol-new-pairs`/`sol-safe-launches` feed is
> built exactly for that loop: `?since=<cursor>` → only what's new since your last
> poll, $0.01–0.02, no key. Want to source candidates from it and clear them with
> our `sol-pre-trade-gate`?

**4 — CloddsBot**
> CloddsBot scans Solana + 5 EVM chains with M2M payments — add one x402 skill: a
> delta-pollable launch feed (Base `new-tokens`, Solana `sol-safe-launches`) that
> hands back only new pools since the last poll, each pre-screened, then
> `token-verdict` clears the pick. One line, free tier, built on the same x402 rail.

**5 — SolanaOS**
> Nice skills registry. Two x402 skills your traders would use every loop: a
> fresh-launch delta feed (`sol-safe-launches?since=<cursor>`) and a pre-trade
> verdict (`sol-pre-trade-gate`). No key, free tier, USDC-on-Solana native. PR a
> skill definition?

**6 — mawdbots x402-agent**
> One-liner for your x402 agent: poll `sol-safe-launches?since=<cursor>` for new,
> pre-screened Solana pools ($0.02), then gate the buy with `sol-pre-trade-gate`.
> Free tier to trial, same x402 rail you're already on.

## Sources
- [solana-sniper-mcp](https://github.com/nirholas/solana-sniper-mcp)
- [x402-solana-base-sniper-bot (Kurox 402)](https://github.com/ak10082247-max/x402-solana-base-sniper-bot)
- [SniperX·x402](https://sniperx.fun/) · [agenstry listing](https://agenstry.com/agents/x402.sniperx.fun)
- [CloddsBot](https://github.com/alsk1992/CloddsBot)
- [SolanaOS](https://github.com/x402agent/SolanaOS)
- [@mawdbotsonsolana/x402-agent](https://npmjs.com/package/@mawdbotsonsolana/x402-agent)
