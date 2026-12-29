import { ActionProvider, CreateAction, EvmWalletProvider, SvmWalletProvider, type Network, type WalletProvider } from "@coinbase/agentkit";
import { VersionedTransaction } from "@solana/web3.js";
import {
  SolSafeSwapSchema,
  guardSolanaSwap,
  paidFetchForSvmSigner,
  requestSolSafeSwap,
  resolveSolToken,
  sellDecimals,
  type SolSafeSwapArgs,
} from "./solana.js";
import {
  BaseSwapSchema,
  CrossChainSwapSchema,
  SafeSwapSchema,
  StockSafeSwapSchema,
  assertSafeStockSwap,
  assertStockApproval,
  requestStockSafeSwap,
  type StockSafeSwapArgs,
  requestSafeSwap,
  type SafeSwapArgs,
  TokenVerdictSchema,
  approveCalldata,
  assertSafeBaseSwap,
  assertSellMatches,
  type BaseSwapQuote,
  chainFromId,
  creditFetch,
  EVM_SWAP_CHAINS,
  getTokenVerdict,
  paidFetchForSigner,
  requestBaseSwap,
  requestCrossChainSwap,
  type BaseSwapArgs,
  type CrossChainSwapArgs,
  type TokenVerdictArgs,
  type X402BazaarOptions,
  type X402Signer,
  toBaseUnits,
} from "./core.js";

export * from "./core.js";
export * from "./solana.js";

const NATIVE_SELL = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const DECIMALS_ABI = [{ type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] }] as const;

/** assertSafeBaseSwap plus what only the wallet can check: the token sold and its exact base units, from on-chain decimals. */
async function verifyQuote(wp: EvmWalletProvider, q: BaseSwapQuote, sell: string, amount: string, taker: string, chainId: number): Promise<void> {
  assertSafeBaseSwap(q, amount, taker, chainId);
  const decimals = q.sell.address.toLowerCase() === NATIVE_SELL
    ? 18 // every native coin we swap (ETH, BNB, POL, AVAX, S, BERA) has 18
    : Number(await wp.readContract({ address: q.sell.address as `0x${string}`, abi: DECIMALS_ABI, functionName: "decimals" }));
  assertSellMatches(q, sell, amount, decimals);
}

/**
 * Coinbase AgentKit action provider for x402 Bazaar.
 *
 * - `token_verdict_check`: a pre-trade SAFE / CAUTION / AVOID verdict for a token on Base,
 *   Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana ($0.03 over x402, or a free daily call).
 * - `base_swap`: swap on Base at the best DEX route, executed from the AgentKit
 *   wallet (approval included). An unknown token is sellability-checked first.
 * - `safe_swap`: check, then swap, on Base, Arbitrum, Ethereum or Optimism (the better of 0x and
 *   LCX Liberty DEX) or on BNB Chain, Polygon, Avalanche, Linea,
 *   Unichain, Sonic, Scroll, Berachain, World Chain or Robinhood Chain (0x).
 * - `stock_safe_swap`: buy or sell a Coinbase tokenized stock on Base, checked first (non-US only).
 * - `cross_chain_swap`: a NEAR Intents quote with a deposit address, any chain.
 *
 * Swaps are paid with the AgentKit wallet itself ($0.01 USDC per quote over
 * x402); no separate key is needed.
 */
export class X402BazaarActionProvider extends ActionProvider<WalletProvider> {
  private readonly opts: X402BazaarOptions;

  constructor(opts: X402BazaarOptions = {}) {
    super("x402bazaar", []);
    this.opts = { enablePayment: false, maxPriceUsd: 0.05, ...opts };
  }

