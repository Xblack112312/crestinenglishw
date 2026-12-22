import { z } from "zod";

import {
  getExpectedPaymobIntegrationId,
  type PaymobPaymentContext,
} from "../payments/paymob-config";

const paymobApiBaseUrl = "https://accept.paymob.com/api";
const requestTimeoutMs = 10_000;

const authResponseSchema = z.object({
  token: z.string().min(1),
});

const transactionIdSchema = z.union([
  z.string().min(1),
  z.number().safe(),
]);

const transactionResponseSchema = z.object({
  id: transactionIdSchema.optional(),
  pending: z.boolean().optional(),
  success: z.boolean().optional(),
  is_refunded: z.boolean().optional(),
  is_refund: z.boolean().optional(),
  refunded_amount_cents: z.number().nonnegative().optional(),
  amount_cents: z.number().safe().optional(),
  currency: z.string().optional(),
  integration_id: z.number().safe().optional(),
  order: z.object({ id: transactionIdSchema }).passthrough().optional(),
  paid_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
});

export type PaymobVerificationInput = PaymobPaymentContext & {
  storedTransactionId: string | null;
  storedOrderId: string | null;
  merchantOrderReference: string | null;
  amountMinor: number;
  currency: string;
};

export type PaymobVerificationResult =
  | {
      kind: "verified";
      transactionId: string;
      orderId: string | null;
      amountMinor: number;
      currency: string;
      paidAt: string | null;
      refundedAmountMinor: number;
    }
  | { kind: "pending"; transactionId: string; orderId: string | null }
  | {
      kind: "failed" | "refunded" | "partially_refunded";
      transactionId: string;
      orderId: string | null;
      refundedAmountMinor: number;
    }
  | {
      kind: "mismatch";
      reason: "transaction_reference" | "order_reference" | "integration" | "amount" | "currency";
      expectedAmountMinor?: number;
      actualAmountMinor?: number;
      expectedCurrency?: string;
      actualCurrency?: string;
    }
  | { kind: "not_found" }
  | {
      kind: "unavailable";
      reason: "missing_provider_reference" | "configuration" | "provider" | "invalid_response";
    };

async function getPaymobAuthToken(apiKey: string): Promise<string | null> {
  const response = await fetch(`${paymobApiBaseUrl}/auth/tokens`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ api_key: apiKey }),
    cache: "no-store",
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  if (!response.ok) {
    return null;
  }

  const payload: unknown = await response.json();
  const parsed = authResponseSchema.safeParse(payload);

  if (!parsed.success) {
    return null;
  }

  return parsed.data.token;
}

async function lookupTransactionId(
  authToken: string,
  input: PaymobVerificationInput,
): Promise<string | "not_found" | null> {
  if (input.storedTransactionId) {
    return input.storedTransactionId;
  }

  if (!input.storedOrderId && !input.merchantOrderReference) {
    return null;
  }

  const lookupReferences = [
    ...(input.storedOrderId
      ? [{ order_id: input.storedOrderId }]
      : []),
    ...(input.merchantOrderReference
      ? [{ merchant_order_id: input.merchantOrderReference }]
      : []),
  ];

  for (const reference of lookupReferences) {
    const response = await fetch(
      `${paymobApiBaseUrl}/ecommerce/orders/transaction_inquiry`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          auth_token: authToken,
          ...reference,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(requestTimeoutMs),
      },
    );

    if (response.status === 404) {
      continue;
    }

    if (!response.ok) {
      return null;
    }

    const payload: unknown = await response.json();
    const parsed = transactionResponseSchema.safeParse(payload);

    if (!parsed.success || parsed.data.id === undefined) {
      return null;
    }

    return String(parsed.data.id);
  }

  return "not_found";
}

