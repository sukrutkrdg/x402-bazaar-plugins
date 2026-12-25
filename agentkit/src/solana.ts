/**
 * Solana safe swap for AgentKit: pay x402 Bazaar's sol-safe-swap in USDC on Solana,
 * then check the returned Jupiter transaction here, in the wallet, before it is signed.
 *
 * The server already guards the transaction; this is the second, independent check, so a
 * compromised or buggy server still cannot get a wallet to sign something it did not ask for.
 * Every rule mirrors 402.com.tr's own guard (src/lib/sol-safe-swap.ts), and anything this code
 * cannot read with certainty is refused.
 */
import { PublicKey, VersionedTransaction, type Connection } from "@solana/web3.js";
import { z } from "zod";
import { BASE_URL, DEFAULT_MAX_PRICE_USD } from "./core.js";

export const SOLANA_NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
/** x402 Bazaar's Solana payout wallet: the only payee a Solana payment is signed for. */
export const SOLANA_PAY_TO = "4au4N67H9KpfqgPC5yEu15Ac6weHJVNnkRQnW7sucgHX";

export const SOL_MAJORS: Record<string, { mint: string; decimals: number }> = {
  SOL: { mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
};

const JUP_V6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const SYSTEM = "11111111111111111111111111111111";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const ALLOWED_PROGRAMS = new Set([JUP_V6, COMPUTE_BUDGET, SYSTEM, TOKEN_PROGRAM, TOKEN_2022, ATA_PROGRAM]);
/** Most priority fee a swap may carry: 0.005 SOL (the server asks Jupiter for at most 0.002). */
const MAX_PRIORITY_LAMPORTS = 5_000_000n;
const MAX_COMPUTE_UNITS = 1_400_000n;
/** Most platform fee a route may carry: x402 Bazaar charges 30 bps; anything above 100 is refused. */
const MAX_PLATFORM_FEE_BPS = 100;

/**
 * Jupiter v6 ExactIn routes, by Anchor discriminator: where the output is paid (and `route`'s
 * optional override destination) and the platform fee account. Any other Jupiter instruction is refused.
 */
const JUP_ROUTES: Record<string, { name: string; destination: number; override?: number; feeAccount: number }> = {
  e517cb977ae3ad2a: { name: "route", destination: 3, override: 4, feeAccount: 6 },
  c1209b3341d69c81: { name: "sharedAccountsRoute", destination: 6, feeAccount: 9 },
};

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const SolSafeSwapSchema = z
  .object({
    sell: z.string().min(1).describe("Token to sell: SOL, USDC, USDT or an SPL mint address"),
    buy: z.string().min(1).describe("Token to buy: SOL, USDC, USDT or an SPL mint address"),
    amount: z.string().regex(/^\d*\.?\d+$/).describe("Amount to sell in whole tokens (10 = 10 USDC, not base units)"),
    minVerdict: z.enum(["SAFE", "CAUTION", "UNKNOWN"]).optional().describe("Weakest verdict accepted for the token bought (default CAUTION)"),
    maxTradeUsd: z.number().positive().optional().describe("Refuse trades above this USD size (known when selling USDC or USDT)"),
    maxSlippageBps: z.number().int().positive().optional().describe("Refuse if the slippage is above this, in bps"),
    slippageBps: z.number().int().min(1).max(1000).optional().describe("Slippage to ask for, in bps (default 100)"),
    allowTokens: z.string().optional().describe("Only these tokens, comma-separated symbols or mints"),
  })
  .strict();
export type SolSafeSwapArgs = z.infer<typeof SolSafeSwapSchema>;

export interface SolSafeSwapAnswer {
  decision: "GO" | "STOP";
  reason: string;
  verdict?: unknown;
  checks?: Array<{ rule: string; ok: boolean; detail: string }>;
  quote?: { sellAmount: string; buyAmount: string; minBuyAmount: string; router: string } | null;
  transaction: { encoding: string; versioned: boolean; data: string; lastValidBlockHeight: number | null } | null;
}

/** The associated token account of owner for mint, under the given token program. */
export function ataOf(owner: string, mint: string, program = TOKEN_PROGRAM): string {
  const [ata] = PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBuffer(), new PublicKey(program).toBuffer(), new PublicKey(mint).toBuffer()],
    new PublicKey(ATA_PROGRAM),
  );
  return ata.toBase58();
}