  @CreateAction({
    name: "token_verdict_check",
    description:
      "Pre-trade safety check for a token on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana before buying or approving it. " +
      "Pass chain='base'|'arbitrum'|'ethereum'|'optimism'|'bsc'|'polygon'|'avalanche'|'linea'|'unichain'|'sonic'|'scroll'|'berachain'|'worldchain'|'robinhood'|'solana' (default base; a base58 token implies Solana). " +
      "Returns a SAFE / CAUTION / AVOID / UNKNOWN verdict with confidence, the reasons behind it, and a " +
      "recommended max position size — covering honeypot, sell-tax, owner/mint/freeze powers, LP-lock, " +
      "holder concentration and B20 seize/freeze. Powered by x402 Bazaar: $0.03 USDC/call over x402 " +
      "(settles on Base for any chain), or 1 free call/day per IP.",
    schema: TokenVerdictSchema,
  })
  async tokenVerdictCheck(_walletProvider: WalletProvider, args: TokenVerdictArgs): Promise<string> {
    return getTokenVerdict(args, this.opts);
  }

  @CreateAction({
    name: "base_swap",
    description:
      "Swap tokens on Base from this wallet at the best route across Base DEXes (Uniswap, Aerodrome, Balancer, Curve and more). " +
      "Name tokens as ETH, USDC, WETH, cbBTC, AERO, DAI, EURC, cbETH or a 0x address. Buying an unknown token runs a " +
      "sellability check first and refuses a honeypot. Approves the exact amount if needed, then sends the swap and " +
      "returns the transaction hash. Run token_verdict_check first for any token you do not know. " +
      "Costs $0.01 USDC per quote over x402 (paid by this wallet) plus a small swap fee included in the quote.",
    schema: BaseSwapSchema,
  })
  async baseSwap(walletProvider: WalletProvider, args: BaseSwapArgs): Promise<string> {
    if (!(walletProvider instanceof EvmWalletProvider)) {
      return JSON.stringify({ error: "unsupported_wallet", message: "base_swap needs an EVM wallet on Base." });
    }
    const wp = walletProvider;
    const net = wp.getNetwork();
    if (net.chainId && net.chainId !== "8453") {
      return JSON.stringify({ error: "wrong_network", message: `base_swap runs on Base (8453); this wallet is on ${net.networkId ?? net.chainId}.` });
    }
    const taker = wp.getAddress() as `0x${string}`;
    const signer: X402Signer = { address: taker, signTypedData: (m) => wp.signTypedData(m) };
    const pay = creditFetch(this.opts.creditToken) ?? await paidFetchForSigner(signer, this.opts.maxPriceUsd);

    let q = await requestBaseSwap(args, taker, pay);
    if ("error" in q) return JSON.stringify(q);
    try {
      await verifyQuote(wp, q, args.sell, args.amount, taker, 8453);
    } catch (e) {
      return JSON.stringify({ error: "unsafe_quote", message: (e as Error).message });
    }
    if (q.insufficientBalance) {
      return JSON.stringify({ error: "insufficient_balance", message: `This wallet holds less than ${q.sell.amount} ${q.sell.symbol}.` });
    }

    let approvalTx: string | undefined;
    if (q.needsApproval) {
      approvalTx = await wp.sendTransaction({
        to: q.needsApproval.token as `0x${string}`,
        data: approveCalldata(q.needsApproval.spender, BigInt(q.sell.amountBaseUnits)),
      });
      await wp.waitForTransactionReceipt(approvalTx as `0x${string}`);
      // Quotes are short-lived and the allowance is now set: take a fresh one.
      q = await requestBaseSwap(args, taker, pay);
      if ("error" in q) return JSON.stringify({ ...q, approvalTx });
      if (q.needsApproval) return JSON.stringify({ error: "approval_not_registered", approvalTx, message: "The approval did not register; nothing was swapped." });
      try {
        await verifyQuote(wp, q, args.sell, args.amount, taker, 8453);
      } catch (e) {
        return JSON.stringify({ error: "unsafe_quote", approvalTx, message: (e as Error).message });
      }
    }

    const tx = q.transaction;
    const hash = await wp.sendTransaction({
      to: tx.to as `0x${string}`,
      data: tx.data as `0x${string}`,
      value: BigInt(tx.value || "0"),
      ...(tx.gas ? { gas: BigInt(tx.gas) } : {}),
    });
    const receipt = await wp.waitForTransactionReceipt(hash);
    const ok = !receipt || receipt.status === "success" || receipt.status === 1;
    return JSON.stringify({
      status: ok ? "swapped" : "reverted",
      sold: `${q.sell.amount} ${q.sell.symbol}`,
      expected: q.buy.amount ? `${q.buy.amount} ${q.buy.symbol}` : null,
      minimum: q.buy.minAmount ? `${q.buy.minAmount} ${q.buy.symbol}` : null,
      router: q.router,
      approvalTx,
      txHash: hash,
      explorer: `https://basescan.org/tx/${hash}`,
      ...(ok ? {} : { message: "The swap reverted (price moved beyond slippage). Only gas was spent; try again." }),
    });
  }

