/**
 * Framework-agnostic core for the x402 Bazaar token-verdict (ElizaOS plugin).
 * Uses the free daily tier (1 call/day per IP, no wallet) — reliable and
 * zero-config. For per-call paid x402 use the AgentKit provider
 * (`x402-bazaar-agentkit`) or the x402 Bazaar MCP server.
 */

export const BASE_URL = "https://402.com.tr/api/x402";
export const TOKEN_VERDICT_URL = `${BASE_URL}/token-verdict`; // back-compat
export type Chain = "base" | "arbitrum" | "ethereum" | "optimism" | "bsc" | "polygon" | "avalanche" | "linea" | "unichain" | "sonic" | "scroll" | "berachain" | "worldchain" | "robinhood" | "solana";
/** token-verdict endpoint + token param per chain. All settle in USDC on Base. */
export const CHAIN_ENDPOINTS: Record<Chain, { endpoint: string; param: string }> = {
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
};

/**
 * Chain names as people write them, most specific first. Short or ambiguous words
 * (eth, op, sol, arb, avax, bera, bnb, matic) count only after "on", so "swap ETH
 * for 0x…" is not read as Ethereum.
 */
const CHAIN_WORDS: [RegExp, Chain][] = [
  [/\brobinhood( chain)?\b/i, "robinhood"],
  [/\bworld ?chain\b/i, "worldchain"],
  [/\bberachain\b/i, "berachain"],
  [/\barbitrum\b/i, "arbitrum"],
  [/\bethereum\b|\beth(?:ereum)? mainnet\b/i, "ethereum"],
  [/\boptimism\b/i, "optimism"],
  [/\bbnb ?chain\b|\bbinance smart chain\b|\bbsc\b/i, "bsc"],
  [/\bpolygon\b/i, "polygon"],
  [/\bavalanche\b/i, "avalanche"],
  [/\blinea\b/i, "linea"],
  [/\bunichain\b/i, "unichain"],
  [/\bon sonic\b|\bsonic chain\b/i, "sonic"],
  [/\bon scroll\b|\bscroll chain\b/i, "scroll"],
  [/\bsolana\b/i, "solana"],
  [/\bon (?:eth)\b/i, "ethereum"],
  [/\bon op\b/i, "optimism"],
  [/\bon arb\b/i, "arbitrum"],
  [/\bon (?:bnb|binance)\b/i, "bsc"],
  [/\bon matic\b/i, "polygon"],
  [/\bon avax\b/i, "avalanche"],
  [/\bon bera\b/i, "berachain"],
  [/\bon world\b/i, "worldchain"],
  [/\bon sol\b/i, "solana"],
  [/\bbase\b/i, "base"],
];

/** The chain a message names, or null. The earliest mention wins. */
export function chainFromText(text: string): Chain | null {
  let best: { at: number; chain: Chain } | null = null;
  for (const [re, chain] of CHAIN_WORDS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { at: m.index, chain };
  }
  return best?.chain ?? null;
}

const EVM_ADDRESS_RE = /0x[a-fA-F0-9]{40}/;
const SOLANA_MINT_RE = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/;

/**
 * The token and chain a message asks about: an EVM 0x… address (on the chain the
 * message names, Base by default; a Solana mention with an 0x address is ignored)
 * or a Solana base58 mint.
 */
export function tokenFromText(text: string): { address: string; chain: Chain } | null {
  const evm = text.match(EVM_ADDRESS_RE)?.[0];
  if (evm) {
    const named = chainFromText(text);
    return { address: evm, chain: named && named !== "solana" ? named : "base" };
  }
  const mint = text.match(SOLANA_MINT_RE)?.[0];
  return mint ? { address: mint, chain: "solana" } : null;
}

export interface TokenVerdict {
  address: string;
  verdict: "SAFE" | "CAUTION" | "AVOID" | "UNKNOWN";
  confidence: string;
  headline: string;
  reasons: string[];
  recommendedMaxSizeUsd?: number | null;
  cardUrl?: string;
  [k: string]: unknown;
}

/**
 * Fetch a token-verdict.
 *
 * @param address - An EVM 0x… token address, or a Solana base58 mint.
 * @param amountUsd - Optional intended trade size in USD.
 * @returns The parsed verdict.
 */
export async function getTokenVerdict(address: string, amountUsd?: number, chain?: Chain, creditToken?: string): Promise<TokenVerdict> {
  // Default base; a base58 (non-0x) token implies Solana.
  const c: Chain = chain ?? (address.startsWith("0x") ? "base" : "solana");
  const { endpoint, param } = CHAIN_ENDPOINTS[c];
  const envTok = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.X402_CREDIT_TOKEN;
  const tok = (creditToken ?? envTok)?.trim();
  const qs = new URLSearchParams({ [param]: address });
  if (!tok) qs.set("free", "1");
  if (amountUsd != null) qs.set("amountUsd", String(amountUsd));
  const res = await fetch(`${BASE_URL}/${endpoint}?${qs.toString()}`, {
    method: "GET",
    ...(tok ? { headers: { "x-credit-token": tok }, redirect: "error" as const } : {}),
  });
  if (res.status === 402) {
    throw new Error("the free daily call for this check is used up (1 per day per IP). Set X402_CREDIT_TOKEN or pay $0.03 over x402 with x402-bazaar-agentkit / x402-bazaar-mcp");
  }
  if (!res.ok) throw new Error(`x402 Bazaar request failed (${res.status})`);
  const json = (await res.json()) as { data?: TokenVerdict } & TokenVerdict;
  return (json.data ?? json) as TokenVerdict;
}
