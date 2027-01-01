/**
 * Safe-swap check for ElizaOS: ask x402 Bazaar's safe-swap for the chain (verdict on the token
 * bought + your rules + a guarded route) and get GO or STOP with every check. This plugin holds no
 * keys and signs nothing: on GO the unsigned transaction is handed back in the action result for
 * the agent's own wallet plugin to sign, after the EVM checks below pass.
 */
import { BASE_URL, chainFromText, type Chain } from "./core.js";
import { boundedFetch, cleanAnswer, readJson, unwrap } from "./http.js";

export const SAFE_SWAP_ENDPOINTS: Record<Chain, string> = {
  base: "safe-swap", arbitrum: "arb-safe-swap", ethereum: "eth-safe-swap", optimism: "op-safe-swap", bsc: "bsc-safe-swap",
  polygon: "polygon-safe-swap", avalanche: "avax-safe-swap", linea: "linea-safe-swap", unichain: "unichain-safe-swap",
  sonic: "sonic-safe-swap", scroll: "scroll-safe-swap", berachain: "bera-safe-swap", worldchain: "world-safe-swap",
  robinhood: "rh-safe-swap", solana: "sol-safe-swap",
};

export const EVM_CHAIN_IDS: Partial<Record<Chain, number>> = {
  base: 8453, arbitrum: 42161, ethereum: 1, optimism: 10, bsc: 56, polygon: 137, avalanche: 43114, linea: 59144,
  unichain: 130, sonic: 146, scroll: 534352, berachain: 80094, worldchain: 480, robinhood: 4663,
};

const ALLOWANCE_HOLDER = "0x0000000000001ff3684f28c67538d4d072c22734";
const LCX_ROUTER = "0x0000000000b1ae06c96ab73ff4360d7aeaab56f0";
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const LCX_CHAINS = new Set<Chain>(["base", "arbitrum", "ethereum", "optimism"]);

export interface SwapRequest {
  amount: string;
  sell: string;
  buy: string;
  chain: Chain;
}

const TOKEN = String.raw`(0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}|[A-Za-z][A-Za-z0-9.]{0,11})`;
const SWAP_RE = new RegExp(String.raw`\b(?:swap|sell|trade|convert)\s+(\d*\.?\d+)\s+${TOKEN}\s+(?:for|to|into)\s+${TOKEN}`, "i");
const BUY_RE = new RegExp(String.raw`\bbuy\s+${TOKEN}\s+(?:with|for|using)\s+(\d*\.?\d+)\s+${TOKEN}`, "i");

/**
 * The swap a message asks for: "swap 10 USDC for 0x… on Arbitrum", "sell 0.5 SOL for USDC",
 * "buy 0x… with 25 USDC". The chain is the one named; otherwise Solana for base58 tokens, else Base.
 */
export function swapFromText(text: string): SwapRequest | null {
  let amount: string, sell: string, buy: string;
  const s = SWAP_RE.exec(text);
  const b = s ? null : BUY_RE.exec(text);
  if (s) [, amount, sell, buy] = s;
  else if (b) [, buy, amount, sell] = b;
  else return null;
  if (!(Number(amount) > 0)) return null;
  const named = chainFromText(text);
  const base58 = (t: string) => !t.startsWith("0x") && t.length >= 32;
  const chain: Chain = named ?? (base58(sell) || base58(buy) || /^sol$/i.test(sell) || /^sol$/i.test(buy) ? "solana" : "base");
  return { amount, sell, buy, chain };
}

export interface SafeSwapAnswer {
  decision: "GO" | "STOP";
  reason: string;
  verdict?: { verdict?: string; confidence?: string } | null;
  checks?: Array<{ rule: string; ok: boolean; detail: string }>;
  quote?: Record<string, unknown> | null;
  transaction?: Record<string, unknown> | null;
  freeTier?: boolean;
  [k: string]: unknown;
}

/** Why an EVM GO transaction must not be signed, or null. Mirrors the LangChain and AgentKit checks. */
export function evmSwapProblem(a: SafeSwapAnswer, chain: Chain, sell: string, amount: string, taker: string): string | null {
  const tx = (a.transaction ?? {}) as Record<string, unknown>;
  const q = (a.quote ?? {}) as Record<string, unknown>;
  const to = String(tx.to ?? "").toLowerCase();
  const allowed = LCX_CHAINS.has(chain) ? [ALLOWANCE_HOLDER, LCX_ROUTER] : [ALLOWANCE_HOLDER];
  if (!allowed.includes(to)) return `transaction targets ${tx.to}, not a known swap contract on ${chain}`;
  if (Number(tx.chainId) !== EVM_CHAIN_IDS[chain]) return `transaction is for chain ${tx.chainId}, not ${chain}`;
  if (String(tx.from ?? taker).toLowerCase() !== taker.toLowerCase()) return `transaction was built for ${tx.from}, not ${taker}`;
  const qs = (q.sell ?? {}) as Record<string, unknown>;
  const sellAddr = String(qs.address ?? "").toLowerCase();
  if (sell.toLowerCase().startsWith("0x") && sell.toLowerCase() !== sellAddr) return `quote sells ${qs.address}, not ${sell}`;
  const sold = Number(qs.amount);
  if (!Number.isFinite(sold) || Math.abs(sold - Number(amount)) > Math.max(1e-9, Math.abs(Number(amount)) * 1e-9)) return `quote sells ${qs.amount}, not ${amount}`;
  let value: bigint;
  try {
    value = BigInt(String(tx.value ?? "0"));
  } catch {
    return "unreadable native value";
  }
  if (sellAddr === NATIVE) {
    if (String(value) !== String(qs.amountBaseUnits ?? "-1")) return "native value sent does not match the amount sold";
  } else if (value !== 0n) return "an ERC-20 sell must not send native value";
  const appr = q.needsApproval as Record<string, unknown> | undefined;
  if (appr) {
    if (String(appr.spender ?? "").toLowerCase() !== to) return "approval spender is not the swap contract";
    if (String(appr.token ?? "").toLowerCase() !== sellAddr) return "approval is for a different token than the one sold";
  }
  return null;
}

/** Ask the chain's safe-swap (uses x-credit-token when configured, otherwise the free daily tier). */
export async function requestSafeSwap(req: SwapRequest, taker: string, creditToken?: string): Promise<SafeSwapAnswer> {
  const envTok = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.X402_CREDIT_TOKEN;
  const tok = (creditToken ?? envTok)?.trim();
  const qs = new URLSearchParams({ sell: req.sell, buy: req.buy, amount: req.amount, taker });
  if (!tok) qs.set("free", "1");
  const res = await boundedFetch(`${BASE_URL}/${SAFE_SWAP_ENDPOINTS[req.chain]}?${qs}`, {
    method: "GET",
    ...(tok ? { headers: { "x-credit-token": tok } } : {}),
  });
  if (res.status === 402) {
    throw new Error("the free daily safe-swap call is used up (1 per day per IP). Set X402_CREDIT_TOKEN or pay $0.04 over x402 with x402-bazaar-agentkit / x402-bazaar-mcp");
  }
  const json = cleanAnswer(await readJson(res).catch(() => null)) as { error?: string } | null;
  if (!res.ok || !json) throw new Error(json?.error ?? `x402 Bazaar request failed (${res.status})`);
  const a = unwrap(json) as unknown as SafeSwapAnswer;
  if (a.decision !== "GO" && a.decision !== "STOP") throw new Error("safe-swap returned no decision (free-tier preview?); try again tomorrow or pay per call");
  return a;
}