  @CreateAction({
    name: "safe_swap",
    description:
      "Check, then swap on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain or Robinhood Chain in one step — the safest way to buy a token. x402 Bazaar runs the token verdict on what you buy, " +
      "refuses it if its owner can still block selling, " +
      "applies your rules (minVerdict SAFE|CAUTION|UNKNOWN, maxTradeUsd, maxSlippageBps, allowTokens), and only on GO returns a " +
      "guarded best-route transaction, which this wallet then approves (if needed) and sends. On STOP nothing is sent and the " +
      "failed rule is returned. Pass chain (base|arbitrum|ethereum|optimism|bsc|polygon|avalanche|linea|unichain|sonic|scroll|berachain|worldchain|robinhood) to pick the chain (default: the wallet's network). " +
      "Prefer this over base_swap for any token you do not know. $0.04 USDC per call over x402 (settles on Base).",
    schema: SafeSwapSchema,
  })
  async safeSwap(walletProvider: WalletProvider, args: SafeSwapArgs): Promise<string> {
    if (!(walletProvider instanceof EvmWalletProvider)) {
      return JSON.stringify({ error: "unsupported_wallet", message: "safe_swap needs an EVM wallet on Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain or Robinhood Chain." });
    }
    const wp = walletProvider;
    const net = wp.getNetwork();
    const chain = args.chain ?? chainFromId(net.chainId) ?? "base";
    const chainId = EVM_SWAP_CHAINS[chain].id;
    if (net.chainId !== String(chainId)) {
      return JSON.stringify({ error: "wrong_network", message: `safe_swap on ${chain} needs a wallet on chain ${chainId}; this wallet is on ${net.networkId ?? net.chainId}.` });
    }
    args = { ...args, chain };
    const taker = wp.getAddress() as `0x${string}`;
    const pay = creditFetch(this.opts.creditToken) ?? await paidFetchForSigner({ address: taker, signTypedData: (m) => wp.signTypedData(m) }, this.opts.maxPriceUsd);
    let a = await requestSafeSwap(args, taker, pay);
    if ("error" in a) return JSON.stringify(a);
    if (a.decision !== "GO" || !a.quote) return JSON.stringify({ decision: a.decision, reason: a.reason, verdict: a.verdict, checks: a.checks });
    try {
      await verifyQuote(wp, a.quote, args.sell, args.amount, taker, chainId);
    } catch (e) {
      return JSON.stringify({ error: "unsafe_quote", message: (e as Error).message });
    }
    let resetApprovalTx: string | undefined;
    let approvalTx: string | undefined;
    if (a.quote.needsApproval) {
      if (a.quote.needsApproval.resetToZeroFirst) {
        resetApprovalTx = await wp.sendTransaction({
          to: a.quote.needsApproval.token as `0x${string}`,
          data: approveCalldata(a.quote.needsApproval.spender, 0n),
        });
        await wp.waitForTransactionReceipt(resetApprovalTx as `0x${string}`);
      }
      approvalTx = await wp.sendTransaction({
        to: a.quote.needsApproval.token as `0x${string}`,
        data: approveCalldata(a.quote.needsApproval.spender, BigInt(a.quote.sell.amountBaseUnits)),
      });
      await wp.waitForTransactionReceipt(approvalTx as `0x${string}`);
      a = await requestSafeSwap(args, taker, pay);
      if ("error" in a) return JSON.stringify({ ...a, ...(resetApprovalTx ? { resetApprovalTx } : {}), approvalTx });
      if (a.decision !== "GO" || !a.quote) return JSON.stringify({ decision: a.decision, reason: a.reason, ...(resetApprovalTx ? { resetApprovalTx } : {}), approvalTx });
      if (a.quote.needsApproval) return JSON.stringify({ error: "approval_not_registered", ...(resetApprovalTx ? { resetApprovalTx } : {}), approvalTx });
      try {
        await verifyQuote(wp, a.quote, args.sell, args.amount, taker, chainId);
      } catch (e) {
        return JSON.stringify({ error: "unsafe_quote", ...(resetApprovalTx ? { resetApprovalTx } : {}), approvalTx, message: (e as Error).message });
      }
    }
    const tx = a.quote.transaction;
    const hash = await wp.sendTransaction({
      to: tx.to as `0x${string}`,
      data: tx.data as `0x${string}`,
      value: BigInt(tx.value || "0"),
      ...(tx.gas ? { gas: BigInt(tx.gas) } : {}),
    });
    const receipt = await wp.waitForTransactionReceipt(hash);
    const ok = !receipt || receipt.status === "success" || receipt.status === 1;
    return JSON.stringify({
      decision: "GO",
      status: ok ? "swapped" : "reverted",
      verdict: a.verdict,
      sold: `${a.quote.sell.amount} ${a.quote.sell.symbol}`,
      expected: a.quote.buy.amount ? `${a.quote.buy.amount} ${a.quote.buy.symbol}` : null,
      ...(resetApprovalTx ? { resetApprovalTx } : {}),
      approvalTx,
      ...(a.bundleSimulation ? { bundleSimulation: a.bundleSimulation } : {}),
      ...(a.mevProtection ? { mevProtection: a.mevProtection } : {}),
      txHash: hash,
      explorer: `${EVM_SWAP_CHAINS[chain].explorer}/tx/${hash}`,
    });
  }

