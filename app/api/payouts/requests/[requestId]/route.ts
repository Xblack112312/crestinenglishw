import { Types } from "mongoose";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import {
  inquirePayoutByReference,
  PaymobPayoutNetworkError,
  PaymobPayoutProviderError,
} from "@/lib/paymob-payout";
import {
  applyCallbackResult,
  findPayoutRequestById,
  serializePayoutRequest,
} from "@/lib/payouts/request-service";
import { sendPayoutRequestNotifications } from "@/lib/payout-request-emails";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";

const noStoreHeaders = { "Cache-Control": "private, no-store" };

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ requestId: string }> },
): Promise<NextResponse> {
  try {
    const ipLimit = await enforceRateLimit(
      _request,
      rateLimiters.payoutRequestsRead,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userId = new Types.ObjectId(admin._id.toString());
    const userLimit = await enforceRateLimit(
      _request,
      rateLimiters.payoutRequestsRead,
      `user:${userId.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    const { requestId } = await context.params;
    await connectToDatabase();
    const payoutRequest = await findPayoutRequestById(requestId, userId);

    if (!payoutRequest) {
      return json({ success: false, error: "Payout request not found." }, 404);
    }

    return json({ success: true, request: serializePayoutRequest(payoutRequest) });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ success: false, error: error.message }, error.status);
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "request-detail-read" },
    });
    console.error("[payout request] GET failed", error);
    return json({ success: false, error: "Unable to load the payout request." }, 500);
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ requestId: string }> },
): Promise<NextResponse> {
  let requestIdForError = "unknown";

  try {
    const ipLimit = await enforceRateLimit(
      _request,
      rateLimiters.payoutRequestReconcile,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userId = new Types.ObjectId(admin._id.toString());
    const userLimit = await enforceRateLimit(
      _request,
      rateLimiters.payoutRequestReconcile,
      `user:${userId.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    const { requestId } = await context.params;
    requestIdForError = requestId;
    await connectToDatabase();
    const payoutRequest = await findPayoutRequestById(requestId, userId);

    if (!payoutRequest) {
      return json({ success: false, error: "Payout request not found." }, 404);
    }

    if (![
      "submission_unknown",
      "requires_review",
      "submitted",
      "processing",
    ].includes(payoutRequest.status)) {
      return json({ success: true, changed: false, request: serializePayoutRequest(payoutRequest) });
    }

    const result = await inquirePayoutByReference(payoutRequest.reference);
    if (!result) {
      return json({
        success: true,
        changed: false,
        request: serializePayoutRequest(payoutRequest),
        message: "Paymob has not returned a matching transaction yet.",
      }, 202);
    }

    const changed = await applyCallbackResult(payoutRequest, result, admin._id);
    const updatedRequest = await findPayoutRequestById(requestId, userId);
    const dto = serializePayoutRequest(updatedRequest ?? payoutRequest);
    if (changed) {
      try {
        await sendPayoutRequestNotifications(dto);
      } catch (notificationError) {
        Sentry.captureException(notificationError, {
          tags: { domain: "payouts", operation: "request-status-email" },
          extra: { requestId },
        });
        console.error("[payout request] notification delivery failed", notificationError);
      }
    }

    return json({ success: true, changed, request: dto });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ success: false, error: error.message }, error.status);
    }

    if (error instanceof PaymobPayoutNetworkError || error instanceof PaymobPayoutProviderError) {
      Sentry.captureException(error, {
        tags: { domain: "payouts", operation: "request-reconcile-provider" },
        extra: { requestId: requestIdForError },
      });
      return json({ success: false, code: error.code, error: error.message }, 503);
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "request-reconcile" },
      extra: { requestId: requestIdForError },
    });
    console.error("[payout request] reconciliation failed", error);
    return json({ success: false, error: "Unable to reconcile the payout request." }, 500);
  }
}
