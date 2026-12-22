import { z } from "zod";

export const payoutWalletSecretSchema = z.object({
  type: z.literal("wallet"),
  phone: z.string().regex(/^\+20\d{10}$/),
});

export const payoutCardSecretSchema = z.object({
  type: z.literal("bank_card"),
  cardNumber: z.string().regex(/^\d{12,19}$/),
  expiryMonth: z.number().int().min(1).max(12),
  expiryYear: z.number().int().min(2000).max(2200),
});

export const payoutDestinationSecretSchema = z.discriminatedUnion("type", [
  payoutWalletSecretSchema,
  payoutCardSecretSchema,
]);

export type PayoutDestinationSecret = z.infer<typeof payoutDestinationSecretSchema>;
