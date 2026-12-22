"use client";

import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Loader2,
  PlusCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsivePayoutOverlay } from "@/components/payouts/responsive-payout-overlay";
import { PAYOUT_EARNINGS_TAX_RATE_BPS } from "@/lib/payouts/constants";
import {
  calculatePayoutAmounts,
  formatMinor,
  minorToDecimalString,
  parseAmountMinor,
} from "@/lib/payouts/money";
import type {
  PayoutDestinationDto,
  PayoutRequestDto,
} from "@/lib/payouts/types";

type WithdrawalStep = "amount" | "destination" | "review" | "success";

interface PayoutBalance {
  availableBalanceMinor: number;
  currency: "EGP";
  source: "paymob" | "paid_enrollments";
}

interface WithdrawFundsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  balance: PayoutBalance | null;
  methods: PayoutDestinationDto[];
  onAddMethod: () => void;
  onCreated: (request: PayoutRequestDto) => void;
}

function destinationName(destination: PayoutDestinationDto): string {
  if (destination.type === "wallet") {
    return destination.walletProvider
      ? `${destination.walletProvider} mobile wallet`
      : "Mobile wallet";
  }

  return destination.bankName
    ? `${destination.bankName} bank card`
    : "Bank card";
}

export function WithdrawFundsSheet({
  open,
  onOpenChange,
  balance,
  methods,
  onAddMethod,
  onCreated,
}: WithdrawFundsSheetProps): React.JSX.Element {
  const [step, setStep] = React.useState<WithdrawalStep>("amount");
  const [amount, setAmount] = React.useState("");
  const [selectedMethodId, setSelectedMethodId] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createdRequest, setCreatedRequest] =
    React.useState<PayoutRequestDto | null>(null);

  const idempotencyKeyRef = React.useRef<string | null>(null);

  const selectedMethod =
    methods.find((method) => method.id === selectedMethodId) ?? null;
  const amountMinor = parseAmountMinor(amount);
  const preview =
    amountMinor === null ? null : calculatePayoutAmounts(amountMinor);
  const exceedsBalance =
    amountMinor !== null &&
    balance !== null &&
    amountMinor > balance.availableBalanceMinor;
  const requestNeedsReview =
    createdRequest?.status === "submission_unknown" ||
    createdRequest?.status === "requires_review";
  const requestFailed =
    createdRequest?.status === "failed" ||
    createdRequest?.status === "reversed";
  const requestSuccessful = createdRequest?.status === "successful";

  function amountError(): string | null {
    if (amount.trim() === "") {
      return null;
    }

    if (amountMinor === null) {
      return "Enter a positive amount with up to two decimal places.";
    }

    if (exceedsBalance) {
      return "The gross withdrawal amount cannot exceed the available Payout balance.";
    }

    return null;
  }

  function canContinueFromAmount(): boolean {
    return amountMinor !== null && !exceedsBalance;
  }

  function selectMethod(methodId: string): void {
    setSelectedMethodId(methodId);
    setError(null);
  }

  async function submitRequest(): Promise<void> {
    if (amountMinor === null || !selectedMethod || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const idempotencyKey =
        idempotencyKeyRef.current ?? window.crypto.randomUUID();

      idempotencyKeyRef.current = idempotencyKey;

      const response = await fetch("/api/payouts/requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount,
          currency: "EGP",
          destinationId: selectedMethod.id,
          idempotencyKey,
        }),
      });

      const payload = (await response.json()) as {
        request?: PayoutRequestDto;
        error?: string;
      };

      if (!response.ok || !payload.request) {
        throw new Error(
          payload.error ?? "Unable to submit the withdrawal request.",
        );
      }

      // The server has confirmed that the request was recorded.
      idempotencyKeyRef.current = null;

      setCreatedRequest(payload.request);
      setStep("success");
      onCreated(payload.request);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to submit the withdrawal request.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const footer = (
    <div className="flex gap-2">
      {step === "amount" ? (
        <Button
          className="w-full"
          size="lg"
          disabled={!canContinueFromAmount()}
          onClick={() => setStep("destination")}
        >
          Continue
          <ArrowRight aria-hidden="true" />
        </Button>
      ) : null}

      {step === "destination" ? (
        <>
          <Button
            variant="outline"
            size="lg"
            className="flex-1"
            onClick={() => setStep("amount")}
          >
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
          <Button
            size="lg"
            className="flex-1"
            disabled={!selectedMethod}
            onClick={() => setStep("review")}
          >
            Review
            <ArrowRight aria-hidden="true" />
          </Button>
        </>
      ) : null}

      {step === "review" ? (
        <>
          <Button
            variant="outline"
            size="lg"
            className="flex-1"
            onClick={() => setStep("destination")}
          >
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
          <Button
            size="lg"
            className="flex-1"
            disabled={isSubmitting}
            onClick={submitRequest}
          >
            {isSubmitting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : null}
            Submit withdrawal request
          </Button>
        </>
      ) : null}

      {step === "success" ? (
        <Button
          className="w-full"
          size="lg"
          onClick={() => onOpenChange(false)}
        >
          Done
        </Button>
      ) : null}
    </div>
  );

  return (
    <ResponsivePayoutOverlay
      open={open}
      onOpenChange={onOpenChange}
      title={
        step === "success"
          ? requestNeedsReview
            ? "Withdrawal request needs review"
            : requestFailed
              ? "Withdrawal request failed"
              : requestSuccessful
                ? "Withdrawal completed"
                : "Withdrawal request submitted"
          : "Withdraw funds"
      }
      description={
        step === "success"
          ? undefined
          : `The available balance already includes the ${PAYOUT_EARNINGS_TAX_RATE_BPS / 100}% tax calculated from paid enrollment revenue. No additional withdrawal deduction is applied.`
      }
      footer={footer}
    >
      {step === "amount" ? (
        <div className="space-y-5">
          <div className="rounded-md border border-stone-200 bg-stone-50 p-4">
            <p className="text-xs text-stone-500">Available Payout balance</p>
            <p className="mt-1 font-serif text-2xl tabular-nums text-stone-900">
              {balance ? formatMinor(balance.availableBalanceMinor) : "—"}
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium text-stone-800">
              How much would you like to withdraw?
            </p>
            <label
              htmlFor="withdrawal-amount"
              className="text-sm font-medium text-stone-800"
            >
              <span className="sr-only">Gross amount to withdraw</span>
            </label>
            <div className="flex items-center gap-2 rounded-md border border-stone-300 px-3 focus-within:border-emerald-700 focus-within:ring-1 focus-within:ring-emerald-700">
              <span className="text-sm text-stone-500">EGP</span>
              <Input
                id="withdrawal-amount"
                className="h-12 border-0 bg-transparent text-right font-serif text-xl shadow-none focus-visible:ring-0"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value.replace(/[^0-9.]/g, ""))
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                disabled={!balance}
                onClick={() => {
                  if (balance) {
                    setAmount(minorToDecimalString(balance.availableBalanceMinor));
                  }
                }}
              >
                Max
              </Button>
            </div>
            {amountError() ? (
              <p className="text-xs text-rose-700">{amountError()}</p>
            ) : null}
            <p className="text-xs leading-5 text-stone-500">
              The amount received by the destination currently matches the
              requested withdrawal amount.
            </p>
          </div>
          {preview ? (
            <div className="space-y-3 rounded-md border border-stone-200 p-4 text-sm">
              <div className="flex justify-between gap-4 text-stone-600">
                <span>Gross withdrawal</span>
                <span className="tabular-nums">
                  {formatMinor(amountMinor ?? 0)}
                </span>
              </div>

              <div className="flex justify-between gap-4 border-t border-stone-200 pt-3 font-medium text-stone-900">
                <span>Net payout</span>
                <span className="tabular-nums">
                  {formatMinor(preview.netPayoutAmountMinor)}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === "destination" ? (
        <div className="space-y-4">
          <div>
            <p className="text-sm font-medium text-stone-800">
              Choose a payout destination
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Only secure, masked destination details are displayed.
            </p>
          </div>
          {methods.length === 0 ? (
            <div className="rounded-md border border-dashed border-stone-300 p-5 text-center">
              <p className="text-sm font-medium text-stone-900">
                No payout method available
              </p>
              <p className="mt-1 text-xs leading-5 text-stone-500">
                Add a bank card or mobile wallet before requesting a withdrawal.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={onAddMethod}
              >
                <PlusCircle aria-hidden="true" />
                Add payout method
              </Button>
            </div>
          ) : null}
          <div className="space-y-2">
            {methods.map((method) => (
              <button
                key={method.id}
                type="button"
                className={`w-full rounded-md border p-4 text-left transition-colors ${
                  selectedMethodId === method.id
                    ? "border-emerald-700 bg-emerald-50"
                    : "border-stone-200 hover:border-stone-300"
                }`}
                onClick={() => selectMethod(method.id)}
              >
                <p className="text-sm font-medium text-stone-900">
                  {destinationName(method)}
                </p>
                <p className="mt-1 font-mono text-xs text-stone-500">
                  {method.maskedValue}
                </p>
                {method.type === "bank_card" &&
                method.expiryMonth &&
                method.expiryYear ? (
                  <p className="mt-1 text-xs text-stone-500">
                    Expires {String(method.expiryMonth).padStart(2, "0")}/
                    {String(method.expiryYear).slice(-2)}
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {step === "review" && selectedMethod && preview ? (
        <div className="space-y-5">
          <div className="rounded-md border border-stone-200 p-4">
            <p className="text-xs text-stone-500">Destination</p>
            <p className="mt-1 text-sm font-medium text-stone-900">
              {destinationName(selectedMethod)}
            </p>
            <p className="mt-1 font-mono text-xs text-stone-500">
              {selectedMethod.maskedValue}
            </p>
          </div>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 text-stone-600">
              <span>Gross withdrawal</span>
              <span className="tabular-nums">
                {formatMinor(amountMinor ?? 0)}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-t border-stone-200 pt-3 font-medium text-stone-900">
              <span>Net payout</span>
              <span className="tabular-nums">
                {formatMinor(preview.netPayoutAmountMinor)}
              </span>
            </div>
          </div>
          <p className="text-xs leading-5 text-stone-500">
            Submitting creates one idempotent withdrawal request. If Paymob does
            not confirm the submission, the request will remain under
            reconciliation and will not be submitted again automatically.
          </p>
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
            >
              {error}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "success" && createdRequest ? (
        <div className="flex flex-col items-center gap-4 py-10 text-center">
          {requestNeedsReview || requestFailed ? (
            <CircleAlert
              className={`h-12 w-12 ${requestFailed ? "text-rose-700" : "text-amber-700"}`}
              aria-hidden="true"
            />
          ) : requestSuccessful ? (
            <CheckCircle2
              className="h-12 w-12 text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <Clock3 className="h-12 w-12 text-amber-700" aria-hidden="true" />
          )}
          <div>
            <p className="text-base font-medium text-stone-900">
              {requestNeedsReview
                ? "Your withdrawal request is recorded for reconciliation."
                : requestFailed
                  ? "Paymob did not complete this withdrawal request."
                  : requestSuccessful
                    ? "Paymob confirmed this withdrawal."
                    : "Your withdrawal request is recorded."}
            </p>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              Reference: {createdRequest.reference}
            </p>
            <p className="mt-1 text-sm leading-6 text-stone-500">
              Status: {createdRequest.statusDescription}
            </p>
            {!requestNeedsReview && !requestFailed && !requestSuccessful ? (
              <p className="mt-1 text-sm leading-6 text-stone-500">
                Your request is pending processing. Please allow an estimated
                3–5 business days.
              </p>
            ) : null}
          </div>
          <div className="w-full rounded-md bg-stone-50 p-4 text-left text-sm">
            <div className="flex justify-between gap-4 text-stone-600">
              <span>Net payout</span>
              <span className="font-medium tabular-nums text-stone-900">
                {formatMinor(createdRequest.netPayoutAmountMinor)}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-stone-500">
              Expected processing window:{" "}
              {createdRequest.expectedProcessingWindow}
            </p>
          </div>
        </div>
      ) : null}

      {error && step !== "review" ? (
        <p
          role="alert"
          className="mt-5 rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
        >
          {error}
        </p>
      ) : null}
    </ResponsivePayoutOverlay>
  );
}
