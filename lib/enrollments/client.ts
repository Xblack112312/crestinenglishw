import { z } from "zod";

const enrollmentStatusSchema = z.enum([
  "active",
  "pending_payment",
  "past_due",
  "expired",
  "cancelled",
  "suspended",
]);

const paymentStatusSchema = z.enum([
  "pending",
  "successful",
  "failed",
  "cancelled",
  "expired",
  "refunded",
]);

const paymentSummarySchema = z.object({
  id: z.string(),
  invoiceId: z.string().nullable(),
  paymentMethod: z.enum(["card", "wallet"]),
  status: paymentStatusSchema,
  amountMinor: z.number(),
  currency: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
  transactionId: z.string().nullable(),
  orderId: z.string().nullable(),
});

const invoiceSummarySchema = z.object({
  id: z.string(),
  status: z.enum(["open", "paid", "overdue", "void"]),
  amountMinor: z.number(),
  currency: z.string(),
  dueAt: z.string(),
  paidAt: z.string().nullable(),
  payment: paymentSummarySchema.omit({ invoiceId: true }).nullable(),
});

const enrollmentSummarySchema = z.object({
  id: z.string(),
  status: enrollmentStatusSchema,
  student: z
    .object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      grade: z.string().nullable(),
      educationSystem: z.enum(["general", "azhar"]).nullable(),
    })
    .nullable(),
  course: z
    .object({
      id: z.string(),
      name: z.string(),
      totalLessons: z.number(),
    })
    .nullable(),
  billingType: z.enum(["recurring", "manual"]),
  paymentMethod: z.enum(["card", "wallet"]),
  amountMinor: z.number(),
  currency: z.string(),
  createdAt: z.string(),
  currentPeriodStart: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  nextBillingAt: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  accessRevokedAt: z.string().nullable(),
  paymobSubscriptionId: z.string().nullable(),
  paymobPlanId: z.string().nullable(),
  completedLessons: z.number(),
  progressPercent: z.number(),
  latestInvoice: invoiceSummarySchema.nullable(),
  lastSuccessfulPayment: paymentSummarySchema.nullable(),
});

const enrollmentListSchema = z.object({
  enrollments: z.array(enrollmentSummarySchema),
  courseOptions: z.array(z.object({ id: z.string(), name: z.string() })),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    pages: z.number(),
    hasNextPage: z.boolean(),
  }),
  statistics: z.object({
    total: z.number(),
    active: z.number(),
    pendingPayment: z.number(),
    pastDue: z.number(),
    expired: z.number(),
    cancelled: z.number(),
    suspended: z.number(),
    accessRevoked: z.number(),
    recurringActiveValueMinor: z.number(),
  }),
});

const paymentVerificationSchema = z.object({
  status: z.enum([
    "verified",
    "pending",
    "not_found",
    "mismatch",
    "failed",
    "refunded",
    "partially_refunded",
    "unavailable",
  ]),
  reason: z.string().optional(),
  message: z.string().optional(),
  expectedAmountMinor: z.number().optional(),
  actualAmountMinor: z.number().optional(),
  expectedCurrency: z.string().optional(),
  actualCurrency: z.string().optional(),
  verifiedAt: z.string().optional(),
  confirmedAmountMinor: z.number().optional(),
  confirmedCurrency: z.string().optional(),
  refundedAmountMinor: z.number().optional(),
  transactionId: z.string().optional(),
  orderId: z.string().optional(),
  paymentMethod: z.enum(["card", "wallet"]).optional(),
  alreadyVerified: z.boolean().optional(),
  transactionDate: z.string().nullable().optional(),
});

const enrollmentDetailsSchema = z.object({
  enrollment: z.object({
    payments: z.array(
      z.object({
        id: z.string(),
        invoiceId: z.string().nullable(),
        status: paymentStatusSchema,
        amountMinor: z.number(),
        currency: z.string(),
        paidAt: z.string().nullable(),
        createdAt: z.string(),
        transactionId: z.string().nullable(),
        orderId: z.string().nullable(),
        paymentMethod: z.enum(["card", "wallet"]),
      }),
    ),
    progress: z.object({
      completedLessons: z.number(),
      totalLessons: z.number(),
      completionPercent: z.number(),
    }),
    revocation: z
      .object({
        reason: z.string(),
        otherReason: z.string().nullable(),
        note: z.string().nullable(),
        revokedAt: z.string(),
        adminId: z.string(),
      })
      .nullable(),
  }).passthrough(),
});

const revocationResponseSchema = z.object({
  revokedAt: z.string(),
  alreadyRevoked: z.boolean(),
  revocation: z.object({
    reason: z.string(),
    otherReason: z.string().nullable(),
    note: z.string().nullable(),
    revokedBy: z.string(),
    revokedAt: z.string(),
  }),
});

export type PaymentSummaryDto = z.infer<typeof paymentSummarySchema>;
export type EnrollmentSummaryDto = z.infer<typeof enrollmentSummarySchema>;
export type EnrollmentListResponse = z.infer<typeof enrollmentListSchema>;
export type PaymentVerificationResponse = z.infer<typeof paymentVerificationSchema>;
export type EnrollmentDetailsResponse = z.infer<typeof enrollmentDetailsSchema>;

async function requestJson<T>(
  response: Response,
  schema: z.ZodType<T>,
): Promise<T> {
  const payload: unknown = await response.json();
  if (!response.ok) {
    const errorResponseSchema = z.object({
      error: z.string().optional(),
    });
    const errorMessage = errorResponseSchema.safeParse(payload);
    const message = errorMessage.success && errorMessage.data.error
      ? errorMessage.data.error
      : "Enrollment request failed.";

    throw new Error(message);
  }

  return schema.parse(payload);
}

export async function getEnrollments(
  query: URLSearchParams,
  signal?: AbortSignal,
): Promise<EnrollmentListResponse> {
  const response = await fetch(`/api/admin/enrollments?${query}`, {
    signal,
    cache: "no-store",
  });

  return requestJson(response, enrollmentListSchema);
}

export async function getEnrollmentDetails(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<EnrollmentDetailsResponse> {
  const response = await fetch(
    `/api/admin/enrollments/${encodeURIComponent(enrollmentId)}`,
    { signal, cache: "no-store" },
  );

  return requestJson(response, enrollmentDetailsSchema);
}

export async function verifyEnrollmentPayment(
  enrollmentId: string,
  paymentId: string,
): Promise<PaymentVerificationResponse> {
  const response = await fetch(
    `/api/admin/enrollments/${encodeURIComponent(enrollmentId)}/verify-payment`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paymentId }),
    },
  );

  return requestJson(response, paymentVerificationSchema);
}

export async function revokeEnrollmentAccess(
  enrollmentId: string,
  body: {
    reason: string;
    otherReason: string | null;
    note: string | null;
    confirmationName: string;
  },
) {
  const response = await fetch(
    `/api/admin/enrollments/${encodeURIComponent(enrollmentId)}/revoke`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );

  return requestJson(response, revocationResponseSchema);
}
