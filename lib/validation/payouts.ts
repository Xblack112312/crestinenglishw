import { z } from "zod";

import {
  PAYOUT_WALLET_PROVIDERS,
  type PayoutWalletProvider,
} from "../payouts/types";
import {
  detectPayoutCardBrand,
  isFuturePayoutCardExpiry,
  isValidPayoutCardLength,
  normalizeCardDigits,
  passesLuhnCheck,
} from "../payouts/card-validation";

const egyptianPhonePattern = /^(?:\+20|20|0)?1(?:0|1|2|5)\d{8}$/;

export const payoutWalletDestinationSchema = z
  .object({
    type: z.literal("wallet"),
    provider: z.enum(PAYOUT_WALLET_PROVIDERS),
    phone: z.string().trim().min(1).max(32),
    label: z.string().trim().max(60).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const digits = value.phone.replace(/[\s()-]/g, "");
    if (!egyptianPhonePattern.test(digits)) {
      context.addIssue({
        code: "custom",
        path: ["phone"],
        message: "Enter a valid Egyptian mobile-wallet number.",
      });
    }
  });

export const payoutCardDestinationSchema = z
  .object({
    type: z.literal("bank_card"),
    cardNumber: z.string().trim().min(12).max(19),
    expiry: z.string().trim(),
    accountHolderName: z.string().trim().min(2).max(120),
    bankCode: z.string().trim().min(1).max(32),
    bankName: z.string().trim().min(2).max(120),
    label: z.string().trim().max(60).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const digits = normalizeCardDigits(value.cardNumber);

    if (!isValidPayoutCardLength(digits) || !passesLuhnCheck(digits)) {
      context.addIssue({
        code: "custom",
        path: ["cardNumber"],
        message: "Enter a valid card number.",
      });
    }

    if (!isFuturePayoutCardExpiry(value.expiry)) {
      context.addIssue({
        code: "custom",
        path: ["expiry"],
        message: "Enter a future expiry date in MM/YY format.",
      });
    }

    if (detectPayoutCardBrand(digits) === "unknown") {
      context.addIssue({
        code: "custom",
        path: ["cardNumber"],
        message: "This card brand is not supported for payout disbursement.",
      });
    }
  });

export const payoutDestinationCreateSchema = z.discriminatedUnion("type", [
  payoutWalletDestinationSchema,
  payoutCardDestinationSchema,
]);

export const payoutRequestCreateSchema = z
  .object({
    amount: z.string().trim().min(1).max(24),
    currency: z.literal("EGP"),
    destinationId: z.string().regex(/^[a-f\d]{24}$/i),
    idempotencyKey: z.string().trim().min(16).max(128),
  })
  .strict();

const payoutDateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Invalid calendar date.");

export const payoutRequestQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(120).default(""),
  status: z
    .enum([
      "all",
      "pending",
      "submitted",
      "processing",
      "successful",
      "failed",
      "reversed",
      "requires_review",
      "submission_unknown",
    ])
    .default("all"),
  dateFrom: payoutDateOnlySchema.optional(),
  dateTo: payoutDateOnlySchema.optional(),
});

export function normalizeEgyptianMobilePhone(phone: string): string {
  const digits = phone.replace(/[\s()-]/g, "");
  const localDigits = digits.startsWith("+20")
    ? `0${digits.slice(3)}`
    : digits.startsWith("20")
      ? `0${digits.slice(2)}`
      : digits.startsWith("1")
        ? `0${digits}`
        : digits;

  if (!/^01(?:0|1|2|5)\d{8}$/.test(localDigits)) {
    throw new Error("Invalid Egyptian mobile-wallet number.");
  }

  return `+20${localDigits.slice(1)}`;
}

export function maskEgyptianMobilePhone(phone: string): string {
  const normalized = normalizeEgyptianMobilePhone(phone);
  return `•••• •••• ${normalized.slice(-4)}`;
}

export function isPayoutWalletProvider(
  value: string,
): value is PayoutWalletProvider {
  return (PAYOUT_WALLET_PROVIDERS as readonly string[]).includes(value);
}
