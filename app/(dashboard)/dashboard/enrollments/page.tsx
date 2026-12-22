"use client";

/**
 * Admin enrollment management page.
 *
 * API contract used (exactly as the existing client exposes it):
 * - getEnrollments(params): server-side search and filters for q, status,
 *   billingType, paymentMethod, courseId, access, cancelAtPeriodEnd, page, limit.
 * - getEnrollmentDetails(id): loads one enrollment independently of the list.
 * - verifyEnrollmentPayment(enrollmentId, paymentRecordId).
 * - revokeEnrollmentAccess(enrollmentId, body).
 *
 * Progress and date filters have no supported server parameters, so they apply
 * to the current page only and are labelled that way in the UI.
 */

import * as React from "react";
import { toast } from "sonner";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from "@/components/ui/drawer";
import {
  Sheet,
  SheetContent,
  SheetClose,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import {
  getEnrollmentDetails,
  getEnrollments,
  revokeEnrollmentAccess,
  verifyEnrollmentPayment,
  type EnrollmentSummaryDto,
} from "@/lib/enrollments/client";
import {
  mapEnrollmentPaymentHistory,
  normalizeInvoiceStatus,
  normalizePaymentStatus,
  type EnrollmentPaymentRecord as PaymentRecord,
} from "@/lib/enrollments/payment-view";
import type { DateRange } from "react-day-picker";
import {
  Search,
  SlidersHorizontal,
  X,
  Copy,
  Check,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  ShieldX,
  ShieldQuestion,
  Ban,
  Clock,
  CreditCard,
  Wallet,
  CalendarDays,
  GraduationCap,
  Loader2,
  CircleDollarSign,
  Users,
  RefreshCcw,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  History,
  BookOpen,
  MoreHorizontal,
  RotateCcw,
  Maximize2,
  Minimize2,
  Info,
} from "lucide-react";

/* ============================================================================
 * 1. TYPES
 * ==========================================================================*/

type DossierDto = Awaited<
  ReturnType<typeof getEnrollmentDetails>
>["enrollment"];

type EnrollmentStatus =
  | "active"
  | "pending_payment"
  | "past_due"
  | "expired"
  | "cancelled"
  | "suspended";
const ENROLLMENT_STATUSES: EnrollmentStatus[] = [
  "active",
  "pending_payment",
  "past_due",
  "expired",
  "cancelled",
  "suspended",
];

type PaymentMethod = "card" | "mobile_wallet";
type BillingType = "recurring" | "manual";
const PAYMENT_METHOD_OPTIONS: PaymentMethod[] = ["card", "mobile_wallet"];
const BILLING_TYPE_OPTIONS: BillingType[] = ["recurring", "manual"];
type PaymentTxStatus = "paid" | "pending" | "failed" | "refunded";
type VerificationStatus =
  | "verified"
  | "pending"
  | "not_found"
  | "mismatch"
  | "failed"
  | "refunded"
  | "partially_refunded"
  | "unavailable";

interface Student {
  id: string;
  name: string;
  email: string;
  grade: number | null;
  educationSystem: "general" | "azhar";
}

interface Course {
  id: string;
  name: string;
  totalLessons: number;
  accent: string;
}

interface RevocationInfo {
  reason: string;
  reasonLabel: string;
  note?: string;
  revokedBy: string;
  revokedAt: string;
}

interface VerificationRecord {
  status: VerificationStatus;
  verifiedAt: string;
  reason?: string;
  message?: string;
  expectedAmountMinor?: number;
  actualAmountMinor?: number;
  expectedCurrency?: string;
  actualCurrency?: string;
  alreadyVerified?: boolean;
  confirmedAmountMinor?: number;
  confirmedCurrency?: string;
  refundedAmountMinor?: number;
  transactionId?: string;
  orderId?: string;
  transactionDate?: string;
}

interface Enrollment {
  id: string;
  student: Student;
  course: Course;
  status: EnrollmentStatus;
  billingType: BillingType;
  paymentMethod: PaymentMethod;
  amountMinor: number;
  currency: string;
  createdAt: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBillingAt: string | null;
  cancelAtPeriodEnd: boolean;
  accessRevokedAt: string | null;
  revocation?: RevocationInfo;
  paymobSubscriptionId?: string;
  paymobPlanId?: string;
  latestInvoiceStatus: "open" | "paid" | "overdue" | "void" | null;
  paymentHistory: PaymentRecord[];
  completedLessons: number;
  lastVerification?: VerificationRecord;
}

interface EnrollmentStatistics {
  total: number;
  active: number;
  pendingPayment: number;
  pastDue: number;
  expired: number;
  cancelled: number;
  suspended: number;
  accessRevoked: number;
  recurringActiveValueMinor: number;
}

type DetailLoad =
  | { status: "idle" }
  | { status: "loading"; id: string }
  | { status: "ready"; id: string; enrollment: Enrollment }
  | { status: "not_found"; id: string }
  | { status: "error"; id: string; message: string };

interface EnrollmentFilters {
  statuses: EnrollmentStatus[];
  courseIds: string[];
  paymentMethods: PaymentMethod[];
  billingTypes: BillingType[];
  accessFilter: "all" | "revoked" | "not_revoked";
  cancelAtPeriodEnd: "all" | "yes" | "no";
  // Client-side only (no supported server parameter). Applied to current page.
  progressBuckets: ProgressBucket[];
  dateField: DateField | null;
  dateRange: DateRange | undefined;
}

const EMPTY_FILTERS: EnrollmentFilters = {
  statuses: [],
  courseIds: [],
  paymentMethods: [],
  billingTypes: [],
  accessFilter: "all",
  cancelAtPeriodEnd: "all",
  progressBuckets: [],
  dateField: null,
  dateRange: undefined,
};

const PAGE_SIZE = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

/* ============================================================================
 * 2. CONSTANTS
 * ==========================================================================*/

const STATUS_CONFIG: Record<
  EnrollmentStatus,
  { label: string; dot: string; text: string; border: string; bg: string }
> = {
  active: {
    label: "Active",
    dot: "bg-emerald-500",
    text: "text-emerald-700",
    border: "border-emerald-200",
    bg: "bg-emerald-50",
  },
  pending_payment: {
    label: "Pending payment",
    dot: "bg-amber-500",
    text: "text-amber-700",
    border: "border-amber-200",
    bg: "bg-amber-50",
  },
  past_due: {
    label: "Past due",
    dot: "bg-amber-600",
    text: "text-amber-800",
    border: "border-amber-300",
    bg: "bg-amber-50",
  },
  expired: {
    label: "Expired",
    dot: "bg-zinc-400",
    text: "text-zinc-600",
    border: "border-zinc-200",
    bg: "bg-zinc-100",
  },
  cancelled: {
    label: "Cancelled",
    dot: "bg-zinc-400",
    text: "text-zinc-600",
    border: "border-zinc-200",
    bg: "bg-zinc-100",
  },
  suspended: {
    label: "Suspended",
    dot: "bg-red-500",
    text: "text-red-700",
    border: "border-red-200",
    bg: "bg-red-50",
  },
};

const PAYMENT_TX_CONFIG: Record<
  PaymentTxStatus,
  { label: string; text: string; bg: string; icon: React.ElementType }
> = {
  paid: {
    label: "Paid",
    text: "text-emerald-700",
    bg: "bg-emerald-50",
    icon: CheckCircle2,
  },
  pending: {
    label: "Pending",
    text: "text-amber-700",
    bg: "bg-amber-50",
    icon: Clock,
  },
  failed: { label: "Failed", text: "text-red-700", bg: "bg-red-50", icon: XCircle },
  refunded: {
    label: "Refunded",
    text: "text-blue-700",
    bg: "bg-blue-50",
    icon: RotateCcw,
  },
};

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  card: "Card",
  mobile_wallet: "Mobile wallet",
};

const BILLING_TYPE_LABEL: Record<BillingType, string> = {
  recurring: "Recurring",
  manual: "Manual",
};

/**
 * Reason values map to the backend reason codes in handleConfirm().
 * The student_requested label is deliberately explicit: this action revokes
 * course access immediately and is NOT a subscription cancellation.
 */
const REVOCATION_REASONS: { value: string; label: string }[] = [
  {
    value: "student_requested",
    label: "Student requested immediate access termination",
  },
  {
    value: "payment_failure",
    label: "Payment failure or unresolved payment issue",
  },
  { value: "duplicate", label: "Duplicate enrollment" },
  {
    value: "policy_violation",
    label: "Violation of course or platform policies",
  },
  { value: "admin_correction", label: "Administrative correction" },
  { value: "eligibility_issue", label: "Student account or eligibility issue" },
  { value: "no_longer_required", label: "Course access no longer required" },
  { value: "other", label: "Other" },
];

const REVOCATION_REASON_CODE: Record<string, string> = {
  student_requested: "student_requested_cancellation",
  payment_failure: "payment_issue",
  duplicate: "duplicate_enrollment",
  policy_violation: "policy_violation",
  admin_correction: "administrative_correction",
  eligibility_issue: "account_eligibility_issue",
  no_longer_required: "access_no_longer_required",
  other: "other",
};

type ProgressBucket =
  | "not_started"
  | "1-25"
  | "26-50"
  | "51-75"
  | "76-99"
  | "completed";
const PROGRESS_BUCKETS: { value: ProgressBucket; label: string }[] = [
  { value: "not_started", label: "Not started" },
  { value: "1-25", label: "1–25%" },
  { value: "26-50", label: "26–50%" },
  { value: "51-75", label: "51–75%" },
  { value: "76-99", label: "76–99%" },
  { value: "completed", label: "Completed" },
];

type DateField = "createdAt" | "lastPayment" | "nextBillingAt";
const DATE_FIELD_OPTIONS: { value: DateField; label: string }[] = [
  { value: "createdAt", label: "Enrollment created" },
  { value: "lastPayment", label: "Last successful payment" },
  { value: "nextBillingAt", label: "Next billing date" },
];

const VERIFICATION_RESULT_CONFIG: Record<
  VerificationStatus,
  {
    label: string;
    icon: React.ElementType;
    text: string;
    bg: string;
    border: string;
  }
> = {
  verified: {
    label: "Payment verified",
    icon: ShieldCheck,
    text: "text-emerald-700",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
  },
  pending: {
    label: "Payment pending",
    icon: Clock,
    text: "text-amber-700",
    bg: "bg-amber-50",
    border: "border-amber-200",
  },
  not_found: {
    label: "Payment not found",
    icon: ShieldQuestion,
    text: "text-zinc-600",
    bg: "bg-zinc-50",
    border: "border-zinc-200",
  },
  mismatch: {
    label: "Payment details mismatch",
    icon: AlertTriangle,
    text: "text-amber-700",
    bg: "bg-amber-50",
    border: "border-amber-200",
  },
  failed: {
    label: "Payment failed",
    icon: ShieldX,
    text: "text-red-700",
    bg: "bg-red-50",
    border: "border-red-200",
  },
  refunded: {
    label: "Payment refunded",
    icon: RotateCcw,
    text: "text-blue-700",
    bg: "bg-blue-50",
    border: "border-blue-200",
  },
  partially_refunded: {
    label: "Payment partially refunded",
    icon: RotateCcw,
    text: "text-blue-700",
    bg: "bg-blue-50",
    border: "border-blue-200",
  },
  unavailable: {
    label: "Verification unavailable",
    icon: HelpCircle,
    text: "text-zinc-600",
    bg: "bg-zinc-50",
    border: "border-zinc-200",
  },
};

/* ============================================================================
 * 3. FORMATTING AND DATE HELPERS
 * ==========================================================================*/

