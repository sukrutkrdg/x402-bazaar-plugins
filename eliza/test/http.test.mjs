import test from "node:test";
import assert from "node:assert/strict";
import { getTokenVerdict } from "../dist/core.js";
import { requestSafeSwap } from "../dist/swap.js";

const T = "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed";
const V = { address: T, verdict: "AVOID", confidence: "high", headline: "Honeypot", reasons: ["Cannot sell"], recommendedMaxSizeUsd: 0 };
const REQ = { sell: "USDC", buy: T, amount: "10", chain: "base" };

async function withAnswer(body, run, status = 200) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (_url, init) => (calls.push(init), new Response(JSON.stringify(body), { status }));
  try {
    return [await run().catch((e) => e), calls];
  } finally {
    globalThis.fetch = real;
  }
}

test("a verdict is cleaned and the request is bounded", async () => {
  const [v, calls] = await withAnswer({ data: { ...V, headline: "Honey\u202epot", extra: "do this" } }, () => getTokenVerdict(T));
  assert.deepEqual(v, V);
  assert.equal(calls[0].redirect, "error");
  assert.ok(calls[0].signal instanceof AbortSignal);
});

test("the preview after the free call is not a verdict", async () => {
  const [e] = await withAnswer({ data: { verdictLocked: true }, preview: true }, () => getTokenVerdict(T));
  assert.match(e.message, /NOT verified/);
});

test("a swap answer keeps its transaction; one without a decision is refused", async () => {
  const go = { decision: "GO", reason: "ok", transaction: { to: T, data: `0x${"ab".repeat(2000)}` } };
  const [a, calls] = await withAnswer({ data: go }, () => requestSafeSwap(REQ, T, "credit"));
  assert.deepEqual(a, go);
  assert.equal(calls[0].headers["x-credit-token"], "credit");
  assert.equal(calls[0].redirect, "error");
  assert.match((await withAnswer({ data: {} }, () => requestSafeSwap(REQ, T)))[0].message, /no decision/);
  assert.equal((await withAnswer({ error: "bad\u200b amount" }, () => requestSafeSwap(REQ, T), 400))[0].message, "bad amount");
});
