/**
 * Framework-agnostic core for the x402 Bazaar token-verdict tool.
 *
 * No AgentKit dependency lives here, so it can be unit-tested on its own and
 * reused by other framework wrappers (LangChain JS, raw agents, etc.). The paid
 * x402 path is loaded lazily — the package builds and runs the free tier with
 * zero x402 dependencies installed.
 */
import { z } from "zod";
import { ask, boundedFetch, NO_VERDICT, pickVerdict, unwrap } from "./http.js";

export const BASE_URL = "https://402.com.tr/api/x402";
export const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BASE_CHAIN = "eip155:8453";

/**
 * The EVM chains safe_swap runs on, mirroring 402.com.tr's chain table: chain id, the x402 Bazaar
 * endpoints, the explorer, and whether LCX Liberty DEX serves there. Where it does not (BNB Chain,
 * Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain: its contracts are not deployed at the Base addresses) a swap may target only 0x's
 * AllowanceHolder. Every call settles in USDC on Base whatever chain it is about.
 */
export const EVM_SWAP_CHAINS = {
  base: { id: 8453, name: "Base", safeSwap: "safe-swap", verdict: "token-verdict", explorer: "https://basescan.org", lcx: true },
  arbitrum: { id: 42161, name: "Arbitrum", safeSwap: "arb-safe-swap", verdict: "arb-token-verdict", explorer: "https://arbiscan.io", lcx: true },
  ethereum: { id: 1, name: "Ethereum", safeSwap: "eth-safe-swap", verdict: "eth-token-verdict", explorer: "https://etherscan.io", lcx: true },
  optimism: { id: 10, name: "Optimism", safeSwap: "op-safe-swap", verdict: "op-token-verdict", explorer: "https://optimistic.etherscan.io", lcx: true },
  bsc: { id: 56, name: "BNB Chain", safeSwap: "bsc-safe-swap", verdict: "bsc-token-verdict", explorer: "https://bscscan.com", lcx: false },
  polygon: { id: 137, name: "Polygon", safeSwap: "polygon-safe-swap", verdict: "polygon-token-verdict", explorer: "https://polygonscan.com", lcx: false },
  avalanche: { id: 43114, name: "Avalanche", safeSwap: "avax-safe-swap", verdict: "avax-token-verdict", explorer: "https://snowtrace.io", lcx: false },
  linea: { id: 59144, name: "Linea", safeSwap: "linea-safe-swap", verdict: "linea-token-verdict", explorer: "https://lineascan.build", lcx: false },
  unichain: { id: 130, name: "Unichain", safeSwap: "unichain-safe-swap", verdict: "unichain-token-verdict", explorer: "https://uniscan.xyz", lcx: false },
  sonic: { id: 146, name: "Sonic", safeSwap: "sonic-safe-swap", verdict: "sonic-token-verdict", explorer: "https://sonicscan.org", lcx: false },
  scroll: { id: 534352, name: "Scroll", safeSwap: "scroll-safe-swap", verdict: "scroll-token-verdict", explorer: "https://scrollscan.com", lcx: false },
  berachain: { id: 80094, name: "Berachain", safeSwap: "bera-safe-swap", verdict: "bera-token-verdict", explorer: "https://berascan.com", lcx: false },
  worldchain: { id: 480, name: "World Chain", safeSwap: "world-safe-swap", verdict: "world-token-verdict", explorer: "https://worldscan.org", lcx: false },
  robinhood: { id: 4663, name: "Robinhood Chain", safeSwap: "rh-safe-swap", verdict: "rh-token-verdict", explorer: "https://robinhoodchain.blockscout.com", lcx: false },
} as const;
export type EvmSwapChain = keyof typeof EVM_SWAP_CHAINS;
export const EVM_CHAIN_KEYS = Object.keys(EVM_SWAP_CHAINS) as [EvmSwapChain, ...EvmSwapChain[]];
/** The safe_swap chain for an EVM chain id, or undefined. */
export function chainFromId(id: string | number | undefined): EvmSwapChain | undefined {
  return (Object.entries(EVM_SWAP_CHAINS) as [EvmSwapChain, (typeof EVM_SWAP_CHAINS)[EvmSwapChain]][]).find(([, c]) => String(c.id) === String(id))?.[0];
}

