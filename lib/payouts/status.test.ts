import { describe, expect, it } from "vitest";

import { mapProviderStatus, shouldApplyProviderStatus } from "./status";

describe("payout provider status handling", () => {
  it("maps provider states to the internal lifecycle", () => {
    expect(mapProviderStatus("SUCCESS")).toBe("successful");
    expect(mapProviderStatus("processing")).toBe("processing");
    expect(mapProviderStatus("declined")).toBe("failed");
    expect(mapProviderStatus(undefined, "submission_unknown")).toBe("submission_unknown");
  });

  it("does not downgrade a verified final success", () => {
    expect(shouldApplyProviderStatus("successful", "processing")).toBe(false);
    expect(shouldApplyProviderStatus("successful", "reversed")).toBe(true);
    expect(shouldApplyProviderStatus("reversed", "successful")).toBe(false);
  });
});
