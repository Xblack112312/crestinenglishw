import { PAYOUT_DEDUCTION_RATE_BPS } from "./constants";

export function parseAmountMinor(value: string): number | null {
  const normalized = value.trim();

  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const [whole, fraction = ""] = normalized.split(".");
  const amountMinor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return null;
  }

  return amountMinor;
}

export function calculatePayoutAmounts(grossAmountMinor: number): {
  deductionAmountMinor: number;
  netPayoutAmountMinor: number;
} {
  if (!Number.isSafeInteger(grossAmountMinor) || grossAmountMinor <= 0) {
    throw new Error("Gross amount must be a positive integer minor-unit amount.");
  }

  const deductionAmountMinor = Math.round(
    (grossAmountMinor * PAYOUT_DEDUCTION_RATE_BPS) / 10_000,
  );
  const netPayoutAmountMinor = grossAmountMinor - deductionAmountMinor;

  if (netPayoutAmountMinor <= 0) {
    throw new Error("Net payout amount must be positive.");
  }

  return { deductionAmountMinor, netPayoutAmountMinor };
}

export function minorToDecimalString(amountMinor: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new Error("Amount must be a non-negative integer minor-unit amount.");
  }

  return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, "0")}`;
}

export function formatMinor(amountMinor: number): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function parseProviderAmountMinor(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100);
  }

  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.replace(/,/g, "").match(/-?\d+(?:\.\d{1,2})?/);
  if (!normalized) {
    return null;
  }

  const amount = Number(normalized[0]);
  if (!Number.isFinite(amount) || amount < 0) {
    return null;
  }

  return Math.round(amount * 100);
}