/** token-verdict endpoint + token param name, per chain. All settle in USDC on Base. */
export const CHAIN_ENDPOINTS = {
  base: { endpoint: "token-verdict", param: "address" },
  arbitrum: { endpoint: "arb-token-verdict", param: "address" },
  ethereum: { endpoint: "eth-token-verdict", param: "address" },
  optimism: { endpoint: "op-token-verdict", param: "address" },
  bsc: { endpoint: "bsc-token-verdict", param: "address" },
  polygon: { endpoint: "polygon-token-verdict", param: "address" },
  avalanche: { endpoint: "avax-token-verdict", param: "address" },
  linea: { endpoint: "linea-token-verdict", param: "address" },
  unichain: { endpoint: "unichain-token-verdict", param: "address" },
  sonic: { endpoint: "sonic-token-verdict", param: "address" },
  scroll: { endpoint: "scroll-token-verdict", param: "address" },
  berachain: { endpoint: "bera-token-verdict", param: "address" },
  worldchain: { endpoint: "world-token-verdict", param: "address" },
  robinhood: { endpoint: "rh-token-verdict", param: "address" },
  solana: { endpoint: "sol-token-verdict", param: "mint" },
} as const;
/** Back-compat for importers of the old single URL. */
export const TOKEN_VERDICT_URL = `${BASE_URL}/token-verdict`;

export const TokenVerdictSchema = z.object({
  address: z
    .string()
    .regex(/^(0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/, "An EVM 0x… token address or a Solana base58 mint"),
  chain: z
    .enum(["base", "arbitrum", "ethereum", "optimism", "bsc", "polygon", "avalanche", "linea", "unichain", "sonic", "scroll", "berachain", "worldchain", "robinhood", "solana"])
    .optional()
    .describe("Which chain the token is on. Default base; a base58 token implies solana."),
  amountUsd: z
    .number()
    .positive()
    .optional()
    .describe("Intended trade size in USD; tunes the recommended max safe size."),
});
export type TokenVerdictArgs = z.infer<typeof TokenVerdictSchema>;

export interface X402BazaarOptions {
  /** Pay $0.03 USDC/call over x402. If false (default), uses 1 free call/day per IP. */
  enablePayment?: boolean;
  /** Spend cap per call in USD (default 0.05; token-verdict is $0.03). */
  maxPriceUsd?: number;
  /** viem EVM private key (0x…), used only when enablePayment is true. */
  evmPrivateKey?: `0x${string}`;
  /** Prepaid x-credit-token (Ethereum/Base/Solana/NEAR credits or Fleet child token); pays with zero gas/signatures. Defaults to X402_CREDIT_TOKEN env var. */
  creditToken?: string;
}

/** A fetch that pays with a prepaid x-credit-token (origin-locked to https://402.com.tr, redirects refused). */
export function creditFetch(creditToken?: string): typeof fetch | null {
  const envTok = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.X402_CREDIT_TOKEN;
  const tok = (creditToken ?? envTok)?.trim();
  if (!tok) return null;
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (new URL(url).origin !== "https://402.com.tr") {
      throw new Error(`refusing to send x-credit-token outside https://402.com.tr (got ${url})`);
    }
    const headers = new Headers(init?.headers);
    headers.set("x-credit-token", tok);
    return boundedFetch(input, { ...init, headers });
  }) as typeof fetch;
}

// Loaded via a runtime string so TypeScript keeps these modules OPTIONAL: the
// package builds and runs with zero x402 deps installed (free tier). They are
// only resolved when payment is enabled and a key is present.
async function dynImport(name: string): Promise<any> {
  return import(name);
}

/** Anything that can sign x402's EIP-3009 typed data: a viem account or an AgentKit EVM wallet. */
export interface X402Signer {
  readonly address: `0x${string}`;
  signTypedData(message: { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }): Promise<`0x${string}`>;
}

/** The only payee, asset and network this plugin ever signs a payment for. */
export const PAY_TO = "0x973a31858f4d2125f48c880542da11a2796f12d6";
export const DEFAULT_MAX_PRICE_USD = 0.05;

/**
 * x402 payment policy: keep only requirements that pay x402 Bazaar, in USDC on Base,
 * at or under the cap. Without it the client signs whatever amount, asset or payee a
 * 402 names. A request that leaves nothing after the filter is never signed.
 */