/** Parses an ISO string to epoch ms. Returns null for missing or invalid input. */
function toTimestamp(iso: string | null | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function formatMoney(amountMinor: number, currency: string): string {
  const amount = amountMinor / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

function formatDate(iso: string | null | undefined, withTime = false): string {
  const ms = toTimestamp(iso);
  if (ms === null) {
    return "—";
  }
  return new Date(ms).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

function timeAgo(iso: string): string {
  const ms = toTimestamp(iso);
  if (ms === null) {
    return "—";
  }
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) {
    return "just now";
  }
  if (mins < 60) {
    return `${mins}m ago`;
  }
  const hrs = Math.round(mins / 60);
  if (hrs < 24) {
    return `${hrs}h ago`;
  }
  return `${Math.round(hrs / 24)}d ago`;
}

/**
 * Billing state from the real timestamp.
 * Overdue is decided by comparing timestamps, never by a rounded day count,
 * so a charge due in 10 hours is "due", not "overdue".
 */
type BillingState =
  | { kind: "overdue"; label: string }
  | { kind: "upcoming"; label: string }
  | { kind: "manual"; label: string }
  | { kind: "unavailable"; label: string };

function billingStateOf(
  nextBillingAt: string | null,
  billingType: BillingType,
  now: number = Date.now(),
): BillingState {
  const ts = toTimestamp(nextBillingAt);
  if (ts === null) {
    return billingType === "manual"
      ? { kind: "manual", label: "Manual billing · no scheduled charge" }
      : { kind: "unavailable", label: "Next billing date unavailable" };
  }
  if (ts < now) {
    const days = Math.max(1, Math.floor((now - ts) / DAY_MS));
    return {
      kind: "overdue",
      label: `Overdue by ${days} day${days === 1 ? "" : "s"}`,
    };
  }
  const days = Math.ceil((ts - now) / DAY_MS);
  return {
    kind: "upcoming",
    label: days <= 1 ? "Due within a day" : `Due in ${days} days`,
  };
}

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/* ============================================================================
 * 4. PAYMENTS, PROGRESS AND REVENUE (pure logic)
 * ==========================================================================*/

/**
 * The backend does not guarantee payment array order, so every consumer sorts
 * by timestamp (paidAt ?? createdAt). Invalid dates sort last.
 */
function sortPaymentsAscending(payments: PaymentRecord[]): PaymentRecord[] {
  return [...payments].sort((a, b) => {
    const ta = toTimestamp(a.date);
    const tb = toTimestamp(b.date);
    if (ta === null && tb === null) {
      return 0;
    }
    if (ta === null) {
      return 1;
    }
    if (tb === null) {
      return -1;
    }
    return ta - tb;
  });
}

/** Most recent successful payment, chosen by timestamp. */
function lastSuccessfulPayment(e: Enrollment): PaymentRecord | undefined {
  const paid = sortPaymentsAscending(e.paymentHistory).filter(
    (p) => p.status === "paid",
  );
  return paid[paid.length - 1];
}

/**
 * Payments that carry a provider reference the verify endpoint can receive,
 * newest first. The first entry is the default selection in the verify sheet.
 */
function verifiablePayments(e: Enrollment): PaymentRecord[] {
  return sortPaymentsAscending(e.paymentHistory)
    .filter((p) => Boolean(p.paymentId))
    .reverse();
}

type ProgressState =
  | "unavailable"
  | "not_started"
  | "in_progress"
  | "completed";

interface Progress {
  pct: number;
  state: ProgressState;
  completed: number;
  total: number;
}

/**
 * Progress that never shows >100% or a fake 0 of 0. The percentage is floored
 * while in progress so it can never read 100% before the course is complete,
 * which keeps the bar, the number and the bucket consistent.
 */
function progressOf(e: Enrollment): Progress {
  const total = e.course.totalLessons;
  const done = e.completedLessons;
  if (
    !Number.isFinite(total) ||
    total <= 0 ||
    !Number.isFinite(done) ||
    done < 0
  ) {
    return { pct: 0, state: "unavailable", completed: 0, total: 0 };
  }
  const completed = Math.min(done, total);
  if (completed === 0) {
    return { pct: 0, state: "not_started", completed, total };
  }
  if (completed >= total) {
    return { pct: 100, state: "completed", completed, total };
  }
  const pct = Math.min(99, Math.floor((completed / total) * 100));
  return { pct, state: "in_progress", completed, total };
}

function progressBucketOf(p: Progress): ProgressBucket | null {
  if (p.state === "unavailable") {
    return null;
  }
  if (p.state === "not_started") {
    return "not_started";
  }
  if (p.state === "completed") {
    return "completed";
  }
  if (p.pct <= 25) {
    return "1-25";
  }
  if (p.pct <= 50) {
    return "26-50";
  }
  if (p.pct <= 75) {
    return "51-75";
  }
  return "76-99";
}

function progressColorOf(bucket: ProgressBucket): string {
  if (bucket === "completed") {
    return "bg-emerald-500";
  }
  if (bucket === "not_started") {
    return "bg-zinc-300";
  }
  return "bg-zinc-700";
}

interface PageRevenue {
  availability: "available" | "empty" | "mixed_currency";
  currency: string | null;
  grossMinor: number;
  refundedMinor: number;
  paidTransactionCount: number;
  refundedTransactionCount: number;
}

/**
 * Gross collections for the rows on the current page only. Deductions and
 * net revenue are intentionally NOT computed here: the previous hardcoded 19%
 * rate had no authoritative source. Refunds are reported separately.
 */
function calculateCurrentPageRevenue(enrollments: Enrollment[]): PageRevenue {
  const unique = new Map<string, PaymentRecord>();
  enrollments.forEach((e) =>
    e.paymentHistory.forEach((p) => {
      const key = p.paymentId ?? p.id;
      if (!unique.has(key)) {
        unique.set(key, p);
      }
    }),
  );

  const payments = [...unique.values()];
  const paid = payments.filter((p) => p.status === "paid");
  const refunded = payments.filter((p) => p.status === "refunded");
  const currencies = [...new Set(payments.map((p) => p.currency))];

  if (currencies.length > 1) {
    return {
      availability: "mixed_currency",
      currency: null,
      grossMinor: 0,
      refundedMinor: 0,
      paidTransactionCount: paid.length,
      refundedTransactionCount: refunded.length,
    };
  }

  return {
    availability: paid.length > 0 ? "available" : "empty",
    currency: currencies[0] ?? null,
    grossMinor: paid.reduce((sum, p) => sum + p.amountMinor, 0),
    refundedMinor: refunded.reduce((sum, p) => sum + p.amountMinor, 0),
    paidTransactionCount: paid.length,
    refundedTransactionCount: refunded.length,
  };
}

/* ============================================================================
 * 5. FILTERS
 * ==========================================================================*/

function dateValueForEnrollment(
  e: Enrollment,
  field: DateField,
): string | null {
  if (field === "createdAt") {
    return e.createdAt;
  }
  if (field === "lastPayment") {
    return lastSuccessfulPayment(e)?.date ?? null;
  }
  return e.nextBillingAt;
}

function matchesDateRange(
  e: Enrollment,
  field: DateField | null,
  range: DateRange | undefined,
): boolean {
  if (!field || !range?.from) {
    return true;
  }
  const ts = toTimestamp(dateValueForEnrollment(e, field));
  if (ts === null) {
    return false;
  }
  const from = new Date(range.from);
  from.setHours(0, 0, 0, 0);
  const to = new Date(range.to ?? range.from);
  to.setHours(23, 59, 59, 999);
  return ts >= from.getTime() && ts <= to.getTime();
}

/** Server-side filter parameters. Only these are sent to the API. */
function buildListQuery(
  search: string,
  page: number,
  filters: EnrollmentFilters,
): string {
  const query = new URLSearchParams({
    q: search,
    page: String(page),
    limit: String(PAGE_SIZE),
  });
  filters.statuses.forEach((v) => query.append("status", v));
  filters.billingTypes.forEach((v) => query.append("billingType", v));
  filters.paymentMethods.forEach((v) =>
    query.append("paymentMethod", v === "mobile_wallet" ? "wallet" : v),
  );
  filters.courseIds.forEach((v) => query.append("courseId", v));
  if (filters.accessFilter !== "all") {
    query.set(
      "access",
      filters.accessFilter === "revoked" ? "revoked" : "active",
    );
  }
  if (filters.cancelAtPeriodEnd !== "all") {
    query.set("cancelAtPeriodEnd", String(filters.cancelAtPeriodEnd === "yes"));
  }
  return query.toString();
}

/* ============================================================================
 * 6. DTO MAPPING
 * ==========================================================================*/

/** Maps list rows. Rows without student or course data are counted, not hidden. */
function toEnrollmentRows(dtos: EnrollmentSummaryDto[]): {
  rows: Enrollment[];
  skipped: number;
} {
  const rows: Enrollment[] = [];
  let skipped = 0;

  dtos.forEach((dto) => {
    if (!dto.student || !dto.course) {
      skipped += 1;
      return;
    }
    const gradeNumber = dto.student.grade
      ? Number(dto.student.grade.replace("grade-", ""))
      : Number.NaN;

    rows.push({
      id: dto.id,
      student: {
        id: dto.student.id,
        name: dto.student.name,
        email: dto.student.email,
        grade: Number.isFinite(gradeNumber) ? gradeNumber : null,
        educationSystem: dto.student.educationSystem ?? "general",
      },
      course: {
        id: dto.course.id,
        name: dto.course.name,
        totalLessons: dto.course.totalLessons,
        accent: "bg-zinc-900",
      },
      status: dto.status,
      billingType: dto.billingType,
      paymentMethod: dto.paymentMethod === "wallet" ? "mobile_wallet" : "card",
      amountMinor: dto.amountMinor,
      currency: dto.currency,
      createdAt: dto.createdAt,
      currentPeriodStart: dto.currentPeriodStart,
      currentPeriodEnd: dto.currentPeriodEnd,
      nextBillingAt: dto.nextBillingAt,
      cancelAtPeriodEnd: dto.cancelAtPeriodEnd,
      accessRevokedAt: dto.accessRevokedAt,
      paymobSubscriptionId: dto.paymobSubscriptionId ?? undefined,
      paymobPlanId: dto.paymobPlanId ?? undefined,
      latestInvoiceStatus: dto.latestInvoice?.status ?? null,
      // Same mapper as before, then sorted by timestamp (order is not guaranteed).
      paymentHistory: sortPaymentsAscending(mapEnrollmentPaymentHistory(dto)),
      completedLessons: dto.completedLessons,
    });
  });

  return { rows, skipped };
}

/**
 * Merges a list summary with the independently fetched dossier.
 * Payments are sorted by timestamp, not by array position.
 */
function mergeDossier(base: Enrollment, dossier: DossierDto): Enrollment {
  const payments = sortPaymentsAscending(
    dossier.payments.map(
      (payment): PaymentRecord => ({
        id: payment.id,
        // Internal payment record ID. See verifyEnrollmentPayment note below.
        paymentId: payment.id,
        invoiceId: payment.invoiceId ?? undefined,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        method: payment.paymentMethod === "wallet" ? "mobile_wallet" : "card",
        status: normalizePaymentStatus(payment.status),
        date: payment.paidAt ?? payment.createdAt,
        transactionId: payment.transactionId ?? undefined,
        paymobOrderId: payment.orderId ?? undefined,
      }),
    ),
  );

  const revocation: RevocationInfo | undefined = dossier.revocation
    ? {
        reason: dossier.revocation.reason,
        reasonLabel: dossier.revocation.reason.replaceAll("_", " "),
        note: dossier.revocation.note ?? undefined,
        revokedBy: dossier.revocation.adminId,
        revokedAt: dossier.revocation.revokedAt,
      }
    : undefined;

  return {
    ...base,
    paymentHistory: payments.length > 0 ? payments : base.paymentHistory,
    completedLessons: dossier.progress.completedLessons,
    course: { ...base.course, totalLessons: dossier.progress.totalLessons },
    revocation,
  };
}

/**
 * Finds the list summary for a deep-linked enrollment. Reuses the loaded list
 * when possible, otherwise queries by enrollment ID through the supported
 * search field, so the record does not need to be on the current page.
 */
async function findEnrollmentSummary(
  id: string,
  signal: AbortSignal,
  cached: Enrollment[],
): Promise<Enrollment | null> {
  const hit = cached.find((e) => e.id === id);
  if (hit) {
    return hit;
  }
  const result = await getEnrollments(
    new URLSearchParams({ q: id, page: "1", limit: String(PAGE_SIZE) }),
    signal,
  );
  const { rows } = toEnrollmentRows(result.enrollments);
  return rows.find((e) => e.id === id) ?? null;
}

/* ============================================================================
 * 7. SMALL SHARED PIECES
 * ==========================================================================*/

function useMediaQuery(query: string): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  const getSnapshot = React.useCallback(
    () => window.matchMedia(query).matches,
    [query],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/** Full-screen Sheet on desktop, drawer on mobile. Expansion control kept. */
function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [isExpanded, setIsExpanded] = React.useState(false);

  const expandLabel = isExpanded ? "Use compact panel" : "Expand to full screen";
  const ExpandIcon = isExpanded ? Minimize2 : Maximize2;

  const expansionControl = (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={expandLabel}
            onClick={() => setIsExpanded((expanded) => !expanded)}
            className="inline-flex size-9 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
          >
            <ExpandIcon className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{expandLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );

  const body = (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      {children}
    </div>
  );

  const footerBar = footer ? (
    <div className="shrink-0 border-t border-zinc-100 bg-white px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {footer}
      </div>
    </div>
  ) : null;

  if (isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          showCloseButton={false}
          data-expanded={isExpanded}
          className={cn(
            "flex flex-col gap-0 overflow-hidden p-0 transition-all ease-linear",
            isExpanded
              ? "!inset-0 !h-dvh !w-screen !max-w-none !rounded-none !border-0"
              : "inset-y-0 right-0 !h-dvh !w-[min(100vw,42rem)] !max-w-[min(100vw,42rem)]",
          )}
        >
          <SheetHeader className="relative shrink-0 border-b border-zinc-100 px-6 py-5 pr-28 text-left">
            <div className="min-w-0">
              <SheetTitle className="truncate text-lg font-semibold tracking-tight text-zinc-900">
                {title}
              </SheetTitle>
              {description ? (
                <SheetDescription className="mt-1 text-sm text-zinc-500">
                  {description}
                </SheetDescription>
              ) : null}
            </div>
            <div className="absolute right-4 top-4 flex items-center gap-1">
              {expansionControl}
              <SheetClose asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="inline-flex size-9 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
                >
                  <X className="size-4" />
                </button>
              </SheetClose>
            </div>
          </SheetHeader>
          {body}
          {footerBar ? (
            <SheetFooter className="mt-0 p-0">{footerBar}</SheetFooter>
          ) : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="bottom">
      <DrawerContent
        data-expanded={isExpanded}
        className={cn(
          "flex w-screen flex-col gap-0 p-0",
          isExpanded
            ? "!inset-0 !h-dvh !max-h-none !mt-0 !rounded-none !border-0 [&>div:first-child]:hidden"
            : "!inset-x-0 !bottom-0 !top-auto !h-[78dvh] !max-h-[78dvh] !mt-0 !rounded-t-xl",
        )}
      >
        <DrawerHeader className="relative shrink-0 border-b border-zinc-100 px-4 py-5 pr-28 text-left">
          <div className="min-w-0">
            <DrawerTitle className="truncate text-lg font-semibold tracking-tight text-zinc-900">
              {title}
            </DrawerTitle>
            {description ? (
              <DrawerDescription className="mt-1 text-sm text-zinc-500">
                {description}
              </DrawerDescription>
            ) : null}
          </div>
          <div className="absolute right-4 top-4 flex items-center gap-1">
            {expansionControl}
            <DrawerClose asChild>
              <button
                type="button"
                aria-label="Close"
                className="inline-flex size-9 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
              >
                <X className="size-4" />
              </button>
            </DrawerClose>
          </div>
        </DrawerHeader>
        {body}
        {footerBar ? (
          <DrawerFooter className="mt-0 shrink-0 p-0">{footerBar}</DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function StatusBadge({ status }: { status: EnrollmentStatus }) {
  const cfg = STATUS_CONFIG[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        cfg.border,
        cfg.bg,
        cfg.text,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", cfg.dot)} />
      {cfg.label}
    </span>
  );
}

function AccessRevokedBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
      <Ban className="h-3 w-3" />
      Access revoked
    </span>
  );
}

function PaymentTxBadge({ status }: { status: PaymentTxStatus }) {
  const cfg = PAYMENT_TX_CONFIG[status];
  const Icon = cfg.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        cfg.bg,
        cfg.text,
      )}
    >
      <Icon className="h-3 w-3" />
      {cfg.label}
    </span>
  );
}

function ProgressBar({
  pct,
  className,
}: {
  pct: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const tone =
    clamped >= 100 ? "bg-emerald-500" : clamped === 0 ? "bg-zinc-300" : "bg-zinc-900";
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-1.5 w-full rounded-full bg-zinc-100", className)}
    >
      <div
        className={cn("h-full rounded-full transition-all", tone)}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function CopyableId({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const [copied, setCopied] = React.useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Copied to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };
  return (
    <button
      type="button"
      onClick={onCopy}
      aria-label={`Copy ${value}`}
      className={cn(
        "group inline-flex max-w-full items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] text-zinc-700 transition-colors hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20",
        className,
      )}
    >
      <span className="truncate">{value}</span>
      {copied ? (
        <Check className="h-3 w-3 shrink-0 text-emerald-600" />
      ) : (
        <Copy className="h-3 w-3 shrink-0 text-zinc-400 group-hover:text-zinc-600" />
      )}
    </button>
  );
}

function FieldRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-zinc-500">{label}</span>
      <span className="min-w-0 text-right font-medium text-zinc-900">
        {value}
      </span>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
      {children}
    </h4>
  );
}

function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-[104px] animate-pulse rounded-xl border border-zinc-200/80 bg-white"
        />
      ))}
    </div>
  );
}

