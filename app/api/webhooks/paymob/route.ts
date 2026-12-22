import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { NextResponse } from "next/server";

import { connectToDatabase } from "@/lib/database";
import { createAndScheduleNextBillingInvoice } from "@/lib/schedule-next-invoice";
import { getExpectedPaymobIntegrationId } from "@/lib/payments/paymob-config";
import {
  encryptPaymobToken,
  getPaymobTokenEncryptionKeyVersion,
} from "@/lib/paymob-token-crypto";

import mongoose from "mongoose";
import BillingInvoice from "@/models/BillingInvoice";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";
import PaymobWebhookEvent from "@/models/PaymentWebhookEvent";
import SavedPaymentMethod from "@/models/SavedPaymentMethod";
import { settleInitialPayment, settleRenewalPayment } from "@/lib/billing/payment-settlement";
import User from "@/models/User";

// ============================================================================
// Types
// ============================================================================

type JsonRecord = Record<string, unknown>;

type WebhookEventInput = {
  eventKey: string;
  eventType: string;
  payloadHash: string;
  paymentId?: string | null;
  enrollmentId?: string | null;
  transactionId?: string;
  orderId?: string;
  subscriptionId?: string;
};

type WebhookEventLease = {
  eventId: string;
  leaseToken: string;
};

type WebhookEventClaim =
  | { acquired: true; lease: WebhookEventLease }
  | { acquired: false; reason: "processed" | "busy" };

const WEBHOOK_EVENT_LEASE_MS = 5 * 60 * 1000;

type SubscriptionStatus =
  | "pending"
  | "active"
  | "past_due"
  | "cancelled"
  | "suspended"
  | "terminated"
  | "unknown";

// ============================================================================
// General helpers
// ============================================================================

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    {
      received: false,
      error: message,
    },
    { status },
  );
}

function receivedResponse(extra: JsonRecord = {}) {
  return NextResponse.json(
    {
      received: true,
      ...extra,
    },
    { status: 200 },
  );
}

function isDuplicateKeyError(error: unknown): boolean {
  return isRecord(error) && error.code === 11000;
}

function hmacValue(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (value === null || value === undefined) {
    return "";
  }

  return String(value);
}

function readPaymobId(value: unknown): string | null {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  if (isRecord(value) && value.id !== undefined) {
    return String(value.id);
  }

  return null;
}

// ============================================================================
// Date helpers
// ============================================================================

/**
 * Paymob can provide next_billing as a date-only string, for example:
 *
 *   2026-05-31
 *
 * A date-only value does not include a timezone. Interpret it as midnight
 * in Africa/Cairo rather than relying on the server's local timezone.
 */
function cairoWallTimeToDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
): Date | null {
  const desiredWallTimeAsUtc = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
    millisecond,
  );

  if (!Number.isFinite(desiredWallTimeAsUtc)) {
    return null;
  }

  let candidate = desiredWallTimeAsUtc;

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  // Convert Cairo wall time into UTC, accounting for Cairo's applicable
  // timezone offset on that date.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = formatter.formatToParts(new Date(candidate));
    const values: Record<string, string> = {};

    for (const part of parts) {
      if (part.type !== "literal") {
        values[part.type] = part.value;
      }
    }

    const representedWallTimeAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
      millisecond,
    );

    const offset = representedWallTimeAsUtc - candidate;
    const adjusted = desiredWallTimeAsUtc - offset;

    if (adjusted === candidate) {
      break;
    }

    candidate = adjusted;
  }

  const result = new Date(candidate);

  return Number.isNaN(result.getTime()) ? null : result;
}

function parsePaymobNextBilling(value: unknown): Date | null {
  if (typeof value === "number") {
    const parsed = new Date(value);

    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  const raw = value.trim();

  // Date-only value: interpret as midnight in Cairo.
  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (dateOnlyMatch) {
    return cairoWallTimeToDate(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]),
      Number(dateOnlyMatch[3]),
    );
  }

  // Datetime without a timezone: interpret it as Cairo local time.
  const localDateTimeMatch = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/,
  );

  if (localDateTimeMatch) {
    return cairoWallTimeToDate(
      Number(localDateTimeMatch[1]),
      Number(localDateTimeMatch[2]),
      Number(localDateTimeMatch[3]),
      Number(localDateTimeMatch[4]),
      Number(localDateTimeMatch[5]),
      Number(localDateTimeMatch[6] ?? 0),
      Number((localDateTimeMatch[7] ?? "0").padEnd(3, "0")),
    );
  }

  // ISO datetime with an explicit timezone or UTC suffix.
  const parsed = new Date(raw);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ============================================================================
// HMAC helpers
// ============================================================================

function safeEqualHex(expectedHex: string, receivedHex: string): boolean {
  const expectedNormalized = expectedHex.trim().toLowerCase();
  const receivedNormalized = receivedHex.trim().toLowerCase();

  if (
    !/^[a-f0-9]{128}$/.test(expectedNormalized) ||
    !/^[a-f0-9]{128}$/.test(receivedNormalized)
  ) {
    return false;
  }

  const expected = Buffer.from(expectedNormalized, "hex");
  const received = Buffer.from(receivedNormalized, "hex");

  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}

/**
 * Transaction callback HMAC:
 * HMAC-SHA512 over Paymob's exact 20 transaction fields.
 */
function verifyTransactionHmac(
  transaction: JsonRecord,
  receivedHmac: string,
  secret: string,
): boolean {
  const order = isRecord(transaction.order) ? transaction.order : {};

  const sourceData = isRecord(transaction.source_data)
    ? transaction.source_data
    : {};

  const fields = [
    transaction.amount_cents,
    transaction.created_at,
    transaction.currency,
    transaction.error_occured,
    transaction.has_parent_transaction,
    transaction.id,
    transaction.integration_id,
    transaction.is_3d_secure,
    transaction.is_auth,
    transaction.is_capture,
    transaction.is_refunded,
    transaction.is_standalone_payment,
    transaction.is_voided,
    order.id,
    transaction.owner,
    transaction.pending,
    sourceData.pan,
    sourceData.sub_type,
    sourceData.type,
    transaction.success,
  ];

  const message = fields.map(hmacValue).join("");

  const expected = createHmac("sha512", secret).update(message).digest("hex");

  return safeEqualHex(expected, receivedHmac);
}

/**
 * Card-token callback HMAC:
 * HMAC-SHA512 over Paymob's exact 8 token fields.
 */
