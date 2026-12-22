import { parseProviderAmountMinor, minorToDecimalString } from "@/lib/payouts/money";
import type { PayoutDestinationType, PayoutWalletProvider } from "@/lib/payouts/types";

const PAYMOB_PAYOUT_TIMEOUT_MS = 20_000;
const PAYMOB_PAYOUT_TOKEN_SAFETY_WINDOW_MS = 60_000;

export class PaymobPayoutUnavailableError extends Error {
  public readonly code = "PAYOUT_NOT_CONFIGURED";

  constructor(message = "Paymob Payout is not configured or enabled.") {
    super(message);
  }
}

export class PaymobPayoutProviderError extends Error {
  public readonly code = "PAYOUT_PROVIDER_ERROR";
  public readonly providerStatus: number | null;

  constructor(message: string, providerStatus: number | null = null) {
    super(message);
    this.providerStatus = providerStatus;
  }
}

export class PaymobPayoutNetworkError extends Error {
  public readonly code = "PAYOUT_PROVIDER_TIMEOUT";

  constructor(message = "Paymob Payout did not return a response.") {
    super(message);
  }
}

interface PayoutConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
}

interface JsonRecord {
  [key: string]: unknown;
}

export interface PayoutDestinationSecret {
  type: PayoutDestinationType;
  phone?: string;
  cardNumber?: string;
  expiryMonth?: number;
  expiryYear?: number;
}

export interface PayoutSubmissionInput {
  destinationType: PayoutDestinationType;
  walletProvider?: PayoutWalletProvider;
  bankCode?: string;
  accountHolderName?: string;
  clientReferenceId: string;
  amountMinor: number;
  destinationSecret: PayoutDestinationSecret;
}

export interface PayoutSubmissionResult {
  transactionId: string | null;
  providerReference: string | null;
  providerStatus: string | null;
  providerStatusDescription: string | null;
  providerFeeMinor: number | null;
  rawStatusCode: string | null;
}

export interface PayoutBudgetResult {
  budgetMinor: number;
  checkedAt: Date;
}

let tokenCache: { token: string; expiresAt: number } | null = null;

function readRequiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new PaymobPayoutUnavailableError(
      `Paymob Payout is unavailable because ${name} is missing.`,
    );
  }

  return value;
}

