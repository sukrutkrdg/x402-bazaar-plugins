/**
 * x402-bazaar-verdict — the one-line pre-trade safety gate for any trading bot.
 *
 * Drop into any Node app (Telegram bot, dApp backend, launchpad) and call before
 * every buy: SAFE / CAUTION / AVOID / UNKNOWN for any token on Base, Arbitrum,
 * Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana. Free daily tier by default (no wallet, no signup); pass a creditToken
 * for unlimited paid calls. Zero dependencies, built-in cache. Not financial advice.
 */

import { cleanAnswer, NO_VERDICT, readJson, REQUEST_TIMEOUT_MS, unwrap, VERDICTS } from "./http.js";

export type Chain = "base" | "solana" | "arbitrum" | "ethereum" | "optimism" | "bsc" | "polygon" | "avalanche" | "linea" | "unichain" | "sonic" | "scroll" | "berachain" | "worldchain" | "robinhood";
export type VerdictLevel = "SAFE" | "CAUTION" | "AVOID" | "UNKNOWN";

export interface TokenVerdict {
  token: string;
  chain: Chain;
  verdict: VerdictLevel;
  confidence: "high" | "medium" | "low";
  headline: string;
  reasons: string[];
  recommendedMaxSizeUsd: number | null;
  cardUrl?: string;
  proof?: { alg: string; keyId: string; signature: string; canonical: string };
  [k: string]: unknown;
}

export interface VerdictOptions {
  /** base (default), arbitrum, ethereum, optimism, bsc, polygon, avalanche, linea, unichain, sonic, scroll, berachain, worldchain or solana. Base58 tokens auto-detect as solana. */
  chain?: Chain;
  /** x-credit-token for unlimited PAID calls; omit to use the free daily tier. */
  creditToken?: string;
  /** Cache window in ms (default 60000). 0 disables. A bot polling one token won't re-spend. */
  cacheMs?: number;
  /** Override the host (default https://402.com.tr). */
  baseUrl?: string;
  /** Inject a fetch (tests / older runtimes). */
  fetchImpl?: typeof fetch;
}

const ENDPOINT: Record<Chain, string> = {
  base: "token-verdict",
  solana: "sol-token-verdict",
  arbitrum: "arb-token-verdict",
  ethereum: "eth-token-verdict",
  optimism: "op-token-verdict",
  bsc: "bsc-token-verdict",
  polygon: "polygon-token-verdict",
  avalanche: "avax-token-verdict",
  linea: "linea-token-verdict",
  unichain: "unichain-token-verdict",
  sonic: "sonic-token-verdict",
  scroll: "scroll-token-verdict",
  berachain: "bera-token-verdict",
  worldchain: "world-token-verdict",
  robinhood: "rh-token-verdict",
};
const PARAM = (c: Chain) => (c === "solana" ? "mint" : "address");
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The API answered, but without a verdict: the free daily call is used up, or the answer is not what it should be. */
export class NoVerdictError extends Error {
  constructor() {
    super(NO_VERDICT);
    this.name = "NoVerdictError";
  }
}

const cache = new Map<string, { at: number; v: TokenVerdict }>();

/** One call → a SAFE / CAUTION / AVOID / UNKNOWN verdict for a token. Throws when there is none. */
export async function tokenVerdict(token: string, opts: VerdictOptions = {}): Promise<TokenVerdict> {
  const t = token.trim();
  const chain: Chain = opts.chain ?? (!t.startsWith("0x") && BASE58.test(t) ? "solana" : "base");
  const host = opts.baseUrl ?? "https://402.com.tr";
  const cacheMs = opts.cacheMs ?? 60_000;
  const envTok = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.X402_CREDIT_TOKEN;
  const tok = (opts.creditToken ?? envTok)?.trim();
  const key = `${chain}:${t}:${tok ? "paid" : "free"}`;

  if (cacheMs > 0) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < cacheMs) return hit.v;
  }

  const f = opts.fetchImpl ?? fetch;
  const url = `${host}/api/x402/${ENDPOINT[chain]}?${PARAM(chain)}=${encodeURIComponent(t)}${tok ? "" : "&free=1"}`;
  const res = await f(url, {
    ...(tok ? { headers: { "x-credit-token": tok } } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`x402 Bazaar token-verdict failed (${res.status})`);
  const answer = unwrap(cleanAnswer(await readJson(res)));
  if (!VERDICTS.some((x) => x === answer.verdict)) throw new NoVerdictError();
  const reasons = (Array.isArray(answer.reasons) ? answer.reasons : []).filter((r) => typeof r === "string");
  const v = { ...answer, reasons, token: t, chain } as TokenVerdict;

  if (cacheMs > 0) cache.set(key, { at: Date.now(), v });
  return v;
}

/**
 * Boolean gate for a bot's buy path: proceed or not.
 * SAFE → true, AVOID/UNKNOWN → false, CAUTION → `allowCaution` (default true).
 * On any error, returns `failOpen` (default false — fail SAFE, block the trade).
 * An answer without a verdict always blocks, also with `failOpen`.
 */
export async function isSafeToTrade(
  token: string,
  opts: VerdictOptions & { allowCaution?: boolean; failOpen?: boolean } = {},
): Promise<boolean> {
  try {
    const v = await tokenVerdict(token, opts);
    if (v.verdict === "SAFE") return true;
    if (v.verdict === "CAUTION") return opts.allowCaution ?? true;
    return false; // AVOID | UNKNOWN
  } catch (e) {
    return e instanceof NoVerdictError ? false : opts.failOpen ?? false;
  }
}
