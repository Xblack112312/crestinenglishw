"use client";

import * as React from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";

import { AddPayoutMethodSheet } from "@/components/payouts/add-payout-method-sheet";
import {
  PayoutActivityTable,
  type PayoutActivitySummary,
} from "@/components/payouts/payout-activity-table";
import { SavedPayoutMethods } from "@/components/payouts/saved-payout-methods";
import { WithdrawalDetailsSheet } from "@/components/payouts/withdrawal-details-sheet";
import { WithdrawFundsSheet } from "@/components/payouts/withdraw-funds-sheet";
import { Button } from "@/components/ui/button";
import { PAYOUT_EARNINGS_TAX_RATE_BPS } from "@/lib/payouts/constants";
import { formatMinor } from "@/lib/payouts/money";
import type {
  PayoutDestinationDto,
  PayoutRequestDto,
  PayoutRequestStatus,
} from "@/lib/payouts/types";

interface PayoutBalance {
  availableBalanceMinor: number;
  currency: "EGP";
  source: "paymob" | "paid_enrollments";
}

const emptySummary: PayoutActivitySummary = {
  pendingCount: 0,
  pendingGrossAmountMinor: 0,
  successfulThisMonthCount: 0,
  successfulThisMonthNetAmountMinor: 0,
  latestRequest: null,
};

function responseError(payload: { error?: string }, fallback: string): Error {
  return new Error(payload.error ?? fallback);
}

