import { afterEach, describe, expect, it, vi } from "vitest";

import { verifyPaymobPayment } from "./payments";

const paymentInput = {
  kind: "initial" as const,
  billingType: "recurring" as const,
  paymentMethod: "card" as const,
  storedTransactionId: "456",
  storedOrderId: "789",
  merchantOrderReference: "crest-payment-123",
  amountMinor: 12_500,
  currency: "EGP",
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function successfulTransaction(overrides: Record<string, unknown> = {}) {
  return {
    id: 456,
    pending: false,
    success: true,
    is_refunded: false,
    amount_cents: 12_500,
    currency: "EGP",
    integration_id: 321,
    order: { id: 789 },
    paid_at: "2026-12-12T10:00:00Z",
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("verifyPaymobPayment", () => {
  it("looks up the stored transaction ID and verifies its order and integration", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction()));
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyPaymobPayment(paymentInput);

    expect(result).toEqual({
      kind: "verified",
      transactionId: "456",
      orderId: "789",
      amountMinor: 12_500,
      currency: "EGP",
      paidAt: "2026-12-12T10:00:00Z",
      refundedAmountMinor: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/acceptance/transactions/456");
  });

  it("uses Paymob order inquiry when a transaction ID was not saved", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse({ id: 456 }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction()));
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyPaymobPayment({
      ...paymentInput,
      storedTransactionId: null,
    });

    expect(result.kind).toBe("verified");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/ecommerce/orders/transaction_inquiry");
  });

  it("falls back to the saved merchant reference when the order ID is missing", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse({ id: 456 }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction()));
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyPaymobPayment({
      ...paymentInput,
      storedTransactionId: null,
      storedOrderId: null,
    });

    expect(result.kind).toBe("verified");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      auth_token: "test-auth-token",
      merchant_order_id: "crest-payment-123",
    });
  });

  it("reports amount and currency mismatches instead of a missing payment", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({ amount_cents: 1_000 })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyPaymobPayment(paymentInput)).resolves.toMatchObject({
      kind: "mismatch",
      reason: "amount",
      expectedAmountMinor: 12_500,
      actualAmountMinor: 1_000,
    });

    const currencyFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({ currency: "USD" })));
    vi.stubGlobal("fetch", currencyFetch);

    await expect(verifyPaymobPayment(paymentInput)).resolves.toMatchObject({
      kind: "mismatch",
      reason: "currency",
      expectedCurrency: "EGP",
      actualCurrency: "USD",
    });
  });

  it("reports a Paymob 404 as not found after a valid lookup", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse({}, 404));
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyPaymobPayment(paymentInput)).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("rejects a transaction that belongs to a different stored order", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({
        order: { id: 999 },
      })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyPaymobPayment(paymentInput)).resolves.toEqual({
      kind: "mismatch",
      reason: "order_reference",
    });
  });

  it("preserves pending, refunded, and provider-unavailable outcomes", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    vi.stubEnv("PAYMOB_CARD_3DS_INTEGRATION_ID", "321");

    const pendingFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({ pending: true, success: false })));
    vi.stubGlobal("fetch", pendingFetch);
    await expect(verifyPaymobPayment(paymentInput)).resolves.toMatchObject({ kind: "pending" });

    const failedFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({
        pending: false,
        success: false,
      })));
    vi.stubGlobal("fetch", failedFetch);
    await expect(verifyPaymobPayment(paymentInput)).resolves.toMatchObject({
      kind: "failed",
    });

    const refundFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ token: "test-auth-token" }))
      .mockResolvedValueOnce(jsonResponse(successfulTransaction({ refunded_amount_cents: 4_000 })));
    vi.stubGlobal("fetch", refundFetch);
    await expect(verifyPaymobPayment(paymentInput)).resolves.toMatchObject({ kind: "partially_refunded" });

    const unavailableFetch = vi.fn().mockResolvedValueOnce(jsonResponse({}, 401));
    vi.stubGlobal("fetch", unavailableFetch);
    await expect(verifyPaymobPayment(paymentInput)).resolves.toEqual({
      kind: "unavailable",
      reason: "provider",
    });

    const timeoutFetch = vi.fn().mockRejectedValueOnce(new Error("timeout"));
    vi.stubGlobal("fetch", timeoutFetch);
    await expect(verifyPaymobPayment(paymentInput)).resolves.toEqual({
      kind: "unavailable",
      reason: "provider",
    });
  });

  it("does not call Paymob or claim not found when references are missing", async () => {
    vi.stubEnv("PAYMOB_API_KEY", "test-api-key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await verifyPaymobPayment({
      ...paymentInput,
      storedTransactionId: null,
      storedOrderId: null,
      merchantOrderReference: null,
    });

    expect(result).toEqual({ kind: "unavailable", reason: "missing_provider_reference" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