export function payPolicy(maxPriceUsd: number = DEFAULT_MAX_PRICE_USD) {
  const cap = BigInt(Math.round(maxPriceUsd * 1e6)); // USDC has 6 decimals
  return (_version: number, requirements: Array<Record<string, unknown>>) =>
    (requirements || []).filter((r) => {
      try {
        const amount = BigInt(String(r.amount ?? r.maxAmountRequired ?? "-1"));
        return (
          r.network === BASE_CHAIN &&
          String(r.asset || "").toLowerCase() === USDC_BASE.toLowerCase() &&
          String(r.payTo || "").toLowerCase() === PAY_TO &&
          amount >= 0n &&
          amount <= cap
        );
      } catch {
        return false;
      }
    });
}

/** An x402-paying fetch for a given signer, or null if the x402 client packages are missing. */
export async function paidFetchForSigner(signer: X402Signer, maxPriceUsd: number = DEFAULT_MAX_PRICE_USD): Promise<typeof fetch | null> {
  try {
    const [fetchMod, coreMod, evmMod] = await Promise.all([
      dynImport("@x402/fetch"),
      dynImport("@x402/core/client"),
      dynImport("@x402/evm/exact/client"),
    ]);
    const client = new coreMod.x402Client();
    client.register("eip155:*", new evmMod.ExactEvmScheme(signer));
    client.registerPolicy(payPolicy(maxPriceUsd));
    await addBuilderCode(client);
    return fetchMod.wrapFetchWithPayment(boundedFetch, client) as typeof fetch;
  } catch {
    return null;
  }
}

/** x402 Bazaar's Base Builder Code: attached to payments this plugin makes (ERC-8021 `s`). */
export const BUILDER_CODE = "bc_pa0gqlv1";

/** Attach our Builder Code to every payment. Optional: skipped if @x402/extensions is absent. */
async function addBuilderCode(client: { registerExtension?: (e: unknown) => unknown }): Promise<void> {
  try {
    const ext = await dynImport("@x402/extensions/builder-code");
    if (typeof client.registerExtension === "function" && ext.BuilderCodeClientExtension) {
      client.registerExtension(new ext.BuilderCodeClientExtension(BUILDER_CODE));
    }
  } catch {
    // not installed: pay without attribution
  }
}

async function buildPaidFetch(opts: X402BazaarOptions): Promise<typeof fetch | null> {
  const credit = creditFetch(opts.creditToken);
  if (credit) return credit;
  if (!opts.enablePayment || !opts.evmPrivateKey) return null;
  try {
    const [fetchMod, coreMod, evmMod, viemMod] = await Promise.all([
      dynImport("@x402/fetch"),
      dynImport("@x402/core/client"),
      dynImport("@x402/evm/exact/client"),
      dynImport("viem/accounts"),
    ]);
    const signer = viemMod.privateKeyToAccount(opts.evmPrivateKey);
    const client = new coreMod.x402Client();
    client.register("eip155:*", new evmMod.ExactEvmScheme(signer));
    client.registerPolicy(payPolicy(opts.maxPriceUsd ?? DEFAULT_MAX_PRICE_USD));
    await addBuilderCode(client);
    return fetchMod.wrapFetchWithPayment(boundedFetch, client) as typeof fetch;
  } catch {
    // x402 client packages not installed / version mismatch — degrade to free tier.
    return null;
  }
}

/**
 * Call token-verdict for a Base token and return the result as a JSON string
 * (the shape agent frameworks expect back from a tool). Uses the free daily tier
 * unless payment is enabled with a funded wallet. Only the known verdict fields are
 * returned, cleaned; an answer without a verdict is an error, never a result.
 */
