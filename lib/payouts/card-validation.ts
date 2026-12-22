import type { PayoutCardBrand } from "@/lib/payouts/types";

export function normalizeCardDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 19);
}

export function formatCardDigits(value: string): string {
  return normalizeCardDigits(value).replace(/(.{4})/g, "$1 ").trim();
}

export function detectPayoutCardBrand(value: string): PayoutCardBrand {
  const digits = normalizeCardDigits(value);

  if (/^4/.test(digits)) {
    return "visa";
  }

  if (/^(5[1-5]|2[2-7])/.test(digits)) {
    return "mastercard";
  }

  if (/^(5078|5079|5080|5081|5082|5083|5084|5085|5086|5087|5088|5089)/.test(digits)) {
    return "meeza";
  }

  return "unknown";
}

export function isValidPayoutCardLength(value: string): boolean {
  const digits = normalizeCardDigits(value);
  return digits.length >= 12 && digits.length <= 19;
}

export function passesLuhnCheck(value: string): boolean {
  const digits = normalizeCardDigits(value);
  let sum = 0;
  let doubleDigit = false;

  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);

    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }

    sum += digit;
    doubleDigit = !doubleDigit;
  }

  return digits.length > 0 && sum % 10 === 0;
}

export function isFuturePayoutCardExpiry(value: string, now = new Date()): boolean {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(value.trim());
  if (!match) {
    return false;
  }

  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  const currentMonth = now.getUTCMonth() + 1;
  const currentYear = now.getUTCFullYear();

  return year > currentYear || (year === currentYear && month >= currentMonth);
}

export function parsePayoutCardExpiry(value: string): {
  month: number;
  year: number;
} | null {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }

  return { month: Number(match[1]), year: 2000 + Number(match[2]) };
}

export function maskPayoutCard(value: string): string {
  const digits = normalizeCardDigits(value);
  return `•••• •••• •••• ${digits.slice(-4)}`;
}
