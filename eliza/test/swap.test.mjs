import test from "node:test";
import assert from "node:assert/strict";
import { swapFromText, evmSwapProblem, SAFE_SWAP_ENDPOINTS } from "../dist/swap.js";

const T = "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed";
const TAKER = "0x1111111111111111111111111111111111111111";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

test("reads the swap a message asks for", () => {
  assert.deepEqual(swapFromText(`swap 10 USDC for ${T}`), { amount: "10", sell: "USDC", buy: T, chain: "base" });
  assert.deepEqual(swapFromText(`swap 10 USDC for ${T} on Arbitrum`), { amount: "10", sell: "USDC", buy: T, chain: "arbitrum" });
  assert.deepEqual(swapFromText(`buy ${BONK} with 25 USDC`), { amount: "25", sell: "USDC", buy: BONK, chain: "solana" });
  assert.deepEqual(swapFromText("sell 0.5 SOL for USDC"), { amount: "0.5", sell: "SOL", buy: "USDC", chain: "solana" });
  assert.equal(swapFromText(`is ${T} safe?`), null);
  assert.equal(swapFromText("swap 0 USDC for ETH"), null);
});

test("every chain has a safe-swap endpoint", () => {
  assert.equal(Object.keys(SAFE_SWAP_ENDPOINTS).length, 15);
});

const go = (tx = {}, q = {}) => ({
  decision: "GO", reason: "ok",
  transaction: { to: "0x0000000000001fF3684f28c67538d4D072C22734", chainId: 8453, from: TAKER, value: "0", ...tx },
  quote: { sell: { address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", amount: "10" }, ...q },
});

test("a clean EVM GO passes", () => {
  assert.equal(evmSwapProblem(go(), "base", "USDC", "10", TAKER), null);
});

test("refuses an unknown contract, the wrong chain, another wallet, a wrong amount or stray value", () => {
  assert.match(evmSwapProblem(go({ to: "0x2222222222222222222222222222222222222222" }), "base", "USDC", "10", TAKER), /not a known swap contract/);
  assert.match(evmSwapProblem(go({ chainId: 1 }), "base", "USDC", "10", TAKER), /chain/);
  assert.match(evmSwapProblem(go({ from: "0x3333333333333333333333333333333333333333" }), "base", "USDC", "10", TAKER), /built for/);
  assert.match(evmSwapProblem(go({}, { sell: { address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", amount: "1000" } }), "base", "USDC", "10", TAKER), /sells/);
  assert.match(evmSwapProblem(go({ value: "5" }), "base", "USDC", "10", TAKER), /native value/);
  assert.match(evmSwapProblem(go({ to: "0x0000000000b1ae06c96ab73ff4360d7aeaab56f0" }), "bsc", "USDC", "10", TAKER), /not a known swap contract/);
});