export async function getTokenVerdict(
  args: TokenVerdictArgs,
  opts: X402BazaarOptions = {},
): Promise<string> {
  const parsed = TokenVerdictSchema.parse(args);
  // Default base; a base58 (non-0x) token implies Solana.
  const chain = parsed.chain ?? (parsed.address.startsWith("0x") ? "base" : "solana");
  const { endpoint, param } = CHAIN_ENDPOINTS[chain];
  const url = `${BASE_URL}/${endpoint}`;
  const qs = new URLSearchParams({ [param]: parsed.address });
  if (parsed.amountUsd != null) qs.set("amountUsd", String(parsed.amountUsd));

  // Every chain's endpoint accepts USDC on Base, so the EVM payer covers all three.
  const paidFetch = await buildPaidFetch(opts);
  if (!paidFetch) qs.set("free", "1");
  const res = await ask(paidFetch ?? boundedFetch, `${url}?${qs}`);

  if (res.status === 402) {
    return JSON.stringify({
      error: "payment_required",
      chain: BASE_CHAIN,
      asset: USDC_BASE,
      message:
        "token-verdict requires an x402 payment ($0.03 USDC on Base). Enable payment " +
        "with a funded wallet (enablePayment + evmPrivateKey), or omit for the free daily call.",
    });
  }
  if (!res.ok) {
    return JSON.stringify({ error: "request_failed", status: res.status, message: res.body.error || res.body.message || `HTTP ${res.status}` });
  }
  return JSON.stringify(pickVerdict(res.body) ?? { error: "no_verdict", message: NO_VERDICT });
}


// ---------------------------------------------------------------- swaps

export const BaseSwapSchema = z.object({
  sell: z.string().min(1).describe("Token to sell: a symbol (ETH, USDC, WETH, cbBTC, AERO, DAI, EURC, cbETH) or a Base 0x… address"),
  buy: z.string().min(1).describe("Token to buy: a symbol or a Base 0x… address. An unknown token gets a sellability check first; a honeypot is refused."),
  amount: z.string().regex(/^\d*\.?\d+$/, "A positive decimal amount, e.g. 25 or 0.01").describe("Amount of the sell token, in whole units (e.g. 25 = 25 USDC)"),
  slippageBps: z.number().int().min(1).max(1000).optional().describe("Max slippage in basis points (default 100 = 1%)"),
  force: z.boolean().optional().describe("Quote a token that failed the sellability check anyway. Leave unset unless the user insists."),
});
export type BaseSwapArgs = z.infer<typeof BaseSwapSchema>;

export const CrossChainSwapSchema = z.object({
  from: z.string().min(1).describe("Asset you pay with, e.g. USDC (NEAR), USDC@base, ETH@eth, SOL@sol, BTC@btc"),
  to: z.string().min(1).describe("Asset you want, same notation, e.g. NEAR, USDC@sol, ETH@base"),
  amount: z.string().regex(/^\d*\.?\d+$/).describe("Amount of the paying asset, in whole units"),
  recipient: z.string().min(2).describe("Receiving address on the destination chain"),
  refundTo: z.string().min(2).describe("Your address on the origin chain, used only if the swap cannot complete"),
  slippageBps: z.number().int().min(1).max(1000).optional(),
});
export type CrossChainSwapArgs = z.infer<typeof CrossChainSwapSchema>;

/** The parts of a base-swap response the swap flow uses. */
export interface BaseSwapQuote {
  router?: string;
  sell: { symbol: string; address: string; amount: string; amountBaseUnits: string };
  buy: { symbol: string; amount: string | null; minAmount: string | null };
  fees?: Record<string, unknown>;
  needsApproval: {
    token: string;
    spender: string;
    resetToZeroFirst?: boolean;
    currentAllowance?: string;
    resetTransaction?: { to: string; data: string; value: string };
    approveTransaction?: { to: string; data: string; value: string };
  } | null;
  insufficientBalance?: boolean;
  tokenSafety?: unknown;
  transaction: { chainId: number; to: string; data: string; value: string; gas: string | null };
  steps?: string[];
}

/** A call that gave no answer to use: what the API said, or why there was no response (status 0). */
const refused = (res: { status: number; body: { error?: string; message?: string } }) => ({
  error: res.status ? "swap_refused" : "request_failed",
  status: res.status,
  message: res.body.error || res.body.message || `HTTP ${res.status}`,
});

/** A GO or STOP answer, or an error: an answer without a decision must never look like one. */
function decided<T extends { decision: "GO" | "STOP" }>(body: unknown): T | { error: string; [k: string]: unknown } {
  const a = unwrap(body) as unknown as T;
  return a.decision === "GO" || a.decision === "STOP" ? a : { error: "bad_answer", message: "the answer holds no GO or STOP decision; nothing was checked" };
}

