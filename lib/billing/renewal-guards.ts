export type BillingRelationship = {
  _id: { toString(): string };
  userId: { toString(): string };
  courseId: { toString(): string };
  enrollmentId: { toString(): string };
  periodVersion: number;
};

export type EnrollmentRelationship = {
  _id: { toString(): string };
  userId: { toString(): string };
  courseId: { toString(): string };
  periodVersion: number;
};

export function invoiceBelongsToEnrollment(
  invoice: BillingRelationship,
  enrollment: EnrollmentRelationship,
) {
  return (
    invoice.enrollmentId.toString() === enrollment._id.toString() &&
    invoice.userId.toString() === enrollment.userId.toString() &&
    invoice.courseId.toString() === enrollment.courseId.toString() &&
    invoice.periodVersion === enrollment.periodVersion
  );
}

export function canClaimReminder(status: string) {
  return status === "pending" || status === "failed";
}

/**
 * Do not automatically retry an ambiguous Resend operation after the
 * provider's idempotency-retention window has elapsed. The first-attempt
 * timestamp must survive every lease reclaim and failed retry.
 */
export function shouldMoveReminderToManualReview(input: {
  status: string;
  providerMessageId: string | null;
  firstAttemptAt: Date | null;
  now: Date;
  idempotencyWindowMs: number;
}) {
  if (
    (input.status !== "sending" && input.status !== "failed") ||
    input.providerMessageId != null ||
    input.firstAttemptAt == null ||
    Number.isNaN(input.firstAttemptAt.getTime())
  ) {
    return false;
  }

  return (
    input.firstAttemptAt.getTime() <=
    input.now.getTime() - input.idempotencyWindowMs
  );
}

export function deadlineSkipReason(input: {
  invoiceStatus: string;
  enrollmentStatus: string;
  periodVersionMatches: boolean;
  isCancelled: boolean;
  dueAt: Date;
  currentDueAt: Date | null;
  now: Date;
}) {
  if (input.invoiceStatus === "paid" || input.invoiceStatus === "void") {
    return "invoice-already-resolved";
  }

  if (
    !input.periodVersionMatches ||
    input.isCancelled ||
    input.enrollmentStatus === "cancelled" ||
    input.enrollmentStatus === "expired" ||
    input.enrollmentStatus === "suspended"
  ) {
    return "stale-or-inactive-enrollment";
  }

  if (
    Number.isNaN(input.dueAt.getTime()) ||
    input.now < input.dueAt
  ) {
    return "deadline-not-arrived";
  }

  if (
    !input.currentDueAt ||
    input.currentDueAt.getTime() !== input.dueAt.getTime()
  ) {
    return "renewal-date-changed";
  }

  return null;
}
