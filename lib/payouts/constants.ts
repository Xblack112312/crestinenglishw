export const PAYOUT_CURRENCY = "EGP" as const;
export const PAYOUT_EARNINGS_TAX_RATE_BPS = 1_900;
export const PAYOUT_DEDUCTION_RATE_BPS = 0;
export const PAYOUT_EXPECTED_PROCESSING_WINDOW = "3–5 business days";
export const PAYOUT_DEFAULT_PAGE_SIZE = 20;
export const PAYOUT_MAX_PAGE_SIZE = 50;

export const PAYOUT_MINIMUM_MINOR_BY_TYPE = {
  wallet: 100,
  bank_card: 500,
} as const;

export const PAYOUT_STATUS_DESCRIPTIONS = {
  pending: "Request created and awaiting provider submission.",
  submitted: "Paymob accepted the disbursement request.",
  processing: "Paymob is processing the disbursement.",
  successful: "Paymob confirmed the disbursement as successful.",
  failed: "Paymob rejected or failed the disbursement.",
  reversed: "Paymob reversed the disbursement.",
  requires_review: "The request requires manual reconciliation.",
  submission_unknown: "The provider outcome is unknown and requires reconciliation.",
} as const;