/**
 * Ask base-swap ($0.01 over x402) for a ready-to-sign Base swap for `taker`.
 * Returns the quote, or an { error } object an agent can read.
 */
export async function requestBaseSwap(
  args: BaseSwapArgs,
  taker: string,
  paidFetch: typeof fetch | null,
): Promise<BaseSwapQuote | { error: string; [k: string]: unknown }> {
  const p = BaseSwapSchema.parse(args);
  const qs = new URLSearchParams({ sell: p.sell, buy: p.buy, amount: p.amount, taker });
  if (p.slippageBps) qs.set("slippage", String(p.slippageBps));
  if (p.force) qs.set("force", "1");
  if (!paidFetch) {
    return {
      error: "payment_required",
      message:
        "base-swap costs $0.01 USDC per quote over x402 (settles on Base). Install @x402/fetch, @x402/core and @x402/evm " +
        "so the wallet can pay, or set enablePayment + evmPrivateKey.",
    };
  }
  const res = await ask(paidFetch, `${BASE_URL}/base-swap?${qs}`);
  if (res.status === 402) return { error: "payment_required", message: "The x402 payment did not go through. Does the wallet hold USDC on Base?" };
  if (!res.ok) return refused(res);
  const q = unwrap(res.body) as unknown as BaseSwapQuote;
  if (!q.transaction?.to) return { error: "no_transaction", message: "base-swap returned no transaction", body: res.body };
  return q;
}

/** A NEAR Intents cross-chain swap: a binding quote with a deposit address ($0.01 over x402). */
export async function requestCrossChainSwap(args: CrossChainSwapArgs, paidFetch: typeof fetch | null): Promise<string> {
  const p = CrossChainSwapSchema.parse(args);
  const qs = new URLSearchParams({ from: p.from, to: p.to, amount: p.amount, recipient: p.recipient, refundTo: p.refundTo });
  if (p.slippageBps) qs.set("slippage", String(p.slippageBps));
  if (!paidFetch) {
    return JSON.stringify({ error: "payment_required", message: "near-swap costs $0.01 USDC over x402 (settles on Base). Enable payment to get a binding quote." });
  }
  const res = await ask(paidFetch, `${BASE_URL}/near-swap?${qs}`);
  if (!res.ok) return JSON.stringify(res.status === 402 ? { ...refused(res), error: "payment_required" } : refused(res));
  return JSON.stringify({
    ...unwrap(res.body),
    next: "Send exactly the deposit amount to the deposit address before the deadline from your own wallet; track it with near-swap-status.",
  });
}

const APPROVE_SELECTOR = "0x095ea7b3";
/** ERC-20 approve(spender, amount) calldata, without a viem dependency. */
export function approveCalldata(spender: string, amount: bigint): `0x${string}` {
  const word = (hex: string) => hex.replace(/^0x/, "").toLowerCase().padStart(64, "0");
  return `${APPROVE_SELECTOR}${word(spender)}${word(amount.toString(16))}` as `0x${string}`;
}

/** 0x's AllowanceHolder: the same address on every chain we swap on. */
export const ALLOWANCE_HOLDER = "0x0000000000001ff3684f28c67538d4d072c22734";
/** Contracts a swap may target where LCX Liberty DEX serves (same addresses on those chains): 0x's AllowanceHolder, or LCX's router / fee contract. */
export const SWAP_TARGETS = new Set([
  "0x0000000000001ff3684f28c67538d4d072c22734", // 0x AllowanceHolder
  "0x0000000000b1ae06c96ab73ff4360d7aeaab56f0", // LCX Liberty DEX router
  "0xa21cc8129ac9ed88435c67b889f66c0279bf63ce", // LCX Liberty DEX fee contract
]);
const NATIVE_ETH = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

/**
 * Check a base-swap answer before the wallet signs it: it must target a known
 * swap contract, approve only that contract for the token sold, send ETH only
 * when selling ETH, and sell exactly the amount asked. Throws on any mismatch.
 */
