import mongoose from "mongoose";

import BillingInvoice from "@/models/BillingInvoice";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";
import SavedPaymentMethod from "@/models/SavedPaymentMethod";

/**
 * Confirms an initial checkout and grants its first period as one MongoDB
 * transaction. Payment and access must never be committed independently.
 */
export async function settleInitialPayment(input: {
  paymentId: string;
  transactionId: string;
}): Promise<void> {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const payment = await Payment.findById(input.paymentId).session(session);
      if (!payment || payment.kind !== "initial") {
        throw new Error("Initial payment was not found.");
      }
      if (payment.status === "successful") {
        if (payment.paymobTransactionId !== input.transactionId) {
          throw new Error(
            "Payment is already linked to a different Paymob transaction.",
          );
        }
      } else if (payment.status !== "pending") {
        throw new Error(
          `Cannot settle an initial payment with status "${payment.status}".`,
        );
      }

      const enrollment = await Enrollment.findOne({
        _id: payment.enrollmentId,
        userId: payment.userId,
        courseId: payment.courseId,
      }).session(session);
      if (!enrollment) {
        throw new Error("Initial payment enrollment was not found.");
      }
      if (
        enrollment.billingType !== payment.billingType ||
        enrollment.paymentMethod !== payment.paymentMethod ||
        enrollment.amountMinor !== payment.amountMinor ||
        enrollment.currency !== payment.currency
      ) {
        throw new Error("Initial payment details do not match its enrollment.");
      }

      const alreadyApplied =
        enrollment.status === "active" &&
        enrollment.lastSuccessfulPaymentId?.toString() ===
          payment._id.toString();
      if (alreadyApplied) {
        return;
      }
      if (enrollment.status !== "pending_payment") {
        throw new Error(
          `Initial payment cannot activate enrollment status "${enrollment.status}".`,
        );
      }

      const paidAt = payment.paidAt ?? new Date();
      const periodEnd =
        payment.billingPeriodEnd ??
        new Date(
          paidAt.getTime() +
            enrollment.billingIntervalDays * 24 * 60 * 60 * 1000,
        );
      const periodStart = payment.billingPeriodStart ?? paidAt;

      const confirmed = await Payment.updateOne(
        { _id: payment._id, status: "pending" },
        {
          $set: {
            status: "successful",
            paymobTransactionId: input.transactionId,
            paidAt,
            billingPeriodStart: periodStart,
            billingPeriodEnd: periodEnd,
            failedAt: null,
            failureCode: null,
            failureMessage: null,
          },
        },
        { session },
      );
      if (payment.status === "pending" && confirmed.modifiedCount !== 1) {
        throw new Error("Could not safely confirm the initial payment.");
      }

      const activated = await Enrollment.updateOne(
        { _id: enrollment._id, status: "pending_payment" },
        {
          $set: {
            status: "active",
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            nextBillingAt: enrollment.nextBillingAt ?? periodEnd,
            lastSuccessfulPaymentId: payment._id,
            pendingCheckoutExpiresAt: null,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            accessRevokedAt: null,
            reminderSentForPeriodVersion: 0,
          },
          $inc: { periodVersion: 1 },
        },
        { session },
      );
      if (activated.modifiedCount !== 1) {
        throw new Error("Could not safely activate the initial enrollment.");
      }
    });
  } finally {
    await session.endSession();
  }
}