function verifyCardTokenHmac(
  tokenObject: JsonRecord,
  receivedHmac: string,
  secret: string,
): boolean {
  const fields = [
    tokenObject.card_subtype,
    tokenObject.created_at,
    tokenObject.email,
    tokenObject.id,
    tokenObject.masked_pan,
    tokenObject.merchant_id,
    tokenObject.order_id,
    tokenObject.token,
  ];

  const message = fields.map(hmacValue).join("");

  const expected = createHmac("sha512", secret).update(message).digest("hex");

  return safeEqualHex(expected, receivedHmac);
}

/**
 * Subscription callback HMAC.
 * This callback carries its HMAC in the JSON body.
 */
function verifySubscriptionHmac(
  triggerType: string,
  subscriptionId: string,
  receivedHmac: string,
  secret: string,
): boolean {
  const message = `${triggerType}for${subscriptionId}`;

  const expected = createHmac("sha512", secret).update(message).digest("hex");

  return safeEqualHex(expected, receivedHmac);
}

// ============================================================================
// Paymob configuration helpers
// ============================================================================

/**
 * This integration lookup applies to locally-created checkout payments:
 *
 * - Card checkout: 3DS integration.
 * - Wallet checkout: wallet integration.
 *
 * It does NOT identify automatic MOTO subscription renewals.
 */
function mapSubscriptionStatus(value: unknown): SubscriptionStatus {
  const state = String(value ?? "")
    .trim()
    .toLowerCase();

  if (state === "active") return "active";
  if (state === "pending") return "pending";

  if (state === "past_due" || state === "past due") {
    return "past_due";
  }

  if (state === "cancelled" || state === "canceled") {
    return "cancelled";
  }

  if (state === "suspended") return "suspended";
  if (state === "terminated") return "terminated";

  return "unknown";
}

// ============================================================================
// Webhook event idempotency
// ============================================================================

