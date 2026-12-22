import test from "node:test";
import assert from "node:assert/strict";
import { chainFromText, tokenFromText, CHAIN_ENDPOINTS } from "../dist/core.js";

const A = "0x4200000000000000000000000000000000000006";
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("0x address defaults to Base", () => {
  assert.deepEqual(tokenFromText(`is ${A} safe?`), { address: A, chain: "base" });
});

test("a named chain routes the 0x address there", () => {
  for (const [text, chain] of [
    [`is ${A} safe on Arbitrum?`, "arbitrum"],
    [`check ${A} on BNB Chain`, "bsc"],
    [`${A} on bsc`, "bsc"],
    [`polygon token ${A}`, "polygon"],
    [`${A} on World Chain`, "worldchain"],
    [`${A} on berachain`, "berachain"],
    [`${A} on op`, "optimism"],
    [`${A} on eth`, "ethereum"],
  ]) assert.equal(tokenFromText(text).chain, chain, text);
});

test("a token symbol is not read as a chain", () => {
  assert.equal(tokenFromText(`swap ETH for ${A}`).chain, "base");
  assert.equal(tokenFromText(`I hold OP and ARB, is ${A} safe?`).chain, "base");
  assert.equal(chainFromText("send SOL to a friend"), null);
});

test("Solana mints are detected; Solana with an 0x address falls back to Base", () => {
  assert.deepEqual(tokenFromText(`is ${MINT} safe?`), { address: MINT, chain: "solana" });
  assert.equal(tokenFromText(`on solana: ${A}`).chain, "base");
});

test("no token, no match; every detected chain has an endpoint", () => {
  assert.equal(tokenFromText("is this token safe?"), null);
  for (const c of ["base", "arbitrum", "bsc", "worldchain", "solana"]) assert.ok(CHAIN_ENDPOINTS[c]);
});
