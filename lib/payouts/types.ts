export const PAYOUT_DESTINATION_TYPES = ["wallet", "bank_card"] as const;
export type PayoutDestinationType = (typeof PAYOUT_DESTINATION_TYPES)[number];

export const PAYOUT_WALLET_PROVIDERS = [
  "vodafone",
  "etisalat",
  "orange",
] as const;
export type PayoutWalletProvider = (typeof PAYOUT_WALLET_PROVIDERS)[number];

export const PAYOUT_CARD_BRANDS = ["visa", "mastercard", "meeza", "unknown"] as const;
export type PayoutCardBrand = (typeof PAYOUT_CARD_BRANDS)[number];

export const PAYOUT_REQUEST_STATUSES = [
  "pending",
  "submitted",
  "processing",
  "successful",
  "failed",
  "reversed",
  "requires_review",
  "submission_unknown",
] as const;
export type PayoutRequestStatus = (typeof PAYOUT_REQUEST_STATUSES)[number];

export interface PayoutDestinationSnapshotDto {
  id: string;
  type: PayoutDestinationType;
  provider: "paymob";
  walletProvider: PayoutWalletProvider | null;
  bankName: string | null;
  cardBrand: PayoutCardBrand | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  maskedValue: string;
  label: string;
}

export interface PayoutDestinationDto {
  id: string;
  type: PayoutDestinationType;
  provider: "paymob";
  walletProvider: PayoutWalletProvider | null;
  bankCode: string | null;
  bankName: string | null;
  accountHolderName: string | null;
  cardBrand: PayoutCardBrand | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  maskedValue: string;
  label: string;
  status: "active" | "revoked";
  createdAt: string;
}

export interface PayoutStatusHistoryDto {
  status: PayoutRequestStatus;
  description: string;
  providerStatus: string | null;
  createdAt: string;
}

export interface PayoutRequestDto {
  id: string;
  reference: string;
  requesterUserId: string;
  requesterName: string;
  requesterEmail: string;
  currency: "EGP";
  grossAmountMinor: number;
  deductionRateBps: number;
  deductionAmountMinor: number;
  netPayoutAmountMinor: number;
  actualProviderFeeMinor: number | null;
  providerTransactionId: string | null;
  providerReference: string | null;
  destination: PayoutDestinationSnapshotDto;
  providerStatus: string | null;
  providerStatusDescription: string | null;
  status: PayoutRequestStatus;
  statusDescription: string;
  expectedProcessingWindow: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  completedAt: string | null;
  statusHistory: PayoutStatusHistoryDto[];
}

export function payoutWalletProviderLabel(
  provider: PayoutWalletProvider,
): string {
  switch (provider) {
    case "vodafone":
      return "Vodafone Cash";
    case "etisalat":
      return "Etisalat Cash";
    case "orange":
      return "Orange Cash";
  }
}