async function beginWebhookEvent(
  input: WebhookEventInput,
): Promise<WebhookEventClaim> {
  const now = new Date();

  // Create the event in received state. The unique eventKey protects
  // against simultaneous insertions of the same provider event.
  try {
    await PaymobWebhookEvent.updateOne(
      { eventKey: input.eventKey },
      {
        $setOnInsert: {
          eventKey: input.eventKey,
          eventType: input.eventType,
          status: "received",
          paymentId: input.paymentId ?? null,
          enrollmentId: input.enrollmentId ?? null,
          paymobTransactionId: input.transactionId,
          paymobOrderId: input.orderId,
          paymobSubscriptionId: input.subscriptionId,
          payloadHash: input.payloadHash,
          attempts: 0,
          receivedAt: now,
          processedAt: null,
          leaseToken: null,
          leaseExpiresAt: null,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }
  }

  const leaseToken = randomUUID();
  const leaseExpiresAt = new Date(now.getTime() + WEBHOOK_EVENT_LEASE_MS);

  // Atomic claim. A second worker cannot claim an unexpired processing event.
  // The null condition also allows recovery of older documents created
  // before lease fields existed.
  const claimed = await PaymobWebhookEvent.findOneAndUpdate(
    {
      eventKey: input.eventKey,
      payloadHash: input.payloadHash,
      $or: [
        { status: "received" },
        { status: "failed" },
        {
          status: "processing",
          leaseExpiresAt: { $lte: now },
        },
        {
          status: "processing",
          leaseExpiresAt: null,
        },
      ],
    },
    {
      $set: {
        status: "processing",
        leaseToken,
        leaseExpiresAt,
        processedAt: null,
      },
      $unset: {
        lastError: 1,
      },
      $inc: {
        attempts: 1,
      },
    },
    { new: true },
  );

  if (claimed) {
    return {
      acquired: true,
      lease: {
        eventId: claimed._id.toString(),
        leaseToken,
      },
    };
  }

  const current = await PaymobWebhookEvent.findOne({
    eventKey: input.eventKey,
  })
    .select("status")
    .lean();

  if (current?.status === "processed") {
    return { acquired: false, reason: "processed" };
  }

  // Do not acknowledge an event that another worker is still processing.
  // A 503 allows Paymob to retry if that worker crashes.
  return { acquired: false, reason: "busy" };
}

async function markEventProcessed(lease: WebhookEventLease) {
  const result = await PaymobWebhookEvent.updateOne(
    {
      _id: lease.eventId,
      status: "processing",
      leaseToken: lease.leaseToken,
    },
    {
      $set: {
        status: "processed",
        processedAt: new Date(),
      },
      $unset: {
        lastError: 1,
        leaseToken: 1,
        leaseExpiresAt: 1,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new Error(
      "Webhook event lease was lost before processing could be finalized.",
    );
  }
}

async function markEventFailed(
  lease: WebhookEventLease,
  error: unknown,
): Promise<boolean> {
  const result = await PaymobWebhookEvent.updateOne(
    {
      _id: lease.eventId,
      status: "processing",
      leaseToken: lease.leaseToken,
    },
    {
      $set: {
        status: "failed",
        lastError:
          error instanceof Error
            ? error.message.slice(0, 1000)
            : "Unknown webhook processing error.",
      },
      $unset: {
        leaseToken: 1,
        leaseExpiresAt: 1,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    console.warn(
      "[PAYMOB WEBHOOK] Could not mark event failed because its lease was lost.",
      { eventId: lease.eventId },
    );

    return false;
  }

  return true;
}

async function activateSavedPaymentMethod(paymentId: string): Promise<boolean> {
  const session = await mongoose.startSession();
  let activated = false;

  try {
    await session.withTransaction(async () => {
      activated = false;

      const payment = await Payment.findById(paymentId).session(session);

      if (
        !payment ||
        payment.kind !== "initial" ||
        payment.status !== "successful" ||
        payment.billingType !== "recurring" ||
        payment.paymentMethod !== "card" ||
        !payment.recurringConsentAt ||
        !payment.recurringConsentVersion ||
        !payment.paymobOrderId
      ) {
        return;
      }

      const method = await SavedPaymentMethod.findOne({
        initialPaymentId: payment._id,
      }).session(session);

      if (!method) return;

      // Verify that this saved method belongs to this exact payment.
      if (
        method.provider !== "paymob" ||
        !method.userId.equals(payment.userId) ||
        !method.initialPaymentId.equals(payment._id) ||
        method.initialPaymobOrderId !== payment.paymobOrderId ||
        (method.status !== "pending_activation" &&
          method.status !== "active") ||
        method.revokedAt != null
      ) {
        return;
      }

      const enrollment = await Enrollment.findOne({
        _id: payment.enrollmentId,
        userId: payment.userId,
        courseId: payment.courseId,
      }).session(session);

      if (
        !enrollment ||
        enrollment.status !== "active" ||
        enrollment.billingType !== "recurring" ||
        enrollment.paymentMethod !== "card"
      ) {
        return;
      }

      // Never silently replace another saved payment method.
      const existingMethodId = enrollment.savedPaymentMethodId?.toString();

      if (existingMethodId && existingMethodId !== method._id.toString()) {
        console.warn(
          "[PAYMOB WEBHOOK] Enrollment already has a different saved payment method.",
        );

        return;
      }

      // Atomically link the method only if the enrollment has no
      // saved method or is already linked to this exact method.
      const enrollmentUpdate = await Enrollment.updateOne(
        {
          _id: enrollment._id,
          userId: payment.userId,
          courseId: payment.courseId,
          status: "active",
          billingType: "recurring",
          paymentMethod: "card",
          $or: [
            { savedPaymentMethodId: null },
            { savedPaymentMethodId: method._id },
          ],
        },
        {
          $set: {
            savedPaymentMethodId: method._id,
          },
        },
        { session },
      );

      if (enrollmentUpdate.matchedCount !== 1) {
        return;
      }

      // Activate only after the enrollment link is safely established.
      if (method.status === "pending_activation") {
        const methodUpdate = await SavedPaymentMethod.updateOne(
          {
            _id: method._id,
            userId: payment.userId,
            initialPaymentId: payment._id,
            initialPaymobOrderId: payment.paymobOrderId,
            status: "pending_activation",
            revokedAt: null,
          },
          {
            $set: {
              status: "active",
            },
          },
          { session },
        );

        // Abort the whole transaction if activation failed.
        // This prevents an enrollment from pointing to an inactive method.
        if (methodUpdate.matchedCount !== 1) {
          throw new Error(
            "Saved payment method activation failed during transaction.",
          );
        }
      }

      activated = true;
    });

    return activated;
  } finally {
    await session.endSession();
  }
}

// ============================================================================
// Subscription-to-enrollment matching
// ============================================================================

async function findEnrollmentForSubscription(
  subscriptionData: JsonRecord,
  subscriptionId: string,
  planId: string,
) {
  // First choice: this subscription ID has already been saved.
  let enrollment = await Enrollment.findOne({
    paymobSubscriptionId: subscriptionId,
    billingType: "recurring",
    paymentMethod: "card",
  });

  if (enrollment) {
    return { enrollment, ambiguous: false };
  }

  // Second choice: identify the initial payment that created this subscription.
  // Paymob can include initial_transaction in subscription_data.
  const initialTransactionId =
    readPaymobId(subscriptionData.initial_transaction) ??
    readPaymobId(subscriptionData.initial_transaction_id);

  if (initialTransactionId) {
    const initialPayment = await Payment.findOne({
      provider: "paymob",
      paymobTransactionId: initialTransactionId,
      billingType: "recurring",
      paymentMethod: "card",
    }).select("_id enrollmentId userId courseId");

    if (initialPayment) {
      enrollment = await Enrollment.findOne({
        _id: initialPayment.enrollmentId,
        userId: initialPayment.userId,
        courseId: initialPayment.courseId,
        billingType: "recurring",
        paymentMethod: "card",
      });

      if (enrollment) {
        return { enrollment, ambiguous: false };
      }
    }
  }

  // Last choice: use the plan ID only if it identifies exactly one enrollment.
  // A plan can be shared by multiple customers, so findOne(planId) alone is
  // not safe.
  const candidates = await Enrollment.find({
    paymobPlanId: planId,
    billingType: "recurring",
    paymentMethod: "card",
  }).limit(2);

  if (candidates.length === 1) {
    return {
      enrollment: candidates[0],
      ambiguous: false,
    };
  }

  if (candidates.length > 1) {
    return {
      enrollment: null,
      ambiguous: true,
    };
  }

  return {
    enrollment: null,
    ambiguous: false,
  };
}

// ============================================================================
// Subscription callback
// ============================================================================

async function handleSubscriptionCallback(
  body: JsonRecord,
  payloadHash: string,
  secret: string,
) {
  const triggerType =
    typeof body.trigger_type === "string" ? body.trigger_type : "";

  const subscriptionData = isRecord(body.subscription_data)
    ? body.subscription_data
    : null;

  const receivedHmac = typeof body.hmac === "string" ? body.hmac : "";

  const subscriptionId = subscriptionData
    ? (readPaymobId(subscriptionData.id) ?? "")
    : "";

  const planIdValue =
    subscriptionData?.plan_id ?? subscriptionData?.subscription_plan_id;

  const planId = readPaymobId(planIdValue) ?? "";

  if (
    !triggerType ||
    !subscriptionData ||
    !subscriptionId ||
    !planId ||
    !receivedHmac
  ) {
    return errorResponse("Invalid subscription callback payload.", 400);
  }

  if (
    !verifySubscriptionHmac(triggerType, subscriptionId, receivedHmac, secret)
  ) {
    console.warn("[PAYMOB WEBHOOK] Invalid subscription HMAC.");

    return errorResponse("Invalid subscription HMAC.", 401);
  }

  await connectToDatabase();

  const match = await findEnrollmentForSubscription(
    subscriptionData,
    subscriptionId,
    planId,
  );

  if (match.ambiguous) {
    console.error(
      "[PAYMOB WEBHOOK] Subscription could not be matched safely.",
      {
        subscriptionId,
        planId,
        initialTransaction:
          readPaymobId(subscriptionData.initial_transaction) ??
          readPaymobId(subscriptionData.initial_transaction_id),
      },
    );

    return errorResponse(
      "Subscription matches multiple enrollments. Manual reconciliation is required.",
      409,
    );
  }

  const enrollment = match.enrollment;

  if (!enrollment) {
    console.error("[PAYMOB WEBHOOK] No enrollment found for subscription.", {
      subscriptionId,
      planId,
    });

    return errorResponse("Enrollment for subscription not found.", 404);
  }

  const latestPayment = await Payment.findOne({
    enrollmentId: enrollment._id,
  })
    .sort({ createdAt: -1 })
    .select("_id");

  const eventKey = [
    "subscription",
    subscriptionId,
    triggerType,
    payloadHash,
  ].join(":");

  const event = await beginWebhookEvent({
    eventKey,
    eventType: triggerType,
    payloadHash,
    paymentId: latestPayment?._id?.toString() ?? null,
    enrollmentId: enrollment._id.toString(),
    subscriptionId,
  });

  if (!event.acquired) {
    return event.reason === "processed"
      ? receivedResponse({
          duplicate: true,
          callbackType: "subscription",
        })
      : errorResponse(
          "Subscription callback is currently being processed. Retry later.",
          503,
        );
  }

  const eventLease = event.lease;

  try {
    const mappedStatus = mapSubscriptionStatus(subscriptionData.state);

    const update: JsonRecord = {
      paymobSubscriptionId: subscriptionId,
      paymobSubscriptionStatus: mappedStatus,
    };

    const nextBillingRaw = subscriptionData.next_billing;

    if (
      nextBillingRaw !== undefined &&
      nextBillingRaw !== null &&
      nextBillingRaw !== ""
    ) {
      const nextBilling = parsePaymobNextBilling(nextBillingRaw);

      if (!nextBilling) {
        throw new Error(
          `Invalid Paymob next_billing value: ${String(nextBillingRaw)}`,
        );
      }

      update.nextBillingAt = nextBilling;
    }

    const updatedEnrollment = await Enrollment.updateOne(
      { _id: enrollment._id },
      { $set: update },
    );

    if (updatedEnrollment.matchedCount !== 1) {
      throw new Error("Enrollment disappeared during subscription update.");
    }

    // Only schedule the next invoice when Paymob reports an active
    // subscription. The helper reloads the enrollment from the database.
    if (mappedStatus === "active") {
      await createAndScheduleNextBillingInvoice(enrollment._id.toString());
    }

    await markEventProcessed(eventLease);

    console.info("[PAYMOB WEBHOOK] Subscription callback processed.", {
      enrollmentId: enrollment._id.toString(),
      subscriptionId,
      triggerType,
      subscriptionStatus: mappedStatus,
    });

    return receivedResponse({
      callbackType: "subscription",
      processed: true,
    });
  } catch (error) {
    await markEventFailed(eventLease, error);
    throw error;
  }
}

// ============================================================================
// Card-token callback
// ============================================================================

async function handleTokenCallback(
  body: JsonRecord,
  request: Request,
  payloadHash: string,
  secret: string,
) {
  const tokenObject = isRecord(body.obj) ? body.obj : null;
  const receivedHmac = new URL(request.url).searchParams.get("hmac") ?? "";

  if (!tokenObject || !receivedHmac) {
    return errorResponse("Invalid card-token callback payload.", 400);
  }

  if (!verifyCardTokenHmac(tokenObject, receivedHmac, secret)) {
    console.warn("[PAYMOB WEBHOOK] Invalid card-token HMAC.");
    return errorResponse("Invalid card-token HMAC.", 401);
  }

  const orderId = readPaymobId(tokenObject.order_id);
  const providerTokenId = readPaymobId(tokenObject.id);
  const token =
    typeof tokenObject.token === "string" ? tokenObject.token.trim() : "";
  const email =
    typeof tokenObject.email === "string"
      ? tokenObject.email.trim().toLowerCase()
      : "";
  const maskedPan =
    typeof tokenObject.masked_pan === "string"
      ? tokenObject.masked_pan.trim()
      : "";
  const cardSubtype =
    typeof tokenObject.card_subtype === "string"
      ? tokenObject.card_subtype.trim()
      : null;

  if (
    !orderId ||
    !providerTokenId ||
    !token ||
    !email ||
    !maskedPan ||
    maskedPan.length > 32 ||
    (cardSubtype && cardSubtype.length > 64)
  ) {
    return errorResponse(
      "Card-token callback is missing required or valid fields.",
      400,
    );
  }

  await connectToDatabase();

  const payment = await Payment.findOne({
    provider: "paymob",
    paymobOrderId: orderId,
    kind: "initial",
    billingType: "recurring",
    paymentMethod: "card",
  });

  if (
    !payment ||
    !payment.recurringConsentAt ||
    !payment.recurringConsentVersion
  ) {
    return errorResponse(
      "Card token does not match a consented recurring checkout.",
      404,
    );
  }

  if (!["pending", "successful"].includes(payment.status)) {
    return errorResponse(
      "The initial payment is not eligible for card-token registration.",
      409,
    );
  }

  const [user, enrollment] = await Promise.all([
    User.findById(payment.userId).select("email").lean(),
    Enrollment.findOne({
      _id: payment.enrollmentId,
      userId: payment.userId,
      courseId: payment.courseId,
    }).lean(),
  ]);

  if (
    !user ||
    typeof user.email !== "string" ||
    !enrollment ||
    user.email.trim().toLowerCase() !== email
  ) {
    return errorResponse("Card token ownership could not be verified.", 409);
  }

  // ------------------------------------------------------------------------
  // 1. Claim this token callback
  // ------------------------------------------------------------------------

  const tokenEvent = await beginWebhookEvent({
    eventKey: ["card-token", providerTokenId, orderId, payloadHash].join(":"),
    eventType: "TOKEN",
    payloadHash,
    paymentId: payment._id.toString(),
    enrollmentId: enrollment._id.toString(),
    orderId,
  });

  if (!tokenEvent.acquired) {
    return tokenEvent.reason === "processed"
      ? receivedResponse({
          duplicate: true,
          callbackType: "card_token",
        })
      : errorResponse(
          "Card-token callback is currently being processed. Retry later.",
          503,
        );
  }

  const tokenEventLease = tokenEvent.lease;

  try {
    // ----------------------------------------------------------------------
    // 2. Encrypt and store the token
    // ----------------------------------------------------------------------

    const encryptedToken = encryptPaymobToken(token);
    const encryptionKeyVersion = getPaymobTokenEncryptionKeyVersion();

    // Never overwrite an existing provider token or its ownership.
    try {
      await SavedPaymentMethod.findOneAndUpdate(
        {
          provider: "paymob",
          providerTokenId,
        },
        {
          $setOnInsert: {
            userId: payment.userId,
            provider: "paymob",
            providerTokenId,
            encryptedToken,
            encryptionKeyVersion,
            maskedPan,
            cardSubtype,
            initialPaymentId: payment._id,
            initialPaymobOrderId: orderId,
            status: "pending_activation",
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }

      // A duplicate-key error can occur when two callbacks race against
      // either unique index. Ownership is checked below.
    }

    // ----------------------------------------------------------------------
    // 3. Verify both unique ownership relationships
    // ----------------------------------------------------------------------

    const [methodByToken, methodByPayment] = await Promise.all([
      SavedPaymentMethod.findOne({
        provider: "paymob",
        providerTokenId,
      }).lean(),

      SavedPaymentMethod.findOne({
        initialPaymentId: payment._id,
      }).lean(),
    ]);

    const sameRecord =
      !!methodByToken &&
      !!methodByPayment &&
      methodByToken._id.toString() === methodByPayment._id.toString();

    const belongsToPayment =
      sameRecord &&
      methodByToken.provider === "paymob" &&
      methodByToken.providerTokenId === providerTokenId &&
      methodByToken.userId.toString() === payment.userId.toString() &&
      methodByToken.initialPaymentId.toString() === payment._id.toString() &&
      methodByToken.initialPaymobOrderId === orderId;

    if (!belongsToPayment || !methodByToken) {
      console.warn(
        "[PAYMOB WEBHOOK] Card token ownership or payment association conflict.",
      );

      await markEventProcessed(tokenEventLease);

      return errorResponse(
        "Card token is already associated with another payment or user.",
        409,
      );
    }

    // ----------------------------------------------------------------------
    // 4. Reject revoked or invalid methods
    // ----------------------------------------------------------------------

    if (
      methodByToken.status === "revoked" ||
      methodByToken.status === "invalid"
    ) {
      await markEventProcessed(tokenEventLease);

      return errorResponse(
        "This saved payment method is no longer eligible for activation.",
        409,
      );
    }

    // ----------------------------------------------------------------------
    // 5. Re-read the initial Payment
    // ----------------------------------------------------------------------

    // The transaction callback may have completed while this callback
    // was encrypting or storing the token.
    const latestPayment = await Payment.findById(payment._id)
      .select("status")
      .lean();

    if (
      !latestPayment ||
      !["pending", "successful"].includes(latestPayment.status)
    ) {
      // Only invalidate a pending method. Never silently modify an active
      // method in response to an unexpected payment-state transition.
      await SavedPaymentMethod.updateOne(
        {
          _id: methodByToken._id,
          status: "pending_activation",
        },
        {
          $set: {
            status: "invalid",
          },
        },
      );

      await markEventProcessed(tokenEventLease);

      return errorResponse(
        "The initial payment is no longer eligible for card-token registration.",
        409,
      );
    }

    // ----------------------------------------------------------------------
    // 6. Activate only after the initial payment succeeds
    // ----------------------------------------------------------------------

    if (latestPayment.status === "successful") {
      if (methodByToken.status === "pending_activation") {
        const activated = await activateSavedPaymentMethod(
          payment._id.toString(),
        );

        if (!activated) {
          // This may be an enrollment conflict or a concurrent state change.
          // Re-read below before deciding whether activation actually failed.
          console.warn(
            "[PAYMOB WEBHOOK] Saved payment method activation returned false.",
            {
              paymentId: payment._id.toString(),
              methodId: methodByToken._id.toString(),
            },
          );
        }
      }

      // Verify that activation linked the exact method to the exact enrollment.
      const [activatedMethod, refreshedEnrollment] = await Promise.all([
        SavedPaymentMethod.findById(methodByToken._id).lean(),

        Enrollment.findOne({
          _id: payment.enrollmentId,
          userId: payment.userId,
          courseId: payment.courseId,
        })
          .select("savedPaymentMethodId status")
          .lean(),
      ]);

      if (
        !activatedMethod ||
        activatedMethod.status !== "active" ||
        !refreshedEnrollment ||
        refreshedEnrollment.status !== "active" ||
        refreshedEnrollment.savedPaymentMethodId?.toString() !==
          methodByToken._id.toString()
      ) {
        console.error(
          "[PAYMOB WEBHOOK] Initial payment succeeded, but saved-card activation could not be verified.",
        );

        // This is retryable: do not mark the callback processed.
        throw new Error(
          "Card token was received, but activation could not be verified.",
        );
      }

      // --------------------------------------------------------------------
      // 7. Schedule the next invoice
      // --------------------------------------------------------------------

      try {
        await createAndScheduleNextBillingInvoice(
          payment.enrollmentId.toString(),
        );
      } catch (error) {
        console.error(
          "[PAYMOB WEBHOOK] Failed to schedule billing invoice after card activation.",
          error,
        );

        throw new Error(
          "Card was activated, but billing invoice scheduling failed.",
          { cause: error },
        );
      }
    }

    // If the initial payment is still pending, leave the saved method in
    // pending_activation. The transaction callback will activate it later.

    // ----------------------------------------------------------------------
    // 8. Finalize the event only after processing succeeds
    // ----------------------------------------------------------------------

    await markEventProcessed(tokenEventLease);

    return receivedResponse({
      callbackType: "card_token",
      accepted: true,
      activated: latestPayment.status === "successful",
    });
  } catch (error) {
    // Only the current lease owner can mark this event failed.
    await markEventFailed(tokenEventLease, error);
    throw error;
  }
}

// ============================================================================
// Transaction callback
// ============================================================================

async function handleTransactionCallback(
  body: JsonRecord,
  request: Request,
  payloadHash: string,
  secret: string,
) {
  const transaction = isRecord(body.obj) ? body.obj : null;

  const receivedHmac = new URL(request.url).searchParams.get("hmac") ?? "";

  if (!transaction || !receivedHmac) {
    return errorResponse("Invalid transaction callback payload.", 400);
  }

  if (!verifyTransactionHmac(transaction, receivedHmac, secret)) {
    console.warn("[PAYMOB WEBHOOK] Invalid transaction HMAC.");

    return errorResponse("Invalid transaction HMAC.", 401);
  }

  const order = isRecord(transaction.order) ? transaction.order : null;

  if (!order || order.id === undefined || transaction.id === undefined) {
    return errorResponse(
      "Transaction callback is missing its order or transaction ID.",
      400,
    );
  }

  const transactionId = String(transaction.id);
  const orderId = String(order.id);

  const amountMinor = Number(transaction.amount_cents);
  const currency = String(transaction.currency ?? "").toUpperCase();

  const integrationId = Number(transaction.integration_id);

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 1 ||
    !Number.isSafeInteger(integrationId) ||
    integrationId <= 0
  ) {
    return errorResponse("Invalid transaction information.", 400);
  }

  console.info("[PAYMOB TRANSACTION CALLBACK VERIFIED]", {
    transactionId,
    orderId,
    success: transaction.success ?? null,
    pending: transaction.pending ?? null,
    errorOccurred: transaction.error_occured ?? null,
    integrationId,
    amountMinor,
  });

  await connectToDatabase();

  // For normal checkout payments, order.id connects Paymob's transaction
  // to the Paymob order saved against our local Payment document.
  const payment = await Payment.findOne({
    provider: "paymob",
    paymobOrderId: orderId,
  });

  if (!payment) {
    console.error(
      "[PAYMOB WEBHOOK] No local payment matches this Paymob order.",
      {
        orderId,
        transactionId,
        integrationId,
      },
    );

    // Do not acknowledge an unmatched successful transaction as processed.
    // Automatic subscription renewals need their own correlation handler.
    return errorResponse(
      "No local payment matches this Paymob order. Renewal reconciliation is required.",
      503,
    );
  }

  if (
    payment.amountMinor !== amountMinor ||
    payment.currency !== currency ||
    currency !== "EGP"
  ) {
    console.error("[PAYMOB WEBHOOK] Payment amount or currency mismatch.", {
      paymentId: payment._id.toString(),
      orderId,
      expectedAmount: payment.amountMinor,
      receivedAmount: amountMinor,
      expectedCurrency: payment.currency,
      receivedCurrency: currency,
    });

    return errorResponse("Payment amount or currency mismatch.", 400);
  }

  const expectedIntegrationId = getExpectedPaymobIntegrationId(payment);

  const actualIntegrationId = Number(transaction.integration_id);

  if (
    !Number.isSafeInteger(actualIntegrationId) ||
    actualIntegrationId !== expectedIntegrationId
  ) {
    console.warn("[PAYMOB WEBHOOK] Integration ID mismatch.", {
      paymentId: payment._id.toString(),
      expectedIntegrationId,
      actualIntegrationId,
    });

    return errorResponse(
      "Paymob integration does not match this payment.",
      409,
    );
  }

  const enrollment = await Enrollment.findOne({
    _id: payment.enrollmentId,
    userId: payment.userId,
    courseId: payment.courseId,
  });

  if (!enrollment) {
    return errorResponse("Enrollment not found.", 404);
  }

  const eventKey = ["transaction", transactionId, payloadHash].join(":");

  const event = await beginWebhookEvent({
    eventKey,
    eventType: String(body.type ?? "TRANSACTION"),
    payloadHash,
    paymentId: payment._id.toString(),
    enrollmentId: enrollment._id.toString(),
    transactionId,
    orderId,
  });

  if (!event.acquired) {
    return event.reason === "processed"
      ? receivedResponse({
          duplicate: true,
          callbackType: "transaction",
        })
      : errorResponse(
          "Transaction callback is currently being processed. Retry later.",
          503,
        );
  }

  const eventLease = event.lease;

  try {
    // ------------------------------------------------------------------------
    // Refund handling
    // ------------------------------------------------------------------------

    if (transaction.is_refunded === true) {
      const refundedAmount = Number(transaction.refunded_amount_cents ?? 0);

      if (
        Number.isSafeInteger(refundedAmount) &&
        refundedAmount >= payment.amountMinor
      ) {
        await Payment.updateOne(
          {
            _id: payment._id,
            status: "successful",
          },
          {
            $set: {
              status: "refunded",
            },
          },
        );

        // Revoke access only if this payment funded the current active period.
        await Enrollment.updateOne(
          {
            _id: enrollment._id,
            status: "active",
            lastSuccessfulPaymentId: payment._id,
          },
          {
            $set: {
              status: "expired",
              accessRevokedAt: new Date(),
            },
          },
        );
      } else {
        console.warn("[PAYMOB WEBHOOK] Partial refund needs manual review.", {
          paymentId: payment._id.toString(),
          refundedAmount,
          paymentAmount: payment.amountMinor,
        });
      }

      await markEventProcessed(eventLease);

      return receivedResponse({
        refunded: true,
      });
    }

    // ------------------------------------------------------------------------
    // Void handling
    // ------------------------------------------------------------------------

    if (transaction.is_voided === true) {
      await Payment.updateOne(
        {
          _id: payment._id,
          status: {
            $in: ["pending", "successful"],
          },
        },
        {
          $set: {
            status: "cancelled",
            failedAt: new Date(),
            failureCode: "PAYMOB_TRANSACTION_VOIDED",
            failureMessage: "The Paymob transaction was voided.",
          },
        },
      );

      await Enrollment.updateOne(
        {
          _id: enrollment._id,
          status: "active",
          lastSuccessfulPaymentId: payment._id,
        },
        {
          $set: {
            status: "expired",
            accessRevokedAt: new Date(),
          },
        },
      );

      await markEventProcessed(eventLease);

      return receivedResponse({
        voided: true,
      });
    }

    const isPendingResult =
      transaction.pending === true && transaction.success !== true;

    const isDefinitiveDecline =
      transaction.pending === false && transaction.success === false;

    const isConfirmedSuccess =
      transaction.pending === false &&
      transaction.success === true &&
      transaction.error_occured !== true;

    // Unknown or contradictory states must not be treated as declines
    // or successful payments.
    if (!isPendingResult && !isDefinitiveDecline && !isConfirmedSuccess) {
      throw new Error(
        "Paymob returned an ambiguous transaction state. Reconciliation is required.",
      );
    }

    // ------------------------------------------------------------------------
    // Pending transaction
    // ------------------------------------------------------------------------

    if (isPendingResult) {
      const isMitRenewal =
        payment.kind === "renewal" &&
        payment.billingType === "recurring" &&
        payment.paymentMethod === "card";

      if (isMitRenewal) {
        if (!payment.billingInvoiceId) {
          throw new Error(
            "Recurring card renewal has no associated billing invoice.",
          );
        }

        const session = await mongoose.startSession();

        try {
          await session.withTransaction(async () => {
            const currentPayment = await Payment.findOne({
              _id: payment._id,
              provider: "paymob",
              paymobOrderId: orderId,
            }).session(session);

            if (!currentPayment) {
              throw new Error(
                "MIT Payment could not be found during pending callback processing.",
              );
            }

            // Never allow a late pending callback to overwrite a final result.
            if (currentPayment.status !== "pending") {
              return;
            }

            if (
              currentPayment.mitSubmissionCount !== 1 ||
              !currentPayment.mitSubmissionStartedAt ||
              !currentPayment.savedPaymentMethodId ||
              !["submitting", "submitted", "outcome_unknown"].includes(
                currentPayment.mitAttemptStatus,
              )
            ) {
              throw new Error(
                "MIT Payment submission state is inconsistent with the pending callback.",
              );
            }

            const currentInvoice = await BillingInvoice.findOne({
              _id: currentPayment.billingInvoiceId,
              userId: currentPayment.userId,
              enrollmentId: currentPayment.enrollmentId,
              courseId: currentPayment.courseId,
              status: "open",
              billingType: "recurring",
              paymentMethod: "card",
              mitCurrentPaymentId: currentPayment._id,
              mitChargeStatus: {
                $in: ["processing", "outcome_unknown"],
              },
            }).session(session);

            if (!currentInvoice) {
              throw new Error(
                "The MIT invoice is not in a valid state for a pending transaction.",
              );
            }

            // Keep the Payment pending. The transaction webhook will later
            // determine whether it succeeded or was definitively declined.
            const paymentUpdate = await Payment.updateOne(
              {
                _id: currentPayment._id,
                status: "pending",
                mitSubmissionCount: 1,
                mitSubmissionStartedAt: { $ne: null },
                mitAttemptStatus: {
                  $in: ["submitting", "submitted", "outcome_unknown"],
                },
              },
              {
                $set: {
                  mitAttemptStatus: "submitted",
                  mitOutcomeUnknownAt: null,
                  mitLastErrorCode: null,
                  mitLastErrorMessage: null,
                  mitClaimId: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            if (paymentUpdate.matchedCount !== 1) {
              throw new Error(
                "Could not record the pending MIT Payment state.",
              );
            }

            const invoiceUpdate = await BillingInvoice.updateOne(
              {
                _id: currentInvoice._id,
                status: "open",
                mitCurrentPaymentId: currentPayment._id,
                mitChargeStatus: {
                  $in: ["processing", "outcome_unknown"],
                },
              },
              {
                $set: {
                  mitChargeStatus: "processing",
                  mitOutcomeUnknownAt: null,
                  mitNextAttemptAt: null,
                  mitLastErrorCode: null,
                  mitLastErrorMessage: null,
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            if (invoiceUpdate.matchedCount !== 1) {
              throw new Error(
                "Could not record the pending MIT invoice state.",
              );
            }
          });
        } finally {
          await session.endSession();
        }
      }

      // A later callback with a different payload hash can report the
      // final transaction result.
      await markEventProcessed(eventLease);

      return receivedResponse({
        pending: true,
      });
    }

    // ------------------------------------------------------------------------
    // Failed transaction
    // ------------------------------------------------------------------------

    // ------------------------------------------------------------------------
    // Failed transaction
    // ------------------------------------------------------------------------

    if (isDefinitiveDecline) {
      const failureMessage =
        isRecord(transaction.data) &&
        typeof transaction.data.message === "string"
          ? transaction.data.message.slice(0, 500)
          : "Paymob reported an unsuccessful transaction.";

      const failureCode = String(
        transaction.txn_response_code ?? "PAYMENT_FAILED",
      ).slice(0, 100);

      const isMitRenewal =
        payment.kind === "renewal" &&
        payment.billingType === "recurring" &&
        payment.paymentMethod === "card";

      if (isMitRenewal) {
        if (!payment.billingInvoiceId) {
          throw new Error(
            "Recurring card renewal has no associated billing invoice.",
          );
        }

        let alreadyFinalizedAs: "successful" | "failed" | null = null;

        const session = await mongoose.startSession();

        try {
          await session.withTransaction(async () => {
            const currentPayment = await Payment.findOne({
              _id: payment._id,
              provider: "paymob",
              paymobOrderId: orderId,
            }).session(session);

            if (!currentPayment) {
              throw new Error(
                "MIT Payment could not be found during decline processing.",
              );
            }

            // Make repeated callbacks for the same final transaction idempotent.
            // Do not overwrite an already-finalized transaction.
            // This also handles late or contradictory callbacks safely.
            if (
              currentPayment.paymobTransactionId === transactionId &&
              currentPayment.status === "successful" &&
              currentPayment.mitAttemptStatus === "succeeded"
            ) {
              alreadyFinalizedAs = "successful";
              return;
            }

            if (
              currentPayment.paymobTransactionId === transactionId &&
              currentPayment.status === "failed" &&
              currentPayment.mitAttemptStatus === "declined"
            ) {
              alreadyFinalizedAs = "failed";
              return;
            }

            if (
              currentPayment.status !== "pending" ||
              currentPayment.mitSubmissionCount !== 1 ||
              !currentPayment.mitSubmissionStartedAt ||
              !currentPayment.savedPaymentMethodId ||
              !["submitting", "submitted", "outcome_unknown"].includes(
                currentPayment.mitAttemptStatus,
              )
            ) {
              throw new Error(
                "MIT Payment is not in a valid state for definitive decline processing.",
              );
            }

            const currentInvoice = await BillingInvoice.findOne({
              _id: currentPayment.billingInvoiceId,
              userId: currentPayment.userId,
              enrollmentId: currentPayment.enrollmentId,
              courseId: currentPayment.courseId,
              status: "open",
              billingType: "recurring",
              paymentMethod: "card",
              mitCurrentPaymentId: currentPayment._id,
              mitChargeStatus: {
                $in: ["processing", "outcome_unknown"],
              },
            }).session(session);

            if (!currentInvoice) {
              throw new Error(
                "MIT invoice is not in a valid state for decline processing.",
              );
            }

            const now = new Date();
            const retryAt = new Date(now.getTime() + 5 * 60 * 1000);

            // Preserve the no-grace-period billing rule.
            // Do not schedule a retry beyond the invoice deadline.
            const canRetryBeforeDeadline =
              currentInvoice.status === "open" &&
              retryAt.getTime() < currentInvoice.dueAt.getTime();

            const nextChargeStatus = canRetryBeforeDeadline
              ? "retry_scheduled"
              : "manual_review";

            const paymentUpdate = await Payment.updateOne(
              {
                _id: currentPayment._id,
                status: "pending",
                paymobOrderId: orderId,
                mitSubmissionCount: 1,
                mitSubmissionStartedAt: { $ne: null },
                mitAttemptStatus: {
                  $in: ["submitting", "submitted", "outcome_unknown"],
                },
              },
              {
                $set: {
                  status: "failed",
                  failedAt: now,
                  failureCode,
                  failureMessage,

                  paymobTransactionId: transactionId,

                  mitAttemptStatus: "declined",
                  mitLastErrorCode: failureCode,
                  mitLastErrorMessage: failureMessage,
                  mitClaimId: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                  mitOutcomeUnknownAt: null,
                },
              },
              { session },
            );

            if (paymentUpdate.matchedCount !== 1) {
              throw new Error(
                "Could not record the definitive MIT Payment decline.",
              );
            }

            const invoiceUpdate = await BillingInvoice.updateOne(
              {
                _id: currentInvoice._id,
                status: { $in: ["open", "overdue"] },
                mitCurrentPaymentId: currentPayment._id,
                mitChargeStatus: {
                  $in: ["processing", "outcome_unknown"],
                },
              },
              {
                $set: {
                  mitChargeStatus: nextChargeStatus,
                  mitNextAttemptAt: canRetryBeforeDeadline ? retryAt : null,
                  mitLastAttemptAt: now,
                  mitLastErrorCode: failureCode,
                  mitLastErrorMessage: failureMessage,
                  mitOutcomeUnknownAt: null,
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            if (invoiceUpdate.matchedCount !== 1) {
              throw new Error(
                "Could not record the MIT invoice decline and next state.",
              );
            }
          });
        } finally {
          await session.endSession();
        }

        if (alreadyFinalizedAs) {
          await markEventProcessed(eventLease);

          return receivedResponse({
            duplicate: true,
            finalState: alreadyFinalizedAs,
          });
        }
      } else {
        // Preserve the existing failure behavior for initial payments
        // and manual wallet payments.
        await Payment.updateOne(
          {
            _id: payment._id,
            status: "pending",
          },
          {
            $set: {
              status: "failed",
              failedAt: new Date(),
              failureCode,
              failureMessage,
            },
          },
        );
      }

      await markEventProcessed(eventLease);

      return receivedResponse({
        successful: false,
        declined: true,
        renewal: isMitRenewal,
      });
    }

    if (!isConfirmedSuccess) {
      throw new Error(
        "Transaction did not reach a confirmed successful state.",
      );
    }

    // ------------------------------------------------------------------------
    // Successful transaction: confirm Payment
    // ------------------------------------------------------------------------

    // ========================================================================
    // Successful renewal payment
    // ========================================================================

    if (payment.kind === "renewal") {
      await settleRenewalPayment({
        paymentId: payment._id.toString(),
        transactionId,
      });

      // The settlement transaction has committed. The helper reloads the
      // now-active enrollment and creates the next billing-period invoice.
      await createAndScheduleNextBillingInvoice(enrollment._id.toString());

      await markEventProcessed(eventLease);

      console.info("[PAYMOB WEBHOOK] Renewal payment confirmed.", {
        paymentId: payment._id.toString(),
        enrollmentId: enrollment._id.toString(),
        transactionId,
        billingInvoiceId: payment.billingInvoiceId?.toString() ?? null,
      });

      return receivedResponse({
        successful: true,
        renewal: true,
      });
    }

    await settleInitialPayment({
      paymentId: payment._id.toString(),
      transactionId,
    });
    await activateSavedPaymentMethod(payment._id.toString());

    const confirmedPayment = await Payment.findById(payment._id);
    if (!confirmedPayment || confirmedPayment.status !== "successful") {
      throw new Error("Initial payment was not confirmed after settlement.");
    }

    // ------------------------------------------------------------------------
    // Schedule the next invoice
    // ------------------------------------------------------------------------

    // This helper must reload Enrollment from MongoDB and decide whether
    // billing is ready to be scheduled.
    //
    // For a recurring card payment, it may not schedule until the subscription
    // callback has saved paymobSubscriptionId and nextBillingAt.
    //
    // For a manual wallet payment, it can schedule using the activated
    // enrollment's next billing date.
    await createAndScheduleNextBillingInvoice(enrollment._id.toString());

    await markEventProcessed(eventLease);

    console.info("[PAYMOB WEBHOOK] Initial payment confirmed.", {
      paymentId: confirmedPayment._id.toString(),
      enrollmentId: enrollment._id.toString(),
      transactionId,
      paymentMethod: confirmedPayment.paymentMethod,
      billingType: confirmedPayment.billingType,
    });

    return receivedResponse({
      successful: true,
    });
  } catch (error) {
    await markEventFailed(eventLease, error);
    throw error;
  }
}

// ============================================================================
// Main webhook endpoint
// ============================================================================

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();

    let body: unknown;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return errorResponse("Invalid JSON callback body.", 400);
    }

    if (!isRecord(body)) {
      return errorResponse("Invalid callback body.", 400);
    }

    console.info("[PAYMOB WEBHOOK] Incoming callback:", {
      callbackType:
        body.type === "TOKEN"
          ? "TOKEN"
          : isRecord(body.subscription_data)
            ? "SUBSCRIPTION"
            : isRecord(body.obj)
              ? "TRANSACTION"
              : "UNKNOWN",
      receivedAt: new Date().toISOString(),
    });

    const hmacSecret = process.env.PAYMOB_HMAC_SECRET?.trim();

    if (!hmacSecret) {
      console.error("[PAYMOB WEBHOOK] HMAC secret is not configured.");

      return errorResponse("Webhook configuration is incomplete.", 503);
    }

    const payloadHash = createHash("sha256").update(rawBody).digest("hex");

    // ------------------------------------------------------------------------
    // Subscription callback
    // ------------------------------------------------------------------------

    if (
      typeof body.trigger_type === "string" &&
      isRecord(body.subscription_data)
    ) {
      return await handleSubscriptionCallback(body, payloadHash, hmacSecret);
    }

    // ------------------------------------------------------------------------
    // Card-token callback
    // ------------------------------------------------------------------------

    if (body.type === "TOKEN") {
      return await handleTokenCallback(body, request, payloadHash, hmacSecret);
    }

    // ------------------------------------------------------------------------
    // Transaction callback
    // ------------------------------------------------------------------------

    if (isRecord(body.obj)) {
      return await handleTransactionCallback(
        body,
        request,
        payloadHash,
        hmacSecret,
      );
    }

    return errorResponse("Unsupported Paymob callback type.", 400);
  } catch (error) {
    console.error("[PAYMOB WEBHOOK ERROR]", error);

    return errorResponse(
      "Webhook processing failed. Paymob may retry the callback.",
      500,
    );
  }
}
