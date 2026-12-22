import type {
  EnrollmentSummaryDto,
  PaymentSummaryDto,
} from "./client";

export type EnrollmentPaymentMethod = "card" | "mobile_wallet";

export type PaymentDisplayStatus = "paid" | "pending" | "failed" | "refunded";

export interface EnrollmentPaymentRecord {
  id: string;
  paymentId?: string;
  invoiceId?: string;
  amountMinor: number;
  currency: string;
  method: EnrollmentPaymentMethod;
  status: PaymentDisplayStatus;
  date: string;
  transactionId?: string;
  paymobOrderId?: string;
  refundOfId?: string;
}

function toDisplayMethod(method: "card" | "wallet"): EnrollmentPaymentMethod {
  return method === "wallet" ? "mobile_wallet" : "card";
}

export function normalizePaymentStatus(
  status: PaymentSummaryDto["status"],
): PaymentDisplayStatus {
  if (status === "successful") {
    return "paid";
  }

  if (status === "refunded") {
    return "refunded";
  }

  if (status === "failed" || status === "cancelled" || status === "expired") {
    return "failed";
  }

  return "pending";
}

export function normalizeInvoiceStatus(
  status: NonNullable<EnrollmentSummaryDto["latestInvoice"]>["status"] | null,
): PaymentDisplayStatus | null {
  if (status === "paid") {
    return "paid";
  }

  if (status === "void") {
    return "failed";
  }

  if (status === "open" || status === "overdue") {
    return "pending";
  }

  return null;
}

function toSuccessfulPaymentRecord(
  payment: PaymentSummaryDto,
): EnrollmentPaymentRecord {
  return {
    id: payment.id,
    paymentId: payment.id,
    invoiceId: payment.invoiceId ?? undefined,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    method: toDisplayMethod(payment.paymentMethod),
    status: "paid",
    date: payment.paidAt ?? payment.createdAt,
    transactionId: payment.transactionId ?? undefined,
    paymobOrderId: payment.orderId ?? undefined,
  };
}

function toInvoicePaymentRecord(
  invoice: NonNullable<EnrollmentSummaryDto["latestInvoice"]>,
  enrollmentMethod: EnrollmentPaymentMethod,
): EnrollmentPaymentRecord {
  const payment = invoice.payment;
  const status = payment
    ? normalizePaymentStatus(payment.status)
    : normalizeInvoiceStatus(invoice.status) ?? "pending";
  const date = payment?.paidAt ??
    invoice.paidAt ??
    payment?.createdAt ??
    invoice.dueAt;

  return {
    id: payment?.id ?? invoice.id,
    paymentId: payment?.id,
    invoiceId: invoice.id,
    amountMinor: payment?.amountMinor ?? invoice.amountMinor,
    currency: payment?.currency ?? invoice.currency,
    method: payment
      ? toDisplayMethod(payment.paymentMethod)
      : enrollmentMethod,
    status,
    date,
    transactionId: payment?.transactionId ?? undefined,
    paymobOrderId: payment?.orderId ?? undefined,
  };
}

export function mapEnrollmentPaymentHistory(
  summary: Pick<
    EnrollmentSummaryDto,
    "paymentMethod" | "lastSuccessfulPayment" | "latestInvoice"
  >,
): EnrollmentPaymentRecord[] {
  const enrollmentMethod = toDisplayMethod(summary.paymentMethod);
  const payments: EnrollmentPaymentRecord[] = [];

  if (summary.lastSuccessfulPayment) {
    payments.push(toSuccessfulPaymentRecord(summary.lastSuccessfulPayment));
  }

  if (!summary.latestInvoice) {
    return payments;
  }

  const invoicePayment = toInvoicePaymentRecord(
    summary.latestInvoice,
    enrollmentMethod,
  );
  const paymentAlreadyListed = payments.some(
    (payment) => payment.paymentId === invoicePayment.paymentId,
  );

  if (!paymentAlreadyListed) {
    payments.push(invoicePayment);
  }

  return payments;
}
