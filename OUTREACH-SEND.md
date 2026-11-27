# Send-ready outreach — the feed play

Copy/paste. Each block is a complete message + exactly where to send it. Trial
link in every message is live and free: add `&free=1` for 1 free call/service/day.
Discovery manifest: `https://402.com.tr/.well-known/x402`.

> One-line integration (any Node bot):
> ```ts
> const r = await fetch(`https://402.com.tr/api/x402/sol-safe-launches?since=${cursor}&free=1`).then(x=>x.json());
> for (const p of r.data.pairs) if (p.screen !== "danger") consider(p.mint);
> cursor = r.data.cursor; // next poll returns only what's new
> ```

---

## 1 — solana-sniper-mcp  ·  GitHub issue
**Repo:** https://github.com/nirholas/solana-sniper-mcp/issues/new
**Title:** Pre-screened candidate feed over x402 (clean/risky/danger) — drop-in?
**Body:**
> Great project — detecting pump.fun/SPL launches the instant they go live is
> exactly the hard part. We run an x402 fresh-launch feed with a built-in
> mint-level screen you could use as a pre-filtered candidate source:
>
> `GET https://402.com.tr/api/x402/sol-safe-launches?since=<cursor>` returns only
> pools created since your last poll, each tagged **clean / risky / danger**
> (mint & freeze authority renounced + Token-2022 seize extensions), and hands
> back a `cursor` for the next poll — so a tight loop is one cheap call ($0.02,
> USDC on Solana/Base, no key). Free to try: add `&free=1`.
>
> Happy to PR a drop-in MCP tool wrapper if it's useful. We also have
> `sol-pre-trade-gate` for the full GO/HOLD/STOP once you like a candidate.

## 2 — Kurox 402 fleet (x402-solana-base-sniper-bot)  ·  GitHub issue
**Repo:** https://github.com/ak10082247-max/x402-solana-base-sniper-bot/issues/new
**Title:** Complementary: a pre-screened new-pairs feed one step before your honeypot sim
**Body:**
> You already do x402 honeypot simulation on Solana/Base — we'd sit one step
> earlier, not compete. A delta-pollable new-pairs feed
> (`sol-safe-launches?since=<cursor>` / Base `new-tokens?since=<cursor>`, $0.01–0.02,
> USDC, no key) that feeds your honeypot check a fresh, pre-screened candidate set
> each poll. Free to trial (`&free=1`); manifest at /.well-known/x402. Want an
> example wiring it into your fleet?

## 3 — SniperX·x402  ·  site / agenstry
**Where:** contact on https://sniperx.fun/ (or the agenstry listing https://agenstry.com/agents/x402.sniperx.fun)
**Message:**
> SniperX snipes Newpair on Solana — our `sol-new-pairs` / `sol-safe-launches`
> feed is built for exactly that loop: `?since=<cursor>` returns only what's new
> since your last poll, each pre-screened clean/risky/danger, $0.01–0.02 USDC, no
> key. Source candidates from it and clear them with our `sol-pre-trade-gate`?
> Free tier to try. Manifest: https://402.com.tr/.well-known/x402

## 4 — CloddsBot  ·  GitHub issue
**Repo:** https://github.com/alsk1992/CloddsBot/issues/new
**Title:** An x402 launch-feed + token-verdict skill for the Base/Solana legs
**Body:**
> CloddsBot scanning Solana + 5 EVM chains with M2M payments is a perfect fit for
> one x402 skill: a delta-pollable launch feed (Base `new-tokens`, Solana
> `sol-safe-launches`) that returns only new pools since the last poll, each
> pre-screened, then `token-verdict` clears the pick (SAFE/CAUTION/AVOID). One
> line, free tier, same x402 rail you already speak. Example:
> `GET /api/x402/sol-safe-launches?since=<cursor>&free=1`. Want a skill def PR?

## 5 — SolanaOS  ·  GitHub issue
**Repo:** https://github.com/x402agent/SolanaOS/issues/new
**Title:** Two x402 skills for the registry: launch feed + pre-trade verdict
**Body:**
> Nice skills registry. Two your traders would hit every loop: a fresh-launch
> delta feed (`sol-safe-launches?since=<cursor>`) and a pre-trade verdict
> (`sol-pre-trade-gate`). No key, free tier, USDC-on-Solana native. Happy to open
> a PR with skill definitions — manifest at https://402.com.tr/.well-known/x402

## 6 — mawdbots x402-agent  ·  npm author / GitHub
**Where:** author contact on https://npmjs.com/package/@mawdbotsonsolana/x402-agent
**Message:**
> One-liner for your x402 agent: poll `sol-safe-launches?since=<cursor>` for new,
> pre-screened Solana pools ($0.02), then gate the buy with `sol-pre-trade-gate`.
> Free tier to trial (`&free=1`), same x402 rail you're already on. Manifest:
> https://402.com.tr/.well-known/x402

---

### Sending notes
- GitHub issues: be a good citizen — one issue per repo, framed as a specific,
  free-to-trial integration offer (not a paste). If a repo has Discussions, prefer
  that over Issues.
- Lead with THEIR project, the free trial, and the one-line snippet. Don't open
  with pricing.
- Track replies; the first bot that loops the feed is the whole quarter.

---

## SENT LOG (2026-11-27)
Posted as **sukrutkrdg** via GitHub API:
- ✅ #1 solana-sniper-mcp → https://github.com/nirholas/solana-sniper-mcp/issues/21
- ✅ #2 Kurox 402 fleet → https://github.com/ak10082247-max/x402-solana-base-sniper-bot/issues/2
- ✅ #4 CloddsBot → https://github.com/alsk1992/CloddsBot/issues/180
- ✅ #5 SolanaOS → https://github.com/x402agent/SolanaOS/issues/89

Manual (no automatable channel):
- ⏳ #3 SniperX — no reliable public repo. Send via https://sniperx.fun/ or X (@PivotX402). Use message #3 above.
- ⏳ #6 mawdbots — npm links 8bitsats/X402Agent2.0 but that repo is private/404. Reach 8bitsats on GitHub/X, or the npm author. Use message #6 above.
