import { Types } from "mongoose";
import { z } from "zod";

import { connectToDatabase } from "@/lib/database";
import { settleInitialPayment, settleRenewalPayment } from "@/lib/billing/payment-settlement";
import { verifyPaymobPayment } from "@/lib/enrollments/payments";
import { AuthorizationError, requireAdmin } from "@/lib/server";
import BillingInvoice from "@/models/BillingInvoice";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";

const verificationRequestSchema = z.object({
  paymentId: z.string().regex(/^[a-f\d]{24}$/i),
  invoiceId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
}).strict();

function maskIdentifier(identifier: string | null | undefined): string | null {
  if (!identifier) {
    return null;
  }

  if (identifier.length <= 4) {
    return "****";
  }

  return `****${identifier.slice(-4)}`;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ enrollmentId: string }> },
): Promise<Response> {
  const startedAt = performance.now();
  let enrollmentIdForLog: string | null = null;
  let paymentIdForLog: string | null = null;
  let invoiceIdForLog: string | null = null;
  let paymentMethodForLog: string | null = null;
  let transactionIdForLog: string | null = null;

  try {
    await requireAdmin();
    await connectToDatabase();

    const { enrollmentId } = await params;
    enrollmentIdForLog = enrollmentId;

    if (!Types.ObjectId.isValid(enrollmentId)) {
      return Response.json(
        { error: "Invalid enrollment ID." },
        { status: 400 },
      );
    }

    const body: unknown = await request.json();
    const parsedRequest = verificationRequestSchema.safeParse(body);
    if (!parsedRequest.success) {
      return Response.json(
        { error: "A valid paymentId is required." },
        { status: 400 },
      );
    }

    paymentIdForLog = parsedRequest.data.paymentId;
    const enrollment = await Enrollment.findById(enrollmentId)
      .select({
        userId: 1,
        courseId: 1,
        billingType: 1,
        paymentMethod: 1,
        amountMinor: 1,
        currency: 1,
        status: 1,
        lastSuccessfulPaymentId: 1,
      })
      .lean();

    if (!enrollment) {
      return Response.json({ error: "Enrollment not found." }, { status: 404 });
    }

    const payment = await Payment.findOne({
      _id: parsedRequest.data.paymentId,
      enrollmentId,
      userId: enrollment.userId,
      courseId: enrollment.courseId,
      provider: "paymob",
    })
      .select({
        userId: 1,
        courseId: 1,
        enrollmentId: 1,
        kind: 1,
        billingType: 1,
        paymentMethod: 1,
        status: 1,
        amountMinor: 1,
        currency: 1,
        billingInvoiceId: 1,
        checkoutReference: 1,
        paymobTransactionId: 1,
        paymobOrderId: 1,
      })
      .lean();

    if (!payment) {
      return Response.json(
        { error: "Payment record not found for this enrollment." },
        { status: 404 },
      );
    }

    paymentMethodForLog = payment.paymentMethod;
    transactionIdForLog = payment.paymobTransactionId ?? null;

    const invoice = payment.billingInvoiceId
      ? await BillingInvoice.findOne({
          _id: payment.billingInvoiceId,
          enrollmentId,
        })
          .select({
            userId: 1,
            courseId: 1,
            enrollmentId: 1,
            periodVersion: 1,
            amountMinor: 1,
            currency: 1,
            billingPeriodStart: 1,
            billingPeriodEnd: 1,
            status: 1,
            paidByPaymentId: 1,
          })
          .lean()
      : null;

    if (payment.billingInvoiceId) {
      invoiceIdForLog = payment.billingInvoiceId.toString();
      if (
        !invoice ||
        invoice.enrollmentId.toString() !== enrollmentId ||
        invoice.userId.toString() !== payment.userId.toString() ||
        invoice.courseId.toString() !== payment.courseId.toString() ||
        invoice.amountMinor !== payment.amountMinor ||
        invoice.currency !== payment.currency
      ) {
        return Response.json({
          status: "mismatch",
          reason: "invoice_payment_association_mismatch",
          verifiedAt: new Date().toISOString(),
        });
      }

      if (
        parsedRequest.data.invoiceId &&
        parsedRequest.data.invoiceId !== invoice._id.toString()
      ) {
        return Response.json({
          status: "mismatch",
          reason: "invoice_reference_mismatch",
          verifiedAt: new Date().toISOString(),
        });
      }
    } else if (payment.kind !== "initial") {
      return Response.json({
        status: "mismatch",
        reason: "renewal_invoice_missing",
        verifiedAt: new Date().toISOString(),
      });
    }

    const providerResult = await verifyPaymobPayment({
      kind: payment.kind,
      billingType: payment.billingType,
      paymentMethod: payment.paymentMethod,
      storedTransactionId: payment.paymobTransactionId ?? null,
      storedOrderId: payment.paymobOrderId ?? null,
      merchantOrderReference: payment.checkoutReference,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
    });

    if (providerResult.kind === "verified") {
      transactionIdForLog = providerResult.transactionId;

      try {
        const alreadySettledInitialPayment =
          payment.status === "successful" &&
          payment.kind === "initial" &&
          enrollment.status === "active" &&
          enrollment.lastSuccessfulPaymentId?.toString() ===
            payment._id.toString();

        if (!alreadySettledInitialPayment) {
          if (payment.kind === "initial") {
            await settleInitialPayment({
              paymentId: payment._id.toString(),
              transactionId: providerResult.transactionId,
            });
          } else {
            await settleRenewalPayment({
              paymentId: payment._id.toString(),
              transactionId: providerResult.transactionId,
            });
          }
        }
      } catch (error) {
        console.error(
          "[admin enrollment payment verification] reconciliation failed",
          {
            enrollmentId,
            paymentId: payment._id.toString(),
            invoiceId: invoiceIdForLog,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );

        console.info("[admin enrollment payment verification] outcome", {
          enrollmentId,
          paymentId: payment._id.toString(),
          invoiceId: invoiceIdForLog,
          paymentMethod: payment.paymentMethod,
          transactionReference: maskIdentifier(providerResult.transactionId),
          result: "reconciliation_required",
          durationMs: Math.round(performance.now() - startedAt),
        });

        return Response.json({
          status: "unavailable",
          reason: "reconciliation_required",
          message:
            "Paymob confirmed payment, but local billing needs reconciliation. No billing state was changed by this verification request.",
          transactionId: providerResult.transactionId,
          orderId: providerResult.orderId,
          confirmedAmountMinor: providerResult.amountMinor,
          confirmedCurrency: providerResult.currency,
          transactionDate: providerResult.paidAt,
          verifiedAt: new Date().toISOString(),
        });
      }

      console.info("[admin enrollment payment verification] outcome", {
        enrollmentId,
        paymentId: payment._id.toString(),
        paymentMethod: payment.paymentMethod,
        transactionReference: maskIdentifier(providerResult.transactionId),
        result: "verified",
        durationMs: Math.round(performance.now() - startedAt),
      });

      return Response.json({
        status: "verified",
        alreadyVerified:
          payment.status === "successful" &&
          (payment.kind === "renewal"
            ? invoice?.status === "paid" &&
              invoice.paidByPaymentId?.toString() === payment._id.toString()
            : enrollment.status === "active" &&
              enrollment.lastSuccessfulPaymentId?.toString() ===
                payment._id.toString()),
        paymentId: payment._id.toString(),
        invoiceId: invoice?._id.toString() ?? null,
        transactionId: providerResult.transactionId,
        orderId: providerResult.orderId,
        paymentMethod: payment.paymentMethod,
        confirmedAmountMinor: providerResult.amountMinor,
        confirmedCurrency: providerResult.currency,
        transactionDate: providerResult.paidAt,
        verifiedAt: new Date().toISOString(),
      });
    }

    console.info("[admin enrollment payment verification] outcome", {
      enrollmentId,
      paymentId: payment._id.toString(),
      invoiceId: invoiceIdForLog,
      paymentMethod: payment.paymentMethod,
      transactionReference: maskIdentifier(payment.paymobTransactionId),
      result: providerResult.kind,
      durationMs: Math.round(performance.now() - startedAt),
    });

    if (providerResult.kind === "mismatch") {
      return Response.json({
        status: "mismatch",
        reason: providerResult.reason,
        expectedAmountMinor: providerResult.expectedAmountMinor,
        actualAmountMinor: providerResult.actualAmountMinor,
        expectedCurrency: providerResult.expectedCurrency,
        actualCurrency: providerResult.actualCurrency,
        verifiedAt: new Date().toISOString(),
      });
    }

    if (providerResult.kind === "unavailable") {
      return Response.json({
        status: "unavailable",
        reason: providerResult.reason,
        verifiedAt: new Date().toISOString(),
      });
    }

    if (
      providerResult.kind === "failed" ||
      providerResult.kind === "refunded" ||
      providerResult.kind === "partially_refunded"
    ) {
      return Response.json({
        status: providerResult.kind,
        reason: providerResult.kind,
        transactionId: providerResult.transactionId,
        orderId: providerResult.orderId,
        refundedAmountMinor: providerResult.refundedAmountMinor,
        verifiedAt: new Date().toISOString(),
      });
    }

    if (providerResult.kind === "not_found") {
      return Response.json({
        status: "not_found",
        verifiedAt: new Date().toISOString(),
      });
    }

    return Response.json({
      status: "pending",
      transactionId: providerResult.transactionId,
      orderId: providerResult.orderId,
      verifiedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return Response.json({ error: error.message }, { status: error.status });
    }

    console.error("[admin enrollment payment verification] request failed", {
      enrollmentId: enrollmentIdForLog,
      paymentId: paymentIdForLog,
      invoiceId: invoiceIdForLog,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    console.info("[admin enrollment payment verification] outcome", {
      enrollmentId: enrollmentIdForLog,
      paymentId: paymentIdForLog,
      invoiceId: invoiceIdForLog,
      paymentMethod: paymentMethodForLog,
      transactionReference: maskIdentifier(transactionIdForLog),
      result: "unavailable",
      durationMs: Math.round(performance.now() - startedAt),
    });

    return Response.json({
      status: "unavailable",
      message: "Payment verification is temporarily unavailable. Existing payment records were preserved.",
      verifiedAt: new Date().toISOString(),
    }, { status: 503 });
  }
}
