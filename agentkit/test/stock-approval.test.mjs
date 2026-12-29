// Offline tests for the approval check of stock_safe_swap. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertStockApproval, USDC_BASE } from "../dist/core.js";

const STOCK = "0x1111111111111111111111111111111111111111";
const ap = (token, amountBaseUnits) => ({ token, amountBaseUnits });

test("accepts exactly the token and amount asked", () => {
  assertStockApproval(ap(USDC_BASE, "25000000"), "USDC", "25", 6);
  assertStockApproval(ap(STOCK, "50000000"), "NVDA", "0.5", 8);
  assertStockApproval(ap(STOCK, "50000000"), STOCK, "0.5", 8);
});
test("refuses a larger amount", () => {
  assert.throws(() => assertStockApproval(ap(USDC_BASE, (2n ** 256n - 1n).toString()), "USDC", "25", 6), /base units/);
});
test("refuses another token", () => {
  assert.throws(() => assertStockApproval(ap(STOCK, "25000000"), "USDC", "25", 6), /not the USDC/);
  assert.throws(() => assertStockApproval(ap(USDC_BASE, "500000"), "NVDA", "0.5", 6), /not the NVDA/);
  assert.throws(() => assertStockApproval(ap(USDC_BASE, "50000000"), STOCK, "0.5", 8), /not the 0x1/);
});
