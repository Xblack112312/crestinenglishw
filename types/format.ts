import type { WithdrawalStatus } from "./types";

const EGP_FORMATTER = new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

export function formatEgp(amount: number): string {
    return EGP_FORMATTER.format(amount);
}

export function formatDateTime(isoString: string): string {
    const date = new Date(isoString);

    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

export function formatRelativeToNow(isoString: string): string {
    const timestamp = new Date(isoString).getTime();
    const diffMs = Date.now() - timestamp;
    const diffMinutes = Math.round(diffMs / (1000 * 60));

    if (diffMinutes < 1) {
        return "Just now";
    }

    if (diffMinutes < 60) {
        return `${diffMinutes} min ago`;
    }

    const diffHours = Math.round(diffMinutes / 60);

    if (diffHours < 24) {
        return `${diffHours} hr ago`;
    }

    const diffDays = Math.round(diffHours / 24);

    return `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
}

export const WITHDRAWAL_STATUS_LABEL: Record<WithdrawalStatus, string> = {
    pending: "Pending",
    processing: "Processing",
    successful: "Successful",
    failed: "Failed",
    reversed: "Reversed",
};

export function parseAmountInput(rawValue: string): number | null {
    const trimmedValue = rawValue.trim();

    if (trimmedValue.length === 0) {
        return null;
    }

    const numericValue = Number(trimmedValue);

    if (Number.isNaN(numericValue)) {
        return null;
    }

    return numericValue;
}