function getPayoutConfig(): PayoutConfig {
  if (process.env.PAYMOB_PAYOUT_ENABLED !== "true") {
    throw new PaymobPayoutUnavailableError(
      "Paymob Payout is unavailable until PAYMOB_PAYOUT_ENABLED=true is configured.",
    );
  }

  return {
    baseUrl: readRequiredEnvironment("PAYMOB_PAYOUT_BASE_URL").replace(/\/$/, ""),
    clientId: readRequiredEnvironment("PAYMOB_PAYOUT_CLIENT_ID"),
    clientSecret: readRequiredEnvironment("PAYMOB_PAYOUT_CLIENT_SECRET"),
    username: readRequiredEnvironment("PAYMOB_PAYOUT_USERNAME"),
    password: readRequiredEnvironment("PAYMOB_PAYOUT_PASSWORD"),
  };
}

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<JsonRecord | null> {
  const body: unknown = await response.json().catch(() => null);
  return isJsonRecord(body) ? body : null;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PAYMOB_PAYOUT_TIMEOUT_MS);

  try {
    return await fetch(input, { ...init, signal: controller.signal, cache: "no-store" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new PaymobPayoutNetworkError();
    }

    throw new PaymobPayoutNetworkError(
      error instanceof Error ? error.message : "Unable to reach Paymob Payout.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function getPayoutAccessToken(forceRefresh = false): Promise<string> {
  const config = getPayoutConfig();
  if (
    !forceRefresh &&
    tokenCache !== null &&
    tokenCache.expiresAt > Date.now() + PAYMOB_PAYOUT_TOKEN_SAFETY_WINDOW_MS
  ) {
    return tokenCache.token;
  }

  const form = new URLSearchParams({
    grant_type: "password",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    username: config.username,
    password: config.password,
  });
  const response = await fetchWithTimeout(`${config.baseUrl}/api/secure/o/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const body = await readJson(response);

  if (!response.ok || typeof body?.access_token !== "string") {
    tokenCache = null;
    throw new PaymobPayoutProviderError(
      "Paymob Payout authentication failed.",
      response.status,
    );
  }

  const expiresIn =
    typeof body.expires_in === "number" && Number.isFinite(body.expires_in)
      ? body.expires_in
      : 3600;
  tokenCache = {
    token: body.access_token,
    expiresAt: Date.now() + Math.max(60, expiresIn) * 1000,
  };

  return body.access_token;
}

async function requestWithToken(
  path: string,
  init: RequestInit,
  retryOnUnauthorized = true,
): Promise<{ response: Response; body: JsonRecord | null }> {
  const config = getPayoutConfig();
  const token = await getPayoutAccessToken();
  const response = await fetchWithTimeout(`${config.baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 401 && retryOnUnauthorized) {
    tokenCache = null;
    return requestWithToken(path, init, false);
  }

  return { response, body: await readJson(response) };
}

function readString(body: JsonRecord | null, key: string): string | null {
  const value = body?.[key];
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  return null;
}

function readProviderStatus(body: JsonRecord | null): string | null {
  return readString(body, "disbursement_status") ?? readString(body, "status");
}

function readProviderFeeMinor(body: JsonRecord | null): number | null {
  const fee = parseProviderAmountMinor(body?.fees);
  const vat = parseProviderAmountMinor(body?.vat);

  if (fee === null && vat === null) {
    return null;
  }

  return (fee ?? 0) + (vat ?? 0);
}

function providerMsisdn(value: string): string {
  if (value.startsWith("+20")) {
    return `0${value.slice(3)}`;
  }

  if (value.startsWith("20")) {
    return `0${value.slice(2)}`;
  }

  return value;
}

function buildDisbursementPayload(input: PayoutSubmissionInput): JsonRecord {
  const amount = minorToDecimalString(input.amountMinor);

  if (input.destinationType === "wallet") {
    if (!input.walletProvider || input.destinationSecret.type !== "wallet" || !input.destinationSecret.phone) {
      throw new Error("Wallet destination data is incomplete.");
    }

    return {
      issuer: input.walletProvider,
      amount,
      msisdn: providerMsisdn(input.destinationSecret.phone),
      client_reference_id: input.clientReferenceId,
      customer_bears_fees: false,
    };
  }

  if (
    input.destinationType !== "bank_card" ||
    input.destinationSecret.type !== "bank_card" ||
    !input.destinationSecret.cardNumber ||
    !input.bankCode ||
    !input.accountHolderName
  ) {
    throw new Error("Bank-card destination data is incomplete.");
  }

  return {
    bank_code: input.bankCode,
    amount: Number(amount),
    full_name: input.accountHolderName,
    bank_card_number: input.destinationSecret.cardNumber,
    comment: "CrestInEnglish withdrawal",
    issuer: "bank_card",
    bank_transaction_type: "cash_transfer",
    client_reference_id: input.clientReferenceId,
    customer_bears_fees: false,
  };
}

export async function assertPayoutProviderConfigured(): Promise<void> {
  getPayoutConfig();
}

export async function getPayoutBudget(): Promise<PayoutBudgetResult> {
  const result = await requestWithToken("/api/secure/budget/inquire/", {
    method: "GET",
  });

  if (!result.response.ok) {
    throw new PaymobPayoutProviderError(
      "Paymob Payout budget inquiry failed.",
      result.response.status,
    );
  }

  const budgetMinor = parseProviderAmountMinor(result.body?.current_budget);
  if (budgetMinor === null) {
    throw new PaymobPayoutProviderError(
      "Paymob Payout returned an unreadable budget response.",
      result.response.status,
    );
  }

  return { budgetMinor, checkedAt: new Date() };
}

export async function submitPayout(
  input: PayoutSubmissionInput,
): Promise<PayoutSubmissionResult> {
  const payload = buildDisbursementPayload(input);
  const result = await requestWithToken("/api/secure/disburse/", {
    method: "POST",
    body: JSON.stringify(payload),
  }, false);

  if (!result.response.ok) {
    throw new PaymobPayoutProviderError(
      "Paymob rejected the disbursement request.",
      result.response.status,
    );
  }

  return {
    transactionId: readString(result.body, "transaction_id"),
    providerReference: readString(result.body, "reference"),
    providerStatus: readProviderStatus(result.body),
    providerStatusDescription: readString(result.body, "status_description"),
    providerFeeMinor: readProviderFeeMinor(result.body),
    rawStatusCode: readString(result.body, "status_code"),
  };
}

export async function inquirePayoutByReference(
  reference: string,
): Promise<PayoutSubmissionResult | null> {
  const result = await requestWithToken(
    "/api/secure/transaction/inquire/by-reference/",
    {
      method: "GET",
      body: JSON.stringify({ references_list: [reference], bank_transactions: true }),
    },
  );

  if (!result.response.ok) {
    throw new PaymobPayoutProviderError(
      "Paymob Payout inquiry failed.",
      result.response.status,
    );
  }

  const results = result.body?.results;
  if (!Array.isArray(results) || results.length === 0 || !isJsonRecord(results[0])) {
    return null;
  }

  const transaction = results[0];
  return {
    transactionId:
      typeof transaction.transaction_id === "string"
        ? transaction.transaction_id
        : null,
    providerReference:
      typeof transaction.reference === "string" ? transaction.reference : null,
    providerStatus:
      typeof transaction.disbursement_status === "string"
        ? transaction.disbursement_status
        : null,
    providerStatusDescription:
      typeof transaction.status_description === "string"
        ? transaction.status_description
        : null,
    providerFeeMinor: readProviderFeeMinor(transaction),
    rawStatusCode:
      typeof transaction.status_code === "string" ? transaction.status_code : null,
  };
}
