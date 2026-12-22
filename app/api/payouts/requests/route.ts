
import mongoose, {
  Types,
  type HydratedDocument,
} from "mongoose";

import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

import {
  AuthorizationError,
  requireAdmin,
} from "@/lib/server";

import { connectToDatabase } from "@/lib/database";

import {
  enforceRateLimit,
  rateLimiters,
} from "@/lib/rate-limit";

import {
  PAYOUT_CURRENCY,
  PAYOUT_EXPECTED_PROCESSING_WINDOW,
  PAYOUT_MINIMUM_MINOR_BY_TYPE,
} from "@/lib/payouts/constants";

import { parseAmountMinor } from "@/lib/payouts/money";
import { resolvePayoutBalanceSource } from "@/lib/payouts/earnings-service";

import {
  payoutRequestCreateSchema,
} from "@/lib/validation/payouts";

import {
  sendPayoutRequestNotifications,
} from "@/lib/payout-request-emails";

import {
  PAYOUT_REQUEST_STATUSES,
} from "@/lib/payouts/types";
import { serializePayoutRequest } from "@/lib/payouts/request-service";

import PayoutBalance from "@/models/PayoutBalance";
import PayoutDestination from "@/models/PayoutDestination";
import PayoutsRequest, {
  type IPayoutsRequest,
} from "@/models/PayoutsRequest";
import {
  createDestinationSnapshot,
  generatePayoutReference,
  calculateAvailablePayoutBalanceMinor,
  reservePayoutBalance,
  ensurePayoutBalance,
  reconcilePayoutBalanceEarnedMinor,
} from "@/lib/payouts/payout-service";

const noStoreHeaders = {
  "Cache-Control": "private, no-store",
};

type RequestTransactionResult =
  | {
      kind: "already_processed";
      request: HydratedDocument<IPayoutsRequest>;
    }
  | {
      kind: "active_request";
      request: HydratedDocument<IPayoutsRequest>;
    }
  | {
      kind: "destination_unavailable";
    }
  | {
      kind: "balance_missing";
    }
  | {
      kind: "insufficient_balance";
      availableBalanceMinor: number;
    }
  | {
      kind: "below_minimum";
      minimumMinor: number;
    }
  | {
      kind: "created";
      request: HydratedDocument<IPayoutsRequest>;
      availableBalanceBefore: number;
    };