function getRefundOutcome(
  transaction: z.infer<typeof transactionResponseSchema>,
  expectedAmountMinor: number,
): "failed" | "refunded" | "partially_refunded" | null {
  if (transaction.pending) {
    return null;
  }

  const refundedAmount = transaction.refunded_amount_cents ?? 0;

  if (transaction.is_refunded || transaction.is_refund) {
    return refundedAmount > 0 && refundedAmount < expectedAmountMinor
      ? "partially_refunded"
      : "refunded";
  }

  if (refundedAmount > 0) {
    return refundedAmount >= expectedAmountMinor
      ? "refunded"
      : "partially_refunded";
  }

  if (transaction.success === false) {
    return "failed";
  }

  return null;
}

export async function verifyPaymobPayment(
  input: PaymobVerificationInput,
): Promise<PaymobVerificationResult> {
  if (
    !input.storedTransactionId &&
    !input.storedOrderId &&
    !input.merchantOrderReference
  ) {
    return { kind: "unavailable", reason: "missing_provider_reference" };
  }

  const apiKey = process.env.PAYMOB_API_KEY?.trim();
  if (!apiKey) {
    return { kind: "unavailable", reason: "configuration" };
  }

  let expectedIntegrationId: number;
  try {
    expectedIntegrationId = getExpectedPaymobIntegrationId(input);
  } catch {
    return { kind: "unavailable", reason: "configuration" };
  }

  try {
    const authToken = await getPaymobAuthToken(apiKey);
    if (!authToken) {
      return { kind: "unavailable", reason: "provider" };
    }

    const transactionId = await lookupTransactionId(authToken, input);
    if (transactionId === "not_found") {
      return { kind: "not_found" };
    }
    if (!transactionId) {
      return { kind: "unavailable", reason: "provider" };
    }

    const response = await fetch(
      `${paymobApiBaseUrl}/acceptance/transactions/${encodeURIComponent(transactionId)}`,
      {
        headers: { authorization: `Bearer ${authToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(requestTimeoutMs),
      },
    );
    if (response.status === 404) {
      return { kind: "not_found" };
    }
    if (!response.ok) {
      return { kind: "unavailable", reason: "provider" };
    }

    const payload: unknown = await response.json();
    const parsed = transactionResponseSchema.safeParse(payload);
    if (!parsed.success) {
      return { kind: "unavailable", reason: "invalid_response" };
    }

    const transaction = parsed.data;
    const confirmedTransactionId = transaction.id === undefined
      ? null
      : String(transaction.id);
    const confirmedOrderId = transaction.order?.id === undefined
      ? null
      : String(transaction.order.id);

    if (confirmedTransactionId !== transactionId) {
      return { kind: "mismatch", reason: "transaction_reference" };
    }
    if (
      input.storedOrderId &&
      confirmedOrderId !== input.storedOrderId
    ) {
      return { kind: "mismatch", reason: "order_reference" };
    }
    if (transaction.integration_id !== expectedIntegrationId) {
      return { kind: "mismatch", reason: "integration" };
    }
    if (transaction.amount_cents !== input.amountMinor) {
      return {
        kind: "mismatch",
        reason: "amount",
        expectedAmountMinor: input.amountMinor,
        actualAmountMinor: transaction.amount_cents,
      };
    }
    if (transaction.currency?.toUpperCase() !== input.currency.toUpperCase()) {
      return {
        kind: "mismatch",
        reason: "currency",
        expectedCurrency: input.currency,
        actualCurrency: transaction.currency,
      };
    }

    const refundOutcome = getRefundOutcome(transaction, input.amountMinor);
    if (refundOutcome) {
      return {
        kind: refundOutcome,
        transactionId,
        orderId: confirmedOrderId,
        refundedAmountMinor: transaction.refunded_amount_cents ?? 0,
      };
    }

    if (transaction.pending || transaction.success !== true) {
      return { kind: "pending", transactionId, orderId: confirmedOrderId };
    }

    return {
      kind: "verified",
      transactionId,
      orderId: confirmedOrderId,
      amountMinor: transaction.amount_cents,
      currency: transaction.currency ?? input.currency,
      paidAt: transaction.paid_at ?? transaction.created_at ?? null,
      refundedAmountMinor: 0,
    };
  } catch {
    return { kind: "unavailable", reason: "provider" };
  }
}
