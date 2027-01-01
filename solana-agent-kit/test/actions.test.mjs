import test from "node:test";
import assert from "node:assert/strict";
import { preTradeGateAction, tokenVerdictAction, x402BazaarPlugin } from "../dist/index.js";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const V = { mint: MINT, chain: "solana", verdict: "SAFE", confidence: "high", headline: "Clean", reasons: ["Sells"], recommendedMaxSizeUsd: null };

async function withAnswer(body, run) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (_url, init) => (calls.push(init), new Response(JSON.stringify({ data: body })));
  try {
    return [await run().catch((e) => e), calls];
  } finally {
    globalThis.fetch = real;
  }
}

test("the actions return the decision, cleaned, over a bounded request", async () => {
  const [v, calls] = await withAnswer({ ...V, headline: "Cl\u200bean" }, () => tokenVerdictAction.handler({}, { mint: MINT }));
  assert.equal(v.status, "success");
  assert.equal(v.headline, "Clean");
  assert.equal(calls[0].redirect, "error");
  assert.ok(calls[0].signal instanceof AbortSignal);
  const [g] = await withAnswer({ ...V, gate: "GO" }, () => preTradeGateAction.handler({}, { mint: MINT }));
  assert.deepEqual([g.status, g.gate], ["success", "GO"]);
});

test("an answer without a decision is an error, not a success", async () => {
  for (const body of [{ verdictLocked: true, gate: "GO" }, {}, { verdict: "FINE", gate: "GO" }]) {
    for (const action of [tokenVerdictAction, preTradeGateAction]) {
      const [r] = await withAnswer(body, () => action.handler({}, { mint: MINT }));
      assert.equal(r.status, "error");
      assert.match(r.message, /NOT verified/);
    }
  }
  assert.match((await withAnswer({ verdictLocked: true }, () => x402BazaarPlugin.methods.tokenVerdict(MINT)))[0].message, /NOT verified/);
});

test("the other methods keep their data", async () => {
  assert.deepEqual((await withAnswer({ mint: MINT, priceUsd: 0.00001 }, () => x402BazaarPlugin.methods.price(MINT)))[0], { mint: MINT, priceUsd: 0.00001 });
});