/** A symbol or mint → its mint, and its decimals when it is a major. */
export function resolveSolToken(t: string): { mint: string; decimals: number | null; symbol: string | null } {
  const q = t.trim();
  const major = SOL_MAJORS[q.toUpperCase()];
  if (major) return { mint: major.mint, decimals: major.decimals, symbol: q.toUpperCase() };
  const hit = Object.entries(SOL_MAJORS).find(([, v]) => v.mint === q);
  if (hit) return { mint: q, decimals: hit[1].decimals, symbol: hit[0] };
  if (!BASE58.test(q)) throw new Error(`${q} is not SOL, USDC, USDT or a Solana mint address`);
  return { mint: q, decimals: null, symbol: null };
}

export interface SolGuardExpect {
  /** The wallet that signs: it must pay the fee and own every account the swap touches outside the route. */
  taker: string;
  /** The mint sold and the mint bought. */
  sellMint: string;
  buyMint: string;
  /** Exactly what the route must sell, in base units. */
  inAmount: bigint;
  /** Most slippage the route may allow, in bps. */
  maxSlippageBps: number;
}

export interface GuardCheck {
  rule: string;
  ok: boolean;
  detail: string;
}

const hex = (b: Uint8Array, from: number, to: number) => Buffer.from(b.subarray(from, to)).toString("hex");
const u64 = (b: Uint8Array, at: number) => Buffer.from(b.subarray(at, at + 8)).readBigUInt64LE(0);

/**
 * Decode an unsigned Jupiter versioned transaction and check it instruction by instruction.
 * Returns every check; the swap may be signed only if all of them pass.
 */
