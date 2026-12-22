import { describe, expect, it } from "vitest";

import { calculatePaidEnrollmentEarnings } from "./earnings-service";

describe("paid enrollment payout earnings", () => {
  it("subtracts 19% tax from the paid enrollment total", () => {
    expect(
      calculatePaidEnrollmentEarnings({
        grossEarningsMinor: 100_000,
        paidPaymentCount: 3,
        enrollmentCount: 2,
      }),
    ).toMatchObject({
      grossEarningsMinor: 100_000,
      taxDeductionMinor: 19_000,
      netEarningsMinor: 81_000,
      paidPaymentCount: 3,
      enrollmentCount: 2,
    });
  });

  it("rounds the tax to a whole piastre", () => {
    expect(
      calculatePaidEnrollmentEarnings({
        grossEarningsMinor: 999,
        paidPaymentCount: 1,
        enrollmentCount: 1,
      }),
    ).toMatchObject({
      taxDeductionMinor: 190,
      netEarningsMinor: 809,
    });
  });
});
