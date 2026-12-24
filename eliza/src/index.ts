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

export * from "./core.js";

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
    _runtime: IAgentRuntime,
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
      const v = await getTokenVerdict(token.address, undefined, token.chain);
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
 * ElizaOS plugin exposing the x402 Bazaar token-verdict action.
 */
export const x402BazaarPlugin: Plugin = {
  name: "x402-bazaar",
  description:
    "Pre-trade token safety verdict (SAFE / CAUTION / AVOID / UNKNOWN) on Base, 12 more EVM chains and Solana, via x402 Bazaar.",
  actions: [tokenVerdictAction],
};

export default x402BazaarPlugin;