export function assertSafeBaseSwap(q: BaseSwapQuote, requestedAmount: string, taker?: string, chainId = 8453): void {
  const chain = chainFromId(chainId);
  // Where LCX Liberty DEX is not deployed, only 0x's AllowanceHolder is a known target.
  const targets = chain && !EVM_SWAP_CHAINS[chain].lcx ? new Set([ALLOWANCE_HOLDER]) : SWAP_TARGETS;
  const to = q.transaction.to.toLowerCase();
  if (taker) {
    const t = taker.toLowerCase();
    const from = (q.transaction as { from?: string }).from;
    if (from && from.toLowerCase() !== t) throw new Error(`refusing: the swap was built for ${from}, not this wallet`);
    if (!q.transaction.data.toLowerCase().includes(t.slice(2))) throw new Error("refusing: the swap does not pay out to this wallet");
  }
  if (!targets.has(to)) throw new Error(`refusing: swap transaction targets ${q.transaction.to}, not a known swap contract`);
  if (!q.transaction.chainId || Number(q.transaction.chainId) !== chainId) throw new Error(`refusing: not a${chain === "arbitrum" || chain === "ethereum" || chain === "optimism" ? "n" : ""} ${chain ? EVM_SWAP_CHAINS[chain].name : `chain ${chainId}`} transaction`);
  if (q.needsApproval) {
    if (q.needsApproval.spender.toLowerCase() !== to) throw new Error(`refusing: approval spender ${q.needsApproval.spender} is not the swap contract`);
    if (q.needsApproval.token.toLowerCase() !== q.sell.address.toLowerCase()) throw new Error("refusing: approval is for a different token than the one sold");
  }
  const value = BigInt(q.transaction.value || "0");
  const sellingEth = q.sell.address.toLowerCase() === NATIVE_ETH;
  if (!sellingEth && value !== 0n) throw new Error("refusing: an ERC-20 sell must not send ETH");
  if (sellingEth && value !== BigInt(q.sell.amountBaseUnits)) throw new Error("refusing: ETH sent does not match the amount sold");
  const x = Number(q.sell.amount), y = Number(requestedAmount);
  if (!(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= Math.max(1e-9, Math.abs(y) * 1e-9))) {
    throw new Error(`refusing: quote sells ${q.sell.amount}, not the ${requestedAmount} requested`);
  }
}

/** Decimal string → base units, exact (no rounding); null if it has more decimals than the token. */
export function toBaseUnits(amount: string, decimals: number): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(amount.trim());
  if (!m) return null;
  const [, whole = "", frac = ""] = m;
  const f = frac.replace(/0+$/, "");
  if (f.length > decimals) return null;
  return BigInt((whole || "0") + f.padEnd(decimals, "0"));
}

const symbolKey = (s: string) => s.normalize("NFKD").replace(/₮/g, "T").replace(/[^a-z0-9]/gi, "").toUpperCase();

/**
 * The checks only the signing wallet can make, run after assertSafeBaseSwap: the token sold
 * is the one asked for, and the base units approved and sold are exactly the requested
 * amount at the token's on-chain decimals (the quote's amountBaseUnits is what gets approved).
 */
export function assertSellMatches(q: BaseSwapQuote, requestedSell: string, requestedAmount: string, decimals: number): void {
  const want = requestedSell.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(want)) {
    if (want.toLowerCase() !== q.sell.address.toLowerCase()) throw new Error(`refusing: the quote sells ${q.sell.address}, not ${want}`);
  } else if (symbolKey(want) !== symbolKey(q.sell.symbol)) {
    throw new Error(`refusing: the quote sells ${q.sell.symbol}, not ${want}`);
  }
  const units = toBaseUnits(requestedAmount, decimals);
  if (units === null) throw new Error(`refusing: ${requestedAmount} has more decimals than the token (${decimals})`);
  if (BigInt(q.sell.amountBaseUnits) !== units) throw new Error(`refusing: the quote approves/sells ${q.sell.amountBaseUnits} base units, not ${units}`);
}

// ---------------------------------------------------------------- safe swap

