// Offline tests for the in-wallet Solana swap guard: a clean Jupiter-shaped transaction passes,
// and every way of slipping something extra in is refused. Run: npm run build && node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } from "@solana/web3.js";
import { guardSolanaSwap, ataOf, SOL_MAJORS, SOLANA_PAY_TO, solPayPolicy, resolveSolToken } from "../dist/solana.js";

const JUP = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const taker = Keypair.generate().publicKey;
const attacker = Keypair.generate().publicKey;
const USDC = SOL_MAJORS.USDC.mint;
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const IN = 10_000_000n; // 10 USDC

function routeData({ inAmount = IN, slippage = 100, fee = 30 } = {}) {
  const tail = Buffer.alloc(19);
  tail.writeBigUInt64LE(inAmount, 0);
  tail.writeBigUInt64LE(123_456n, 8);
  tail.writeUInt16LE(slippage, 16);
  tail.writeUInt8(fee, 18);
  return Buffer.concat([Buffer.from("e517cb977ae3ad2a", "hex"), Buffer.from([1, 2, 3, 4]), tail]);
}

function routeIx({ dest = ataOf(taker.toBase58(), BONK), feeAcct = ataOf(SOLANA_PAY_TO, USDC), ...d } = {}) {
  const k = (s) => ({ pubkey: new PublicKey(s), isSigner: false, isWritable: true });
  return new TransactionInstruction({
    programId: JUP,
    keys: [
      { pubkey: TOKEN, isSigner: false, isWritable: false },
      { pubkey: taker, isSigner: true, isWritable: true },
      k(ataOf(taker.toBase58(), USDC)),
      k(dest),
      { pubkey: JUP, isSigner: false, isWritable: false }, // override "none"
      k(BONK),
      k(feeAcct),
    ],
    data: routeData(d),
  });
}

function build(ixs, payer = taker) {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: ixs }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64");
}

const expect = { taker: taker.toBase58(), sellMint: USDC, buyMint: BONK, inAmount: IN, maxSlippageBps: 100 };
const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 })];
const failed = (b64, e = expect) => guardSolanaSwap(b64, e).filter((c) => !c.ok).map((c) => c.rule);

test("a clean Jupiter swap passes every check", () => {
  assert.deepEqual(failed(build([...budget, routeIx()])), []);
});

test("a hidden SOL transfer to someone else is refused", () => {
  const steal = SystemProgram.transfer({ fromPubkey: taker, toPubkey: attacker, lamports: 1_000_000 });
  assert.ok(failed(build([...budget, steal, routeIx()])).includes("no transfers, approvals or authority changes outside the route"));
});

test("a top-level token transfer or approval is refused", () => {
  const approve = new TransactionInstruction({ programId: TOKEN, keys: [{ pubkey: taker, isSigner: true, isWritable: true }], data: Buffer.from([4, 1, 0, 0, 0, 0, 0, 0, 0]) });
  assert.ok(failed(build([...budget, approve, routeIx()])).includes("no transfers, approvals or authority changes outside the route"));
});

test("an unknown program is refused", () => {
  const evil = new TransactionInstruction({ programId: attacker, keys: [], data: Buffer.from([0]) });
  assert.ok(failed(build([...budget, evil, routeIx()])).includes("only Jupiter and system programs"));
});

test("output paid to someone else's account is refused", () => {
  assert.ok(failed(build([...budget, routeIx({ dest: ataOf(attacker.toBase58(), BONK) })])).includes("output lands in your own token account"));
});

test("selling more than asked is refused", () => {
  assert.ok(failed(build([...budget, routeIx({ inAmount: IN * 10n })])).includes("sells exactly the amount asked"));
});

test("slippage above the limit is refused", () => {
  assert.ok(failed(build([...budget, routeIx({ slippage: 900 })])).includes("slippage at most 100 bps"));
});

test("a platform fee to another account, or above 100 bps, is refused", () => {
  assert.ok(failed(build([...budget, routeIx({ feeAcct: ataOf(attacker.toBase58(), USDC) })])).includes("platform fee goes to x402 Bazaar"));
  assert.ok(failed(build([...budget, routeIx({ fee: 250 })])).includes("platform fee at most 100 bps"));
});

test("a transaction someone else pays for, or two routes, is refused", () => {
  const f = failed(build([...budget, routeIx()], attacker));
  assert.ok(f.includes("you pay the fee"));
  assert.ok(failed(build([...budget, routeIx(), routeIx()])).includes("calls Jupiter once"));
});

test("a priority fee above 0.005 SOL is refused", () => {
  const greedy = [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000_000 })];
  assert.ok(failed(build([...greedy, routeIx()])).includes("priority fee at most 0.005 SOL"));
});

test("payment policy signs only USDC on Solana to x402 Bazaar, under the cap", () => {
  const ok = { network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: USDC, payTo: SOLANA_PAY_TO, amount: "40000" };
  const p = solPayPolicy(0.05);
  assert.equal(p(2, [ok]).length, 1);
  assert.equal(p(2, [{ ...ok, payTo: attacker.toBase58() }]).length, 0);
  assert.equal(p(2, [{ ...ok, amount: "60000" }]).length, 0);
  assert.equal(p(2, [{ ...ok, asset: SOL_MAJORS.USDT.mint }]).length, 0);
});

test("token names resolve to canonical mints", () => {
  assert.equal(resolveSolToken("usdc").mint, USDC);
  assert.equal(resolveSolToken(BONK).decimals, null);
  assert.throws(() => resolveSolToken("not a token"));
});
