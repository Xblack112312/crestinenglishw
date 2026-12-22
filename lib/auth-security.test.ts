import { describe, expect, it } from "vitest";

import {
  getSessionCookieName,
  isSessionEpoch,
  isValidSessionSubject,
  parseSessionEpoch,
  SESSION_MAX_AGE_SECONDS,
} from "./auth-security";

describe("auth session hardening", () => {
  it("uses a bounded session lifetime and secure production cookie name", () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(8 * 60 * 60);
    expect(getSessionCookieName(true)).toBe("__Secure-next-auth.session-token");
    expect(getSessionCookieName(false)).toBe("next-auth.session-token");
  });

  it("requires a positive session epoch", () => {
    expect(parseSessionEpoch(undefined)).toBe(1);
    expect(parseSessionEpoch("7")).toBe(7);
    expect(() => parseSessionEpoch("0")).toThrow();
    expect(() => parseSessionEpoch("not-a-number")).toThrow();
    expect(isSessionEpoch(7)).toBe(true);
    expect(isSessionEpoch("7")).toBe(false);
  });

  it("accepts only Mongo ObjectId session subjects", () => {
    expect(isValidSessionSubject("507f1f77bcf86cd799439011")).toBe(true);
    expect(isValidSessionSubject("victim@example.com")).toBe(false);
    expect(isValidSessionSubject("507f1f77bcf86cd79943901")).toBe(false);
  });
});