export const SafeSwapSchema = BaseSwapSchema.omit({ force: true }).extend({
  chain: z
    .enum(EVM_CHAIN_KEYS)
    .optional()
    .describe(
      "Chain to swap on: base (default), arbitrum, ethereum, optimism, bsc, polygon, avalanche, linea, unichain, sonic, scroll, berachain, worldchain or robinhood. Name tokens by symbol (the chain's majors: ETH/BNB/POL/AVAX/S/BERA, USDC, USDT, WETH, WBTC, DAI…) or a 0x address.",
    ),
  minVerdict: z.enum(["SAFE", "CAUTION", "UNKNOWN"]).optional().describe("Weakest verdict you accept on the token bought (default CAUTION: AVOID and UNKNOWN are refused)"),
  maxTradeUsd: z.number().positive().optional().describe("Largest trade in USD (known when selling a stablecoin)"),
  maxSlippageBps: z.number().int().min(1).max(1000).optional().describe("Largest slippage you accept, in bps"),
  maxGasPct: z.number().min(0.1).max(100).optional().describe("Refuse when estimated network gas exceeds this % of trade USD value (useful on Ethereum L1, e.g. 15)"),
  allowTokens: z.array(z.string()).optional().describe("Only trade these tokens (symbols or 0x addresses)"),
});
export type SafeSwapArgs = z.infer<typeof SafeSwapSchema>;

export interface SafeSwapAnswer {
  decision: "GO" | "STOP";
  reason: string;
  verdict?: unknown;
  checks?: unknown;
  quote?: BaseSwapQuote;
  bundleSimulation?: unknown;
  erc5792Batch?: unknown;
  mevProtection?: unknown;
  proof?: unknown;
  transaction: BaseSwapQuote["transaction"] | null;
}

/** Ask the chain's safe-swap ($0.04 over x402): verdict + policy + guarded best-route swap in one call. */
export async function requestSafeSwap(args: SafeSwapArgs, taker: string, paidFetch: typeof fetch | null): Promise<SafeSwapAnswer | { error: string; [k: string]: unknown }> {
  const p = SafeSwapSchema.parse(args);
  const qs = new URLSearchParams({ sell: p.sell, buy: p.buy, amount: p.amount, taker });
  if (p.slippageBps) qs.set("slippage", String(p.slippageBps));
  if (p.minVerdict) qs.set("minVerdict", p.minVerdict);
  if (p.maxTradeUsd) qs.set("maxTradeUsd", String(p.maxTradeUsd));
  if (p.maxSlippageBps) qs.set("maxSlippageBps", String(p.maxSlippageBps));
  if (p.maxGasPct !== undefined) qs.set("maxGasPct", String(p.maxGasPct));
  if (p.allowTokens?.length) qs.set("allowTokens", p.allowTokens.join(","));
  if (!paidFetch) return { error: "payment_required", message: "safe-swap costs $0.04 USDC per call over x402 (settles on Base)." };
  const res = await ask(paidFetch, `${BASE_URL}/${EVM_SWAP_CHAINS[p.chain ?? "base"].safeSwap}?${qs}`);
  if (res.status === 402) return { error: "payment_required", message: "The x402 payment did not go through. Does the wallet hold USDC on Base?" };
  if (!res.ok) return refused(res);
  return decided<SafeSwapAnswer>(res.body);
}

// ---------------------------------------------------------------- tokenized stocks

/** The LiFi Diamond on Base: the only contract a stock-safe-swap transaction may target. */
export const LIFI_DIAMOND = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae";

export const StockSafeSwapSchema = z.object({
  sell: z.string().min(1).describe("What you sell: USDC to buy a stock, or the stock ticker (NVDA, AAPL, GOOGL…) to sell it"),
  buy: z.string().min(1).describe("What you buy: a Coinbase tokenized stock ticker (NVDA, AAPL, GOOGL, META, MSFT…) or USDC when selling one"),
  amount: z.string().regex(/^\d*\.?\d+$/, "A positive decimal amount").describe("Amount of what you sell, in whole units"),
  notUsPerson: z
    .literal(true)
    .describe("Required: the person this agent trades for is NOT a US person. Tokenized stocks are not offered to US persons; never set this without that statement."),
  maxTradeUsd: z.number().positive().optional().describe("Largest trade in USD"),
  slippageBps: z.number().int().min(1).max(300).optional().describe("Max slippage in bps"),
  limitPrice: z.number().positive().optional().describe("Your limit in USD per share, on the worst fill: the most a buy pays, the least a sell receives"),
  maxPremiumBps: z.number().int().min(0).max(500).optional().describe("The most the worst fill may sit against the reference price, in bps"),
});
export type StockSafeSwapArgs = z.infer<typeof StockSafeSwapSchema>;

