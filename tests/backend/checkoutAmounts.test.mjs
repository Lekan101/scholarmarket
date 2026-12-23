import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyDiscountBps,
  formatStroops,
  percentToBps,
  toStroops,
} from "../../src/lib/checkout/amounts.js";

describe("toStroops / formatStroops", () => {
  it("round-trips 7-decimal amounts exactly", () => {
    for (const [input, stroops, text] of [
      [0, 0n, "0.0000000"],
      [20, 200_000_000n, "20.0000000"],
      [8.1, 81_000_000n, "8.1000000"],
      [0.0000001, 1n, "0.0000001"],
      ["12.5", 125_000_000n, "12.5000000"],
      ["0.1234567", 1_234_567n, "0.1234567"],
    ]) {
      assert.equal(toStroops(input), stroops, String(input));
      assert.equal(formatStroops(stroops), text, String(input));
    }
  });

  it("rejects invalid amounts", () => {
    for (const value of [-1, Number.NaN, Infinity, "12 USDC", "1.12345678", "", null, undefined]) {
      assert.throws(() => toStroops(value), /Invalid amount/, String(value));
    }
  });
});

describe("percentToBps", () => {
  it("converts and clamps percentages", () => {
    assert.equal(percentToBps(0), 0n);
    assert.equal(percentToBps(15), 1500n);
    assert.equal(percentToBps(33.33), 3333n);
    assert.equal(percentToBps(100), 10_000n);
    assert.equal(percentToBps(150), 10_000n);
    assert.equal(percentToBps(-5), 0n);
    assert.equal(percentToBps(undefined), 0n);
  });
});

describe("applyDiscountBps", () => {
  const cases = [
    { base: "9", percent: 0, discount: "0.0000000", final: "9.0000000" },
    { base: "9", percent: 10, discount: "0.9000000", final: "8.1000000" },
    { base: "20", percent: 15, discount: "3.0000000", final: "17.0000000" },
    { base: "12.3456789", percent: 15, discount: "1.8518518", final: "10.4938271" },
    { base: "10", percent: 33.33, discount: "3.3330000", final: "6.6670000" },
    { base: "0.0000001", percent: 33.33, discount: "0.0000000", final: "0.0000001" },
    { base: "0.0000003", percent: 50, discount: "0.0000002", final: "0.0000001" },
    { base: "20", percent: 100, discount: "20.0000000", final: "0.0000000" },
  ];

  for (const { base, percent, discount, final } of cases) {
    it(`${percent}% of ${base}`, () => {
      const baseStroops = toStroops(base);
      const result = applyDiscountBps(baseStroops, percentToBps(percent));
      assert.equal(formatStroops(result.discountStroops), discount);
      assert.equal(formatStroops(result.finalStroops), final);
      assert.equal(result.discountStroops + result.finalStroops, baseStroops);
    });
  }

  it("rejects out-of-range discounts", () => {
    assert.throws(() => applyDiscountBps(100n, -1n), /Invalid discount/);
    assert.throws(() => applyDiscountBps(100n, 10_001n), /Invalid discount/);
  });
});
