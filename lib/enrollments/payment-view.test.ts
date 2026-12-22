import { describe, expect, it } from "vitest";

import {
  mapEnrollmentPaymentHistory,
  normalizeInvoiceStatus,
  normalizePaymentStatus,
} from "./payment-view";
import type { EnrollmentSummaryDto, PaymentSummaryDto } from "./client";

const successfulInitialPayment: PaymentSummaryDto = {
  id: "payment-initial",
  invoiceId: null,
  paymentMethod: "card",
  status: "successful",
  amountMinor: 12_500,
  currency: "EGP",
  paidAt: "2026-12-01T10:00:00.000Z",
  createdAt: "2026-12-01T09:59:00.000Z",
  transactionId: "transaction-456",
  orderId: "order-789",
};

function createPaymentSummary(
  overrides: Partial<EnrollmentSummaryDto> = {},
): Pick<
  EnrollmentSummaryDto,
  "paymentMethod" | "lastSuccessfulPayment" | "latestInvoice"
> {
  return {
    paymentMethod: "card",
    lastSuccessfulPayment: null,
    latestInvoice: null,
    ...overrides,
  };
}

describe("enrollment payment presentation", () => {
  it("shows a successful invoice-less initial payment", () => {
    const history = mapEnrollmentPaymentHistory(
      createPaymentSummary({
        lastSuccessfulPayment: successfulInitialPayment,
      }),
    );

    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: "payment-initial",
      paymentId: "payment-initial",
      invoiceId: undefined,
      status: "paid",
      amountMinor: 12_500,
      currency: "EGP",
      transactionId: "transaction-456",
      paymobOrderId: "order-789",
    });
  });

  it("keeps a prior successful payment separate from an unpaid invoice", () => {
    const history = mapEnrollmentPaymentHistory(
      createPaymentSummary({
        lastSuccessfulPayment: successfulInitialPayment,
        latestInvoice: {
          id: "invoice-current",
          status: "open",
          amountMinor: 12_500,
          currency: "EGP",
          dueAt: "2026-12-31T00:00:00.000Z",
          paidAt: null,
          payment: null,
        },
      }),
    );

    expect(history).toHaveLength(2);
    expect(history[0]?.status).toBe("paid");
    expect(history[1]).toMatchObject({
      id: "invoice-current",
      invoiceId: "invoice-current",
      paymentId: undefined,
      status: "pending",
    });
  });

  it("does not duplicate a renewal payment already listed as successful", () => {
    const renewalPayment: PaymentSummaryDto = {
      ...successfulInitialPayment,
      id: "payment-renewal",
      invoiceId: "invoice-current",
      paymentMethod: "wallet",
      orderId: "order-renewal",
    };
    const history = mapEnrollmentPaymentHistory(
      createPaymentSummary({
        paymentMethod: "wallet",
        lastSuccessfulPayment: renewalPayment,
        latestInvoice: {
          id: "invoice-current",
          status: "paid",
          amountMinor: 12_500,
          currency: "EGP",
          dueAt: "2026-12-31T00:00:00.000Z",
          paidAt: renewalPayment.paidAt,
          payment: {
            id: renewalPayment.id,
            status: renewalPayment.status,
            paymentMethod: renewalPayment.paymentMethod,
            amountMinor: renewalPayment.amountMinor,
            currency: renewalPayment.currency,
            paidAt: renewalPayment.paidAt,
            createdAt: renewalPayment.createdAt,
            transactionId: renewalPayment.transactionId,
            orderId: renewalPayment.orderId,
          },
        },
      }),
    );

    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: "payment-renewal",
      invoiceId: "invoice-current",
      method: "mobile_wallet",
      status: "paid",
    });
  });

  it("normalizes every stored payment and invoice status", () => {
    expect(normalizePaymentStatus("successful")).toBe("paid");
    expect(normalizePaymentStatus("pending")).toBe("pending");
    expect(normalizePaymentStatus("failed")).toBe("failed");
    expect(normalizePaymentStatus("cancelled")).toBe("failed");
    expect(normalizePaymentStatus("expired")).toBe("failed");
    expect(normalizePaymentStatus("refunded")).toBe("refunded");

    expect(normalizeInvoiceStatus("paid")).toBe("paid");
    expect(normalizeInvoiceStatus("open")).toBe("pending");
    expect(normalizeInvoiceStatus("overdue")).toBe("pending");
    expect(normalizeInvoiceStatus("void")).toBe("failed");
    expect(normalizeInvoiceStatus(null)).toBeNull();
  });
});