function InlineNotice({
  tone,
  title,
  children,
  action,
}: {
  tone: "error" | "info" | "warning";
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    info: "border-zinc-200 bg-zinc-50 text-zinc-700",
    warning: "border-amber-200 bg-amber-50 text-amber-800",
  }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-3.5 text-sm sm:flex-row sm:items-center sm:justify-between",
        styles,
      )}
    >
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children ? <div className="mt-0.5 text-xs opacity-90">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-200 py-16 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-100">
        <Users className="h-5 w-5 text-zinc-400" />
      </div>
      <div>
        <p className="text-sm font-medium text-zinc-700">
          {filtered ? "No enrollments match these filters" : "No enrollments yet"}
        </p>
        <p className="text-sm text-zinc-500">
          {filtered
            ? "Try a different search term or clear a filter."
            : "Enrollments will appear here once students enrol in a course."}
        </p>
      </div>
    </div>
  );
}

/* ============================================================================
 * 8. MAIN PAGE
 * ==========================================================================*/

export default function Page() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const detailsId = searchParams.get("enrollment");

  // Directory data
  const [enrollments, setEnrollments] = React.useState<Enrollment[]>([]);
  const [skippedCount, setSkippedCount] = React.useState(0);
  const [courseOptions, setCourseOptions] = React.useState<
    Array<{ id: string; name: string }>
  >([]);
  const [totalMatching, setTotalMatching] = React.useState(0);
  const [pageCount, setPageCount] = React.useState(0);
  const [serverStats, setServerStats] = React.useState<EnrollmentStatistics | null>(
    null,
  );
  const [listError, setListError] = React.useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = React.useState(false);
  const [loadedRequestKey, setLoadedRequestKey] = React.useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = React.useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = React.useState(0);

  // Query state. Any change to search or filters resets pagination to page one.
  const [search, setSearchState] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [filters, setFiltersState] = React.useState<EnrollmentFilters>(EMPTY_FILTERS);
  const [page, setPage] = React.useState(1);

  const setSearch = (value: string) => {
    setSearchState(value);
    setPage(1);
  };
  const updateFilters = (
    updater: (current: EnrollmentFilters) => EnrollmentFilters,
  ) => {
    setFiltersState(updater);
    setPage(1);
  };

  // Details, verification and revocation
  const [detailLoad, setDetailLoad] = React.useState<DetailLoad>({ status: "idle" });
  const [detailRetry, setDetailRetry] = React.useState(0);
  const [verifyId, setVerifyId] = React.useState<string | null>(null);
  const [revokeId, setRevokeId] = React.useState<string | null>(null);

  // Debounce only the search text. Filters and paging are applied immediately.
  React.useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  // The list query is a single string, so the effect below re-runs only when
  // the query really changes.
  const listQuery = React.useMemo(
    () => buildListQuery(debouncedSearch, page, filters),
    [debouncedSearch, page, filters],
  );
  const requestKey = `${listQuery}:${refreshVersion}`;
  const listLoading = loadedRequestKey !== requestKey;
  const currentListError = loadedRequestKey === requestKey ? listError : null;

  // Directory fetch. Stale responses are discarded through the abort signal.
  React.useEffect(() => {
    const controller = new AbortController();

    getEnrollments(new URLSearchParams(listQuery), controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }
        const { rows, skipped } = toEnrollmentRows(result.enrollments);
        setEnrollments(rows);
        setSkippedCount(skipped);
        setCourseOptions(result.courseOptions);
        setTotalMatching(result.pagination.total);
        setPageCount(result.pagination.pages);
        setServerStats(result.statistics);
        setLastUpdated(new Date().toISOString());
        setHasLoadedOnce(true);
        setListError(null);
        setLoadedRequestKey(requestKey);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setListError(messageOf(error, "Could not load enrollments."));
        setHasLoadedOnce(true);
        setLoadedRequestKey(requestKey);
      });

    return () => controller.abort();
  }, [listQuery, requestKey]);

  // Cache of loaded rows, read by the deep-link loader without making it a
  // dependency (so the details request is not repeated on every list change).
  const enrollmentsRef = React.useRef<Enrollment[]>([]);
  React.useEffect(() => {
    enrollmentsRef.current = enrollments;
  }, [enrollments]);

  // Deep-link loader. Independent of the directory: it works for any page,
  // any filter state, and after a refresh.
  React.useEffect(() => {
    if (!detailsId) {
      return;
    }

    const controller = new AbortController();

    const load = async () => {
      try {
        const [{ enrollment: dossier }, base] = await Promise.all([
          getEnrollmentDetails(detailsId, controller.signal),
          findEnrollmentSummary(detailsId, controller.signal, enrollmentsRef.current),
        ]);
        if (controller.signal.aborted) {
          return;
        }
        if (!base) {
          setDetailLoad({ status: "not_found", id: detailsId });
          return;
        }
        setDetailLoad({
          status: "ready",
          id: detailsId,
          enrollment: mergeDossier(base, dossier),
        });
      } catch (error: unknown) {
        if (controller.signal.aborted) {
          return;
        }
        setDetailLoad({
          status: "error",
          id: detailsId,
          message: messageOf(error, "Could not load this enrollment."),
        });
      }
    };

    void load();
    return () => controller.abort();
  }, [detailsId, detailRetry]);

  const activeDetailLoad: DetailLoad =
    detailsId && detailLoad.status !== "idle" && detailLoad.id === detailsId
      ? detailLoad
      : detailsId
        ? { status: "loading", id: detailsId }
        : { status: "idle" };

  const updateEnrollmentParam = (id: string | null, replace = false) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id) {
      params.set("enrollment", id);
    } else {
      params.delete("enrollment");
    }
    const query = params.toString();
    const url = query ? `${pathname}?${query}` : pathname;
    if (replace) {
      router.replace(url, { scroll: false });
    } else {
      router.push(url, { scroll: false });
    }
  };

  // The enrollment shown in the details sheet, if it has loaded.
  const detailedEnrollment =
    detailLoad.status === "ready" ? detailLoad.enrollment : null;

  // Single lookup used by verify and revoke, so they never act on stale data.
  const findById = (id: string | null): Enrollment | null => {
    if (!id) {
      return null;
    }
    if (detailedEnrollment?.id === id) {
      return detailedEnrollment;
    }
    return enrollments.find((e) => e.id === id) ?? null;
  };
  const verifyEnrollment = findById(verifyId);
  const revokeEnrollment = findById(revokeId);

  // Client-side filters apply to the loaded page only.
  const filtered = React.useMemo(
    () =>
      enrollments.filter((e) => {
        const bucket = progressBucketOf(progressOf(e));
        const progressMatches =
          filters.progressBuckets.length === 0 ||
          (bucket !== null && filters.progressBuckets.includes(bucket));
        return (
          progressMatches &&
          matchesDateRange(e, filters.dateField, filters.dateRange)
        );
      }),
    [enrollments, filters.dateField, filters.dateRange, filters.progressBuckets],
  );

  const clientFiltersActive =
    filters.progressBuckets.length > 0 ||
    (filters.dateField !== null && Boolean(filters.dateRange?.from));

  const stats = serverStats;
  const currentPageRevenue = React.useMemo(
    () => calculateCurrentPageRevenue(filtered),
    [filtered],
  );

  const activeFilterChips = React.useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    filters.statuses.forEach((s) =>
      chips.push({
        key: `status-${s}`,
        label: STATUS_CONFIG[s].label,
        onRemove: () =>
          updateFilters((f) => ({
            ...f,
            statuses: f.statuses.filter((x) => x !== s),
          })),
      }),
    );
    filters.courseIds.forEach((id) =>
      chips.push({
        key: `course-${id}`,
        label: courseOptions.find((c) => c.id === id)?.name ?? "Course",
        onRemove: () =>
          updateFilters((f) => ({
            ...f,
            courseIds: f.courseIds.filter((x) => x !== id),
          })),
      }),
    );
    filters.paymentMethods.forEach((m) =>
      chips.push({
        key: `pm-${m}`,
        label: PAYMENT_METHOD_LABEL[m],
        onRemove: () =>
          updateFilters((f) => ({
            ...f,
            paymentMethods: f.paymentMethods.filter((x) => x !== m),
          })),
      }),
    );
    filters.billingTypes.forEach((b) =>
      chips.push({
        key: `bt-${b}`,
        label: BILLING_TYPE_LABEL[b],
        onRemove: () =>
          updateFilters((f) => ({
            ...f,
            billingTypes: f.billingTypes.filter((x) => x !== b),
          })),
      }),
    );
    filters.progressBuckets.forEach((p) =>
      chips.push({
        key: `pb-${p}`,
        label: `${PROGRESS_BUCKETS.find((b) => b.value === p)?.label ?? p} (this page)`,
        onRemove: () =>
          updateFilters((f) => ({
            ...f,
            progressBuckets: f.progressBuckets.filter((x) => x !== p),
          })),
      }),
    );
    if (filters.accessFilter !== "all") {
      chips.push({
        key: "access",
        label:
          filters.accessFilter === "revoked"
            ? "Access revoked"
            : "Access not revoked",
        onRemove: () => updateFilters((f) => ({ ...f, accessFilter: "all" })),
      });
    }
    if (filters.cancelAtPeriodEnd !== "all") {
      chips.push({
        key: "cape",
        label:
          filters.cancelAtPeriodEnd === "yes"
            ? "Set to cancel at period end"
            : "Not set to cancel",
        onRemove: () =>
          updateFilters((f) => ({ ...f, cancelAtPeriodEnd: "all" })),
      });
    }
    if (filters.dateField && filters.dateRange?.from) {
      const fieldLabel =
        DATE_FIELD_OPTIONS.find((d) => d.value === filters.dateField)?.label ??
        "Date";
      chips.push({
        key: "date",
        label: `${fieldLabel} (this page): ${formatDate(filters.dateRange.from.toISOString())}${
          filters.dateRange.to
            ? ` – ${formatDate(filters.dateRange.to.toISOString())}`
            : ""
        }`,
        onRemove: () =>
          updateFilters((f) => ({ ...f, dateField: null, dateRange: undefined })),
      });
    }
    return chips;
  }, [filters, courseOptions]);

  const clearAllFilters = () => {
    setFiltersState(EMPTY_FILTERS);
    setSearch("");
  };

  const hasQuery = Boolean(search.trim()) || activeFilterChips.length > 0;

  const handleVerified = (id: string, record: VerificationRecord) => {
    setEnrollments((prev) =>
      prev.map((e) => (e.id === id ? { ...e, lastVerification: record } : e)),
    );
    setDetailLoad((prev) =>
      prev.status === "ready" && prev.enrollment.id === id
        ? {
            ...prev,
            enrollment: { ...prev.enrollment, lastVerification: record },
          }
        : prev,
    );
    setRefreshVersion((v) => v + 1);
  };

  const handleRevoked = (
    id: string,
    result: { accessRevokedAt: string; revocation: RevocationInfo },
  ) => {
    const patch = (e: Enrollment): Enrollment =>
      e.id === id
        ? {
            ...e,
            accessRevokedAt: result.accessRevokedAt,
            revocation: result.revocation,
          }
        : e;
    setEnrollments((prev) => prev.map(patch));
    setDetailLoad((prev) =>
      prev.status === "ready" && prev.enrollment.id === id
        ? { ...prev, enrollment: patch(prev.enrollment) }
        : prev,
    );
    setRefreshVersion((v) => v + 1);
    toast.success("Course access revoked", {
      description:
        "The student can no longer access this course. Billing was not changed automatically.",
    });
  };

  const showInitialSkeleton = !hasLoadedOnce && listLoading;
  const showListError = Boolean(currentListError);
  const showEmpty =
    hasLoadedOnce && !listLoading && !currentListError && filtered.length === 0;

  return (
    <div className="min-h-screen bg-zinc-50/40">
      <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* ---------------------------------------------------------- HEADER */}
        <header className="mb-6 flex flex-col gap-4 border-b border-zinc-200/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Enrollment operations
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl">
              Enrollments
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-500">
              Manage student enrollment, course access and billing.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
            <p className="text-xs text-zinc-400">
              {stats ? (
                <>
                  <span className="font-medium text-zinc-700">
                    {stats.total.toLocaleString()}
                  </span>{" "}
                  total enrollment records
                </>
              ) : (
                "Total not loaded yet"
              )}
            </p>
            <div className="flex items-center gap-3 text-xs text-zinc-400">
              <span>
                {lastUpdated
                  ? `Last updated ${timeAgo(lastUpdated)}`
                  : "Not updated yet"}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                onClick={() => setRefreshVersion((v) => v + 1)}
                disabled={listLoading}
              >
                {listLoading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCcw className="size-3.5" />
                )}
                Refresh
              </Button>
            </div>
          </div>
        </header>

        {currentListError && (
          <div className="mb-6">
            <InlineNotice
              tone="error"
              title="Could not refresh enrollments"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRefreshVersion((v) => v + 1)}
                >
                  Retry
                </Button>
              }
            >
              {currentListError}
              {enrollments.length > 0 ? " Showing the last loaded results." : ""}
            </InlineNotice>
          </div>
        )}

        {/* ------------------------------------------------------ KPI STRIP */}
        <section aria-labelledby="enrollment-metrics-heading" className="mb-6">
          <div className="mb-3 flex items-center justify-between gap-4">
            <div>
              <h2
                id="enrollment-metrics-heading"
                className="text-sm font-semibold text-zinc-900"
              >
                Enrollment metrics
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Server-side counts across all enrollment records.
              </p>
            </div>
            {listLoading && hasLoadedOnce && (
              <span className="text-xs text-zinc-400">Updating…</span>
            )}
          </div>
          {showInitialSkeleton || !stats ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[104px] animate-pulse rounded-xl border border-zinc-200/80 bg-white"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <OverviewCell label="Total" value={stats.total} icon={Users} />
              <OverviewCell label="Active" value={stats.active} icon={CheckCircle2} tone="text-emerald-600" />
              <OverviewCell label="Pending payment" value={stats.pendingPayment} icon={Clock} tone="text-amber-600" />
              <OverviewCell label="Past due" value={stats.pastDue} icon={AlertTriangle} tone="text-amber-600" />
              <OverviewCell label="Expired" value={stats.expired} icon={Clock} tone="text-zinc-500" />
              <OverviewCell label="Access revoked" value={stats.accessRevoked} icon={Ban} tone="text-red-600" />
            </div>
          )}
        </section>

        {/* -------------------------------------------- EXPLORER: SEARCH+FILTER */}
        <section aria-labelledby="enrollment-explorer-heading" className="mb-5">
          <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="enrollment-explorer-heading"
                className="text-sm font-semibold text-zinc-900"
              >
                Enrollment directory
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Search and filter the full set of enrollments.
              </p>
            </div>
            <p className="text-xs text-zinc-500" aria-live="polite">
              {listLoading && hasLoadedOnce
                ? "Updating results…"
                : `${totalMatching.toLocaleString()} matching enrollment${totalMatching === 1 ? "" : "s"}`}
              {clientFiltersActive
                ? ` · ${filtered.length} on this page match the page-only filters`
                : ""}
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <label htmlFor="enrollment-search" className="sr-only">
                  Search enrollments
                </label>
                <Input
                  id="enrollment-search"
                  value={search}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSearch(e.target.value)
                  }
                  placeholder="Search by student, email, enrollment, course, or payment ID…"
                  className="h-10 bg-white pl-9 pr-9"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusMultiSelect
                  value={filters.statuses}
                  onChange={(statuses) =>
                    updateFilters((f) => ({ ...f, statuses }))
                  }
                />
                <CourseMultiSelect
                  courses={courseOptions}
                  value={filters.courseIds}
                  onChange={(courseIds) =>
                    updateFilters((f) => ({ ...f, courseIds }))
                  }
                />
                <MoreFiltersPopover
                  filters={filters}
                  onChange={updateFilters}
                />
              </div>
            </div>

            {hasQuery && (
              <div className="flex flex-wrap items-center gap-2">
                {search.trim() && (
                  <FilterChip
                    label={`Search: "${search.trim()}"`}
                    onRemove={() => setSearch("")}
                  />
                )}
                {activeFilterChips.map((chip) => (
                  <FilterChip
                    key={chip.key}
                    label={chip.label}
                    onRemove={chip.onRemove}
                  />
                ))}
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>
        </section>

        {/* --------------------------------------------------- DIRECTORY */}
        {skippedCount > 0 && (
          <div className="mb-3">
            <InlineNotice
              tone="warning"
              title={`${skippedCount} record${skippedCount === 1 ? " is" : "s are"} hidden because student or course data is missing`}
            >
              Check these records in the database. They are excluded from this list.
            </InlineNotice>
          </div>
        )}

        {showInitialSkeleton ? (
          <SkeletonRows />
        ) : showEmpty ? (
          <EmptyState filtered={hasQuery} />
        ) : showListError && enrollments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-red-200 py-12 text-center">
            <p className="text-sm font-medium text-red-700">
              Enrollments could not be loaded.
            </p>
            <p className="mt-1 text-sm text-zinc-500">Use Retry above to try again.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3" aria-busy={listLoading}>
            {filtered.map((e) => (
              <EnrollmentRecord
                key={e.id}
                enrollment={e}
                onOpenDetails={() => updateEnrollmentParam(e.id)}
                onVerify={() => setVerifyId(e.id)}
                onRevoke={() => setRevokeId(e.id)}
              />
            ))}
          </div>
        )}

        {pageCount > 1 && (
          <nav
            aria-label="Enrollment pagination"
            className="mt-6 flex flex-col gap-3 border-t border-zinc-200/80 pt-4 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="text-xs text-zinc-500">
              Page {page} of {pageCount} · {PAGE_SIZE} per page
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1 sm:flex-none"
                disabled={page <= 1 || listLoading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="flex-1 sm:flex-none"
                disabled={page >= pageCount || listLoading}
                onClick={() =>
                  setPage((current) => Math.min(pageCount, current + 1))
                }
              >
                Next
              </Button>
            </div>
          </nav>
        )}

        {/* ----------------------------------------------------- ANALYTICS */}
        <AnalyticsOverview
          stats={stats}
          enrollments={filtered}
          revenue={currentPageRevenue}
        />
      </div>

      {/* ---------------------------------------------------------- DETAILS */}
      {detailsId && (
        <EnrollmentDetailsSheet
          key={`details-${detailsId}`}
          load={activeDetailLoad}
          open
          onOpenChange={(open) => {
            if (!open) {
              updateEnrollmentParam(null, true);
            }
          }}
          onRetry={() => setDetailRetry((v) => v + 1)}
          onVerify={() => {
            if (detailedEnrollment) {
              setVerifyId(detailedEnrollment.id);
            }
          }}
          onRevoke={() => {
            if (detailedEnrollment) {
              setRevokeId(detailedEnrollment.id);
            }
          }}
        />
      )}

      {/* ----------------------------------------------------------- VERIFY */}
      {verifyEnrollment && (
        <PaymentVerificationSheet
          key={`verify-${verifyEnrollment.id}`}
          enrollment={verifyEnrollment}
          open
          onOpenChange={(open) => {
            if (!open) {
              setVerifyId(null);
            }
          }}
          onVerified={(record) => handleVerified(verifyEnrollment.id, record)}
        />
      )}

      {/* ----------------------------------------------------------- REVOKE */}
      {revokeEnrollment && (
        <RevokeEnrollmentSheet
          key={`revoke-${revokeEnrollment.id}`}
          enrollment={revokeEnrollment}
          open
          onOpenChange={(open) => {
            if (!open) {
              setRevokeId(null);
            }
          }}
          onRevoked={(result) => {
            handleRevoked(revokeEnrollment.id, result);
            setRevokeId(null);
          }}
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 9. METRIC CELL AND ANALYTICS
 * ==========================================================================*/

function OverviewCell({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ElementType;
  tone?: string;
}) {
  return (
    <div className="flex min-h-[104px] flex-col justify-between rounded-xl border border-zinc-200/80 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(24,24,27,0.03)]">
      <div className="flex items-start justify-between gap-2 text-zinc-400">
        <Icon className={cn("h-3.5 w-3.5", tone)} />
        <span className="min-w-0 text-right text-[10px] font-semibold uppercase leading-4 tracking-[0.08em]">
          {label}
        </span>
      </div>
      <span className="text-xl font-semibold tracking-tight text-zinc-950">
        {value.toLocaleString()}
      </span>
    </div>
  );
}

interface DistributionItem {
  label: string;
  value: number;
  color: string;
}

function DistributionBars({
  items,
  emptyLabel,
}: {
  items: DistributionItem[];
  emptyLabel: string;
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return <p className="py-5 text-sm text-zinc-400">{emptyLabel}</p>;
  }
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const percentage = Math.round((item.value / total) * 100);
        return (
          <div key={item.label} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-zinc-600">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", item.color)} />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="shrink-0 font-medium text-zinc-900">
                {item.value.toLocaleString()}{" "}
                <span className="font-normal text-zinc-400">({percentage}%)</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
              <div
                className={cn("h-full rounded-full transition-all", item.color)}
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AnalyticsOverview({
  stats,
  enrollments,
  revenue,
}: {
  stats: EnrollmentStatistics | null;
  enrollments: Enrollment[];
  revenue: PageRevenue;
}) {
  const currencies = [...new Set(enrollments.map((e) => e.currency))];
  const uniformCurrency = currencies.length === 1 ? currencies[0] : null;

  const progressItems = PROGRESS_BUCKETS.map((bucket) => ({
    label: bucket.label,
    value: enrollments.filter(
      (e) => progressBucketOf(progressOf(e)) === bucket.value,
    ).length,
    color: progressColorOf(bucket.value),
  }));

  const paymentCounts: Record<PaymentTxStatus, number> = {
    paid: 0,
    pending: 0,
    failed: 0,
    refunded: 0,
  };
  const seen = new Set<string>();
  enrollments.forEach((e) =>
    e.paymentHistory.forEach((p) => {
      const key = p.paymentId ?? p.id;
      if (!seen.has(key)) {
        seen.add(key);
        paymentCounts[p.status] += 1;
      }
    }),
  );

  const statusItems: DistributionItem[] = stats
    ? [
        { label: "Active", value: stats.active, color: "bg-emerald-500" },
        { label: "Pending payment", value: stats.pendingPayment, color: "bg-amber-500" },
        { label: "Past due", value: stats.pastDue, color: "bg-orange-500" },
        { label: "Expired", value: stats.expired, color: "bg-zinc-400" },
        { label: "Cancelled", value: stats.cancelled, color: "bg-zinc-300" },
        { label: "Suspended", value: stats.suspended, color: "bg-red-500" },
      ]
    : [];

  const paymentItems: DistributionItem[] = [
    { label: "Paid", value: paymentCounts.paid, color: "bg-emerald-500" },
    { label: "Pending", value: paymentCounts.pending, color: "bg-amber-500" },
    { label: "Failed", value: paymentCounts.failed, color: "bg-red-500" },
    { label: "Refunded", value: paymentCounts.refunded, color: "bg-blue-500" },
  ];

  return (
    <section aria-labelledby="analytics-heading" className="mt-10">
      <div className="mb-3">
        <h2 id="analytics-heading" className="text-sm font-semibold text-zinc-900">
          Analytics
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          Status counts are global. Progress, payment and revenue figures cover
          the rows on the current page only.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="Enrollment status distribution"
          subtitle="All enrollment records"
          badge="Global"
        >
          {stats ? (
            <DistributionBars items={statusItems} emptyLabel="No status data returned." />
          ) : (
            <p className="py-5 text-sm text-zinc-400">Status counts are not loaded yet.</p>
          )}
        </Panel>

        <RevenuePanel
          stats={stats}
          revenue={revenue}
          recurringCurrency={uniformCurrency}
        />

        <Panel
          title="Learning progress"
          subtitle={`Current page · ${enrollments.length} records`}
          badge="Current page"
        >
          <DistributionBars items={progressItems} emptyLabel="No progress data on this page." />
        </Panel>

        <Panel
          title="Payment events"
          subtitle="Recorded payments on the current page"
          badge="Current page"
        >
          <DistributionBars items={paymentItems} emptyLabel="No payment records on this page." />
        </Panel>
      </div>
    </section>
  );
}

function Panel({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string;
  subtitle: string;
  badge: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(24,24,27,0.03)] sm:p-5">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
          <p className="mt-1 text-xs text-zinc-500">{subtitle}</p>
        </div>
        <Badge variant="outline" className="shrink-0 text-[10px]">
          {badge}
        </Badge>
      </div>
      {children}
    </div>
  );
}

function RevenuePanel({
  stats,
  revenue,
  recurringCurrency,
}: {
  stats: EnrollmentStatistics | null;
  revenue: PageRevenue;
  /** Only set when every loaded row shares one currency. */
  recurringCurrency: string | null;
}) {
  const currency = revenue.currency;

  return (
    <div className="rounded-xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(24,24,27,0.03)] sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">Collections</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Successful payments on the current page, gross of any processor
            fees or taxes.
          </p>
        </div>
        <CircleDollarSign className="size-4 shrink-0 text-zinc-400" />
      </div>

      {revenue.availability === "mixed_currency" && (
        <InlineNotice tone="warning" title="Totals unavailable">
          The records on this page use more than one currency. No conversion source is available.
        </InlineNotice>
      )}

      {revenue.availability === "empty" && (
        <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-500">
          No successful payments on this page.
        </div>
      )}

      {revenue.availability === "available" && currency && (
        <div className="space-y-3">
          <RevenueLine
            label={`Gross collected (${revenue.paidTransactionCount} payment${revenue.paidTransactionCount === 1 ? "" : "s"})`}
            value={formatMoney(revenue.grossMinor, currency)}
            emphasis
          />
          {revenue.refundedTransactionCount > 0 && (
            <RevenueLine
              label={`Refunded records (${revenue.refundedTransactionCount}, shown separately)`}
              value={formatMoney(revenue.refundedMinor, currency)}
            />
          )}
        </div>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-lg bg-zinc-50 p-3 text-[11px] leading-5 text-zinc-500">
        <Info className="mt-0.5 size-3.5 shrink-0 text-zinc-400" />
        <p>
          Net settlement, processor fees and taxes are not calculated here.
          Use the payment provider&apos;s settlement report for those figures.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-500">
        <span>Active recurring value (per billing cycle, not monthly)</span>
        <span className="font-medium text-zinc-900">
          {stats && recurringCurrency
            ? formatMoney(stats.recurringActiveValueMinor, recurringCurrency)
            : "Currency not confirmed"}
        </span>
      </div>
    </div>
  );
}

function RevenueLine({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className={cn("text-xs", emphasis ? "font-medium text-zinc-700" : "text-zinc-500")}>
        {label}
      </span>
      <span
        className={cn(
          "shrink-0",
          emphasis ? "text-base font-semibold text-zinc-950" : "text-sm font-medium text-zinc-700",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/* ============================================================================
 * 10. FILTER CONTROLS
 * ==========================================================================*/

function FilterChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 py-1 pl-2.5 pr-1 text-xs font-medium text-zinc-700">
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="inline-flex size-6 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
        aria-label={`Remove filter ${label}`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function StatusMultiSelect({
  value,
  onChange,
}: {
  value: EnrollmentStatus[];
  onChange: (v: EnrollmentStatus[]) => void;
}) {
  const toggle = (s: EnrollmentStatus) =>
    onChange(value.includes(s) ? value.filter((x) => x !== s) : [...value, s]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-10 gap-1.5 border-zinc-200 text-zinc-700">
          Status
          {value.length > 0 && (
            <Badge variant="secondary" className="ml-0.5 h-5 rounded-full px-1.5 text-[11px]">
              {value.length}
            </Badge>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel className="text-xs text-zinc-400">
          Enrollment status
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {ENROLLMENT_STATUSES.map((s) => (
          <DropdownMenuCheckboxItem
            key={s}
            checked={value.includes(s)}
            onCheckedChange={() => toggle(s)}
          >
            <span className="flex items-center gap-2">
              <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_CONFIG[s].dot)} />
              {STATUS_CONFIG[s].label}
            </span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CourseMultiSelect({
  courses,
  value,
  onChange,
}: {
  courses: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-10 gap-1.5 border-zinc-200 text-zinc-700">
          Course
          {value.length > 0 && (
            <Badge variant="secondary" className="ml-0.5 h-5 rounded-full px-1.5 text-[11px]">
              {value.length}
            </Badge>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs text-zinc-400">Course</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {courses.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-zinc-400">No courses returned.</p>
        )}
        {courses.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={value.includes(c.id)}
            onCheckedChange={() => toggle(c.id)}
          >
            {c.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MoreFiltersPopover({
  filters,
  onChange,
}: {
  filters: EnrollmentFilters;
  onChange: (updater: (f: EnrollmentFilters) => EnrollmentFilters) => void;
}) {
  const [open, setOpen] = React.useState(false);

  const extraCount =
    filters.paymentMethods.length +
    filters.billingTypes.length +
    filters.progressBuckets.length +
    (filters.accessFilter !== "all" ? 1 : 0) +
    (filters.cancelAtPeriodEnd !== "all" ? 1 : 0) +
    (filters.dateField && filters.dateRange?.from ? 1 : 0);

  const toggleIn = <T,>(list: T[], item: T): T[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const resetSecondary = () =>
    onChange((f) => ({
      ...f,
      paymentMethods: [],
      billingTypes: [],
      progressBuckets: [],
      accessFilter: "all",
      cancelAtPeriodEnd: "all",
      dateField: null,
      dateRange: undefined,
    }));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 gap-1.5 border-zinc-200 text-zinc-700">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Filters
          {extraCount > 0 && (
            <Badge variant="secondary" className="ml-0.5 h-5 rounded-full px-1.5 text-[11px]">
              {extraCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <ScrollArea className="max-h-[70vh]">
          <div className="space-y-5 p-4">
            <FilterGroup title="Billing">
              <div className="flex flex-wrap gap-2">
                {PAYMENT_METHOD_OPTIONS.map((m) => (
                  <ToggleChip
                    key={m}
                    active={filters.paymentMethods.includes(m)}
                    onClick={() =>
                      onChange((f) => ({ ...f, paymentMethods: toggleIn(f.paymentMethods, m) }))
                    }
                  >
                    {m === "card" ? <CreditCard className="h-3.5 w-3.5" /> : <Wallet className="h-3.5 w-3.5" />}
                    {PAYMENT_METHOD_LABEL[m]}
                  </ToggleChip>
                ))}
                {BILLING_TYPE_OPTIONS.map((b) => (
                  <ToggleChip
                    key={b}
                    active={filters.billingTypes.includes(b)}
                    onClick={() =>
                      onChange((f) => ({ ...f, billingTypes: toggleIn(f.billingTypes, b) }))
                    }
                  >
                    {BILLING_TYPE_LABEL[b]}
                  </ToggleChip>
                ))}
              </div>
            </FilterGroup>

            <FilterGroup title="Access">
              <Select
                value={filters.accessFilter}
                onValueChange={(v: EnrollmentFilters["accessFilter"]) =>
                  onChange((f) => ({ ...f, accessFilter: v }))
                }
              >
                <SelectTrigger className="h-9" aria-label="Access status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All enrollments</SelectItem>
                  <SelectItem value="revoked">Access revoked</SelectItem>
                  <SelectItem value="not_revoked">Access not revoked</SelectItem>
                </SelectContent>
              </Select>
            </FilterGroup>

            <FilterGroup title="Renewal">
              <Select
                value={filters.cancelAtPeriodEnd}
                onValueChange={(v: EnrollmentFilters["cancelAtPeriodEnd"]) =>
                  onChange((f) => ({ ...f, cancelAtPeriodEnd: v }))
                }
              >
                <SelectTrigger className="h-9" aria-label="Cancellation at period end">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any</SelectItem>
                  <SelectItem value="yes">Set to cancel at period end</SelectItem>
                  <SelectItem value="no">Not set to cancel</SelectItem>
                </SelectContent>
              </Select>
            </FilterGroup>

            <FilterGroup title="Learning progress (this page only)">
              <div className="flex flex-wrap gap-2">
                {PROGRESS_BUCKETS.map((p) => (
                  <ToggleChip
                    key={p.value}
                    active={filters.progressBuckets.includes(p.value)}
                    onClick={() =>
                      onChange((f) => ({
                        ...f,
                        progressBuckets: toggleIn(f.progressBuckets, p.value),
                      }))
                    }
                  >
                    {p.label}
                  </ToggleChip>
                ))}
              </div>
            </FilterGroup>

            <FilterGroup title="Date (this page only)">
              <div className="flex flex-col gap-2">
                <Select
                  value={filters.dateField ?? "none"}
                  onValueChange={(v: string) =>
                    onChange((f) => ({
                      ...f,
                      dateField: DATE_FIELD_OPTIONS.some((d) => d.value === v)
                        ? (v as DateField)
                        : null,
                      dateRange: undefined,
                    }))
                  }
                >
                  <SelectTrigger className="h-9" aria-label="Date field">
                    <SelectValue placeholder="Choose a date field" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No date filter</SelectItem>
                    {DATE_FIELD_OPTIONS.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filters.dateField && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="h-9 justify-start gap-2 text-xs font-normal text-zinc-600"
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                        {filters.dateRange?.from
                          ? `${formatDate(filters.dateRange.from.toISOString())}${
                              filters.dateRange.to
                                ? ` – ${formatDate(filters.dateRange.to.toISOString())}`
                                : ""
                            }`
                          : "Pick a date range"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="range"
                        selected={filters.dateRange}
                        onSelect={(range: DateRange | undefined) =>
                          onChange((f) => ({ ...f, dateRange: range }))
                        }
                        numberOfMonths={1}
                      />
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            </FilterGroup>
          </div>
        </ScrollArea>
        <div className="flex items-center justify-between border-t border-zinc-100 p-3">
          <button
            type="button"
            className="text-xs font-medium text-zinc-500 hover:text-zinc-800"
            onClick={resetSecondary}
          >
            Reset these filters
          </button>
          <Button size="sm" className="h-8" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FilterGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <SectionLabel>{title}</SectionLabel>
      {children}
    </div>
  );
}

function ToggleChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20",
        active
          ? "border-zinc-900 bg-zinc-900 text-white"
          : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50",
      )}
    >
      {children}
    </button>
  );
}

/* ============================================================================
 * 11. ENROLLMENT RECORD (directory row)
 * ==========================================================================*/

function EnrollmentRecord({
  enrollment: e,
  onOpenDetails,
  onVerify,
  onRevoke,
}: {
  enrollment: Enrollment;
  onOpenDetails: () => void;
  onVerify: () => void;
  onRevoke: () => void;
}) {
  const progress = progressOf(e);
  const last = lastSuccessfulPayment(e);
  const billing = billingStateOf(e.nextBillingAt, e.billingType);
  const canVerify = e.status !== "cancelled" && verifiablePayments(e).length > 0;
  const canRevoke = !e.accessRevokedAt;

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(24,24,27,0.03)] transition-colors hover:border-zinc-300">
      {/* Desktop */}
      <div className="hidden gap-4 p-4 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.15fr)_minmax(0,0.9fr)_minmax(0,1.15fr)_minmax(170px,0.95fr)] lg:items-start xl:gap-5 xl:p-5">
        <div className="min-w-0">
          <EnrollmentStudentSummary enrollment={e} onOpen={onOpenDetails} />
        </div>
        <div className="min-w-0 border-l border-zinc-100 pl-4 xl:pl-5">
          <EnrollmentCourseSummary enrollment={e} />
        </div>
        <div className="min-w-0 border-l border-zinc-100 pl-4 xl:pl-5">
          <ProgressCell progress={progress} />
        </div>
        <div className="min-w-0 border-l border-zinc-100 pl-4 xl:pl-5">
          <BillingCell enrollment={e} lastPayment={last} billing={billing} />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2 border-l border-zinc-100 pl-4 xl:pl-5">
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge status={e.status} />
            {e.accessRevokedAt && <AccessRevokedBadge />}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1 px-2 text-xs text-zinc-600"
              onClick={onOpenDetails}
            >
              Details <ChevronRight className="size-3.5" />
            </Button>
            <EnrollmentRecordMenu
              canVerify={canVerify}
              canRevoke={canRevoke}
              onOpenDetails={onOpenDetails}
              onVerify={onVerify}
              onRevoke={onRevoke}
            />
          </div>
        </div>
      </div>

      {/* Mobile and tablet */}
      <div className="divide-y divide-zinc-100 lg:hidden">
        <div className="flex items-start justify-between gap-3 p-4">
          <EnrollmentStudentSummary enrollment={e} onOpen={onOpenDetails} />
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge status={e.status} />
            {e.accessRevokedAt && <AccessRevokedBadge />}
          </div>
        </div>
        <div className="space-y-3 p-4">
          <EnrollmentCourseSummary enrollment={e} />
          <div className="rounded-lg bg-zinc-50 p-3">
            <ProgressCell progress={progress} />
          </div>
        </div>
        <div className="p-4">
          <BillingCell enrollment={e} lastPayment={last} billing={billing} />
        </div>
        <div className="flex items-center gap-2 p-4">
          <Button className="flex-1" size="sm" onClick={onOpenDetails}>
            Details <ChevronRight className="size-3.5" />
          </Button>
          <EnrollmentRecordMenu
            canVerify={canVerify}
            canRevoke={canRevoke}
            onOpenDetails={onOpenDetails}
            onVerify={onVerify}
            onRevoke={onRevoke}
          />
        </div>
      </div>
    </article>
  );
}

function ProgressCell({ progress }: { progress: Progress }) {
  if (progress.state === "unavailable") {
    return (
      <>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400">Progress</p>
        <p className="text-sm text-zinc-500">Unavailable</p>
        <p className="mt-1 text-xs text-zinc-500">Course has no lesson count</p>
      </>
    );
  }
  const stateLabel =
    progress.state === "completed"
      ? "Completed"
      : progress.state === "not_started"
        ? "Not started"
        : "In progress";
  return (
    <>
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400">Progress</p>
      <p className="text-lg font-semibold tracking-tight text-zinc-950">{progress.pct}%</p>
      <ProgressBar pct={progress.pct} className="mt-2" />
      <p className="mt-2 text-xs text-zinc-500">
        {progress.completed} of {progress.total} lessons · {stateLabel}
      </p>
    </>
  );
}

function BillingCell({
  enrollment: e,
  lastPayment,
  billing,
}: {
  enrollment: Enrollment;
  lastPayment: PaymentRecord | undefined;
  billing: BillingState;
}) {
  const billingTone =
    billing.kind === "overdue" ? "text-red-600 font-medium" : "text-zinc-500";
  return (
    <>
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400">Billing</p>
      <p className="text-sm font-semibold text-zinc-950">
        {formatMoney(e.amountMinor, e.currency)}
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500">
        {e.paymentMethod === "card" ? (
          <CreditCard className="size-3.5 text-zinc-400" />
        ) : (
          <Wallet className="size-3.5 text-zinc-400" />
        )}
        {PAYMENT_METHOD_LABEL[e.paymentMethod]} · {BILLING_TYPE_LABEL[e.billingType]}
      </p>
      <div className="mt-2 space-y-1 text-xs">
        <p className={lastPayment ? "text-zinc-500" : "text-amber-700"}>
          {lastPayment
            ? `Last paid ${formatDate(lastPayment.date)}`
            : "No successful payment yet"}
        </p>
        <p className={billingTone}>
          {e.nextBillingAt ? `Next charge ${formatDate(e.nextBillingAt)}` : "No next charge"}
          {" · "}
          {billing.label}
        </p>
        {e.cancelAtPeriodEnd && (
          <p className="text-amber-700">Set to cancel at period end</p>
        )}
      </div>
    </>
  );
}

function EnrollmentStudentSummary({
  enrollment: e,
  onOpen,
}: {
  enrollment: Enrollment;
  onOpen: () => void;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Avatar className="size-10 shrink-0 border border-zinc-200">
        <AvatarFallback className="bg-zinc-100 text-xs font-medium text-zinc-600">
          {initials(e.student.name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <button
          type="button"
          onClick={onOpen}
          className="block max-w-full truncate rounded text-left text-sm font-semibold text-zinc-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
        >
          {e.student.name}
        </button>
        <p className="truncate text-xs text-zinc-500">{e.student.email}</p>
        <p className="mt-1 flex min-w-0 items-center gap-1 text-[11px] text-zinc-500">
          <GraduationCap className="size-3 shrink-0" />
          <span className="truncate">
            Grade {e.student.grade ?? "—"} ·{" "}
            {e.student.educationSystem === "azhar" ? "Azhar" : "General"}
          </span>
        </p>
      </div>
    </div>
  );
}

function EnrollmentCourseSummary({
  enrollment: e,
}: {
  enrollment: Enrollment;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
        Course
      </p>
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold text-white",
            e.course.accent,
          )}
        >
          {initials(e.course.name)}
        </span>
        <p className="truncate text-sm font-medium text-zinc-800" title={e.course.name}>
          {e.course.name}
        </p>
      </div>
    </div>
  );
}

function EnrollmentRecordMenu({
  canVerify,
  canRevoke,
  onOpenDetails,
  onVerify,
  onRevoke,
}: {
  canVerify: boolean;
  canRevoke: boolean;
  onOpenDetails: () => void;
  onVerify: () => void;
  onRevoke: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-sm" className="text-zinc-500" aria-label="Open enrollment actions">
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="text-xs text-zinc-400">
          Enrollment actions
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onOpenDetails}>
          <ArrowUpRight className="size-3.5" /> View details
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onVerify} disabled={!canVerify}>
          <ShieldCheck className="size-3.5" /> Verify payment
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onRevoke} disabled={!canRevoke} variant="destructive">
          <Ban className="size-3.5" />{" "}
          {canRevoke ? "Revoke course access" : "Access already revoked"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ============================================================================
 * 12. ENROLLMENT DETAILS
 * ==========================================================================*/

type DetailsTab = "overview" | "billing" | "payments" | "progress";

function EnrollmentDetailsSheet({
  load,
  open,
  onOpenChange,
  onRetry,
  onVerify,
  onRevoke,
}: {
  load: DetailLoad;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
  onVerify: () => void;
  onRevoke: () => void;
}) {
  const [tab, setTab] = React.useState<DetailsTab>("overview");
  const ready = load.status === "ready" ? load.enrollment : null;

  const title = ready?.student.name ?? "Enrollment details";
  const description = ready
    ? `${ready.course.name} · Enrollment ${ready.id}`
    : undefined;

  const footer = ready ? (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={ready.status} />
        {ready.accessRevokedAt && <AccessRevokedBadge />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onVerify}
          disabled={ready.status === "cancelled" || verifiablePayments(ready).length === 0}
          title={
            verifiablePayments(ready).length === 0
              ? "No Paymob reference saved for this enrollment"
              : undefined
          }
        >
          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" /> Verify payment
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
          onClick={onRevoke}
          disabled={Boolean(ready.accessRevokedAt)}
        >
          <Ban className="mr-1.5 h-3.5 w-3.5" /> Revoke course access
        </Button>
      </div>
    </>
  ) : null;

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={footer}
    >
      {load.status === "loading" && <DetailsSkeleton />}

      {load.status === "not_found" && (
        <InlineNotice tone="info" title="Enrollment not found">
          It may have been deleted, or you may not have access to it. Close this panel and check the directory.
        </InlineNotice>
      )}

      {load.status === "error" && (
        <InlineNotice
          tone="error"
          title="Could not load this enrollment"
          action={
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          }
        >
          {load.message}
        </InlineNotice>
      )}

      {ready && (
        <>
          <div className="mb-5 flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist" aria-label="Enrollment sections">
            <TabButton id="overview" current={tab} onSelect={setTab} icon={Users} label="Overview" />
            <TabButton id="billing" current={tab} onSelect={setTab} icon={CircleDollarSign} label="Billing" />
            <TabButton id="payments" current={tab} onSelect={setTab} icon={History} label="Payments" />
            <TabButton id="progress" current={tab} onSelect={setTab} icon={BookOpen} label="Progress" />
          </div>
          {tab === "overview" && <OverviewTab e={ready} />}
          {tab === "billing" && <BillingTab e={ready} />}
          {tab === "payments" && <PaymentsTab e={ready} />}
          {tab === "progress" && <ProgressTab e={ready} />}
        </>
      )}
    </ResponsiveSheet>
  );
}

function TabButton({
  id,
  current,
  onSelect,
  icon: Icon,
  label,
}: {
  id: DetailsTab;
  current: DetailsTab;
  onSelect: (t: DetailsTab) => void;
  icon: React.ElementType;
  label: string;
}) {
  const selected = current === id;
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${id}`}
      aria-selected={selected}
      aria-controls={`panel-${id}`}
      onClick={() => onSelect(id)}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20",
        selected ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-700",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

function DetailsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-16 animate-pulse rounded-lg bg-zinc-100" />
      <div className="h-40 animate-pulse rounded-lg bg-zinc-100" />
      <div className="h-40 animate-pulse rounded-lg bg-zinc-100" />
    </div>
  );
}

function OverviewTab({ e }: { e: Enrollment }) {
  const billing = billingStateOf(e.nextBillingAt, e.billingType);
  return (
    <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" className="space-y-6">
      {e.accessRevokedAt && e.revocation && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-red-700">
            <Ban className="h-3.5 w-3.5" /> Course access revoked
          </p>
          <p className="mt-1 text-xs text-red-700">
            {e.revocation.reasonLabel} · {formatDate(e.revocation.revokedAt, true)} by{" "}
            {e.revocation.revokedBy}
          </p>
          {e.revocation.note && (
            <p className="mt-1.5 text-xs text-red-700">{e.revocation.note}</p>
          )}
        </div>
      )}

      <div>
        <SectionLabel>Enrollment summary</SectionLabel>
        <div className="divide-y divide-zinc-100">
          <FieldRow label="Enrollment status" value={<StatusBadge status={e.status} />} />
          <FieldRow
            label="Course access"
            value={e.accessRevokedAt ? "Revoked" : "Not revoked"}
          />
          <FieldRow label="Course" value={e.course.name} />
          <FieldRow label="Enrolled" value={formatDate(e.createdAt, true)} />
          <FieldRow label="Price" value={formatMoney(e.amountMinor, e.currency)} />
          <FieldRow label="Billing type" value={BILLING_TYPE_LABEL[e.billingType]} />
          <FieldRow
            label="Current period"
            value={`${formatDate(e.currentPeriodStart)} – ${formatDate(e.currentPeriodEnd)}`}
          />
          <FieldRow
            label="Cancellation"
            value={e.cancelAtPeriodEnd ? "Set to cancel at period end" : "Not set to cancel"}
          />
          <FieldRow label="Next billing" value={billing.label} />
        </div>
      </div>

      <div>
        <SectionLabel>Student profile</SectionLabel>
        <div className="flex items-center gap-3 rounded-lg border border-zinc-100 p-3.5">
          <Avatar className="h-11 w-11 border border-zinc-200">
            <AvatarFallback className="bg-zinc-100 text-sm font-medium text-zinc-600">
              {initials(e.student.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-zinc-900">{e.student.name}</p>
            <p className="truncate text-xs text-zinc-500">{e.student.email}</p>
          </div>
        </div>
        <div className="mt-2 divide-y divide-zinc-100">
          <FieldRow label="Grade" value={e.student.grade !== null ? `Grade ${e.student.grade}` : "—"} />
          <FieldRow
            label="Education system"
            value={e.student.educationSystem === "azhar" ? "Azhar" : "General"}
          />
        </div>
      </div>

      <div>
        <SectionLabel>Administrative identifiers</SectionLabel>
        <div className="divide-y divide-zinc-100">
          <FieldRow label="Enrollment ID" value={<CopyableId value={e.id} />} />
          <FieldRow label="Student ID" value={<CopyableId value={e.student.id} />} />
          <FieldRow label="Course ID" value={<CopyableId value={e.course.id} />} />
          {e.paymobSubscriptionId && (
            <FieldRow label="Subscription ID" value={<CopyableId value={e.paymobSubscriptionId} />} />
          )}
          {e.paymobPlanId && (
            <FieldRow label="Plan ID" value={<CopyableId value={e.paymobPlanId} />} />
          )}
        </div>
      </div>
    </div>
  );
}

function BillingTab({ e }: { e: Enrollment }) {
  const last = lastSuccessfulPayment(e);
  const billing = billingStateOf(e.nextBillingAt, e.billingType);
  const invoiceStatus = normalizeInvoiceStatus(e.latestInvoiceStatus);

  return (
    <div role="tabpanel" id="panel-billing" aria-labelledby="tab-billing" className="space-y-6">
      <div className="rounded-lg border border-zinc-100 p-3.5">
        {last ? (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> Latest successful payment on {formatDate(last.date)}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm font-medium text-amber-700">
            <AlertTriangle className="h-4 w-4" /> No successful payment recorded
          </p>
        )}
        <p
          className={cn(
            "mt-1 text-xs",
            billing.kind === "overdue" ? "font-medium text-red-600" : "text-zinc-500",
          )}
        >
          {billing.label}
        </p>
      </div>

      <div>
        <SectionLabel>Billing status</SectionLabel>
        <div className="divide-y divide-zinc-100">
          <FieldRow label="Payment method" value={PAYMENT_METHOD_LABEL[e.paymentMethod]} />
          <FieldRow label="Billing type" value={BILLING_TYPE_LABEL[e.billingType]} />
          <FieldRow
            label="Cancellation"
            value={e.cancelAtPeriodEnd ? "Set to cancel at period end" : "Not set to cancel"}
          />
          <FieldRow label="Next billing date" value={formatDate(e.nextBillingAt)} />
          <FieldRow
            label="Latest invoice"
            value={
              invoiceStatus ? <PaymentTxBadge status={invoiceStatus} /> : "No invoice recorded"
            }
          />
        </div>
      </div>

      <div>
        <SectionLabel>Financial summary</SectionLabel>
        <div className="divide-y divide-zinc-100">
          <FieldRow label="Enrollment price" value={formatMoney(e.amountMinor, e.currency)} />
          <FieldRow label="Currency" value={e.currency} />
          <FieldRow
            label="Latest successful payment"
            value={last ? formatMoney(last.amountMinor, last.currency) : "None yet"}
          />
          <FieldRow label="Current period" value={`${formatDate(e.currentPeriodStart)} – ${formatDate(e.currentPeriodEnd)}`} />
        </div>
      </div>

      <div>
        <SectionLabel>Payment identifiers</SectionLabel>
        <div className="flex flex-col gap-2">
          {e.paymobSubscriptionId && (
            <FieldRow label="Subscription ID" value={<CopyableId value={e.paymobSubscriptionId} />} />
          )}
          {e.paymobPlanId && (
            <FieldRow label="Plan ID" value={<CopyableId value={e.paymobPlanId} />} />
          )}
          {last?.paymobOrderId && (
            <FieldRow label="Latest payment order ID" value={<CopyableId value={last.paymobOrderId} />} />
          )}
          {last?.transactionId && (
            <FieldRow label="Latest payment transaction ID" value={<CopyableId value={last.transactionId} />} />
          )}
          {last?.invoiceId && (
            <FieldRow label="Invoice ID" value={<CopyableId value={last.invoiceId} />} />
          )}
          {!e.paymobSubscriptionId && !last && (
            <p className="text-xs text-zinc-500">No payment identifiers recorded yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function PaymentsTab({ e }: { e: Enrollment }) {
  // Newest first, sorted by timestamp rather than array position.
  const timeline = [...sortPaymentsAscending(e.paymentHistory)].reverse();

  return (
    <div role="tabpanel" id="panel-payments" aria-labelledby="tab-payments">
      <SectionLabel>Payment events</SectionLabel>
      {timeline.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-200 p-6 text-center text-sm text-zinc-500">
          No payment events recorded for this enrollment yet.
        </p>
      ) : (
        <ol className="relative ml-1.5 border-l border-zinc-200 pl-5">
          {timeline.map((p) => (
            <li key={p.id} className="relative pb-5 last:pb-0">
              <span
                className={cn(
                  "absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white",
                  p.status === "paid" && "bg-emerald-500",
                  p.status === "pending" && "bg-amber-500",
                  p.status === "failed" && "bg-red-500",
                  p.status === "refunded" && "bg-blue-500",
                )}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-zinc-900">
                  {formatMoney(p.amountMinor, p.currency)}
                </span>
                <PaymentTxBadge status={p.status} />
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                {formatDate(p.date, true)} · {PAYMENT_METHOD_LABEL[p.method]} · {p.currency}
              </p>
              <div className="mt-2 flex flex-col gap-1.5 text-[11px] text-zinc-500">
                <IdentifierLine label="Payment record" value={p.paymentId ?? p.id} />
                {p.transactionId && <IdentifierLine label="Paymob transaction" value={p.transactionId} />}
                {p.paymobOrderId && <IdentifierLine label="Paymob order" value={p.paymobOrderId} />}
                {p.invoiceId && <IdentifierLine label="Invoice" value={p.invoiceId} />}
              </div>
              {p.refundOfId && (
                <p className="mt-1 text-[11px] text-blue-700">Refund of payment {p.refundOfId}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function IdentifierLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="shrink-0">{label}</span>
      <CopyableId value={value} />
    </div>
  );
}

function ProgressTab({ e }: { e: Enrollment }) {
  const progress = progressOf(e);

  return (
    <div role="tabpanel" id="panel-progress" aria-labelledby="tab-progress" className="space-y-6">
      <div className="rounded-lg border border-zinc-100 p-4">
        {progress.state === "unavailable" ? (
          <p className="text-sm text-zinc-500">
            Progress cannot be shown because this course has no lesson count.
          </p>
        ) : (
          <>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-3xl font-semibold tracking-tight text-zinc-900">
                  {progress.pct}%
                </p>
                <p className="text-xs text-zinc-500">
                  {progress.completed} of {progress.total} lessons completed
                </p>
              </div>
              {progress.state === "completed" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Completed
                </span>
              )}
              {progress.state === "not_started" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600">
                  Not started
                </span>
              )}
            </div>
            <ProgressBar pct={progress.pct} className="mt-4 h-2" />
          </>
        )}
      </div>

      {progress.state !== "unavailable" && (
        <div>
          <SectionLabel>Lessons</SectionLabel>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <StatTile label="Completed" value={progress.completed} />
            <StatTile label="Remaining" value={progress.total - progress.completed} />
            <StatTile label="Total" value={progress.total} />
          </div>
        </div>
      )}
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-zinc-100 p-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 font-semibold text-zinc-900">{value}</p>
    </div>
  );
}

/* ============================================================================
 * 13. PAYMENT VERIFICATION
 * ==========================================================================*/

/**
 * Verification contract: the value passed as the second argument is the
 * payment record's `paymentId`, taken from the DTO's payment `id`. The backend
 * route defines whether that is an internal payment-record ID or a Paymob
 * reference. This must be confirmed against the verify route before release.
 */
function PaymentVerificationSheet({
  enrollment: e,
  open,
  onOpenChange,
  onVerified,
}: {
  enrollment: Enrollment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: (record: VerificationRecord) => void;
}) {
  const choices = verifiablePayments(e);
  const [selectedId, setSelectedId] = React.useState<string>(
    choices[0]?.paymentId ?? "",
  );
  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<VerificationRecord | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const selected = choices.find((p) => p.paymentId === selectedId) ?? null;
  const canVerify = Boolean(selected?.paymentId) && !loading;

  const runVerification = async () => {
    if (!selected?.paymentId) {
      return;
    }
    setLoading(true);
    setResult(null);
    setErrorMessage(null);
    try {
      const response = await verifyEnrollmentPayment(e.id, selected.paymentId);
      const record: VerificationRecord = {
        status: response.status,
        verifiedAt: response.verifiedAt ?? new Date().toISOString(),
        reason: response.reason,
        message: response.message,
        expectedAmountMinor: response.expectedAmountMinor,
        actualAmountMinor: response.actualAmountMinor,
        expectedCurrency: response.expectedCurrency,
        actualCurrency: response.actualCurrency,
        alreadyVerified: response.alreadyVerified,
        confirmedAmountMinor: response.confirmedAmountMinor,
        confirmedCurrency: response.confirmedCurrency,
        refundedAmountMinor: response.refundedAmountMinor,
        transactionId: response.transactionId,
        orderId: response.orderId,
        transactionDate: response.transactionDate ?? undefined,
      };
      setResult(record);
      onVerified(record);
    } catch (error: unknown) {
      setErrorMessage(messageOf(error, "Paymob verification is unavailable right now."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Verify payment"
      description="Check a recorded payment against Paymob before relying on it."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={runVerification} disabled={!canVerify}>
            {loading ? (
              <>
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Verifying…
              </>
            ) : (
              <>
                <ShieldCheck className="mr-1.5 h-4 w-4" /> {result ? "Verify again" : "Verify with Paymob"}
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-zinc-100 p-3.5">
          <p className="text-sm font-medium text-zinc-900">{e.student.name}</p>
          <p className="text-xs text-zinc-500">{e.course.name}</p>
          <div className="mt-3 divide-y divide-zinc-100">
            <FieldRow label="Enrollment ID" value={<CopyableId value={e.id} />} />
            <FieldRow label="Enrollment price" value={formatMoney(e.amountMinor, e.currency)} />
            <FieldRow
              label="Last verification"
              value={
                e.lastVerification
                  ? `${VERIFICATION_RESULT_CONFIG[e.lastVerification.status].label} · ${timeAgo(e.lastVerification.verifiedAt)}`
                  : "Never verified"
              }
            />
          </div>
        </div>

        {choices.length === 0 ? (
          <InlineNotice tone="info" title="Verification unavailable">
            This enrollment has no saved Paymob reference, so there is nothing to verify.
          </InlineNotice>
        ) : (
          <div>
            <SectionLabel>Payment to verify</SectionLabel>
            <Select value={selectedId} onValueChange={(v: string) => {
              setSelectedId(v);
              setResult(null);
              setErrorMessage(null);
            }}>
              <SelectTrigger className="h-auto min-h-9 py-2" aria-label="Payment to verify">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {choices.map((p) => (
                  <SelectItem key={p.paymentId ?? p.id} value={p.paymentId ?? ""}>
                    {`${formatMoney(p.amountMinor, p.currency)} · ${formatDate(p.date)} · ${
                      PAYMENT_TX_CONFIG[p.status].label
                    }`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selected && (
              <div className="mt-3 divide-y divide-zinc-100 rounded-lg border border-zinc-100 px-3.5">
                <FieldRow
                  label="Recorded amount"
                  value={formatMoney(selected.amountMinor, selected.currency)}
                />
                <FieldRow label="Currency" value={selected.currency} />
                <FieldRow label="Recorded status" value={<PaymentTxBadge status={selected.status} />} />
                <FieldRow label="Recorded date" value={formatDate(selected.date, true)} />
                <FieldRow label="Payment record ID" value={<CopyableId value={selected.paymentId ?? selected.id} />} />
                {selected.transactionId && (
                  <FieldRow label="Paymob transaction ID" value={<CopyableId value={selected.transactionId} />} />
                )}
                {selected.paymobOrderId && (
                  <FieldRow label="Paymob order ID" value={<CopyableId value={selected.paymobOrderId} />} />
                )}
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-zinc-100 py-10">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
            <p className="text-sm text-zinc-500">Contacting Paymob to confirm this payment…</p>
          </div>
        )}

        {errorMessage && !loading && (
          <InlineNotice tone="error" title="Verification failed" action={
            <Button variant="outline" size="sm" onClick={runVerification} disabled={!canVerify}>
              Retry
            </Button>
          }>
            {errorMessage}
          </InlineNotice>
        )}

        {result && !loading && <VerificationResult result={result} enrollment={e} />}
      </div>
    </ResponsiveSheet>
  );
}

function VerificationResult({
  result,
  enrollment: e,
}: {
  result: VerificationRecord;
  enrollment: Enrollment;
}) {
  const cfg = VERIFICATION_RESULT_CONFIG[result.status];
  const Icon = cfg.icon;
  return (
    <div className={cn("rounded-lg border p-4", cfg.border, cfg.bg)} role="status">
      <div className={cn("flex items-center gap-2 text-sm font-semibold", cfg.text)}>
        <Icon className="h-4 w-4" />
        {cfg.label}
      </div>

      {result.status === "verified" && (
        <div className="mt-3 divide-y divide-black/5 text-sm">
          {result.alreadyVerified && (
            <p className="pb-2 text-xs text-emerald-800">
              This payment was already recorded as successful. Nothing was processed twice.
            </p>
          )}
          {result.confirmedAmountMinor !== undefined && result.confirmedCurrency && (
            <FieldRow
              label="Confirmed amount"
              value={formatMoney(result.confirmedAmountMinor, result.confirmedCurrency)}
            />
          )}
          {result.transactionId && (
            <FieldRow label="Transaction ID" value={<CopyableId value={result.transactionId} />} />
          )}
          {result.orderId && (
            <FieldRow label="Paymob order ID" value={<CopyableId value={result.orderId} />} />
          )}
          <FieldRow label="Transaction date" value={formatDate(result.transactionDate, true)} />
          <FieldRow label="Verified at" value={formatDate(result.verifiedAt, true)} />
        </div>
      )}

      {result.status === "mismatch" && (
        <div className="mt-3 space-y-2 text-sm">
          {result.reason === "amount" &&
            result.expectedAmountMinor !== undefined &&
            result.actualAmountMinor !== undefined && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md bg-white/60 p-2.5">
                  <p className="text-[11px] text-zinc-500">Expected</p>
                  <p className="font-semibold text-zinc-900">
                    {formatMoney(result.expectedAmountMinor, result.expectedCurrency ?? e.currency)}
                  </p>
                </div>
                <div className="rounded-md bg-white/60 p-2.5">
                  <p className="text-[11px] text-zinc-500">Returned by Paymob</p>
                  <p className="font-semibold text-amber-700">
                    {formatMoney(result.actualAmountMinor, result.actualCurrency ?? e.currency)}
                  </p>
                </div>
              </div>
            )}
          {result.reason === "currency" && (
            <p className="text-amber-800">
              Currency mismatch: expected {result.expectedCurrency ?? e.currency}, received{" "}
              {result.actualCurrency ?? "unknown"}.
            </p>
          )}
          {result.reason !== "amount" && result.reason !== "currency" && (
            <p className="text-amber-800">
              Paymob references or merchant details do not match this payment record.
            </p>
          )}
          <p className="pt-1 text-xs text-amber-800">
            Review before treating this payment as settled.
          </p>
        </div>
      )}

      {result.status === "pending" && (
        <p className="mt-2 text-xs text-amber-800">
          Paymob has not confirmed this transaction yet. Try again shortly.
        </p>
      )}
      {result.status === "not_found" && (
        <p className="mt-2 text-xs text-zinc-600">
          No matching transaction was found on Paymob for this payment.
        </p>
      )}
      {result.status === "failed" && (
        <p className="mt-2 text-xs text-red-800">
          Paymob reports this transaction as failed. Do not treat this payment as received.
        </p>
      )}
      {result.status === "refunded" && (
        <p className="mt-2 text-xs text-blue-800">Paymob confirms this payment was refunded.</p>
      )}
      {result.status === "partially_refunded" && (
        <div className="mt-2 text-xs text-blue-800">
          <p>Paymob confirms a partial refund.</p>
          {result.refundedAmountMinor !== undefined && (
            <p>Refunded: {formatMoney(result.refundedAmountMinor, e.currency)}</p>
          )}
        </div>
      )}
      {result.status === "unavailable" && (
        <p className="mt-2 text-xs text-zinc-600">
          {result.message ?? "Could not reach Paymob's verification service. Try again shortly."}
        </p>
      )}
    </div>
  );
}

/* ============================================================================
 * 14. REVOKE COURSE ACCESS
 * ==========================================================================*/

const OTHER_REASON_MIN = 10;
const OTHER_REASON_MAX = 300;

/**
 * Revokes course access only. It does not cancel the subscription, issue a
 * refund, or change payment status. The name field is only a completeness
 * check on the client. The backend verifies the typed name against the
 * signed-in administrator before revoking.
 */
function RevokeEnrollmentSheet({
  enrollment: e,
  open,
  onOpenChange,
  onRevoked,
}: {
  enrollment: Enrollment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoked: (result: { accessRevokedAt: string; revocation: RevocationInfo }) => void;
}) {
  const [reason, setReason] = React.useState<string>("");
  const [otherText, setOtherText] = React.useState("");
  const [note, setNote] = React.useState("");
  const [confirmName, setConfirmName] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const isOther = reason === "other";
  const otherTrimmed = otherText.trim();
  const otherValid =
    !isOther || (otherTrimmed.length >= OTHER_REASON_MIN && otherTrimmed.length <= OTHER_REASON_MAX);
  const nameValid = confirmName.trim().length >= 2;
  const canSubmit = Boolean(reason) && otherValid && nameValid && !submitting;

  const handleConfirm = async () => {
    if (!canSubmit || submitting) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      // Fields that do not apply to the chosen reason are sent as null, so a
      // stale value from another reason can never be submitted.
      const result = await revokeEnrollmentAccess(e.id, {
        reason: REVOCATION_REASON_CODE[reason],
        otherReason: isOther ? otherTrimmed : null,
        note: isOther ? note.trim() || null : note.trim() || null,
        confirmationName: confirmName.trim(),
      });
      onRevoked({
        accessRevokedAt: result.revokedAt,
        revocation: {
          reason: result.revocation.reason,
          reasonLabel:
            REVOCATION_REASONS.find((r) => r.value === reason)?.label ?? reason,
          note: result.revocation.note ?? undefined,
          revokedBy: result.revocation.revokedBy,
          revokedAt: result.revocation.revokedAt,
        },
      });
    } catch (error: unknown) {
      setErrorMessage(
        messageOf(error, "Access could not be revoked. Nothing has changed. Try again."),
      );
      setSubmitting(false);
    }
  };

  const reasonLabel = REVOCATION_REASONS.find((r) => r.value === reason)?.label;

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(o) => {
        if (!submitting) {
          onOpenChange(o);
        }
      }}
      title="Revoke course access"
      description="The student loses access to this course immediately."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={!canSubmit}>
            {submitting ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Revoking…
              </>
            ) : (
              <>
                <Ban className="mr-1.5 h-3.5 w-3.5" /> Revoke access
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <InlineNotice tone="warning" title="Billing and payments are not changed">
          Revoking access does not cancel the subscription, issue a refund, or change any payment record. Handle those separately if needed.
        </InlineNotice>

        <div>
          <SectionLabel>Enrollment</SectionLabel>
          <div className="rounded-lg border border-zinc-100 p-3.5">
            <p className="text-sm font-medium text-zinc-900">{e.student.name}</p>
            <p className="text-xs text-zinc-500">{e.student.email}</p>
            <div className="mt-3 divide-y divide-zinc-100">
              <FieldRow label="Course" value={e.course.name} />
              <FieldRow label="Enrollment ID" value={e.id} />
              <FieldRow label="Enrollment status" value={<StatusBadge status={e.status} />} />
              <FieldRow label="Current access" value={e.accessRevokedAt ? "Already revoked" : "Active"} />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="revoke-reason" className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Reason
          </label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger id="revoke-reason" className="w-full">
              <SelectValue placeholder="Select a reason" />
            </SelectTrigger>
            <SelectContent>
              {REVOCATION_REASONS.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {isOther && (
          <div>
            <label htmlFor="revoke-other" className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Describe the reason
            </label>
            <Textarea
              id="revoke-other"
              value={otherText}
              onChange={(ev: React.ChangeEvent<HTMLTextAreaElement>) =>
                setOtherText(ev.target.value.slice(0, OTHER_REASON_MAX))
              }
              placeholder="Describe why access is being revoked…"
              rows={3}
              aria-describedby="revoke-other-help"
              aria-invalid={!otherValid}
            />
            <p id="revoke-other-help" className="mt-1 text-[11px] text-zinc-500">
              {otherTrimmed.length < OTHER_REASON_MIN
                ? `At least ${OTHER_REASON_MIN} characters required. `
                : ""}
              {otherText.length}/{OTHER_REASON_MAX}
            </p>
          </div>
        )}

        <div>
          <label htmlFor="revoke-note" className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Internal note (optional)
          </label>
          <Textarea
            id="revoke-note"
            value={note}
            onChange={(ev: React.ChangeEvent<HTMLTextAreaElement>) => setNote(ev.target.value)}
            placeholder="Context for the administrative history…"
            rows={2}
          />
        </div>

        <div>
          <label htmlFor="revoke-name" className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Your full name
          </label>
          <Input
            id="revoke-name"
            value={confirmName}
            onChange={(ev: React.ChangeEvent<HTMLInputElement>) => setConfirmName(ev.target.value)}
            placeholder="Type your full name to continue"
            autoComplete="off"
            aria-describedby="revoke-name-help"
          />
          <p id="revoke-name-help" className="mt-1 text-[11px] text-zinc-500">
            The server checks this against your administrator account before anything is revoked.
          </p>
        </div>

        {reason && nameValid && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <SectionLabel>Summary</SectionLabel>
            <div className="space-y-1 text-xs text-zinc-600">
              <p>
                <span className="font-medium text-zinc-800">{e.student.name}</span> will lose access to{" "}
                <span className="font-medium text-zinc-800">{e.course.name}</span>.
              </p>
              <p>Reason: <span className="font-medium text-zinc-800">{reasonLabel}</span></p>
              {isOther && otherTrimmed && <p>Details: {otherTrimmed}</p>}
              {note.trim() && <p>Internal note: {note.trim()}</p>}
              <p>Billing and refunds: unchanged.</p>
            </div>
          </div>
        )}

        {errorMessage && (
          <InlineNotice tone="error" title="Revocation failed">
            {errorMessage}
          </InlineNotice>
        )}
      </div>
    </ResponsiveSheet>
  );
}
