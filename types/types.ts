/**
 * Payouts domain types — FRONTEND MOCK ONLY.
 *
 * These types describe the shape of data the Payouts UI expects. They are
 * intentionally modeled after what a real Paymob Payout integration would
 * return, so this feature can be wired to a real backend later without
 * reshaping the UI. No value here is ever sent to or received from a
 * network request in this task.
 */

export type Currency = "EGP";

export type PayoutConnectionStatus =
    | "connected"
    | "not_connected"
    | "staging"
    | "unavailable"
    | "auth_failed";

export type WithdrawalMethodId = "bank_card" | "instant_bank";

export type WithdrawalStatus =
    | "pending"
    | "processing"
    | "successful"
    | "failed"
    | "reversed";

export interface WithdrawalMethodOption {
    id: WithdrawalMethodId;
    name: string;
    description: string;
    processingTime: string;
    minimumAmount: number;
    isAvailable: boolean;
    unavailableReason: string | null;
}

export interface BankDestination {
    id: string;
    bankName: string;
    accountHolderName: string;
    maskedAccountNumber: string;
    supportedMethods: WithdrawalMethodId[];
    isVerified: boolean;
}

export interface StatusHistoryEntry {
    id: string;
    label: string;
    description: string | null;
    timestamp: string;
}

export interface WithdrawalFeeBreakdown {
    requestedAmount: number;
    paymobFee: number | null;
    vat: number | null;
    totalDeducted: number;
    amountToDestination: number;
}

export interface WithdrawalRecord {
    id: string;
    clientReferenceId: string;
    paymobTransactionId: string | null;
    createdAt: string;
    updatedAt: string;
    completedAt: string | null;
    destination: BankDestination;
    method: WithdrawalMethodId;
    currency: Currency;
    status: WithdrawalStatus;
    statusDescription: string | null;
    feeBreakdown: WithdrawalFeeBreakdown;
    statusHistory: StatusHistoryEntry[];
    estimatedArrival: string;
}

export interface PayoutBalanceSummary {
    connectionStatus: PayoutConnectionStatus;
    availableBudget: number;
    acceptBalance: number | null;
    currency: Currency;
    lastUpdatedAt: string;
}

export interface WithdrawalActivitySummary {
    pendingCount: number;
    pendingTotal: number;
    successfulThisMonthTotal: number;
    successfulThisMonthCount: number;
    latestWithdrawal: WithdrawalRecord | null;
}

export type WithdrawalStep =
    | "amount"
    | "destination"
    | "method"
    | "review"
    | "submitting"
    | "success"
    | "error";

export interface WithdrawalDraft {
    amount: string;
    destinationId: string | null;
    methodId: WithdrawalMethodId | null;
}