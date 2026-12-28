import type {
  Action,
  ActionResult,
  HandlerCallback,
  IAgentRuntime,
  Memory,
  Plugin,
  State,
} from "@elizaos/core";
import { getTokenVerdict, tokenFromText } from "./core.js";
import { evmSwapProblem, requestSafeSwap, swapFromText } from "./swap.js";

export * from "./core.js";
export * from "./swap.js";

const CHAIN_NAMES: Record<string, string> = {
  base: "Base", arbitrum: "Arbitrum", ethereum: "Ethereum", optimism: "Optimism", bsc: "BNB Chain", polygon: "Polygon",
  avalanche: "Avalanche", linea: "Linea", unichain: "Unichain", sonic: "Sonic", scroll: "Scroll", berachain: "Berachain",
  worldchain: "World Chain", robinhood: "Robinhood Chain", solana: "Solana",
};

/**
 * ElizaOS action: pre-trade token safety verdict on Base, 12 more EVM chains or Solana.
 */
export const tokenVerdictAction: Action = {
  name: "TOKEN_VERDICT_CHECK",
  similes: ["CHECK_TOKEN", "TOKEN_SAFETY", "RUG_CHECK", "HONEYPOT_CHECK", "IS_TOKEN_SAFE"],
  description:
    "Pre-trade safety check for a token on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, " +
    "Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana: returns a SAFE / " +
    "CAUTION / AVOID / UNKNOWN verdict with the reasons and a recommended max position size. Use when " +
    "the user asks whether a token (0x… address, or a Solana mint) is safe to buy, or before buying or " +
    "approving one. Name the chain in the message (e.g. 'on Arbitrum'); 0x addresses default to Base.",

  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> =>
    tokenFromText(message?.content?.text ?? "") !== null,

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state?: State,
    _options?: unknown,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    const text = message?.content?.text ?? "";
    const token = tokenFromText(text);

    if (!token) {
      const msg = "Please provide a token address to check: a 0x… address (say which chain, e.g. 'on Arbitrum'; Base by default) or a Solana mint.";
      await callback?.({ text: msg });
      return { success: false, text: msg };
    }

    try {
      const creditRaw = runtime?.getSetting?.("X402_CREDIT_TOKEN");
      const creditToken = typeof creditRaw === "string" && creditRaw.trim() ? creditRaw.trim() : undefined;
      const v = await getTokenVerdict(token.address, undefined, token.chain, creditToken);
      const reasons = (v.reasons ?? [])
        .slice(0, 3)
        .map(r => `• ${r}`)
        .join("\n");
      const size =
        typeof v.recommendedMaxSizeUsd === "number"
          ? `\nMax safe size: $${v.recommendedMaxSizeUsd.toLocaleString("en-US")}`
          : "";
      const out = `${CHAIN_NAMES[token.chain]}: ${v.verdict} (${v.confidence} confidence) — ${v.headline}${reasons ? `\n${reasons}` : ""}${size}`;
      await callback?.({ text: out });
      return { success: true, text: out, userFacingText: out };
    } catch (e) {
      const msg = `Could not check that token: ${e instanceof Error ? e.message : String(e)}`;
      await callback?.({ text: msg });
      return { success: false, text: msg };
    }
  },

  examples: [],
};

/**
 * ElizaOS action: check a swap before making it. GO or STOP from x402 Bazaar's safe-swap for the
 * chain, with every check. Signs nothing: on GO the unsigned transaction is in the result's data.
 */
