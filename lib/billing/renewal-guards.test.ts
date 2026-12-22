import { describe, expect, it } from "vitest";

import {
  canClaimReminder,
  deadlineSkipReason,
  invoiceBelongsToEnrollment,
  shouldMoveReminderToManualReview,
} from "./renewal-guards";

const id = (value: string) => ({ toString: () => value });

const baseInvoice = {
  _id: id("invoice-1"),
  userId: id("user-1"),
  courseId: id("course-1"),
  enrollmentId: id("enrollment-1"),
  periodVersion: 4,
};

const baseEnrollment = {
  _id: id("enrollment-1"),
  userId: id("user-1"),
  courseId: id("course-1"),
  periodVersion: 4,
};

const now = new Date("2026-12-02T12:00:00.000Z");
const idempotencyWindowMs = 24 * 60 * 60 * 1000;

function baseDeadlineInput(overrides: Partial<{
  invoiceStatus: string;
  enrollmentStatus: string;
  periodVersionMatches: boolean;
  isCancelled: boolean;
  dueAt: Date;
  currentDueAt: Date | null;
  now: Date;
}> = {}) {
  const dueAt = new Date("2026-12-01T12:00:00.000Z");

  return {
    invoiceStatus: "open",
    enrollmentStatus: "active",
    periodVersionMatches: true,
    isCancelled: false,
    dueAt,
    currentDueAt: dueAt,
    now,
    ...overrides,
  };
}

describe("invoiceBelongsToEnrollment", () => {
  it("accepts an invoice belonging to the exact enrollment and period", () => {
    expect(invoiceBelongsToEnrollment(baseInvoice, baseEnrollment)).toBe(true);
  });

  it("rejects an invoice belonging to a different enrollment", () => {
    expect(
      invoiceBelongsToEnrollment(baseInvoice, {
        ...baseEnrollment,
        _id: id("another-enrollment"),
      }),
    ).toBe(false);
  });

  it("rejects a different user", () => {
    expect(
      invoiceBelongsToEnrollment(baseInvoice, {
        ...baseEnrollment,
        userId: id("another-user"),
      }),
    ).toBe(false);
  });

  it("rejects a different course", () => {
    expect(
      invoiceBelongsToEnrollment(baseInvoice, {
        ...baseEnrollment,
        courseId: id("another-course"),
      }),
    ).toBe(false);
  });

  it("rejects a stale period version", () => {
    expect(
      invoiceBelongsToEnrollment(baseInvoice, {
        ...baseEnrollment,
        periodVersion: 5,
      }),
    ).toBe(false);
  });
});

describe("canClaimReminder", () => {
  it.each(["pending", "failed"])("allows %s reminders to be considered", (status) => {
    expect(canClaimReminder(status)).toBe(true);
  });

  it.each(["sending", "sent", "manual_review", "cancelled"])(
    "does not directly claim %s reminders",
    (status) => {
      expect(canClaimReminder(status)).toBe(false);
    },
  );
});

describe("shouldMoveReminderToManualReview", () => {
  it("moves an ambiguous sending reminder to manual review after 24 hours", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "sending",
        providerMessageId: null,
        firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs - 1),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(true);
  });

  it("moves an ambiguous failed reminder to manual review after 24 hours", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "failed",
        providerMessageId: null,
        firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs - 1),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(true);
  });

  it("does not move a reminder before the 24-hour window expires", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "failed",
        providerMessageId: null,
        firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs + 1),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(false);
  });

  it("moves a reminder at the exact end of the idempotency window", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "sending",
        providerMessageId: null,
        firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(true);
  });

  it("does not classify a reminder with a stored provider message ID as ambiguous", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "failed",
        providerMessageId: "resend-message-123",
        firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs - 1),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(false);
  });

  it("does not infer ambiguity when the first-attempt timestamp is absent", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "sending",
        providerMessageId: null,
        firstAttemptAt: null,
        now,
        idempotencyWindowMs,
      }),
    ).toBe(false);
  });

  it("does not classify sent or manual-review states again", () => {
    for (const status of ["sent", "manual_review"]) {
      expect(
        shouldMoveReminderToManualReview({
          status,
          providerMessageId: null,
          firstAttemptAt: new Date(now.getTime() - idempotencyWindowMs - 1),
          now,
          idempotencyWindowMs,
        }),
      ).toBe(false);
    }
  });

  it("does not treat an invalid first-attempt date as expired", () => {
    expect(
      shouldMoveReminderToManualReview({
        status: "failed",
        providerMessageId: null,
        firstAttemptAt: new Date("invalid"),
        now,
        idempotencyWindowMs,
      }),
    ).toBe(false);
  });
});

describe("deadlineSkipReason", () => {
  it.each(["paid", "void"])("skips a %s invoice", (invoiceStatus) => {
    expect(
      deadlineSkipReason(baseDeadlineInput({ invoiceStatus })),
    ).toBe("invoice-already-resolved");
  });

  it("skips when the enrollment period version is stale", () => {
    expect(
      deadlineSkipReason(
        baseDeadlineInput({ periodVersionMatches: false }),
      ),
    ).toBe("stale-or-inactive-enrollment");
  });

  it("skips a cancelled enrollment", () => {
    expect(
      deadlineSkipReason(
        baseDeadlineInput({ enrollmentStatus: "cancelled" }),
      ),
    ).toBe("stale-or-inactive-enrollment");
  });

  it("skips an enrollment scheduled for cancellation", () => {
    expect(
      deadlineSkipReason(baseDeadlineInput({ isCancelled: true })),
    ).toBe("stale-or-inactive-enrollment");
  });

  it.each(["expired", "suspended"])(
    "skips an already %s enrollment",
    (enrollmentStatus) => {
      expect(
        deadlineSkipReason(baseDeadlineInput({ enrollmentStatus })),
      ).toBe("stale-or-inactive-enrollment");
    },
  );

  it("does not run before the invoice deadline", () => {
    const dueAt = new Date(now.getTime() + 1);

    expect(
      deadlineSkipReason(
        baseDeadlineInput({ dueAt, currentDueAt: dueAt }),
      ),
    ).toBe("deadline-not-arrived");
  });

  it("skips when the enrollment next billing date has changed", () => {
    expect(
      deadlineSkipReason(
        baseDeadlineInput({
          currentDueAt: new Date("2026-12-03T12:00:00.000Z"),
        }),
      ),
    ).toBe("renewal-date-changed");
  });

  it("skips when the enrollment has no current billing date", () => {
    expect(
      deadlineSkipReason(baseDeadlineInput({ currentDueAt: null })),
    ).toBe("renewal-date-changed");
  });

  it("allows an open invoice once its matching deadline has arrived", () => {
    expect(deadlineSkipReason(baseDeadlineInput())).toBeNull();
  });

  it("allows an overdue invoice to be processed again safely", () => {
    expect(
      deadlineSkipReason(baseDeadlineInput({ invoiceStatus: "overdue" })),
    ).toBeNull();
  });
});