function statusLabel(status: PayoutRequestStatus): string {
  return status.replace(/_/g, " ");
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function BalanceHero({
  balance,
  isLoading,
  error,
  onRefresh,
  onWithdraw,
}: {
  balance: PayoutBalance | null;
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
  onWithdraw: () => void;
}): React.JSX.Element {
  if (isLoading) {
    return (
      <section className="border-b border-stone-200 bg-white px-4 py-10 sm:px-6">
        <div className="h-24 animate-pulse rounded-md bg-stone-100" />
      </section>
    );
  }

  if (error || !balance) {
    return (
      <section className="border-b border-stone-200 bg-white px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-5 rounded-md border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-amber-950">
              Internal payout balance unavailable
            </p>
            <p className="mt-1 max-w-xl text-xs leading-5 text-amber-900">
              {error ?? "Your internal payout balance could not be loaded."}
            </p>
          </div>
          <Button variant="outline" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="border-b border-stone-200 bg-white px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm text-stone-500">Available to withdraw</p>
          <p className="mt-1 font-serif text-5xl tabular-nums tracking-tight text-stone-900 sm:text-6xl">
            {formatMinor(balance.availableBalanceMinor)}
          </p>
          <p className="mt-2 text-xs text-stone-500">
            {balance.source === "paid_enrollments"
              ? `Calculated from paid enrollments after ${PAYOUT_EARNINGS_TAX_RATE_BPS / 100}% tax.`
              : "Loaded from the configured payout provider balance."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
          <Button
            size="lg"
            disabled={balance.availableBalanceMinor <= 0}
            onClick={onWithdraw}
          >
            <ArrowUpRight aria-hidden="true" />
            Withdraw funds
          </Button>
        </div>
      </div>
    </section>
  );
}

function SupportingStats({
  summary,
}: {
  summary: PayoutActivitySummary;
}): React.JSX.Element {
  return (
    <section className="grid grid-cols-1 divide-y divide-stone-200 border-b border-stone-200 bg-stone-50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <div className="px-4 py-5 sm:px-6">
        <p className="text-xs text-stone-500">Pending withdrawals</p>
        <p className="mt-1 font-serif text-2xl tabular-nums text-stone-900">
          {formatMinor(summary.pendingGrossAmountMinor)}
        </p>
        <p className="mt-0.5 text-xs text-stone-500">
          {summary.pendingCount} in flight
        </p>
      </div>
      <div className="px-4 py-5 sm:px-6">
        <p className="text-xs text-stone-500">Withdrawn this month</p>
        <p className="mt-1 font-serif text-2xl tabular-nums text-stone-900">
          {formatMinor(summary.successfulThisMonthNetAmountMinor)}
        </p>
        <p className="mt-0.5 text-xs text-stone-500">
          {summary.successfulThisMonthCount} successful request
          {summary.successfulThisMonthCount === 1 ? "" : "s"}
        </p>
      </div>
      <div className="px-4 py-5 sm:px-6">
        <p className="text-xs text-stone-500">Latest withdrawal</p>
        {summary.latestRequest ? (
          <>
            <p className="mt-1 font-serif text-2xl tabular-nums text-stone-900">
              {formatMinor(summary.latestRequest.grossAmountMinor)}
            </p>
            <p className="mt-0.5 text-xs capitalize text-stone-500">
              {summary.latestRequest.createdAt
                ? formatDate(summary.latestRequest.createdAt)
                : "—"}{" "}
              · {statusLabel(summary.latestRequest.status)}
            </p>
          </>
        ) : (
          <p className="mt-1 text-sm text-stone-400">No withdrawals yet</p>
        )}
      </div>
    </section>
  );
}

export default function PayoutsPage(): React.JSX.Element {
  const [balance, setBalance] = React.useState<PayoutBalance | null>(null);
  const [balanceLoading, setBalanceLoading] = React.useState(true);
  const [balanceError, setBalanceError] = React.useState<string | null>(null);
  const [methods, setMethods] = React.useState<PayoutDestinationDto[]>([]);
  const [methodsLoading, setMethodsLoading] = React.useState(true);
  const [methodsError, setMethodsError] = React.useState<string | null>(null);
  const [summary, setSummary] =
    React.useState<PayoutActivitySummary>(emptySummary);
  const [activityRefreshKey, setActivityRefreshKey] = React.useState(0);
  const [isAddOpen, setIsAddOpen] = React.useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = React.useState(false);
  const [selectedRequest, setSelectedRequest] =
    React.useState<PayoutRequestDto | null>(null);

  const loadBalance = React.useCallback(async (): Promise<void> => {
    setBalanceLoading(true);
    setBalanceError(null);
    try {
      const response = await fetch("/api/payouts/balance", {
        cache: "no-store",
      });

      const payload = (await response.json()) as {
        availableBalanceMinor?: number;
        currency?: "EGP";
        source?: "paymob" | "paid_enrollments";
        error?: string;
      };

      if (!response.ok || typeof payload.availableBalanceMinor !== "number") {
        throw responseError(
          payload,
          "Unable to load your available payout balance.",
        );
      }

      setBalance({
        availableBalanceMinor: payload.availableBalanceMinor,
        currency: payload.currency ?? "EGP",
        source: payload.source ?? "paid_enrollments",
      });
    } catch (loadError) {
      setBalance(null);
      setBalanceError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load your internal payout balance.",
      );
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  const loadMethods = React.useCallback(async (): Promise<void> => {
    setMethodsLoading(true);
    setMethodsError(null);
    try {
      const response = await fetch("/api/payouts/methods", {
        cache: "no-store",
      });
      const payload = (await response.json()) as {
        methods?: PayoutDestinationDto[];
        error?: string;
      };
      if (!response.ok || !payload.methods) {
        throw responseError(payload, "Unable to load saved payout methods.");
      }
      setMethods(payload.methods);
    } catch (loadError) {
      setMethodsError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load saved payout methods.",
      );
    } finally {
      setMethodsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) {
        return;
      }

      void loadBalance();
      void loadMethods();
    });

    return () => {
      cancelled = true;
    };
  }, [loadBalance, loadMethods]);

  const handleSummary = React.useCallback(
    (nextSummary: PayoutActivitySummary): void => {
      setSummary(nextSummary);
    },
    [],
  );

  function openAddMethod(): void {
    setIsWithdrawOpen(false);
    setIsAddOpen(true);
  }

  function handleSavedMethod(method: PayoutDestinationDto): void {
    setMethods((current) => [
      method,
      ...current.filter((item) => item.id !== method.id),
    ]);
  }

  function handleCreatedRequest(request: PayoutRequestDto): void {
    setIsWithdrawOpen(false);
    setSelectedRequest(request);
    setActivityRefreshKey((value) => value + 1);
    void loadBalance();
  }

  function handleReconciledRequest(request: PayoutRequestDto): void {
    setSelectedRequest(request);
    setActivityRefreshKey((value) => value + 1);
  }

  function handleDetailsOpen(open: boolean): void {
    if (!open) {
      setSelectedRequest(null);
    }
  }

  return (
    <main className="min-h-full bg-white">
      <div className="mx-auto max-w-[1440px] border-x border-stone-200">
        <header className="border-b border-stone-200 bg-white px-4 py-7 sm:px-6">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-stone-500">
            Finance
          </p>
          <h1 className="mt-2 font-serif text-3xl tracking-tight text-stone-900">
            Payouts
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">
            Request withdrawals from your internal payout balance and track
            every provider status.
          </p>
        </header>

        <BalanceHero
          balance={balance}
          isLoading={balanceLoading}
          error={balanceError}
          onRefresh={() => void loadBalance()}
          onWithdraw={() => setIsWithdrawOpen(true)}
        />
        <SupportingStats summary={summary} />
        <SavedPayoutMethods
          methods={methods}
          isLoading={methodsLoading}
          loadError={methodsError}
          onAdd={() => setIsAddOpen(true)}
          onRetry={() => void loadMethods()}
        />
        <PayoutActivityTable
          refreshKey={activityRefreshKey}
          onSelectRequest={setSelectedRequest}
          onSummary={handleSummary}
        />
      </div>

      {isAddOpen ? (
        <AddPayoutMethodSheet
          open={isAddOpen}
          onOpenChange={setIsAddOpen}
          onSaved={handleSavedMethod}
        />
      ) : null}
      {isWithdrawOpen ? (
        <WithdrawFundsSheet
          open={isWithdrawOpen}
          onOpenChange={setIsWithdrawOpen}
          balance={balance}
          methods={methods}
          onAddMethod={openAddMethod}
          onCreated={handleCreatedRequest}
        />
      ) : null}
      {selectedRequest ? (
        <WithdrawalDetailsSheet
          key={selectedRequest.id}
          request={selectedRequest}
          open
          onOpenChange={handleDetailsOpen}
          onReconciled={handleReconciledRequest}
        />
      ) : null}
    </main>
  );
}
