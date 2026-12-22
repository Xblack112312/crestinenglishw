import mongoose, {
  Types,
  type HydratedDocument,
} from "mongoose";

import { PAYOUT_DEDUCTION_RATE_BPS } from "@/lib/payouts/constants";
import {
  completePayoutBalance,
  releasePayoutBalance,
  reverseCompletedPayoutBalance,
} from "@/lib/payouts/payout-service";
import {
  mapProviderStatus,
  shouldApplyProviderStatus,
  statusDescription,
} from "@/lib/payouts/status";
import type { PayoutSubmissionResult } from "@/lib/paymob-payout";
import type { PayoutRequestDto } from "@/lib/payouts/types";
import PayoutsRequest, {
  type IPayoutStatusHistoryEntry,
  type IPayoutsRequest,
} from "@/models/PayoutsRequest";

type PayoutRequestDocument = HydratedDocument<IPayoutsRequest>;

function dateValue(value?: Date | null): string {
  return value?.toISOString() ?? "";
}

export function serializePayoutRequest(
  document: PayoutRequestDocument | (IPayoutsRequest & { _id: Types.ObjectId }),
): PayoutRequestDto {
  const deductionAmountMinor = Math.max(
    0,
    document.grossAmountMinor - document.netPayoutAmountMinor,
  );

  return {
    id: document._id.toString(),
    reference: document.reference,
    requesterUserId: document.userId.toString(),
    requesterName: document.requesterName,
    requesterEmail: document.requesterEmail,
    currency: document.currency,
    grossAmountMinor: document.grossAmountMinor,
    deductionRateBps: PAYOUT_DEDUCTION_RATE_BPS,
    deductionAmountMinor,
    netPayoutAmountMinor: document.netPayoutAmountMinor,
    actualProviderFeeMinor: document.actualProviderFeeMinor ?? null,
    providerTransactionId: document.providerTransactionId ?? null,
    providerReference: document.providerReference ?? null,
    destination: {
      id: document.destinationSnapshot.id.toString(),
      type: document.destinationSnapshot.type,
      provider: document.destinationSnapshot.provider,
      walletProvider: document.destinationSnapshot.walletProvider ?? null,
      bankName: document.destinationSnapshot.bankName ?? null,
      cardBrand: document.destinationSnapshot.cardBrand ?? null,
      expiryMonth: document.destinationSnapshot.expiryMonth ?? null,
      expiryYear: document.destinationSnapshot.expiryYear ?? null,
      maskedValue: document.destinationSnapshot.maskedValue,
      label: document.destinationSnapshot.label,
    },
    providerStatus: document.providerStatus ?? null,
    providerStatusDescription:
      document.providerStatusDescription ?? null,
    status: document.status,
    statusDescription: document.statusDescription,
    expectedProcessingWindow: document.expectedProcessingWindow,
    createdAt: dateValue(document.createdAt),
    updatedAt: dateValue(document.updatedAt),
    submittedAt: dateValue(document.submittedAt),
    completedAt: dateValue(document.completedAt),
    statusHistory: document.statusHistory.map(
      (entry: IPayoutStatusHistoryEntry) => ({
        status: entry.status,
        description: entry.description,
        providerStatus: entry.providerStatus ?? null,
        createdAt: entry.createdAt.toISOString(),
      }),
    ),
  };
}

export async function findPayoutRequestById(
  requestId: string,
  userId?: Types.ObjectId,
): Promise<PayoutRequestDocument | null> {
  if (!Types.ObjectId.isValid(requestId)) {
    return null;
  }

  return PayoutsRequest.findOne({
    _id: requestId,
    ...(userId ? { userId } : {}),
  }).exec();
}

const activeStatuses = new Set([
  "pending",
  "submitted",
  "processing",
  "requires_review",
  "submission_unknown",
]);

/**
 * Apply a provider callback exactly once and move the reserved balance with it.
 * The request status and balance transition share one MongoDB transaction.
 */
export async function applyCallbackResult(
  _request: PayoutRequestDocument,
  result: PayoutSubmissionResult,
  actorId: Types.ObjectId | null,
): Promise<boolean> {
  const session = await mongoose.startSession();

  try {
    let changed = false;

    await session.withTransaction(async () => {
      const request = await PayoutsRequest.findById(_request._id).session(
        session,
      );

      if (!request) {
        return;
      }

      const nextStatus = mapProviderStatus(result.providerStatus);
      if (!shouldApplyProviderStatus(request.status, nextStatus)) {
        return;
      }

      const statusChanged = request.status !== nextStatus;
      const providerDataChanged =
        request.providerTransactionId !== result.transactionId ||
        request.providerReference !== result.providerReference ||
        request.providerStatus !== result.providerStatus ||
        request.providerStatusDescription !==
          result.providerStatusDescription ||
        request.actualProviderFeeMinor !== result.providerFeeMinor;

      if (!statusChanged && !providerDataChanged) {
        return;
      }

      const now = new Date();
      const wasActive = activeStatuses.has(request.status);

      if (nextStatus === "successful" && request.status !== "successful") {
        const completed = await completePayoutBalance(
          request.userId,
          request.grossAmountMinor,
          session,
        );

        if (!completed) {
          throw new Error(
            "Unable to complete the payout balance transition for a successful request.",
          );
        }
      } else if (
        nextStatus === "reversed" &&
        request.status === "successful"
      ) {
        const reversed = await reverseCompletedPayoutBalance(
          request.userId,
          request.grossAmountMinor,
          session,
        );

        if (!reversed) {
          throw new Error(
            "Unable to reverse the paid payout balance for the reversed request.",
          );
        }
      } else if (
        (nextStatus === "failed" || nextStatus === "reversed") &&
        wasActive
      ) {
        const released = await releasePayoutBalance(
          request.userId,
          request.grossAmountMinor,
          session,
        );

        if (!released) {
          throw new Error(
            "Unable to release the reserved payout balance for the final request status.",
          );
        }
      }

      const update: Record<string, unknown> = {
        status: nextStatus,
        statusDescription: statusDescription(
          nextStatus,
          result.providerStatusDescription,
        ),
        providerTransactionId: result.transactionId,
        providerReference: result.providerReference,
        providerStatus: result.providerStatus,
        providerStatusDescription: result.providerStatusDescription,
        actualProviderFeeMinor: result.providerFeeMinor,
        lastUpdatedBy: actorId,
      };

      if (nextStatus === "submitted" || nextStatus === "processing") {
        update.submittedAt = request.submittedAt ?? now;
      }

      if (
        nextStatus === "successful" ||
        nextStatus === "failed" ||
        nextStatus === "reversed"
      ) {
        update.completedAt = request.completedAt ?? now;
      }

      const historyEntry: IPayoutStatusHistoryEntry = {
        status: nextStatus,
        description: String(update.statusDescription),
        actorType: actorId ? "admin" : "system",
        actorId: actorId ?? undefined,
        providerStatus: result.providerStatus,
        createdAt: now,
      };

      const updateOperation: {
        $set: Record<string, unknown>;
        $push: { statusHistory: IPayoutStatusHistoryEntry };
        $unset?: Record<string, 1>;
      } = {
        $set: update,
        $push: { statusHistory: historyEntry },
      };

      if (
        nextStatus === "successful" ||
        nextStatus === "failed" ||
        nextStatus === "reversed"
      ) {
        updateOperation.$unset = { activeRequestUserId: 1 };
      }

      await PayoutsRequest.updateOne(
        { _id: request._id },
        updateOperation,
        { session },
      );

      changed = true;
    });

    return changed;
  } finally {
    await session.endSession();
  }
}