function json(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: noStoreHeaders,
  });
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parsePositiveInteger(
  value: string | null,
  fallback: number,
  maximum: number,
): number | null {
  if (value === null || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > maximum
  ) {
    return null;
  }

  return parsed;
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);

  const date = new Date(
    Date.UTC(year, month - 1, day),
  );

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// GET /api/payouts/requests
// Retrieves payout requests and their summary for the authenticated admin.

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const ipLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutRequestsRead,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userId = new Types.ObjectId(admin._id.toString());
    const userLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutRequestsRead,
      `user:${userId.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    const url = new URL(request.url);

    const page = parsePositiveInteger(
      url.searchParams.get("page"),
      1,
      10_000,
    );

    const pageSize = parsePositiveInteger(
      url.searchParams.get("pageSize"),
      20,
      50,
    );

    if (page === null || pageSize === null) {
      return json(
        {
          success: false,
          code: "INVALID_PAGINATION",
          error: "Invalid pagination parameters.",
        },
        400,
      );
    }

    const search = (
      url.searchParams.get("search") ?? ""
    ).trim();

    const status = (
      url.searchParams.get("status") ?? "all"
    ).trim();

    const dateFrom = url.searchParams.get("dateFrom");
    const dateTo = url.searchParams.get("dateTo");

    if (search.length > 120) {
      return json(
        {
          success: false,
          error: "Search query is too long.",
        },
        400,
      );
    }

    if (
      status !== "all" &&
      !(PAYOUT_REQUEST_STATUSES as readonly string[]).includes(
        status,
      )
    ) {
      return json(
        {
          success: false,
          error: "Invalid payout request status.",
        },
        400,
      );
    }

    if (
      (dateFrom && !isValidDateOnly(dateFrom)) ||
      (dateTo && !isValidDateOnly(dateTo))
    ) {
      return json(
        {
          success: false,
          error: "Invalid date filter.",
        },
        400,
      );
    }

    if (
      dateFrom &&
      dateTo &&
      dateFrom > dateTo
    ) {
      return json(
        {
          success: false,
          error: "The starting date cannot be after the ending date.",
        },
        400,
      );
    }

    await connectToDatabase();

    const filter: Record<string, unknown> = { userId };

    if (status !== "all") {
      filter.status = status;
    }

    if (search) {
      const searchRegex = new RegExp(
        escapeRegex(search),
        "i",
      );

      filter.$or = [
        { reference: searchRegex },
        { requesterName: searchRegex },
        { requesterEmail: searchRegex },
      ];
    }

    const createdAt: Record<string, Date> = {};

    if (dateFrom) {
      createdAt.$gte = new Date(
        `${dateFrom}T00:00:00.000Z`,
      );
    }

    if (dateTo) {
      createdAt.$lte = new Date(
        `${dateTo}T23:59:59.999Z`,
      );
    }

    if (Object.keys(createdAt).length > 0) {
      filter.createdAt = createdAt;
    }

    const skip = (page - 1) * pageSize;

    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const now = new Date();

    const pendingFilter = {
      userId,
      status: {
        $in: ["pending", "approved", "processing"],
      },
    };

    const successfulThisMonthFilter = {
      userId,
      status: "successful",
      completedAt: {
        $gte: startOfMonth,
        $lte: now,
      },
    };

    const [
      requests,
      total,
      pendingSummary,
      monthSummary,
      latestRequest,
    ] = await Promise.all([
      PayoutsRequest.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),

      PayoutsRequest.countDocuments(filter),

      PayoutsRequest.aggregate([
        { $match: pendingFilter },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            grossAmountMinor: {
              $sum: "$grossAmountMinor",
            },
          },
        },
      ]),

      PayoutsRequest.aggregate([
        { $match: successfulThisMonthFilter },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            netAmountMinor: {
              $sum: "$netPayoutAmountMinor",
            },
          },
        },
      ]),

      PayoutsRequest.findOne({ userId })
        .sort({ createdAt: -1 })
        .select("grossAmountMinor status createdAt")
        .lean(),
    ]);

    const pending = pendingSummary[0];
    const month = monthSummary[0];

    return json({
      success: true,

      requests: requests.map((item) =>
        serializePayoutRequest(
          item as unknown as IPayoutsRequest & { _id: Types.ObjectId },
        ),
      ),

      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(
          1,
          Math.ceil(total / pageSize),
        ),
      },

      summary: {
        pendingCount: pending?.count ?? 0,

        pendingGrossAmountMinor:
          pending?.grossAmountMinor ?? 0,

        successfulThisMonthCount:
          month?.count ?? 0,

        successfulThisMonthNetAmountMinor:
          month?.netAmountMinor ?? 0,

        latestRequest: latestRequest
          ? {
              grossAmountMinor:
                latestRequest.grossAmountMinor,
              status: latestRequest.status,
              createdAt:
                latestRequest.createdAt?.toISOString() ?? null,
            }
          : null,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json(
        {
          success: false,
          error: error.message,
        },
        error.status,
      );
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "requests-read" },
    });
    console.error("[payout requests] GET failed", error);

    return json(
      {
        success: false,
        code: "PAYOUT_REQUESTS_UNAVAILABLE",
        error: "Unable to load payout requests.",
      },
      500,
    );
  }
}

// POST /api/payouts/requests
// Creates an internal withdrawal request.
// No Paymob API calls are made.


export async function POST(
  request: Request,
): Promise<NextResponse> {
  try {
    // 1. IP-based rate limiting.
    const ipLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutRequestCreate,
    );

    if (ipLimit) {
      return ipLimit;
    }

    // 2. Authenticate and authorize the administrator.
    const admin = await requireAdmin();

    const userId = new Types.ObjectId(admin._id.toString());

    // 3. User-specific rate limiting.
    const userLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutRequestCreate,
      `user:${userId.toString()}`,
    );

    if (userLimit) {
      return userLimit;
    }

    // 4. Parse and validate the request body.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return json(
        {
          success: false,
          code: "INVALID_JSON",
          error: "Invalid JSON request body.",
        },
        400,
      );
    }

    const parsed = payoutRequestCreateSchema.safeParse(body);

    if (!parsed.success) {
      return json(
        {
          success: false,
          code: "INVALID_REQUEST",
          error: "Invalid withdrawal request.",
        },
        400,
      );
    }

    const amountMinor = parseAmountMinor(parsed.data.amount);

    if (amountMinor === null) {
      return json(
        {
          success: false,
          code: "INVALID_AMOUNT",
          error: "Enter a positive amount with up to two decimal places.",
        },
        400,
      );
    }

    // 5. Connect to MongoDB.
    await connectToDatabase();

    if (!admin.email || !admin.name) {
      return json(
        {
          success: false,
          code: "REQUESTER_PROFILE_INCOMPLETE",
          error: "Your account must have a name and email address.",
        },
        400,
      );
    }

    // 6. Ensure that the administrator has an internal payout balance.
    // This creates a zero-initialized record only when one does not exist.
    // Existing earnings and balance values are never overwritten.
    await ensurePayoutBalance(userId);

    // Keep the withdrawal transaction backed by the same current balance
    // source exposed by GET /api/payouts/balance.
    const balanceSource = await resolvePayoutBalanceSource(userId);
    await reconcilePayoutBalanceEarnedMinor(
      userId,
      balanceSource.earnedBalanceMinor,
    );

    // 7. Create the withdrawal request and reserve funds atomically.
    const session = await mongoose.startSession();

    let transactionResult:
      | RequestTransactionResult
      | undefined;

    let duplicateKeyConflict = false;

    try {
      transactionResult = await session.withTransaction(
        async (): Promise<RequestTransactionResult> => {
          // 7.1 Check idempotency.
          const existingRequest = await PayoutsRequest.findOne({
            userId,
            idempotencyKey: parsed.data.idempotencyKey,
          }).session(session);

          if (existingRequest) {
            return {
              kind: "already_processed",
              request: existingRequest,
            };
          }

          // 7.2 Prevent multiple active withdrawal requests.
          const existingActiveRequest = await PayoutsRequest.findOne({
            activeRequestUserId: userId,
          }).session(session);

          if (existingActiveRequest) {
            return {
              kind: "active_request",
              request: existingActiveRequest,
            };
          }

          // 7.3 Verify that the destination belongs to this administrator.
          const destination = await PayoutDestination.findOne({
            _id: parsed.data.destinationId,
            userId,
            status: "active",
          })
            .select(
              "type provider walletProvider bankName cardBrand expiryMonth expiryYear maskedValue label status",
            )
            .session(session);

          if (!destination) {
            return {
              kind: "destination_unavailable",
            };
          }

          // 7.4 Validate the minimum withdrawal amount.
          const minimumMinor =
            PAYOUT_MINIMUM_MINOR_BY_TYPE[destination.type];

          if (amountMinor < minimumMinor) {
            return {
              kind: "below_minimum",
              minimumMinor,
            };
          }

          // 7.5 Retrieve the internal payout balance.
          const balance = await PayoutBalance.findOne({
            userId,
          }).session(session);

          if (!balance) {
            return {
              kind: "balance_missing",
            };
          }

          // 7.6 Calculate the available balance.
          const availableBalanceBefore =
            calculateAvailablePayoutBalanceMinor(balance);

          if (amountMinor > availableBalanceBefore) {
            return {
              kind: "insufficient_balance",
              availableBalanceMinor: availableBalanceBefore,
            };
          }

          // 7.7 Reserve the requested amount.
          // The balance update is conditional and atomic.
          const reserved = await reservePayoutBalance(
            userId,
            amountMinor,
            session,
          );

          if (!reserved) {
            return {
              kind: "insufficient_balance",
              availableBalanceMinor: availableBalanceBefore,
            };
          }

          // 7.8 Create an immutable destination snapshot.
          const destinationSnapshot =
            createDestinationSnapshot(destination);

          const reference = generatePayoutReference();

          const statusDescription =
            "Your withdrawal request has been received and is pending review.";

          // 7.9 Create the withdrawal request inside the same transaction.
          const [newRequest] = await PayoutsRequest.create(
            [
              {
                reference,

                idempotencyKey: parsed.data.idempotencyKey,

                userId,
                requesterEmail: admin.email.toLowerCase(),
                requesterName: admin.name,

                activeRequestUserId: userId,

                currency: PAYOUT_CURRENCY,

                // Current policy: no withdrawal deduction.
                // Gross and net amounts are therefore identical.
                grossAmountMinor: amountMinor,
                netPayoutAmountMinor: amountMinor,

                destinationId: destination._id,
                destinationType: destination.type,
                maskedDestination: destination.maskedValue,
                destinationSnapshot,

                status: "pending",
                statusDescription,

                expectedProcessingWindow:
                  PAYOUT_EXPECTED_PROCESSING_WINDOW,

                adminNote: null,
                rejectionReason: null,

                reviewedBy: null,
                reviewedAt: null,
                processedAt: null,
                completedAt: null,

                adminNotificationStatus: "pending",
                requesterNotificationStatus: "pending",

                adminNotificationError: null,
                requesterNotificationError: null,

                adminNotificationSentAt: null,
                requesterNotificationSentAt: null,

                lastUpdatedBy: userId,

                statusHistory: [
                  {
                    status: "pending",
                    description: statusDescription,
                    actorType: "user",
                    actorId: userId,
                    createdAt: new Date(),
                  },
                ],
              },
            ],
            { session },
          );

          return {
            kind: "created",
            request: newRequest,
            availableBalanceBefore,
          };
        },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }

      duplicateKeyConflict = true;
    } finally {
      await session.endSession();
    }

    // 8. Recover concurrent duplicate submissions.
    if (duplicateKeyConflict) {
      const existingRequest = await PayoutsRequest.findOne({
        userId,
        idempotencyKey: parsed.data.idempotencyKey,
      });

      if (existingRequest) {
        return json(
          {
            success: true,
            alreadyProcessed: true,
            request: serializePayoutRequest(existingRequest),
          },
          200,
        );
      }

      const activeRequest = await PayoutsRequest.findOne({
        activeRequestUserId: userId,
      });

      if (activeRequest) {
        return json(
          {
            success: false,
            code: "ACTIVE_REQUEST_EXISTS",
            error:
              "You already have a withdrawal request awaiting completion.",
            request: serializePayoutRequest(activeRequest),
          },
          409,
        );
      }

      return json(
        {
          success: false,
          code: "DUPLICATE_REQUEST",
          error: "A conflicting withdrawal request already exists.",
        },
        409,
      );
    }

    if (!transactionResult) {
      return json(
        {
          success: false,
          code: "PAYOUT_TRANSACTION_FAILED",
          error:
            "Unable to complete the withdrawal request transaction.",
        },
        500,
      );
    }

    // 9. Handle transaction outcomes.
    switch (transactionResult.kind) {
      case "already_processed":
        if (
          transactionResult.request.adminNotificationStatus !== "sent" ||
          transactionResult.request.requesterNotificationStatus !== "sent"
        ) {
          try {
            await sendPayoutRequestNotifications(
              serializePayoutRequest(transactionResult.request),
            );
          } catch (notificationError) {
            Sentry.captureException(notificationError, {
              tags: {
                domain: "payouts",
                operation: "request-email-retry",
              },
              extra: { requestId: transactionResult.request._id.toString() },
            });
            console.error(
              "[payout requests] email retry failed",
              notificationError,
            );
          }
        }

        {
          const refreshedRequest = await PayoutsRequest.findById(
            transactionResult.request._id,
          );

          return json(
            {
              success: true,
              alreadyProcessed: true,
              request: serializePayoutRequest(
                refreshedRequest ?? transactionResult.request,
              ),
            },
            200,
          );
        }

      case "active_request":
        return json(
          {
            success: false,
            code: "ACTIVE_REQUEST_EXISTS",
            error:
              "You already have a withdrawal request awaiting completion.",
            request: serializePayoutRequest(
              transactionResult.request,
            ),
          },
          409,
        );

      case "destination_unavailable":
        return json(
          {
            success: false,
            code: "DESTINATION_NOT_FOUND",
            error: "The selected payout method is unavailable.",
          },
          404,
        );

      case "balance_missing":
        return json(
          {
            success: false,
            code: "PAYOUT_BALANCE_NOT_CONFIGURED",
            error:
              "Your internal payout balance has not been configured.",
          },
          409,
        );

      case "below_minimum":
        return json(
          {
            success: false,
            code: "AMOUNT_BELOW_MINIMUM",
            error: `The minimum withdrawal for this payout method is ${(
              transactionResult.minimumMinor / 100
            ).toFixed(2)} EGP.`,
            minimumAmountMinor: transactionResult.minimumMinor,
          },
          400,
        );

      case "insufficient_balance":
        return json(
          {
            success: false,
            code: "INSUFFICIENT_PAYOUT_BALANCE",
            error:
              "Your available payout balance cannot cover this withdrawal.",
            availableBalanceMinor:
              transactionResult.availableBalanceMinor,
            currency: PAYOUT_CURRENCY,
          },
          409,
        );
    }

    // 10. The transaction has committed successfully.
    // Send administrator and requester notifications outside the transaction.
    const createdRequest = transactionResult.request;

    try {
      await sendPayoutRequestNotifications(
        serializePayoutRequest(createdRequest),
      );
    } catch (notificationError) {
      Sentry.captureException(notificationError, {
        tags: { domain: "payouts", operation: "request-email" },
        extra: { requestId: createdRequest._id.toString() },
      });
      console.error(
        "[payout requests] email delivery failed",
        notificationError,
      );
    }

    // 11. Retrieve the final request.
    const finalRequest = await PayoutsRequest.findById(
      createdRequest._id,
    );

    const responseRequest =
      finalRequest ?? createdRequest;

    // 12. Return the created request and updated available balance.
    return json(
      {
        success: true,

        request: serializePayoutRequest(
          responseRequest,
        ),

        balance: {
          currency: PAYOUT_CURRENCY,
          availableBalanceMinor: Math.max(
            0,
            transactionResult.availableBalanceBefore -
              createdRequest.grossAmountMinor,
          ),
        },
      },
      201,
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json(
        {
          success: false,
          error: error.message,
        },
        error.status,
      );
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "request-create" },
    });
    console.error("[payout requests] POST failed", error);

    return json(
      {
        success: false,
        code: "PAYOUT_REQUEST_FAILED",
        error: "Unable to create the withdrawal request.",
      },
      500,
    );
  }
}

