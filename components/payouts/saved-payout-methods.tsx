"use client";

import { CreditCard, PlusCircle, Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PayoutDestinationDto } from "@/lib/payouts/types";
import { payoutWalletProviderLabel } from "@/lib/payouts/types";

export function SavedPayoutMethods({
  methods,
  isLoading,
  loadError,
  onAdd,
  onRetry,
}: {
  methods: PayoutDestinationDto[];
  isLoading: boolean;
  loadError: string | null;
  onAdd: () => void;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <section className="border-b border-stone-200 bg-white px-4 py-7 sm:px-6">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-sm font-medium text-stone-900">Saved payout methods</h2>
          <p className="mt-1 text-xs text-stone-500">Only masked destination details are shown here.</p>
        </div>
        <Button variant="outline" size="sm" onClick={onAdd}>
          <PlusCircle aria-hidden="true" />
          Add payout method
        </Button>
      </div>

      {loadError ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
          <p>{loadError}</p>
          <button type="button" className="mt-2 font-medium underline underline-offset-2" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-20 animate-pulse rounded-md bg-stone-100" />
          <div className="h-20 animate-pulse rounded-md bg-stone-100" />
        </div>
      ) : methods.length === 0 ? (
        <div className="rounded-md border border-dashed border-stone-300 p-5 text-center">
          <p className="text-sm font-medium text-stone-800">No saved payout methods yet</p>
          <p className="mt-1 text-xs text-stone-500">Add a mobile wallet or bank card to use withdrawals.</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {methods.map((method) => {
            const isWallet = method.type === "wallet";
            const title = isWallet && method.walletProvider
              ? payoutWalletProviderLabel(method.walletProvider)
              : method.bankName ?? "Bank card";

            return (
              <div key={method.id} className="flex items-start gap-3 rounded-md border border-stone-200 p-4">
                {isWallet ? (
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
                ) : (
                  <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-stone-900">{method.label || title}</p>
                  <p className="mt-1 text-xs text-stone-500">{title}</p>
                  <p className="mt-1 font-mono text-xs text-stone-500">{method.maskedValue}</p>
                  {method.type === "bank_card" && method.expiryMonth && method.expiryYear ? (
                    <p className="mt-1 text-xs text-stone-500">
                      Expires {String(method.expiryMonth).padStart(2, "0")}/{String(method.expiryYear).slice(-2)}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-emerald-700">Active</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