export const safeSwapCheckAction: Action = {
  name: "SAFE_SWAP_CHECK",
  similes: ["SAFE_SWAP", "CHECK_SWAP", "SWAP_SAFELY", "IS_THIS_SWAP_SAFE"],
  description:
    "Check a swap before making it, on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, " +
    "Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana: x402 Bazaar runs the token verdict on what is bought, " +
    "applies the default rules (refuses AVOID, refuses a token whose owner can still block selling) and answers GO with a " +
    "guarded best-route transaction (0x/LCX on EVM, Jupiter on Solana) or STOP with the failed check. Use when the user asks to " +
    "swap, buy or sell a token, e.g. 'swap 10 USDC for 0x… on Arbitrum'. This plugin signs nothing: on GO the unsigned " +
    "transaction is returned in the result data for the wallet plugin to sign. Needs the wallet address in the " +
    "X402_BAZAAR_EVM_WALLET or X402_BAZAAR_SOLANA_WALLET setting.",

  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> => swapFromText(message?.content?.text ?? "") !== null,

  handler: async (runtime: IAgentRuntime, message: Memory, _state?: State, _options?: unknown, callback?: HandlerCallback): Promise<ActionResult> => {
    const reply = async (text: string, success: boolean, data?: Record<string, unknown>): Promise<ActionResult> => {
      await callback?.({ text });
      return { success, text, ...(data ? { data: JSON.parse(JSON.stringify(data)) as ActionResult["data"] } : {}) };
    };
    const req = swapFromText(message?.content?.text ?? "");
    if (!req) return reply("Tell me the swap like: swap 10 USDC for 0x… on Arbitrum.", false);
    const setting = (k: string) => {
      const v = runtime.getSetting?.(k);
      return typeof v === "string" && v.trim() ? v.trim() : null;
    };
    const taker = req.chain === "solana" ? setting("X402_BAZAAR_SOLANA_WALLET") ?? setting("SOLANA_PUBLIC_KEY") : setting("X402_BAZAAR_EVM_WALLET");
    const valid = req.chain === "solana" ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[a-fA-F0-9]{40}$/;
    if (!taker || !valid.test(taker)) {
      return reply(`Set ${req.chain === "solana" ? "X402_BAZAAR_SOLANA_WALLET" : "X402_BAZAAR_EVM_WALLET"} to the wallet address that will sign the swap.`, false);
    }
    try {
      const a = await requestSafeSwap(req, taker, setting("X402_CREDIT_TOKEN") ?? undefined);
      const chainName = CHAIN_NAMES[req.chain];
      const v = a.verdict?.verdict ? ` · verdict ${a.verdict.verdict}` : "";
      if (a.decision !== "GO") {
        const failed = (a.checks ?? []).filter((c) => !c.ok).slice(0, 3).map((c) => `• ${c.rule}: ${c.detail}`).join("\n");
        return reply(`${chainName}: STOP${v} — ${a.reason}${failed ? `\n${failed}` : ""}\nNothing to sign.`, true, { decision: "STOP", answer: a });
      }
      if (req.chain !== "solana") {
        const problem = evmSwapProblem(a, req.chain, req.sell, req.amount, taker);
        if (problem) return reply(`${chainName}: refused before signing — ${problem}. Nothing to sign.`, false, { decision: "STOP", answer: a });
      }
      const q = (a.quote ?? {}) as Record<string, unknown>;
      const buyAmt = (q.buy as { amount?: string } | undefined)?.amount ?? (q.buyAmount as string | undefined);
      const out = buyAmt ? ` → about ${buyAmt} ${req.buy}` : "";
      const appr = q.needsApproval as { resetToZeroFirst?: boolean } | undefined;
      const approval = appr
        ? appr.resetToZeroFirst
          ? "\nFirst reset allowance to 0 (approve(spender, 0)), then approve the exact amount sold for the swap contract, then ask again."
          : "\nFirst approve exactly the amount sold for the swap contract, then ask again."
        : "";
      return reply(
        `${chainName}: GO${v} — ${req.amount} ${req.sell}${out}. Every check passed; the unsigned transaction is ready for your wallet to sign.${approval}`,
        true,
        {
          decision: "GO",
          chain: req.chain,
          taker,
          transaction: a.transaction,
          quote: a.quote,
          checks: a.checks,
          ...(a.erc5792Batch ? { erc5792Batch: a.erc5792Batch } : {}),
          ...(a.bundleSimulation ? { bundleSimulation: a.bundleSimulation } : {}),
          ...(a.mevProtection ? { mevProtection: a.mevProtection } : {}),
        },
      );
    } catch (e) {
      return reply(`Could not check that swap: ${e instanceof Error ? e.message : String(e)}`, false);
    }
  },

  examples: [],
};

/**
 * ElizaOS plugin exposing the x402 Bazaar token-verdict and safe-swap check actions.
 */
export const x402BazaarPlugin: Plugin = {
  name: "x402-bazaar",
  description:
    "Pre-trade token safety verdict (SAFE / CAUTION / AVOID / UNKNOWN) and a GO / STOP safe-swap check on Base, 13 more EVM chains and Solana, via x402 Bazaar.",
  actions: [tokenVerdictAction, safeSwapCheckAction],
};

export default x402BazaarPlugin;