  @CreateAction({
    name: "stock_safe_swap",
    description:
      "Buy or sell a Coinbase tokenized stock (NVDA, AAPL, GOOGL, META, MSFT…) on Base from this wallet, checked first. " +
      "ONLY for people who are not US persons: set notUsPerson=true only when the user has said so; requests from the US are refused. " +
      "x402 Bazaar checks the stock (real Coinbase issuance, transfers open, this wallet may hold it), the price against the reference " +
      "(Chainlink, else NAV) and the route's guaranteed minimum; on GO this wallet approves the LiFi Diamond for the exact amount (if needed) " +
      "and sends the trade. On STOP nothing is sent. Stocks without a live Base pool get STOP. $0.05 USDC per call over x402.",
    schema: StockSafeSwapSchema,
  })
  async stockSafeSwap(walletProvider: WalletProvider, args: StockSafeSwapArgs): Promise<string> {
    if (!(walletProvider instanceof EvmWalletProvider)) {
      return JSON.stringify({ error: "unsupported_wallet", message: "stock_safe_swap needs an EVM wallet on Base." });
    }
    const wp = walletProvider;
    const net = wp.getNetwork();
    if (net.chainId && net.chainId !== "8453") {
      return JSON.stringify({ error: "wrong_network", message: `stock_safe_swap runs on Base (8453); this wallet is on ${net.networkId ?? net.chainId}.` });
    }
    const taker = wp.getAddress() as `0x${string}`;
    const pay = creditFetch(this.opts.creditToken) ?? await paidFetchForSigner({ address: taker, signTypedData: (m) => wp.signTypedData(m) }, this.opts.maxPriceUsd);
    let a = await requestStockSafeSwap(args, taker, pay);
    if ("error" in a) return JSON.stringify(a);
    if (a.decision !== "GO") return JSON.stringify({ decision: a.decision, reason: a.reason, checks: a.checks });
    try {
      assertSafeStockSwap(a, taker);
      if (a.needsApproval) {
        const decimals = Number(await wp.readContract({ address: a.needsApproval.token as `0x${string}`, abi: DECIMALS_ABI, functionName: "decimals" }));
        assertStockApproval(a.needsApproval, args.sell, args.amount, decimals);
      }
    } catch (e) {
      return JSON.stringify({ error: "unsafe_quote", message: (e as Error).message });
    }
    let approvalTx: string | undefined;
    if (a.needsApproval) {
      approvalTx = await wp.sendTransaction({
        to: a.needsApproval.token as `0x${string}`,
        data: approveCalldata(a.needsApproval.spender, BigInt(a.needsApproval.amountBaseUnits)),
      });
      await wp.waitForTransactionReceipt(approvalTx as `0x${string}`);
      a = await requestStockSafeSwap(args, taker, pay);
      if ("error" in a) return JSON.stringify({ ...a, approvalTx });
      if (a.decision !== "GO") return JSON.stringify({ decision: a.decision, reason: a.reason, approvalTx });
      if (a.needsApproval) return JSON.stringify({ error: "approval_not_registered", approvalTx });
      try {
        assertSafeStockSwap(a, taker);
      } catch (e) {
        return JSON.stringify({ error: "unsafe_quote", approvalTx, message: (e as Error).message });
      }
    }
    const tx = a.transaction!;
    const hash = await wp.sendTransaction({
      to: tx.to as `0x${string}`,
      data: tx.data as `0x${string}`,
      value: 0n,
      ...(tx.gas ? { gas: BigInt(tx.gas) } : {}),
    });
    const receipt = await wp.waitForTransactionReceipt(hash);
    const ok = !receipt || receipt.status === "success" || receipt.status === 1;
    return JSON.stringify({
      decision: "GO",
      status: ok ? "traded" : "reverted",
      approvalTx,
      txHash: hash,
      explorer: `https://basescan.org/tx/${hash}`,
      ...(ok ? {} : { message: "The trade reverted (the price moved beyond the minimum). Only gas was spent; try again." }),
    });
  }

