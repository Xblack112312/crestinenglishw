"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMinor } from "@/lib/payouts/money";
import type { PayoutRequestDto, PayoutRequestStatus } from "@/lib/payouts/types";

export interface PayoutActivitySummary {
  pendingCount: number;
  pendingGrossAmountMinor: number;
  successfulThisMonthCount: number;
  successfulThisMonthNetAmountMinor: number;
  latestRequest: {
    grossAmountMinor: number;
    status: PayoutRequestStatus;
    createdAt: string | null;
  } | null;
}

interface PayoutActivityTableProps {
  refreshKey: number;
  onSelectRequest: (request: PayoutRequestDto) => void;
  onSummary: (summary: PayoutActivitySummary) => void;
}

const STATUS_OPTIONS: Array<{ value: "all" | PayoutRequestStatus; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "submitted", label: "Submitted" },
  { value: "processing", label: "Processing" },
  { value: "successful", label: "Successful" },
  { value: "failed", label: "Failed" },
  { value: "reversed", label: "Reversed" },
  { value: "requires_review", label: "Requires review" },
  { value: "submission_unknown", label: "Submission unknown" },
];

function isStatusFilter(value: string): value is "all" | PayoutRequestStatus {
  return STATUS_OPTIONS.some((option) => option.value === value);
}

function statusMeta(status: PayoutRequestStatus): { label: string; className: string } {
  switch (status) {
    case "successful":
      return { label: "Successful", className: "bg-emerald-50 text-emerald-800" };
    case "failed":
      return { label: "Failed", className: "bg-rose-50 text-rose-800" };
    case "reversed":
      return { label: "Reversed", className: "bg-sky-50 text-sky-800" };
    case "requires_review":
      return { label: "Requires review", className: "bg-orange-50 text-orange-800" };
    case "submission_unknown":
      return { label: "Submission unknown", className: "bg-rose-50 text-rose-800" };
    case "processing":
      return { label: "Processing", className: "bg-amber-50 text-amber-800" };
    case "submitted":
      return { label: "Submitted", className: "bg-blue-50 text-blue-800" };
    default:
      return { label: "Pending", className: "bg-stone-100 text-stone-700" };
  }
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

function destinationLabel(request: PayoutRequestDto): string {
  if (request.destination.type === "wallet") {
    return request.destination.walletProvider ?? "Mobile wallet";
  }
  return request.destination.bankName ?? "Bank card";
}

export function PayoutActivityTable({
  refreshKey,
  onSelectRequest,
  onSummary,
}: PayoutActivityTableProps): React.JSX.Element {
  const [requests, setRequests] = React.useState<PayoutRequestDto[]>([]);
  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState<"all" | PayoutRequestStatus>("all");
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadRequests = React.useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      search,
      status,
    });

    try {
      const response = await fetch(`/api/payouts/requests?${params.toString()}`, { cache: "no-store" });
      const payload = (await response.json()) as {
        requests?: PayoutRequestDto[];
        pagination?: { total?: number; totalPages?: number };
        summary?: PayoutActivitySummary;
        error?: string;
      };

      if (!response.ok || !payload.requests || !payload.pagination) {
        throw new Error(payload.error ?? "Unable to load withdrawal requests.");
      }

      setRequests(payload.requests);
      setTotal(payload.pagination.total ?? 0);
      setTotalPages(payload.pagination.totalPages ?? 1);
      if (payload.summary) {
        onSummary(payload.summary);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load withdrawal requests.");
    } finally {
      setIsLoading(false);
    }
  }, [onSummary, page, search, status]);

  React.useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) {
        return;
      }

      void loadRequests();
    });

    return () => {
      cancelled = true;
    };
  }, [loadRequests, refreshKey]);

  function updateSearch(value: string): void {
    setPage(1);
    setSearch(value);
  }

  function updateStatus(value: "all" | PayoutRequestStatus): void {
    setPage(1);
    setStatus(value);
  }

  return (
    <section className="bg-white px-4 py-7 sm:px-6">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-sm font-medium text-stone-900">Withdrawal activity</h2>
          <p className="mt-1 text-xs text-stone-500">Every row is a server-backed Paymob Payout request.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" aria-hidden="true" />
            <Input className="pl-8 sm:w-52" value={search} onChange={(event) => updateSearch(event.target.value)} placeholder="Search reference" aria-label="Search withdrawal requests" />
          </div>
          <select
            className="h-9 rounded-md border border-input bg-transparent px-2.5 text-sm"
            value={status}
            onChange={(event) => {
              if (isStatusFilter(event.target.value)) {
                updateStatus(event.target.value);
              }
            }}
            aria-label="Filter withdrawal status"
          >
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Button variant="outline" size="icon" onClick={() => void loadRequests()} aria-label="Refresh withdrawal requests">
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p>{error}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadRequests()}>Try again</Button>
        </div>
      ) : isLoading ? (
        <div className="flex min-h-40 items-center justify-center text-stone-500">
          <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading withdrawal requests" />
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-md border border-dashed border-stone-300 px-5 py-12 text-center">
          <p className="text-sm font-medium text-stone-900">No withdrawal requests yet</p>
          <p className="mt-2 text-xs leading-5 text-stone-500">Your withdrawal activity will appear here once a request has been submitted.</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border border-stone-200">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Destination</th>
                  <th className="px-4 py-3 font-medium">Gross / net</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {requests.map((request) => {
                  const meta = statusMeta(request.status);
                  return (
                    <tr key={request.id} className="cursor-pointer hover:bg-stone-50" onClick={() => onSelectRequest(request)}>
                      <td className="px-4 py-4">
                        <p className="font-mono text-xs text-stone-900">{request.reference}</p>
                        <p className="mt-1 text-xs text-stone-500">{request.requesterName}</p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-stone-800">{destinationLabel(request)}</p>
                        <p className="mt-1 font-mono text-xs text-stone-500">{request.destination.maskedValue}</p>
                      </td>
                      <td className="px-4 py-4 tabular-nums">
                        <p className="text-stone-800">{formatMinor(request.grossAmountMinor)}</p>
                        <p className="mt-1 text-xs text-stone-500">Net {formatMinor(request.netPayoutAmountMinor)}</p>
                      </td>
                      <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${meta.className}`}>{meta.label}</span></td>
                      <td className="px-4 py-4 text-xs text-stone-500">{formatDate(request.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-xs text-stone-500">
            <span>{total} request{total === 1 ? "" : "s"}</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} aria-label="Previous page"><ChevronLeft aria-hidden="true" /></Button>
              <span>Page {page} of {totalPages}</span>
              <Button variant="outline" size="icon-sm" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} aria-label="Next page"><ChevronRight aria-hidden="true" /></Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
