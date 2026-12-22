import { describe, expect, it } from "vitest";

import {
  maskEgyptianMobilePhone,
  normalizeEgyptianMobilePhone,
  payoutWalletDestinationSchema,
} from "./payouts";

describe("payout wallet validation", () => {
  it("normalizes valid Egyptian phone formats", () => {
    expect(normalizeEgyptianMobilePhone("010 1234 5678")).toBe("+201012345678");
    expect(normalizeEgyptianMobilePhone("+201112345678")).toBe("+201112345678");
    expect(maskEgyptianMobilePhone("01212345678")).toBe("•••• •••• 5678");
  });

  it("rejects invalid wallet numbers", () => {
    const result = payoutWalletDestinationSchema.safeParse({
      type: "wallet",
      provider: "vodafone",
      phone: "01912345678",
    });
    expect(result.success).toBe(false);
  });
});
