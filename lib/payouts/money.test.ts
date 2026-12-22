import { describe, expect, it } from "vitest";

import {
  calculatePayoutAmounts,
  minorToDecimalString,
  parseAmountMinor,
} from "./money";

describe("payout money calculations", () => {
  it("uses the configured no-deduction payout policy", () => {
    expect(calculatePayoutAmounts(100_000)).toEqual({
      deductionAmountMinor: 0,
      netPayoutAmountMinor: 100_000,
    });
  });

  it("keeps the net amount equal to gross at the piaster boundary", () => {
    expect(calculatePayoutAmounts(999)).toEqual({
      deductionAmountMinor: 0,
      netPayoutAmountMinor: 999,
    });
  });

  it("parses only positive amounts with at most two decimal places", () => {
    expect(parseAmountMinor("1,000")).toBeNull();
    expect(parseAmountMinor("1000.00")).toBe(100_000);
    expect(parseAmountMinor("0.01")).toBe(1);
    expect(parseAmountMinor("0")).toBeNull();
    expect(parseAmountMinor("1.234")).toBeNull();
    expect(minorToDecimalString(84_000)).toBe("840.00");
  });
});
