"use client";

import * as React from "react";
import { CheckCircle2, CircleAlert, Clock3, Loader2, RefreshCw } from "lucide-react";

import { ResponsivePayoutOverlay } from "@/components/payouts/responsive-payout-overlay";
import { Button } from "@/components/ui/button";
import { formatMinor } from "@/lib/payouts/money";
import type { PayoutRequestDto } from "@/lib/payouts/types";

interface WithdrawalDetailsSheetProps {
  request: PayoutRequestDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReconciled: (request: PayoutRequestDto) => void;
}

function destinationName(request: PayoutRequestDto): string {
  if (request.destination.type === "wallet") {
    return request.destination.walletProvider ?? "Mobile wallet";
  }
  return request.destination.bankName ?? "Bank card";
}

function isReconciliationAvailable(request: PayoutRequestDto): boolean {
  return ["submission_unknown", "requires_review", "submitted", "processing"].includes(request.status);
}

export function WithdrawalDetailsSheet({
  request,
  open,
  onOpenChange,
  onReconciled,
}: WithdrawalDetailsSheetProps): React.JSX.Element {
  const [currentRequest, setCurrentRequest] = React.useState(request);
  const [isReconciling, setIsReconciling] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      void fetch(`/api/payouts/requests/${request?.id ?? ""}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          const payload = (await response.json()) as {
            request?: PayoutRequestDto;
          };
          if (response.ok && payload.request) {
            setCurrentRequest(payload.request);
          }
        })
        .catch(() => {
          setError("Unable to refresh the full request details.");
        });
    });

    return () => {
      controller.abort();
    };
  }, [request?.id]);

  async function reconcile(): Promise<void> {
    if (!currentRequest || isReconciling) {
      return;
    }

    setIsReconciling(true);
    setError(null);
    try {
      const response = await fetch(`/api/payouts/requests/${currentRequest.id}`, { method: "POST" });
      const payload = (await response.json()) as { request?: PayoutRequestDto; error?: string };
      if (!response.ok || !payload.request) {
        throw new Error(payload.error ?? "Unable to reconcile this withdrawal request.");
      }
      setCurrentRequest(payload.request);
      onReconciled(payload.request);
    } catch (reconcileError) {
      setError(reconcileError instanceof Error ? reconcileError.message : "Unable to reconcile this withdrawal request.");
    } finally {
      setIsReconciling(false);
    }
  }

  return (
    <ResponsivePayoutOverlay
      open={open}
      onOpenChange={onOpenChange}
      title="Withdrawal request"
      description={currentRequest?.reference}
      footer={currentRequest && isReconciliationAvailable(currentRequest) ? (
        <Button variant="outline" className="w-full" disabled={isReconciling} onClick={reconcile}>
          {isReconciling ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
          Reconcile with Paymob
        </Button>
      ) : null}
    >
      {currentRequest ? (
        <div className="space-y-6">
          <div className="rounded-md border border-stone-200 bg-stone-50 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-stone-500">{currentRequest.reference}</p>
                <p className="mt-2 text-lg font-medium capitalize text-stone-900">{currentRequest.status.replace(/_/g, " ")}</p>
              </div>
              {currentRequest.status === "successful" ? <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" /> : currentRequest.status === "failed" || currentRequest.status === "reversed" ? <CircleAlert className="h-5 w-5 text-rose-700" aria-hidden="true" /> : <Clock3 className="h-5 w-5 text-amber-700" aria-hidden="true" />}
            </div>
            <p className="mt-3 text-sm leading-6 text-stone-600">{currentRequest.statusDescription}</p>
          </div>

          <div className="space-y-3 text-sm">
            <DetailRow label="Destination" value={`${destinationName(currentRequest)} · ${currentRequest.destination.maskedValue}`} />
            <DetailRow label="Requester" value={`${currentRequest.requesterName} · ${currentRequest.requesterEmail}`} />
            <DetailRow label="Gross withdrawal" value={formatMinor(currentRequest.grossAmountMinor)} />
            <DetailRow label="Deduction" value={formatMinor(currentRequest.deductionAmountMinor)} />
            <DetailRow label="Net payout" value={formatMinor(currentRequest.netPayoutAmountMinor)} />
            <DetailRow label="Provider transaction" value={currentRequest.providerTransactionId ?? "Not assigned"} />
            <DetailRow label="Expected processing" value={currentRequest.expectedProcessingWindow} />
          </div>

          <div>
            <h3 className="text-sm font-medium text-stone-900">Status history</h3>
            <ol className="mt-4 space-y-4 border-l border-stone-200 pl-4">
              {currentRequest.statusHistory.map((entry, index) => (
                <li key={`${entry.createdAt}-${entry.status}-${index}`} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-700 ring-1 ring-stone-200" aria-hidden="true" />
                  <p className="text-sm font-medium capitalize text-stone-800">{entry.status.replace(/_/g, " ")}</p>
                  <p className="mt-1 text-xs leading-5 text-stone-500">{entry.description}</p>
                  <p className="mt-1 text-[11px] text-stone-400">{new Date(entry.createdAt).toLocaleString("en-GB")}</p>
                </li>
              ))}
            </ol>
          </div>
          {error ? <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p> : null}
        </div>
      ) : null}
    </ResponsivePayoutOverlay>
  );
}

function DetailRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-3">
      <span className="text-stone-500">{label}</span>
      <span className="max-w-[65%] text-right text-stone-900">{value}</span>
    </div>
  );
}
