import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("resend", () => ({
  Resend: class ResendMock {},
}));

import { getResendFromEmail } from "./resend";

describe("Resend configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts a sender value with a dotenv trailing semicolon", () => {
    vi.stubEnv(
      "RESEND_FROM_EMAIL",
      '"CrestInEnglish <noreply@crestinenglish.online>";',
    );

    expect(getResendFromEmail()).toBe(
      "CrestInEnglish <noreply@crestinenglish.online>",
    );
  });

  it("rejects an invalid sender value", () => {
    vi.stubEnv("RESEND_FROM_EMAIL", "not-an-email;");

    expect(getResendFromEmail()).toBeNull();
  });
});