export function guardSolanaSwap(b64: string, e: SolGuardExpect): GuardCheck[] {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  const msg = tx.message;
  const keys = msg.staticAccountKeys.map((k) => k.toBase58());
  const ixs = msg.compiledInstructions;
  const programs = ixs.map((ix) => keys[ix.programIdIndex] ?? "(lookup)");
  const foreign = [...new Set(programs.filter((p) => !ALLOWED_PROGRAMS.has(p)))];
  // A static account at a position of an instruction; null when missing or behind a lookup table.
  const acct = (ix: (typeof ixs)[number], pos: number): string | null => {
    const i = ix.accountKeyIndexes[pos];
    return i !== undefined && i < keys.length ? keys[i] : null;
  };

  const wsolAta = ataOf(e.taker, SOL_MAJORS.SOL.mint);
  const payout =
    e.buyMint === SOL_MAJORS.SOL.mint ? [wsolAta, e.taker] : [ataOf(e.taker, e.buyMint), ataOf(e.taker, e.buyMint, TOKEN_2022)];
  const feeAccount = ataOf(SOLANA_PAY_TO, SOL_MAJORS.USDC.mint);

  const refused: string[] = [];
  let cuLimit: bigint | null = null;
  let cuPrice = 0n;
  const routes: { ix: (typeof ixs)[number]; spec: (typeof JUP_ROUTES)[string] }[] = [];
  ixs.forEach((ix, n) => {
    const program = programs[n];
    const data = ix.data;
    const where = `instruction ${n + 1}`;
    if (program === COMPUTE_BUDGET) {
      const tag = data.length ? data[0] : -1;
      if (tag === 2 && data.length >= 5) cuLimit = BigInt(Buffer.from(data.subarray(1, 5)).readUInt32LE(0));
      else if (tag === 3 && data.length >= 9) cuPrice = u64(data, 1);
      else if (tag !== 1 && tag !== 4) refused.push(`${where}: compute-budget instruction ${tag}`);
      return;
    }
    if (program === SYSTEM) {
      const tag = data.length >= 4 ? Buffer.from(data.subarray(0, 4)).readUInt32LE(0) : -1;
      if (tag !== 2) return void refused.push(`${where}: System instruction ${tag}`);
      if (acct(ix, 0) !== e.taker || acct(ix, 1) !== wsolAta) refused.push(`${where}: SOL transfer not into your own wSOL account`);
      return;
    }
    if (program === TOKEN_PROGRAM || program === TOKEN_2022) {
      const tag = data.length ? data[0] : -1;
      if (tag === 17) return; // SyncNative
      if (tag === 9) {
        if (acct(ix, 1) !== e.taker || acct(ix, 2) !== e.taker) refused.push(`${where}: CloseAccount does not return the rent to you`);
        return;
      }
      return void refused.push(`${where}: token instruction ${tag} at the top level`);
    }
    if (program === ATA_PROGRAM) {
      const tag = data.length ? data[0] : 0;
      if (tag !== 0 && tag !== 1) return void refused.push(`${where}: associated-token instruction ${tag}`);
      if (acct(ix, 0) !== e.taker || acct(ix, 2) !== e.taker) refused.push(`${where}: creates a token account that is not yours`);
      return;
    }
    if (program === JUP_V6) {
      const spec = data.length >= 8 ? JUP_ROUTES[hex(data, 0, 8)] : undefined;
      if (!spec) return void refused.push(`${where}: Jupiter instruction is not an ExactIn route`);
      routes.push({ ix, spec });
    }
  });

  const lamports = (cuPrice * (cuLimit ?? MAX_COMPUTE_UNITS) + 999_999n) / 1_000_000n;
  const checks: GuardCheck[] = [
    { rule: "you pay the fee", ok: keys[0] === e.taker, detail: `fee payer ${keys[0]}` },
    { rule: "you are the only signer", ok: msg.header.numRequiredSignatures === 1, detail: `${msg.header.numRequiredSignatures} signer(s)` },
    { rule: "only Jupiter and system programs", ok: foreign.length === 0, detail: foreign.length ? `unexpected: ${foreign.join(", ")}` : "all known" },
    { rule: "no transfers, approvals or authority changes outside the route", ok: refused.length === 0, detail: refused.join("; ") || "ok" },
    { rule: "priority fee at most 0.005 SOL", ok: lamports <= MAX_PRIORITY_LAMPORTS, detail: `${lamports} lamports` },
    { rule: "calls Jupiter once", ok: routes.length === 1, detail: `${routes.length} route instruction(s)` },
  ];
  if (routes.length !== 1) return checks;

  const { ix, spec } = routes[0];
  const overrideHidden = spec.override !== undefined && ix.accountKeyIndexes[spec.override] !== undefined && acct(ix, spec.override) === null;
  const override = spec.override !== undefined ? acct(ix, spec.override) : null;
  const dest = overrideHidden ? null : override && override !== JUP_V6 ? override : acct(ix, spec.destination);
  checks.push({
    rule: "output lands in your own token account",
    ok: dest !== null && payout.includes(dest),
    detail: dest === null ? "destination unreadable (lookup table)" : dest,
  });

  const data = ix.data;
  if (data.length < 8 + 19) {
    checks.push({ rule: "route amounts readable", ok: false, detail: "route instruction too short" });
    return checks;
  }
  // Both route layouts end with: in_amount u64, quoted_out_amount u64, slippage_bps u16, platform_fee_bps u8.
  const t = data.length - 19;
  const inAmt = u64(data, t);
  const slip = Buffer.from(data.subarray(t + 16, t + 18)).readUInt16LE(0);
  const fee = data[t + 18];
  checks.push(
    { rule: "sells exactly the amount asked", ok: inAmt === e.inAmount, detail: `route sells ${inAmt} base units, asked ${e.inAmount}` },
    { rule: `slippage at most ${e.maxSlippageBps} bps`, ok: slip <= e.maxSlippageBps, detail: `${slip} bps` },
    { rule: `platform fee at most ${MAX_PLATFORM_FEE_BPS} bps`, ok: fee <= MAX_PLATFORM_FEE_BPS, detail: `${fee} bps` },
  );
  if (fee > 0) {
    const fa = acct(ix, spec.feeAccount);
    checks.push({ rule: "platform fee goes to x402 Bazaar", ok: fa === feeAccount, detail: `fee account ${fa ?? "(unreadable)"}` });
  }
  return checks;
}

