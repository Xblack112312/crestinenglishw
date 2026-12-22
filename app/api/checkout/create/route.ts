import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { AuthorizationError, requireRole } from "@/lib/server";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";

import BillingInvoice from "@/models/BillingInvoice";
import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";

type PaymentMethod = "card" | "wallet";
type CheckoutType = "initial" | "renewal";
type JsonRecord = Record<string, unknown>;

interface PaymobIntentionResponse {
  id?: string;
  intention_order_id?: string | number;
  client_secret?: string;
  payment_keys?: Array<{
    order_id?: string | number;
  }>;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function getIntegrationId(name: string): number {
  const value = Number(getRequiredEnv(name));
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must contain a valid positive integer.`);
  }
  return value;
}

function getUrl(value: string, name: string, requireHttps: boolean): string {
  const url = new URL(value);

  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && !requireHttps)
  ) {
    throw new Error(`${name} must use HTTPS.`);
  }

  return url.toString().replace(/\/+$/, "");
}

const PRODUCTION_APP_URL = "https://crestinenglishlearning.vercel.app";

function getCheckoutAppUrl(): string {
  const configuredUrl = process.env.APP_URL?.trim();

  // Paymob must never send customers to a developer's localhost from Vercel.
  if (process.env.VERCEL === "1") {
    return getUrl(PRODUCTION_APP_URL, "APP_URL", true);
  }

  return getUrl(
    configuredUrl || getRequiredEnv("APP_URL"),
    "APP_URL",
    false,
  );
}

function normalizeEgyptianPhone(value: string): string | null {
  const phone = value.replace(/[\s()-]/g, "");

  if (/^01[0125]\d{8}$/.test(phone)) return `+2${phone}`;
  if (/^201[0125]\d{8}$/.test(phone)) return `+${phone}`;
  if (/^\+201[0125]\d{8}$/.test(phone)) return phone;

  return null;
}

function getNameParts(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const firstName = parts.shift() || "Student";
  const lastName = parts.join(" ") || firstName;
  return { firstName, lastName };
}

async function readJson(response: Response): Promise<JsonRecord | null> {
  const value: unknown = await response.json().catch(() => null);
  return isRecord(value) ? value : null;
}

function jsonError(error: string, message: string, status: number) {
  return NextResponse.json({ error, message }, { status });
}

async function markPaymentFailed(
  paymentId: string,
  code: string,
  message: string,
) {
  await Payment.updateOne(
    { _id: paymentId, status: "pending" },
    {
      $set: {
        status: "failed",
        failedAt: new Date(),
        failureCode: code,
        failureMessage: message.slice(0, 500),
      },
    },
  );
}

async function expireInitialCheckout(enrollmentId: string) {
  await Enrollment.updateOne(
    { _id: enrollmentId, status: "pending_payment" },
    { $set: { pendingCheckoutExpiresAt: new Date() } },
  );
}

export async function POST(request: Request) {
  let paymentIdForCleanup: string | null = null;
  let enrollmentIdForCleanup: string | null = null;
  let cleanupInitialEnrollment = false;

  try {
    // -----------------------------------------------------------------------
    // 1. Parse and validate the request
    // -----------------------------------------------------------------------

    const rawBody: unknown = await request.json().catch(() => null);
    if (!isRecord(rawBody)) {
      return jsonError("INVALID_REQUEST", "Invalid request body.", 400);
    }

    const courseId =
      typeof rawBody.courseId === "string" ? rawBody.courseId.trim() : "";

    const paymentMethodValue = rawBody.paymentMethod;
    if (paymentMethodValue !== "card" && paymentMethodValue !== "wallet") {
      return jsonError(
        "INVALID_PAYMENT_METHOD",
        "Invalid payment method.",
        400,
      );
    }
    const paymentMethod: PaymentMethod = paymentMethodValue;

    const recurringConsent = rawBody.recurringConsent;
    const rawPhoneNumber =
      typeof rawBody.phoneNumber === "string" ? rawBody.phoneNumber.trim() : "";

    const checkoutTypeValue = rawBody.checkoutType;
    if (
      checkoutTypeValue !== undefined &&
      checkoutTypeValue !== "initial" &&
      checkoutTypeValue !== "renewal"
    ) {
      return jsonError("INVALID_CHECKOUT_TYPE", "Invalid checkout type.", 400);
    }

    const checkoutType: CheckoutType =
      checkoutTypeValue === "renewal" ? "renewal" : "initial";

    const billingInvoiceId =
      typeof rawBody.billingInvoiceId === "string"
        ? rawBody.billingInvoiceId.trim()
        : "";

    if (!/^[a-f\d]{24}$/i.test(courseId)) {
      return jsonError("INVALID_COURSE_ID", "Invalid course identifier.", 400);
    }

    if (
      checkoutType === "renewal" &&
      !/^[a-f\d]{24}$/i.test(billingInvoiceId)
    ) {
      return jsonError(
        "INVALID_BILLING_INVOICE",
        "A valid billing invoice ID is required for renewal.",
        400,
      );
    }

    if (
      checkoutType === "initial" &&
      paymentMethod === "card" &&
      recurringConsent !== true
    ) {
      return jsonError(
        "RECURRING_CONSENT_REQUIRED",
        "You must authorize recurring card payments to continue.",
        400,
      );
    }

    const phoneNumber = normalizeEgyptianPhone(rawPhoneNumber);
    if (!phoneNumber) {
      return jsonError(
        "INVALID_PHONE_NUMBER",
        "Enter a valid Egyptian mobile number, such as 01012345678.",
        400,
      );
    }

    const ipLimitResponse = await enforceRateLimit(
      request,
      rateLimiters.checkoutCreate,
    );

    if (ipLimitResponse) {
      return ipLimitResponse;
    }

    // -----------------------------------------------------------------------
    // 2. Authenticate the student and connect to MongoDB
    // -----------------------------------------------------------------------

    // Resolve the purchaser from the signed JWT subject, not the session
    // email field or any client-supplied account identifier.
    const student = await requireRole("student");

    const userLimitResponse = await enforceRateLimit(
      request,
      rateLimiters.checkoutCreate,
      `user:${student._id.toString()}`,
    );

    if (userLimitResponse) {
      return userLimitResponse;
    }

    // -----------------------------------------------------------------------
    // 3. Validate profile only for initial purchases
    // -----------------------------------------------------------------------

    const gradeNumber = Number(student.grade?.replace("grade-", ""));
    const educationSystem = student.educationSystem;

    if (
      checkoutType === "initial" &&
      (!student.onboardingComplete ||
        !Number.isInteger(gradeNumber) ||
        gradeNumber < 7 ||
        gradeNumber > 12 ||
        !educationSystem)
    ) {
      return jsonError(
        "PROFILE_INCOMPLETE",
        "Complete your grade and education system before enrolling.",
        422,
      );
    }

    // -----------------------------------------------------------------------
    // 4. Load course
    // -----------------------------------------------------------------------

    const course =
      checkoutType === "initial"
        ? await Course.findOne({
            _id: courseId,
            status: "published",
            targetGrades: gradeNumber,
            targetEducationSystems: educationSystem,
          })
        : await Course.findById(courseId);

    if (!course) {
      return jsonError(
        "COURSE_NOT_AVAILABLE",
        "This course is unavailable.",
        404,
      );
    }

    // -----------------------------------------------------------------------
    // 5. Load current enrollment and, for renewals, the exact invoice
    // -----------------------------------------------------------------------

    const now = new Date();
    let enrollment = await Enrollment.findOne({
      userId: student._id,
      courseId: course._id,
    });

    const billingInvoice =
      checkoutType === "renewal"
        ? await BillingInvoice.findOne({
            _id: billingInvoiceId,
            userId: student._id,
            courseId: course._id,
            status: { $in: ["open", "overdue"] },
          })
        : null;

    let amountMinor: number;
    let billingIntervalDays: number;
    let billingType: "recurring" | "manual";

    if (checkoutType === "initial") {
      // ---------------------------------------------------------------
      // Initial purchase pricing comes from the currently published course.
      // ---------------------------------------------------------------

      const price = Number(course.price);
      if (
        !Number.isFinite(price) ||
        price <= 0 ||
        Math.abs(price * 100 - Math.round(price * 100)) > 0.000001
      ) {
        return jsonError(
          "INVALID_COURSE_PRICE",
          "This course does not have valid pricing information.",
          400,
        );
      }

      amountMinor = Math.round(price * 100);
      if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
        return jsonError("INVALID_AMOUNT", "Invalid payment amount.", 400);
      }

      billingIntervalDays = Number(course.billingIntervalDays);
      if (![7, 15, 30, 60, 90, 180, 360].includes(billingIntervalDays)) {
        return jsonError(
          "INVALID_BILLING_INTERVAL",
          "Invalid course billing interval.",
          400,
        );
      }

      billingType = paymentMethod === "card" ? "recurring" : "manual";

      if (enrollment) {
        const hasActiveAccess =
          enrollment.status === "active" &&
          (!enrollment.currentPeriodEnd || enrollment.currentPeriodEnd > now);

        if (hasActiveAccess) {
          return jsonError(
            "ALREADY_ENROLLED",
            "You already have access to this course.",
            409,
          );
        }

        if (
          enrollment.status === "suspended" ||
          enrollment.status === "past_due" ||
          enrollment.status === "expired" ||
          (enrollment.status === "active" &&
            enrollment.currentPeriodEnd &&
            enrollment.currentPeriodEnd <= now)
        ) {
          return jsonError(
            "RENEWAL_REQUIRED",
            "This enrollment requires renewal through its existing billing invoice.",
            409,
          );
        }

        if (
          enrollment.paymobSubscriptionId &&
          ["pending", "active", "past_due"].includes(
            enrollment.paymobSubscriptionStatus,
          )
        ) {
          return jsonError(
            "EXISTING_SUBSCRIPTION",
            "An existing Paymob subscription needs to be resolved before starting another one.",
            409,
          );
        }
      }
    } else {
      // ---------------------------------------------------------------
      // Renewal pricing and billing dates always come from the immutable
      // invoice, never from the current course price.
      // ---------------------------------------------------------------

      if (!billingInvoice) {
        return jsonError(
          "BILLING_INVOICE_NOT_FOUND",
          "No unpaid billing invoice was found for this course.",
          404,
        );
      }

      enrollment = await Enrollment.findOne({
        _id: billingInvoice.enrollmentId,
        userId: student._id,
        courseId: course._id,
      });

      if (!enrollment) {
        return jsonError(
          "ENROLLMENT_NOT_FOUND",
          "The enrollment associated with this invoice was not found.",
          404,
        );
      }

      if (enrollment.periodVersion !== billingInvoice.periodVersion) {
        return jsonError(
          "STALE_BILLING_INVOICE",
          "This billing invoice does not match the current enrollment period.",
          409,
        );
      }

      if (
        enrollment.billingType !== billingInvoice.billingType ||
        enrollment.paymentMethod !== billingInvoice.paymentMethod ||
        enrollment.amountMinor !== billingInvoice.amountMinor ||
        enrollment.currency !== billingInvoice.currency
      ) {
        return jsonError(
          "INVOICE_ENROLLMENT_MISMATCH",
          "The billing invoice does not match the enrollment billing details.",
          409,
        );
      }

      if (
        !["active", "suspended", "past_due", "expired"].includes(
          enrollment.status,
        )
      ) {
        return jsonError(
          "INVALID_ENROLLMENT_STATUS",
          "This enrollment cannot be renewed.",
          409,
        );
      }

      if (enrollment.cancelAtPeriodEnd) {
        return jsonError(
          "SUBSCRIPTION_CANCELLING",
          "This enrollment is scheduled for cancellation and cannot be renewed through this invoice.",
          409,
        );
      }

      const periodStart = new Date(billingInvoice.billingPeriodStart);
      const periodEnd = new Date(billingInvoice.billingPeriodEnd);
      if (
        Number.isNaN(periodStart.getTime()) ||
        Number.isNaN(periodEnd.getTime()) ||
        periodEnd.getTime() <= periodStart.getTime()
      ) {
        return jsonError(
          "INVALID_INVOICE_PERIOD",
          "The billing invoice contains an invalid billing period.",
          400,
        );
      }

      amountMinor = billingInvoice.amountMinor;
      billingIntervalDays = enrollment.billingIntervalDays;
      // A recovery checkout is always customer initiated.  Its payment
      // method is deliberately stored on the Payment attempt, rather than
      // mutating the invoice snapshot or the enrollment's future preference.
      // In particular, a card selected here is a 3DS one-time checkout, not
      // an MIT authorization or new recurring-consent grant.
      billingType = "manual";

      if (
        !Number.isSafeInteger(amountMinor) ||
        amountMinor < 1 ||
        billingInvoice.currency !== "EGP"
      ) {
        return jsonError(
          "INVALID_INVOICE_AMOUNT",
          "The billing invoice contains invalid pricing information.",
          400,
        );
      }
    }

    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
    const checkoutReference = `crest_${randomUUID()}`;

    // -----------------------------------------------------------------------
    // 6. Validate Paymob configuration
    // -----------------------------------------------------------------------
    let secretKey: string;
    let publicKey: string;
    let initialIntegrationId: number;
    let appUrl: string;
    let transactionNotificationUrl: string;

    try {
      secretKey = getRequiredEnv("PAYMOB_SECRET_KEY");
      publicKey = getRequiredEnv("PAYMOB_PUBLIC_KEY");

      initialIntegrationId = getIntegrationId(
        paymentMethod === "card"
          ? "PAYMOB_CARD_3DS_INTEGRATION_ID"
          : "PAYMOB_WALLET_INTEGRATION_ID",
      );

      appUrl = getCheckoutAppUrl();
      transactionNotificationUrl = getUrl(
        getRequiredEnv("PAYMOB_NOTIFICATION_URL"),
        "PAYMOB_NOTIFICATION_URL",
        true,
      );

      // Payment activation depends on verified Paymob callbacks.
      getRequiredEnv("PAYMOB_HMAC_SECRET");
    } catch (error) {
      console.error("[CHECKOUT CONFIGURATION]", error);
      return jsonError(
        "PAYMOB_NOT_CONFIGURED",
        "Payment checkout is not fully configured. Check your Paymob environment variables.",
        503,
      );
    }

    // -----------------------------------------------------------------------
    // 8. Prepare enrollment only for initial purchases
    // -----------------------------------------------------------------------

    if (checkoutType === "initial") {
      if (enrollment) {
        enrollment.status = "pending_payment";
        enrollment.billingType = billingType;
        enrollment.paymentMethod = paymentMethod;
        enrollment.amountMinor = amountMinor;
        enrollment.currency = "EGP";
        enrollment.billingIntervalDays = billingIntervalDays;

        enrollment.currentPeriodStart = null;
        enrollment.currentPeriodEnd = null;
        enrollment.nextBillingAt = null;
        enrollment.pendingCheckoutExpiresAt = expiresAt;

        enrollment.cancelAtPeriodEnd = false;
        enrollment.cancelledAt = null;
        enrollment.accessRevokedAt = now;

        // periodVersion only advances after the verified initial payment.
        enrollment.lastSuccessfulPaymentId = null;

        await enrollment.save();
      } else {
        enrollment = await Enrollment.create({
          userId: student._id,
          courseId: course._id,
          status: "pending_payment",
          billingType,
          paymentMethod,
          amountMinor,
          currency: "EGP",
          billingIntervalDays,
          currentPeriodStart: null,
          currentPeriodEnd: null,
          nextBillingAt: null,
          periodVersion: 0,
          reminderSentForPeriodVersion: 0,
          paymobSubscriptionStatus: "not_created",
          lastSuccessfulPaymentId: null,
          pendingCheckoutExpiresAt: expiresAt,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          accessRevokedAt: now,
        });
      }

      cleanupInitialEnrollment = true;
    }

    if (!enrollment) {
      throw new Error(
        "Enrollment was not available after checkout preparation.",
      );
    }

    enrollmentIdForCleanup = enrollment._id.toString();

    // -----------------------------------------------------------------------
    // 9. Cancel older pending attempts for the same checkout target
    // -----------------------------------------------------------------------

    const pendingPaymentFilter =
      checkoutType === "renewal"
        ? {
            enrollmentId: enrollment._id,
            billingInvoiceId: billingInvoice!._id,
            kind: "renewal" as const,
            status: "pending" as const,
          }
        : {
            enrollmentId: enrollment._id,
            kind: "initial" as const,
            status: "pending" as const,
          };

    await Payment.updateMany(pendingPaymentFilter, {
      $set: {
        status: "cancelled",
        failureCode: "REPLACED_BY_NEW_CHECKOUT",
        failureMessage: "A newer checkout attempt was created.",
        failedAt: now,
      },
    });

    // -----------------------------------------------------------------------
    // 10. Create local Payment record
    // -----------------------------------------------------------------------

    const payment = await Payment.create({
      userId: student._id,
      courseId: course._id,
      enrollmentId: enrollment._id,
      kind: checkoutType === "renewal" ? "renewal" : "initial",
      billingInvoiceId: billingInvoice?._id ?? null,
      billingType,
      paymentMethod,
      billingPhoneNumber: phoneNumber,
      provider: "paymob",
      amountMinor,
      currency: "EGP",
      status: "pending",
      checkoutReference,
      idempotencyKey: checkoutReference,
      billingPeriodStart: billingInvoice?.billingPeriodStart ?? null,
      billingPeriodEnd: billingInvoice?.billingPeriodEnd ?? null,
      paidAt: null,
      failedAt: null,
      expiresAt,
      recurringConsentAt:
        checkoutType === "initial" && paymentMethod === "card" ? now : null,
      recurringConsentVersion:
        checkoutType === "initial" && paymentMethod === "card"
          ? "2026-12"
          : null,
    });

    paymentIdForCleanup = payment._id.toString();

    // -----------------------------------------------------------------------
    // 11. Build Paymob Intention
    // -----------------------------------------------------------------------

    const { firstName, lastName } = getNameParts(student.name);
    const resultUrl = new URL("/checkout/result", appUrl);
    resultUrl.searchParams.set("reference", checkoutReference);

    const intentionPayload: JsonRecord = {
      amount: amountMinor,
      currency: "EGP",
      payment_methods: [initialIntegrationId],
      items: [
        {
          name: course.title,
          amount: amountMinor,
          description: course.shortDescription || course.title,
          quantity: 1,
        },
      ],
      billing_data: {
        apartment: "NA",
        first_name: firstName,
        last_name: lastName,
        street: "NA",
        building: "NA",
        phone_number: phoneNumber,
        city: "Cairo",
        country: "EGY",
        email: student.email,
        floor: "NA",
        postal_code: "NA",
        state: "Cairo",
      },
      extras: {
        crest_payment_id: payment._id.toString(),
        crest_enrollment_id: enrollment._id.toString(),
        crest_course_id: course._id.toString(),
        crest_user_id: student._id.toString(),
        billing_type: billingType,
        payment_method: paymentMethod,
        checkout_type: checkoutType,
        billing_invoice_id: billingInvoice?._id.toString() ?? null,
        billing_period_version: billingInvoice?.periodVersion ?? null,
      },
      special_reference: checkoutReference,
      expiration: 1800,
      notification_url: transactionNotificationUrl,
      redirection_url: resultUrl.toString(),
    };

    // -----------------------------------------------------------------------
    // 12. Create Paymob Intention
    // -----------------------------------------------------------------------

    let paymobResponse: Response;
    let paymobData: PaymobIntentionResponse | null;

    try {
      paymobResponse = await fetch("https://accept.paymob.com/v1/intention/", {
        method: "POST",
        headers: {
          Authorization: `Token ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(intentionPayload),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });

      paymobData = (await readJson(
        paymobResponse,
      )) as PaymobIntentionResponse | null;
    } catch (error) {
      console.error("[PAYMOB INTENTION REQUEST]", error);
      await markPaymentFailed(
        payment._id.toString(),
        "PAYMOB_REQUEST_FAILED",
        "Unable to contact Paymob.",
      );

      if (checkoutType === "initial") {
        await expireInitialCheckout(enrollment._id.toString());
      }

      return jsonError(
        "PAYMOB_UNAVAILABLE",
        "We could not connect to the payment provider. Please try again.",
        502,
      );
    }

    if (!paymobResponse.ok || !paymobData?.client_secret || !paymobData?.id) {
      console.error("[PAYMOB INTENTION ERROR]", {
        status: paymobResponse.status,
        response: paymobData,
      });

      await markPaymentFailed(
        payment._id.toString(),
        `PAYMOB_${paymobResponse.status}`,
        "Paymob could not create the payment intention.",
      );

      if (checkoutType === "initial") {
        await expireInitialCheckout(enrollment._id.toString());
      }

      return jsonError(
        "PAYMOB_INTENTION_FAILED",
        "The payment provider could not prepare your checkout. Please try again.",
        502,
      );
    }

    const paymobOrderId =
      paymobData.intention_order_id ?? paymobData.payment_keys?.[0]?.order_id;

    if (paymobOrderId === undefined || paymobOrderId === null) {
      console.error("[PAYMOB INTENTION] Response did not include an order ID.");

      await markPaymentFailed(
        payment._id.toString(),
        "PAYMOB_ORDER_ID_MISSING",
        "Paymob did not return an order ID.",
      );

      if (checkoutType === "initial") {
        await expireInitialCheckout(enrollment._id.toString());
      }

      return jsonError(
        "PAYMOB_INVALID_RESPONSE",
        "The payment provider returned an incomplete checkout response.",
        502,
      );
    }

    const savedPayment = await Payment.updateOne(
      { _id: payment._id, status: "pending" },
      {
        $set: {
          paymobIntentionId: String(paymobData.id),
          paymobOrderId: String(paymobOrderId),
        },
      },
    );

    if (savedPayment.modifiedCount !== 1) {
      throw new Error(
        "Could not save Paymob intention details to the payment.",
      );
    }

    // -----------------------------------------------------------------------
    // 13. Return Unified Checkout URL
    // -----------------------------------------------------------------------

    const checkoutUrl = new URL("https://accept.paymob.com/unifiedcheckout/");
    checkoutUrl.searchParams.set("publicKey", publicKey);
    checkoutUrl.searchParams.set("clientSecret", paymobData.client_secret);

    return NextResponse.json(
      {
        success: true,
        checkoutUrl: checkoutUrl.toString(),
        reference: checkoutReference,
        paymentMethod,
        billingType,
        checkoutType,
        billingInvoiceId: billingInvoice?._id.toString() ?? null,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonError(
        error.status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN",
        error.message,
        error.status,
      );
    }

    console.error("[CHECKOUT CREATE ERROR]", error);

    if (paymentIdForCleanup) {
      await markPaymentFailed(
        paymentIdForCleanup,
        "CHECKOUT_CREATION_FAILED",
        error instanceof Error ? error.message : "Checkout creation failed.",
      ).catch((cleanupError) => {
        console.error("[CHECKOUT PAYMENT CLEANUP ERROR]", cleanupError);
      });
    }

    if (cleanupInitialEnrollment && enrollmentIdForCleanup) {
      await expireInitialCheckout(enrollmentIdForCleanup).catch(
        (cleanupError) => {
          console.error("[CHECKOUT ENROLLMENT CLEANUP ERROR]", cleanupError);
        },
      );
    }

    if (isRecord(error) && error.code === 11000) {
      return jsonError(
        "CHECKOUT_CONFLICT",
        "A checkout for this invoice or course is already being processed. Please refresh and try again.",
        409,
      );
    }

    return jsonError(
      "INTERNAL_SERVER_ERROR",
      "Unable to create checkout. Please try again.",
      500,
    );
  }
}