  @CreateAction({
    name: "cross_chain_swap",
    description:
      "Get a binding cross-chain swap through NEAR Intents (NEAR, Base, Ethereum, Arbitrum, Solana, Bitcoin and more). " +
      "Returns a one-time deposit address: send exactly the quoted amount there before the deadline and the output " +
      "arrives at the recipient, or is refunded to refundTo. Funds never pass through x402 Bazaar. " +
      "Costs $0.01 USDC over x402, paid by this wallet on Base.",
    schema: CrossChainSwapSchema,
  })
  async crossChainSwap(walletProvider: WalletProvider, args: CrossChainSwapArgs): Promise<string> {
    if (!(walletProvider instanceof EvmWalletProvider)) {
      return JSON.stringify({ error: "unsupported_wallet", message: "Paying for cross_chain_swap needs an EVM wallet with USDC on Base." });
    }
    const wp = walletProvider;
    const pay = creditFetch(this.opts.creditToken) ?? await paidFetchForSigner({ address: wp.getAddress() as `0x${string}`, signTypedData: (m) => wp.signTypedData(m) }, this.opts.maxPriceUsd);
    return requestCrossChainSwap(args, pay);
  }

  @CreateAction({
    name: "sol_safe_swap",
    description:
      "Check, then swap on Solana in one step, the safest way to buy an SPL token. x402 Bazaar runs the Solana token verdict on what you buy " +
      "(mint/freeze authority, Token-2022 seize or transfer-hook traps, Jupiter sellability, LP lock), applies your rules " +
      "(minVerdict SAFE|CAUTION|UNKNOWN, maxTradeUsd, maxSlippageBps, allowTokens) and only on GO returns a Jupiter transaction. " +
      "This wallet then re-checks that transaction itself (you pay the fee, only Jupiter and system programs, no transfers or approvals " +
      "outside the route, it sells exactly the amount asked and pays out into your own account), simulates it, and only then signs and sends. " +
      "On STOP, or if any check fails, nothing is signed. Tokens: SOL, USDC, USDT or a mint. $0.04 USDC per call over x402, paid in USDC on Solana.",
    schema: SolSafeSwapSchema,
  })
  async solSafeSwap(walletProvider: WalletProvider, args: SolSafeSwapArgs): Promise<string> {
    if (!(walletProvider instanceof SvmWalletProvider)) {
      return JSON.stringify({ error: "unsupported_wallet", message: "sol_safe_swap needs a Solana wallet; on an EVM chain use safe_swap." });
    }
    const wp = walletProvider;
    if (wp.getNetwork().networkId !== "solana-mainnet") {
      return JSON.stringify({ error: "wrong_network", message: `sol_safe_swap runs on Solana mainnet; this wallet is on ${wp.getNetwork().networkId}.` });
    }
    const taker = wp.getAddress();
    let sell, buy, inAmount: bigint;
    try {
      sell = resolveSolToken(args.sell);
      buy = resolveSolToken(args.buy);
      const units = toBaseUnits(args.amount, await sellDecimals(wp.getConnection(), sell));
      if (units === null || units <= 0n) throw new Error(`${args.amount} is not a valid amount of ${args.sell}`);
      inAmount = units;
    } catch (e) {
      return JSON.stringify({ error: "bad_input", message: (e as Error).message });
    }
    const pay = creditFetch(this.opts.creditToken) ?? await paidFetchForSvmSigner(await wp.getKeyPairSigner(), this.opts.maxPriceUsd, wp.getConnection().rpcEndpoint);
    const a = await requestSolSafeSwap(args, taker, pay);
    if ("error" in a) return JSON.stringify(a);
    if (a.decision !== "GO" || !a.transaction?.data) return JSON.stringify({ decision: a.decision, reason: a.reason, verdict: a.verdict, checks: a.checks });

    let checks;
    try {
      checks = guardSolanaSwap(a.transaction.data, {
        taker,
        sellMint: sell.mint,
        buyMint: buy.mint,
        inAmount,
        maxSlippageBps: Math.min(args.slippageBps ?? 100, args.maxSlippageBps ?? 1000),
      });
    } catch (e) {
      return JSON.stringify({ error: "unsafe_transaction", message: `could not decode the transaction: ${(e as Error).message}` });
    }
    const failed = checks.filter((c) => !c.ok);
    if (failed.length) return JSON.stringify({ error: "unsafe_transaction", message: "refused before signing", failed });

    const tx = VersionedTransaction.deserialize(Buffer.from(a.transaction.data, "base64"));
    const sim = await wp.getConnection().simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    if (sim.value.err) {
      return JSON.stringify({ error: "simulation_failed", message: "the swap would fail on-chain; nothing was signed", detail: JSON.stringify(sim.value.err).slice(0, 200) });
    }
    const signature = await wp.signAndSendTransaction(tx);
    const result = await wp.waitForSignatureResult(signature);
    const ok = !result.value.err;
    return JSON.stringify({
      decision: "GO",
      status: ok ? "swapped" : "failed",
      verdict: a.verdict,
      sold: `${a.quote?.sellAmount ?? args.amount} ${args.sell}`,
      expected: a.quote?.buyAmount ? `${a.quote.buyAmount} ${args.buy}` : null,
      minimum: a.quote?.minBuyAmount ?? null,
      signature,
      explorer: `https://solscan.io/tx/${signature}`,
      ...(ok ? {} : { message: "The swap failed on-chain (price moved beyond slippage?). Only the network fee was spent; try again." }),
    });
  }

  supportsNetwork(network: Network): boolean {
    if (network.protocolFamily === "svm") return network.networkId === "solana-mainnet";
    return (
      network.protocolFamily === "evm" &&
      (network.networkId === "base-mainnet" || network.networkId === "arbitrum-mainnet" || chainFromId(network.chainId) !== undefined)
    );
  }
}

/** Factory, matching AgentKit's `xxxActionProvider()` convention. */
export const x402BazaarActionProvider = (opts?: X402BazaarOptions) =>
  new X402BazaarActionProvider(opts);