export async function settleRenewalPayment(input: {
  paymentId: string;
  transactionId: string;
}): Promise<void> {
  const session = await mongoose.startSession();
  const callbackReceivedAt = new Date();

  try {
    await session.withTransaction(async () => {
      // --------------------------------------------------------------------
      // 1. Load and validate the Payment
      // --------------------------------------------------------------------

      const payment = await Payment.findById(input.paymentId).session(session);

      if (!payment) {
        throw new Error("Renewal payment was not found.");
      }

      if (payment.kind !== "renewal") {
        throw new Error("The supplied payment is not a renewal payment.");
      }

      const isMitCardRenewal =
        payment.billingType === "recurring" && payment.paymentMethod === "card";

      const isCustomerInitiatedRecovery =
        payment.billingType === "manual" &&
        (payment.paymentMethod === "card" || payment.paymentMethod === "wallet");

      if (!isMitCardRenewal && !isCustomerInitiatedRecovery) {
        throw new Error(
          "The renewal payment has an unsupported billing method.",
        );
      }

      if (!payment.billingInvoiceId) {
        throw new Error("Renewal payment has no billingInvoiceId.");
      }

      if (
        payment.status === "successful" &&
        payment.paymobTransactionId !== input.transactionId
      ) {
        throw new Error(
          "Payment is already linked to a different Paymob transaction.",
        );
      }

      if (payment.status !== "pending" && payment.status !== "successful") {
        throw new Error(
          `Cannot settle a renewal payment with status "${payment.status}".`,
        );
      }

      const settlementAt = payment.paidAt ?? callbackReceivedAt;

      // Fields used only by locally initiated MIT card renewals.
      const mitPaymentSuccessFields = isMitCardRenewal
        ? {
            mitAttemptStatus: "succeeded" as const,
            mitResponseReceivedAt: settlementAt,
            mitLastErrorCode: null,
            mitLastErrorMessage: null,
            mitClaimId: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          }
        : {};

      const mitInvoiceSuccessFields = isMitCardRenewal
        ? {
            mitChargeStatus: "paid" as const,
            mitNextAttemptAt: null,
            mitOutcomeUnknownAt: null,
            mitLastErrorCode: null,
            mitLastErrorMessage: null,
            mitClaimToken: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          }
        : {};

      // --------------------------------------------------------------------
      // 2. Load invoice and enrollment
      // --------------------------------------------------------------------

      const invoice = await BillingInvoice.findById(
        payment.billingInvoiceId,
      ).session(session);

      if (!invoice) {
        throw new Error(
          "The billing invoice associated with this payment was not found.",
        );
      }

      const enrollment = await Enrollment.findOne({
        _id: payment.enrollmentId,
        userId: payment.userId,
        courseId: payment.courseId,
      }).session(session);

      if (!enrollment) {
        throw new Error("The renewal enrollment could not be found.");
      }

      // --------------------------------------------------------------------
      // 3. Validate the saved card and original recurring consent
      // --------------------------------------------------------------------

      if (isMitCardRenewal) {
        const submissionStartedAt = payment.mitSubmissionStartedAt;

        if (
          !payment.savedPaymentMethodId ||
          payment.mitSubmissionCount !== 1 ||
          !submissionStartedAt ||
          !["submitting", "submitted", "outcome_unknown", "succeeded"].includes(
            payment.mitAttemptStatus,
          )
        ) {
          throw new Error(
            "Renewal payment does not have a valid recorded MIT submission.",
          );
        }

        // An MIT submission must have started strictly before the
        // invoice deadline. A late callback is acceptable only when
        // the original submission started before that deadline.
        if (
          !(invoice.dueAt instanceof Date) ||
          Number.isNaN(invoice.dueAt.getTime()) ||
          submissionStartedAt.getTime() >= invoice.dueAt.getTime()
        ) {
          throw new Error(
            "MIT submission started at or after the billing deadline.",
          );
        }

        // Find the exact card referenced by this Payment.
        // Do not require it to remain the enrollment's currently selected
        // card: the student may have replaced it after the charge was sent.
        const savedMethod = await SavedPaymentMethod.findOne({
          _id: payment.savedPaymentMethodId,
          userId: payment.userId,
          provider: "paymob",
        }).session(session);

        if (
          !savedMethod ||
          !savedMethod.initialPaymentId ||
          !savedMethod.initialPaymobOrderId
        ) {
          throw new Error("The saved payment method could not be verified.");
        }

        // The card must have been active at submission time.
        // Revocation after submission does not invalidate a confirmed charge.
        const wasActiveAtSubmission =
          (savedMethod.status === "active" && savedMethod.revokedAt == null) ||
          (savedMethod.status === "revoked" &&
            savedMethod.revokedAt instanceof Date &&
            savedMethod.revokedAt.getTime() >= submissionStartedAt.getTime());

        if (!wasActiveAtSubmission) {
          throw new Error(
            "The saved payment method was not active when the MIT request was submitted.",
          );
        }

        if (
          savedMethod.createdAt &&
          savedMethod.createdAt.getTime() > submissionStartedAt.getTime()
        ) {
          throw new Error(
            "The saved payment method was created after the MIT submission.",
          );
        }

        // Verify the original customer-initiated 3DS payment and consent.
        const originalPayment = await Payment.findOne({
          _id: savedMethod.initialPaymentId,
          userId: payment.userId,
          courseId: payment.courseId,
          enrollmentId: payment.enrollmentId,
          kind: "initial",
          billingType: "recurring",
          paymentMethod: "card",
          provider: "paymob",
          status: "successful",
          paymobOrderId: savedMethod.initialPaymobOrderId,
          recurringConsentAt: { $ne: null },
          recurringConsentVersion: { $ne: null },
        }).session(session);

        if (!originalPayment) {
          throw new Error(
            "The saved payment method's original consented payment could not be verified.",
          );
        }
      }

      // --------------------------------------------------------------------
      // 4. Verify that payment, invoice and enrollment belong together
      // --------------------------------------------------------------------

      const invoiceMatchesPayment =
        invoice.userId.toString() === payment.userId.toString() &&
        invoice.courseId.toString() === payment.courseId.toString() &&
        invoice.enrollmentId.toString() === payment.enrollmentId.toString() &&
        invoice.amountMinor === payment.amountMinor &&
        invoice.currency === payment.currency;

      if (!invoiceMatchesPayment) {
        throw new Error(
          "Renewal payment details do not match the billing invoice.",
        );
      }

      const invoiceMatchesEnrollment =
        enrollment.billingType === invoice.billingType &&
        enrollment.paymentMethod === invoice.paymentMethod &&
        enrollment.amountMinor === invoice.amountMinor &&
        enrollment.currency === invoice.currency;

      if (!invoiceMatchesEnrollment) {
        throw new Error("Billing invoice details do not match the enrollment.");
      }

      // --------------------------------------------------------------------
      // 5. Verify the immutable billing period
      // --------------------------------------------------------------------

      const periodStart = new Date(invoice.billingPeriodStart);
      const periodEnd = new Date(invoice.billingPeriodEnd);

      if (
        Number.isNaN(periodStart.getTime()) ||
        Number.isNaN(periodEnd.getTime()) ||
        periodEnd.getTime() <= periodStart.getTime()
      ) {
        throw new Error(
          "The billing invoice contains an invalid billing period.",
        );
      }

      const paymentPeriodStart = payment.billingPeriodStart
        ? new Date(payment.billingPeriodStart)
        : null;

      const paymentPeriodEnd = payment.billingPeriodEnd
        ? new Date(payment.billingPeriodEnd)
        : null;

      if (
        !paymentPeriodStart ||
        !paymentPeriodEnd ||
        paymentPeriodStart.getTime() !== periodStart.getTime() ||
        paymentPeriodEnd.getTime() !== periodEnd.getTime()
      ) {
        throw new Error(
          "Renewal payment billing period does not match its invoice.",
        );
      }

      // --------------------------------------------------------------------
      // 6. Determine whether this invoice was already paid by this Payment
      // --------------------------------------------------------------------

      const paymentId = payment._id.toString();

      const invoiceAlreadyPaidByThisPayment =
        invoice.status === "paid" &&
        invoice.paidByPaymentId?.toString() === paymentId;

      if (invoice.status === "paid" && !invoiceAlreadyPaidByThisPayment) {
        throw new Error(
          "This invoice has already been paid by a different payment.",
        );
      }

      if (invoice.status === "void") {
        throw new Error("A voided billing invoice cannot be paid.");
      }

      // --------------------------------------------------------------------
      // 7. Recover an already-settled invoice idempotently
      // --------------------------------------------------------------------

      if (invoiceAlreadyPaidByThisPayment) {
        if (payment.status === "pending") {
          const recoveredPayment = await Payment.updateOne(
            {
              _id: payment._id,
              status: "pending",
              $or: [
                { paymobTransactionId: null },
                { paymobTransactionId: input.transactionId },
              ],
            },
            {
              $set: {
                status: "successful",
                paymobTransactionId: input.transactionId,
                paidAt: settlementAt,
                billingPeriodStart: periodStart,
                billingPeriodEnd: periodEnd,
                failedAt: null,
                failureCode: null,
                failureMessage: null,
                ...mitPaymentSuccessFields,
              },
            },
            { session },
          );

          if (recoveredPayment.modifiedCount !== 1) {
            throw new Error(
              "Could not recover the already-settled renewal payment.",
            );
          }
        } else if (
          payment.status !== "successful" ||
          payment.paymobTransactionId !== input.transactionId
        ) {
          throw new Error(
            "Invoice is already settled, but the payment transaction does not match. Manual reconciliation is required.",
          );
        } else if (isMitCardRenewal) {
          // Synchronize MIT state when recovering a previously successful
          // Payment whose invoice is already paid by that same Payment.
          await Payment.updateOne(
            {
              _id: payment._id,
              status: "successful",
              paymobTransactionId: input.transactionId,
            },
            {
              $set: mitPaymentSuccessFields,
            },
            { session },
          );
        }

        if (isMitCardRenewal) {
          await BillingInvoice.updateOne(
            {
              _id: invoice._id,
              status: "paid",
              paidByPaymentId: payment._id,
            },
            {
              $set: mitInvoiceSuccessFields,
            },
            { session },
          );
        }

        // The enrollment must have advanced beyond this invoice's period.
        // It may have advanced further because later invoices were paid.
        if (enrollment.periodVersion < invoice.periodVersion + 1) {
          throw new Error(
            "Invoice is paid, but its enrollment period was not advanced.",
          );
        }

        if (
          enrollment.periodVersion === invoice.periodVersion + 1 &&
          enrollment.lastSuccessfulPaymentId?.toString() !== paymentId
        ) {
          throw new Error(
            "Enrollment advancement does not match the paid invoice.",
          );
        }

        return;
      }

      // --------------------------------------------------------------------
      // 8. Validate that this is still the current payable invoice
      // --------------------------------------------------------------------

      if (!["open", "overdue"].includes(invoice.status)) {
        throw new Error(
          `Invoice cannot be settled from status "${invoice.status}".`,
        );
      }

      if (enrollment.periodVersion !== invoice.periodVersion) {
        throw new Error(
          "The invoice billing period no longer matches the enrollment.",
        );
      }

      const renewableStatuses = [
        "active",
        "suspended",
        "past_due",
        "expired",
      ] as const;

      if (!renewableStatuses.includes(enrollment.status)) {
        throw new Error(
          `Enrollment cannot be renewed from status "${enrollment.status}".`,
        );
      }

      if (enrollment.cancelAtPeriodEnd || enrollment.cancelledAt != null) {
        throw new Error(
          "A cancelled or cancellation-scheduled enrollment cannot be renewed through this invoice.",
        );
      }

      // --------------------------------------------------------------------
      // 9. Confirm the Payment record
      // --------------------------------------------------------------------

      if (payment.status === "pending") {
        const paymentUpdate = await Payment.updateOne(
          {
            _id: payment._id,
            status: "pending",
            $or: [
              { paymobTransactionId: null },
              { paymobTransactionId: input.transactionId },
            ],
          },
          {
            $set: {
              status: "successful",
              paymobTransactionId: input.transactionId,
              paidAt: settlementAt,
              billingPeriodStart: periodStart,
              billingPeriodEnd: periodEnd,
              failedAt: null,
              failureCode: null,
              failureMessage: null,
              ...mitPaymentSuccessFields,
            },
          },
          { session },
        );

        if (paymentUpdate.modifiedCount !== 1) {
          throw new Error("Could not confirm the renewal payment.");
        }
      } else {
        if (payment.paymobTransactionId !== input.transactionId) {
          throw new Error(
            "Confirmed renewal payment has a different transaction ID.",
          );
        }

        // Synchronize the payment's settlement metadata.
        await Payment.updateOne(
          {
            _id: payment._id,
            status: "successful",
            paymobTransactionId: input.transactionId,
          },
          {
            $set: {
              billingPeriodStart: periodStart,
              billingPeriodEnd: periodEnd,
              ...mitPaymentSuccessFields,
            },
          },
          { session },
        );
      }

      // --------------------------------------------------------------------
      // 10. Settle the invoice
      // --------------------------------------------------------------------

      const invoiceUpdate = await BillingInvoice.updateOne(
        {
          _id: invoice._id,
          userId: payment.userId,
          enrollmentId: payment.enrollmentId,
          courseId: payment.courseId,
          status: { $in: ["open", "overdue"] },
          periodVersion: invoice.periodVersion,
          paidByPaymentId: null,
        },
        {
          $set: {
            status: "paid",
            paidAt: invoice.paidAt ?? settlementAt,
            paidByPaymentId: payment._id,
            reminderError: null,
            ...mitInvoiceSuccessFields,
          },
        },
        { session },
      );

      if (invoiceUpdate.modifiedCount !== 1) {
        throw new Error("Could not safely mark the billing invoice as paid.");
      }

      // --------------------------------------------------------------------
      // 11. Extend the enrollment exactly once
      // --------------------------------------------------------------------

      const enrollmentUpdate = await Enrollment.updateOne(
        {
          _id: enrollment._id,
          userId: payment.userId,
          courseId: payment.courseId,
          periodVersion: invoice.periodVersion,
          status: { $in: ["active", "suspended", "past_due", "expired"] },
          cancelAtPeriodEnd: false,
          cancelledAt: null,
        },
        {
          $set: {
            status: "active",

            billingType: invoice.billingType,
            paymentMethod: invoice.paymentMethod,

            amountMinor: invoice.amountMinor,
            currency: invoice.currency,

            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            nextBillingAt: periodEnd,

            lastSuccessfulPaymentId: payment._id,

            pendingCheckoutExpiresAt: null,

            cancelAtPeriodEnd: false,
            cancelledAt: null,
            accessRevokedAt: null,

            reminderSentForPeriodVersion: 0,
          },
          $inc: {
            periodVersion: 1,
          },
        },
        { session },
      );

      if (enrollmentUpdate.modifiedCount !== 1) {
        throw new Error(
          "Could not safely advance the enrollment billing period.",
        );
      }
    });
  } finally {
    await session.endSession();
  }
}

