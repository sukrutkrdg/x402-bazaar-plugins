import test from "node:test";
import assert from "node:assert/strict";
import { isSafeToTrade, NoVerdictError, tokenVerdict } from "../dist/index.js";

const T = "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed";
const V = { verdict: "SAFE", confidence: "high", headline: "Clean", reasons: ["Sells"], recommendedMaxSizeUsd: null, detail: { a: 1 } };
const opts = (body, status = 200, calls = []) => ({ cacheMs: 0, calls, fetchImpl: async (_u, init) => (calls.push(init), new Response(JSON.stringify(body), { status })) });

test("a verdict keeps its fields and the request is bounded", async () => {
  const o = opts({ data: { ...V, headline: "Cl\u200bean" } });
  assert.deepEqual(await tokenVerdict(T, o), { ...V, token: T, chain: "base" });
  assert.equal(o.calls[0].redirect, "error");
  assert.ok(o.calls[0].signal instanceof AbortSignal);
});

test("a simple injected fetch still works", async () => {
  const v = await tokenVerdict(T, { cacheMs: 0, fetchImpl: async () => ({ ok: true, status: 200, json: async () => V }) });
  assert.equal(v.verdict, "SAFE");
});

test("no verdict throws, is not cached and always blocks the trade", async () => {
  const preview = opts({ data: { verdictLocked: true }, preview: true });
  await assert.rejects(tokenVerdict(T, { ...preview, cacheMs: 60_000 }), NoVerdictError);
  assert.equal(await isSafeToTrade(T, { ...preview, failOpen: true }), false);
  assert.equal(await isSafeToTrade(T, { ...opts(V), cacheMs: 60_000 }), true);
});

test("failOpen still decides on an error", async () => {
  assert.equal(await isSafeToTrade(T, opts({}, 500)), false);
  assert.equal(await isSafeToTrade(T, { ...opts({}, 500), failOpen: true }), true);
});
