import {
  PAYOUT_STATUS_DESCRIPTIONS,
} from "./constants";
import type { PayoutRequestStatus } from "./types";

export function mapProviderStatus(
  value: string | null | undefined,
  fallback: "submission_unknown" | "requires_review" = "requires_review",
): PayoutRequestStatus {
  const normalized = value?.trim().toLowerCase() ?? "";

  if (["success", "successful", "completed", "complete"].includes(normalized)) {
    return "successful";
  }

  if (["failed", "failure", "rejected", "declined", "cancelled", "canceled"].includes(normalized)) {
    return "failed";
  }

  if (["reversed", "reverse", "refunded"].includes(normalized)) {
    return "reversed";
  }

  if (["submitted", "received", "accepted"].includes(normalized)) {
    return "submitted";
  }

  if (["pending", "processing", "in_progress"].includes(normalized)) {
    return "processing";
  }

  return fallback;
}

export function statusDescription(
  status: PayoutRequestStatus,
  providerDescription?: string | null,
): string {
  const safeProviderDescription = providerDescription?.trim();
  if (safeProviderDescription) {
    return safeProviderDescription.slice(0, 500);
  }

  return PAYOUT_STATUS_DESCRIPTIONS[status];
}

export function isFinalPayoutStatus(status: PayoutRequestStatus): boolean {
  return status === "successful" || status === "failed" || status === "reversed";
}

export function shouldApplyProviderStatus(
  current: PayoutRequestStatus,
  next: PayoutRequestStatus,
): boolean {
  if (current === next) {
    return true;
  }

  if (current === "successful" && next !== "reversed") {
    return false;
  }

  if (current === "failed" && !["reversed", "requires_review"].includes(next)) {
    return false;
  }

  if (current === "reversed") {
    return false;
  }

  return true;
}
