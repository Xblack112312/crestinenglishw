import { describe, expect, it } from "vitest";

import {
  detectPayoutCardBrand,
  isFuturePayoutCardExpiry,
  maskPayoutCard,
  passesLuhnCheck,
} from "./card-validation";

describe("payout card validation", () => {
  it("detects supported card brands and masks the PAN", () => {
    expect(detectPayoutCardBrand("4111 1111 1111 1111")).toBe("visa");
    expect(detectPayoutCardBrand("5555 5555 5555 4444")).toBe("mastercard");
    expect(detectPayoutCardBrand("5078 0000 0000 0000")).toBe("meeza");
    expect(maskPayoutCard("4111111111111111")).toBe("•••• •••• •••• 1111");
  });

  it("checks Luhn and future expiry without storing sensitive data", () => {
    expect(passesLuhnCheck("4111111111111111")).toBe(true);
    expect(passesLuhnCheck("4111111111111112")).toBe(false);
    expect(isFuturePayoutCardExpiry("12/30", new Date("2026-12-01T00:00:00.000Z"))).toBe(true);
    expect(isFuturePayoutCardExpiry("11/26", new Date("2026-12-01T00:00:00.000Z"))).toBe(false);
  });
});