/**
 * x402 payment policy for Solana: only USDC on Solana mainnet, only to x402 Bazaar's
 * Solana wallet, at or under the cap. Anything else is never signed.
 */
export function solPayPolicy(maxPriceUsd: number = DEFAULT_MAX_PRICE_USD) {
  const cap = BigInt(Math.round(maxPriceUsd * 1e6));
  return (_version: number, requirements: Array<Record<string, unknown>>) =>
    (requirements || []).filter((r) => {
      try {
        const amount = BigInt(String(r.amount ?? r.maxAmountRequired ?? "-1"));
        return r.network === SOLANA_NETWORK && r.asset === SOL_MAJORS.USDC.mint && r.payTo === SOLANA_PAY_TO && amount >= 0n && amount <= cap;
      } catch {
        return false;
      }
    });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dynImport = (m: string): Promise<any> => import(m);

/** An x402-paying fetch for a Solana signer (USDC on Solana), or null if the x402 packages are missing. */
export async function paidFetchForSvmSigner(signer: unknown, maxPriceUsd: number = DEFAULT_MAX_PRICE_USD, rpcUrl?: string): Promise<typeof fetch | null> {
  try {
    const [fetchMod, coreMod, svmMod] = await Promise.all([dynImport("@x402/fetch"), dynImport("@x402/core/client"), dynImport("@x402/svm/exact/client")]);
    const client = new coreMod.x402Client();
    client.register("solana:*", new svmMod.ExactSvmScheme(signer, rpcUrl ? { rpcUrl } : undefined));
    client.registerPolicy(solPayPolicy(maxPriceUsd));
    return fetchMod.wrapFetchWithPayment(fetch, client) as typeof fetch;
  } catch {
    return null;
  }
}

/** Ask sol-safe-swap ($0.04): verdict + policy + a guarded Jupiter transaction for the taker. */
export async function requestSolSafeSwap(
  args: SolSafeSwapArgs,
  taker: string,
  paidFetch: typeof fetch | null,
): Promise<SolSafeSwapAnswer | { error: string; [k: string]: unknown }> {
  const p = SolSafeSwapSchema.parse(args);
  if (!paidFetch) return { error: "payment_required", message: "sol-safe-swap costs $0.04 USDC per call over x402; install @x402/fetch, @x402/core and @x402/svm." };
  const qs = new URLSearchParams({ sell: p.sell, buy: p.buy, amount: p.amount, taker });
  if (p.minVerdict) qs.set("minVerdict", p.minVerdict);
  if (p.maxTradeUsd !== undefined) qs.set("maxTradeUsd", String(p.maxTradeUsd));
  if (p.maxSlippageBps !== undefined) qs.set("maxSlippageBps", String(p.maxSlippageBps));
  if (p.slippageBps !== undefined) qs.set("slippage", String(p.slippageBps));
  if (p.allowTokens) qs.set("allowTokens", p.allowTokens);
  const res = await paidFetch(`${BASE_URL}/sol-safe-swap?${qs}`, { method: "GET" });
  const body = (await res.json().catch(() => null)) as { data?: SolSafeSwapAnswer } & Partial<SolSafeSwapAnswer> | null;
  if (!res.ok || !body) return { error: "request_failed", status: res.status, message: (body as { error?: string } | null)?.error ?? `HTTP ${res.status}` };
  const a = (body.data ?? body) as SolSafeSwapAnswer;
  if (a.decision !== "GO" && a.decision !== "STOP") return { error: "bad_answer", message: "sol-safe-swap returned no decision" };
  return a;
}

/** The decimals of the mint sold: majors from the table, anything else read from the chain. */
export async function sellDecimals(connection: Pick<Connection, "getTokenSupply">, token: { mint: string; decimals: number | null }): Promise<number> {
  if (token.decimals !== null) return token.decimals;
  const s = await connection.getTokenSupply(new PublicKey(token.mint));
  return s.value.decimals;
}