export interface StockSafeSwapAnswer {
  decision: "GO" | "STOP";
  reason: string;
  checks?: unknown;
  quote?: unknown;
  needsApproval?: { token: string; spender: string; amountBaseUnits: string } | null;
  transaction: { chainId: number; from: string; to: string; data: string; value: string; gas: string | null } | null;
}

/** Ask stock-safe-swap ($0.05 over x402): stock checks, price vs reference, a guarded LiFi transaction. Non-US only. */
export async function requestStockSafeSwap(args: StockSafeSwapArgs, taker: string, paidFetch: typeof fetch | null): Promise<StockSafeSwapAnswer | { error: string; [k: string]: unknown }> {
  const p = StockSafeSwapSchema.parse(args);
  const qs = new URLSearchParams({ sell: p.sell, buy: p.buy, amount: p.amount, taker, notUsPerson: "1" });
  if (p.maxTradeUsd) qs.set("maxTradeUsd", String(p.maxTradeUsd));
  if (p.slippageBps) qs.set("slippage", String(p.slippageBps));
  if (p.limitPrice) qs.set("limitPrice", String(p.limitPrice));
  if (p.maxPremiumBps !== undefined) qs.set("maxPremiumBps", String(p.maxPremiumBps));
  if (!paidFetch) return { error: "payment_required", message: "stock-safe-swap costs $0.05 USDC per call over x402 (settles on Base)." };
  const res = await ask(paidFetch, `${BASE_URL}/stock-safe-swap?${qs}`);
  if (res.status === 402) return { error: "payment_required", message: "The x402 payment did not go through. Does the wallet hold USDC on Base?" };
  if (!res.ok) return refused(res);
  return decided<StockSafeSwapAnswer>(res.body);
}

/**
 * Check a stock-safe-swap GO before the wallet signs it: built for this wallet,
 * pays out to it, on Base, only to the LiFi Diamond, no ETH, and an approval
 * only for the Diamond. Throws on any mismatch.
 */
export function assertSafeStockSwap(a: StockSafeSwapAnswer, taker: string): void {
  const tx = a.transaction;
  if (a.decision !== "GO" || !tx) throw new Error(`refusing: ${a.reason}`);
  const t = taker.toLowerCase();
  if (tx.from.toLowerCase() !== t) throw new Error(`refusing: the trade was built for ${tx.from}, not this wallet`);
  if (!tx.data.toLowerCase().includes(t.slice(2))) throw new Error("refusing: the trade does not pay out to this wallet");
  if (Number(tx.chainId) !== 8453) throw new Error("refusing: not a Base transaction");
  if (tx.to.toLowerCase() !== LIFI_DIAMOND) throw new Error(`refusing: the trade targets ${tx.to}, not the LiFi Diamond`);
  if (BigInt(tx.value || "0") !== 0n) throw new Error("refusing: the trade would also send ETH");
  if (a.needsApproval && a.needsApproval.spender.toLowerCase() !== LIFI_DIAMOND) throw new Error("refusing: the approval is for another spender");
}

/**
 * Check the approval of a stock trade before the wallet signs it: the token sold, for exactly
 * the amount asked, at that token's on-chain decimals. The answer names both, so without this
 * a wrong answer could get another token, or any amount of it, approved. Throws on a mismatch.
 */
export function assertStockApproval(ap: { token: string; amountBaseUnits: string }, requestedSell: string, requestedAmount: string, decimals: number): void {
  const want = requestedSell.trim().toLowerCase();
  const token = ap.token.toLowerCase();
  const usdc = USDC_BASE.toLowerCase();
  const ok = /^0x[0-9a-f]{40}$/.test(want) ? token === want : want === "usdc" ? token === usdc : token !== usdc;
  if (!ok) throw new Error(`refusing: the approval is for ${ap.token}, not the ${requestedSell} sold`);
  const units = toBaseUnits(requestedAmount, decimals);
  if (units === null) throw new Error(`refusing: ${requestedAmount} has more decimals than the token (${decimals})`);
  if (BigInt(ap.amountBaseUnits) !== units) throw new Error(`refusing: the approval is for ${ap.amountBaseUnits} base units, not ${units}`);
}
