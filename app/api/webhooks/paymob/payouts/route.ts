import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

import { connectToDatabase } from "@/lib/database";
import { parseProviderAmountMinor } from "@/lib/payouts/money";
import { applyCallbackResult, serializePayoutRequest } from "@/lib/payouts/request-service";
import { sendPayoutRequestNotifications } from "@/lib/payout-request-emails";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";
import PayoutsRequest from "@/models/PayoutsRequest";

interface JsonRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status });
}

function callbackSignature(body: JsonRecord): string | null {
  const secret = process.env.PAYMOB_PAYOUT_CALLBACK_HMAC_SECRET?.trim();
  const fields = process.env.PAYMOB_PAYOUT_CALLBACK_HMAC_FIELDS
    ?.split(",")
    .map((field) => field.trim())
    .filter(Boolean);

  if (!secret || !fields || fields.length === 0) {
    return null;
  }

  const values = fields.map((field) => {
    const value = body[field];
    if (value === undefined || value === null) {
      throw new Error(`Missing callback signature field: ${field}`);
    }
    return String(value);
  });

  return createHmac("sha512", secret).update(values.join(""), "utf8").digest("hex");
}

function providedSignature(request: Request, body: JsonRecord): string | null {
  const url = new URL(request.url);
  return (
    url.searchParams.get("hmac")?.trim() ??
    request.headers.get("x-paymob-hmac")?.trim() ??
    request.headers.get("x-payout-hmac")?.trim() ??
    (typeof body.hmac === "string" ? body.hmac.trim() : null)
  );
}

function hasValidSignature(expected: string, provided: string | null): boolean {
  if (!provided || !/^[a-f\d]+$/i.test(provided)) {
    return false;
  }

  const expectedBuffer = Buffer.from(expected, "hex");
  const providedBuffer = Buffer.from(provided, "hex");
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

function stringValue(body: JsonRecord, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "string" || typeof value === "number") {
      return String(value);
    }
  }

  return null;
}

function providerFeeMinor(body: JsonRecord): number | null {
  const fee = parseProviderAmountMinor(body.fees);
  const vat = parseProviderAmountMinor(body.vat);

  if (fee === null && vat === null) {
    return null;
  }

  return (fee ?? 0) + (vat ?? 0);
}

export async function POST(request: Request): Promise<NextResponse> {
  const rateLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.payoutWebhook,
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const rawBody = await request.text();
  let body: unknown;

  try {
    body = JSON.parse(rawBody);
  } catch {
    return json({ received: false, error: "Invalid callback payload." }, 400);
  }

  if (!isRecord(body)) {
    return json({ received: false, error: "Invalid callback payload." }, 400);
  }

  const configuredSecret = process.env.PAYMOB_PAYOUT_CALLBACK_HMAC_SECRET?.trim();
  const configuredFields = process.env.PAYMOB_PAYOUT_CALLBACK_HMAC_FIELDS?.trim();
  if (!configuredSecret || !configuredFields) {
    return json({ received: false, error: "Payout callback verification is not configured." }, 503);
  }

  let expectedSignature: string | null;
  try {
    expectedSignature = callbackSignature(body);
  } catch {
    return json({ received: false, error: "Callback signature fields are incomplete." }, 400);
  }

  if (!expectedSignature || !hasValidSignature(expectedSignature, providedSignature(request, body))) {
    return json({ received: false, error: "Invalid callback signature." }, 401);
  }

  const transactionId = stringValue(body, "transaction_id");
  const clientReference = stringValue(body, "client_reference_id", "reference");
  if (!transactionId && !clientReference) {
    return json({ received: false, error: "Callback has no transaction reference." }, 400);
  }

  try {
    await connectToDatabase();
    const payoutRequest = await PayoutsRequest.findOne({
      $or: [
        ...(transactionId ? [{ providerTransactionId: transactionId }] : []),
        ...(clientReference ? [{ reference: clientReference }] : []),
      ],
    });

    if (!payoutRequest) {
      return json({ received: true, matched: false });
    }

    const changed = await applyCallbackResult(
      payoutRequest,
      {
        transactionId,
        providerReference: stringValue(body, "reference", "client_reference_id"),
        providerStatus: stringValue(body, "disbursement_status", "status"),
        providerStatusDescription: stringValue(body, "status_description", "status_description"),
        providerFeeMinor: providerFeeMinor(body),
        rawStatusCode: stringValue(body, "status_code"),
      },
      null,
    );

    if (changed) {
      try {
        const updatedRequest = await PayoutsRequest.findById(payoutRequest._id);
        await sendPayoutRequestNotifications(
          serializePayoutRequest(updatedRequest ?? payoutRequest),
        );
      } catch (notificationError) {
        Sentry.captureException(notificationError, {
          tags: { domain: "payouts", operation: "webhook-status-email" },
          extra: { requestId: payoutRequest._id.toString() },
        });
        console.error("[paymob payout webhook] notification delivery failed", notificationError);
      }
    }

    return json({ received: true, matched: true, changed });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "webhook" },
    });
    console.error("[paymob payout webhook] failed", error);
    return json({ received: false, error: "Unable to process callback." }, 500);
  }
}
