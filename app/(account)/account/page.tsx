"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { toast } from "sonner";
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock3,
  CreditCard,
  GraduationCap,
  Info,
  Loader2,
  LogOut,
  Mail,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  UserRound,
  Wallet,
  XCircle,
} from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
} from "@/components/ui/drawer";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

type Grade = `grade-${7 | 8 | 9 | 10 | 11 | 12}`;
type EducationSystem = "general" | "azhar";
type EnrollmentStatus =
  | "pending_payment"
  | "active"
  | "past_due"
  | "expired"
  | "cancelled"
  | "suspended";
type InvoiceStatus = "open" | "paid" | "overdue" | "void";

type AccountUser = {
  _id: string;
  name: string;
  email: string;
  avatar: string;
  grade: Grade | null;
  educationSystem: EducationSystem | null;
  createdAt: string | null;
};

type EnrollmentInvoice = {
  status: InvoiceStatus;
  amountMinor: number;
  currency: "EGP";
  dueAt: string | null;
  paidAt: string | null;
};

type AccountEnrollment = {
  _id: string;
  status: EnrollmentStatus;
  billingType: "recurring" | "manual";
  paymentMethod: "card" | "wallet";
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBillingAt: string | null;
  cancelAtPeriodEnd: boolean;
  course: {
    _id: string;
    title: string;
    thumbnail: string | null;
  } | null;
  latestInvoice: EnrollmentInvoice | null;
};

type AccountData = {
  user: AccountUser;
  availableAvatars: string[];
  enrollments: AccountEnrollment[];
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "S";
}

function formatGrade(grade: Grade | null): string {
  if (!grade) return "Not set";
  const number = Number(grade.replace("grade-", ""));
  if (!Number.isInteger(number)) return "Not set";
  const lastTwo = number % 100;
  const suffix =
    lastTwo >= 11 && lastTwo <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[
          number % 10
        ] ?? "th");
  return `${number}${suffix} Grade`;
}

function formatEducationSystem(system: EducationSystem | null): string {
  if (system === "azhar") return "Al-Azhar";
  if (system === "general") return "General Education";
  return "Not set";
}

function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-EG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatMoney(amountMinor: number, currency: string): string {
  if (!Number.isFinite(amountMinor)) return "—";
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: currency || "EGP",
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

async function readApiResponse(
  response: Response,
  fallback: string,
): Promise<Record<string, unknown>> {
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : fallback;

    throw new Error(message);
  }

  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

function validateName(value: string): string | null {
  const clean = value.trim();
  if (!clean) return "Your name is required.";
  if (clean.length < 2) return "Use at least 2 characters.";
  if (clean.length > 32) return "Your name must be 32 characters or fewer.";
  if (/[\u0000-\u001F\u007F]/.test(clean)) return "Use valid name characters.";
  return null;
}

const ENROLLMENT_STATUS: Record<
  EnrollmentStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  active: {
    label: "Active",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    icon: CheckCircle2,
  },
  pending_payment: {
    label: "Payment pending",
    className: "bg-amber-50 text-amber-700 ring-amber-100",
    icon: Clock3,
  },
  past_due: {
    label: "Past due",
    className: "bg-amber-50 text-amber-700 ring-amber-100",
    icon: AlertCircle,
  },
  suspended: {
    label: "Access paused",
    className: "bg-orange-50 text-orange-700 ring-orange-100",
    icon: AlertCircle,
  },
  expired: {
    label: "Expired",
    className: "bg-zinc-100 text-zinc-600 ring-zinc-200",
    icon: XCircle,
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-zinc-100 text-zinc-600 ring-zinc-200",
    icon: XCircle,
  },
};

const INVOICE_STATUS: Record<
  InvoiceStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Open",
    className: "bg-amber-50 text-amber-700 ring-amber-100",
  },
  paid: {
    label: "Paid",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  },
  overdue: {
    label: "Overdue",
    className: "bg-red-50 text-red-700 ring-red-100",
  },
  void: {
    label: "Voided",
    className: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  },
};

function SectionHeading({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-xs font-semibold uppercase tracking-[0.13em] text-zinc-400">
        {children}
      </h2>
      {action}
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3.5 py-3.5">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-50 text-zinc-400">
        <Icon className="size-4" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-zinc-400">{label}</p>
        <p className="mt-0.5 truncate text-sm font-medium text-zinc-800">
          {value}
        </p>
      </div>
      {detail ? (
        <span className="shrink-0 text-xs text-zinc-400">{detail}</span>
      ) : null}
    </div>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="flex min-w-0 items-center gap-2 text-zinc-500">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span>{label}</span>
      </span>
      <span className="text-right font-medium text-zinc-800">{value}</span>
    </div>
  );
}

function EnrollmentPanel({ enrollment }: { enrollment: AccountEnrollment }) {
  const status = ENROLLMENT_STATUS[enrollment.status];
  const StatusIcon = status.icon;
  const isRecurringCard =
    enrollment.paymentMethod === "card" &&
    enrollment.billingType === "recurring";
  const isActive = enrollment.status === "active";

  const periodEnd = formatDate(enrollment.currentPeriodEnd);
  const nextBilling = formatDate(enrollment.nextBillingAt);
  const invoiceIsUnpaid =
    enrollment.latestInvoice?.status === "open" ||
    enrollment.latestInvoice?.status === "overdue";
  const invoiceDue = invoiceIsUnpaid
    ? formatDate(enrollment.latestInvoice?.dueAt)
    : null;

  let dateLabel: string | null = null;
  let dateValue: string | null = null;

  if (isActive && enrollment.cancelAtPeriodEnd) {
    dateLabel = "Access until";
    dateValue = periodEnd;
  } else if (isActive && isRecurringCard) {
    dateLabel = "Next card billing";
    dateValue = nextBilling;
  } else if (isActive && enrollment.billingType === "manual") {
    dateLabel = "Next payment due";
    dateValue = invoiceDue ?? nextBilling;
  } else if (isActive && periodEnd) {
    dateLabel = "Current access until";
    dateValue = periodEnd;
  }

  const paymentMethodLabel =
    enrollment.paymentMethod === "card" ? "Card" : "Mobile wallet";
  const renewalLabel = isRecurringCard ? "Automatic" : "Manual";

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-200/80 bg-white">
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-1 text-xs text-zinc-400">Enrolled course</p>
            <h3 className="truncate text-sm font-semibold text-zinc-900">
              {enrollment.course?.title ?? "Course access"}
            </h3>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
              status.className,
            )}
          >
            <StatusIcon className="size-3" aria-hidden />
            {status.label}
          </span>
        </div>

        <Separator className="bg-zinc-100" />

        <div className="space-y-3">
          <DetailRow
            icon={enrollment.paymentMethod === "card" ? CreditCard : Wallet}
            label="Payment method"
            value={paymentMethodLabel}
          />
          <DetailRow icon={RefreshCw} label="Renewal" value={renewalLabel} />
          {dateLabel && dateValue ? (
            <DetailRow
              icon={CalendarDays}
              label={dateLabel}
              value={dateValue}
            />
          ) : null}
          {enrollment.latestInvoice ? (
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-sm text-zinc-500">
                <Info className="size-3.5" aria-hidden />
                Latest invoice
              </span>
              <span className="text-right text-xs font-medium text-zinc-700">
                {formatMoney(
                  enrollment.latestInvoice.amountMinor,
                  enrollment.latestInvoice.currency,
                )}
                <span
                  className={cn(
                    "ml-2 inline-flex rounded-full px-2 py-0.5 ring-1 ring-inset",
                    INVOICE_STATUS[enrollment.latestInvoice.status].className,
                  )}
                >
                  {INVOICE_STATUS[enrollment.latestInvoice.status].label}
                </span>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="border-t border-zinc-100 bg-zinc-50/70 px-5 py-3">
        {enrollment.cancelAtPeriodEnd && isActive ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-700">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {periodEnd
              ? `Your access is scheduled to end on ${periodEnd}. This enrollment will not renew.`
              : "This enrollment is set not to renew at the end of its current period."}
          </p>
        ) : isRecurringCard && isActive ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
            <CheckCircle2
              className="mt-0.5 size-3.5 shrink-0 text-emerald-600"
              aria-hidden
            />
            Card billing is set to renew automatically.
          </p>
        ) : enrollment.billingType === "manual" && isActive ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-zinc-500">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Renewal is manual. You will need to complete the next payment when
            its invoice is due.
          </p>
        ) : enrollment.status === "pending_payment" ? (
          <p className="text-xs leading-relaxed text-amber-700">
            Payment has not been completed, so course access may not be
            available yet.
          </p>
        ) : enrollment.status === "past_due" ||
          enrollment.status === "suspended" ? (
          <p className="text-xs leading-relaxed text-amber-700">
            There is a payment issue associated with this enrollment. Check the
            latest invoice or contact support.
          </p>
        ) : enrollment.status === "cancelled" ? (
          <p className="text-xs leading-relaxed text-zinc-500">
            This enrollment has been cancelled and will not renew.
          </p>
        ) : enrollment.status === "expired" ? (
          <p className="text-xs leading-relaxed text-zinc-500">
            The access period for this enrollment has ended.
          </p>
        ) : (
          <p className="text-xs leading-relaxed text-zinc-500">
            Billing details are shown from your enrollment and latest invoice.
          </p>
        )}
      </div>
    </article>
  );
}

function EditProfileSheet({
  open,
  onOpenChange,
  user,
  avatars,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: AccountUser;
  avatars: string[];
  onSaved: (user: AccountUser) => void;
}) {
  const [name, setName] = useState(user.name);
  const [avatar, setAvatar] = useState(user.avatar);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      React.startTransition(() => {
        setName(user.name);
        setAvatar(user.avatar);
        setNameError(null);
      });
    }
  }, [open, user]);

  async function handleSave() {
    const error = validateName(name);
    if (error) {
      setNameError(error);
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), avatar }),
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Your profile could not be saved.";
        throw new Error(message);
      }

      if (
        typeof payload !== "object" ||
        payload === null ||
        !("user" in payload) ||
        typeof payload.user !== "object" ||
        payload.user === null
      ) {
        throw new Error("The server returned an invalid profile response.");
      }

      onSaved(payload.user as AccountUser);
      toast.success("Your personal information has been updated.");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  const displayName = name.trim() || user.name;

  return (
    <Sheet open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-zinc-100 px-6 py-5 text-left">
          <SheetTitle className="text-base font-semibold text-zinc-900">
            Edit personal information
          </SheetTitle>
          <SheetDescription className="text-sm leading-relaxed text-zinc-500">
            Update your display name or choose another profile avatar. Your
            academic details and email are protected.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          <div>
            <p className="mb-3 text-xs font-medium text-zinc-500">
              Profile avatar
            </p>
            <div className="flex flex-wrap gap-3">
              {avatars.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setAvatar(option)}
                  aria-label={`Select profile avatar ${avatars.indexOf(option) + 1}`}
                  aria-pressed={avatar === option}
                  className={cn(
                    "rounded-full p-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2",
                    avatar === option
                      ? "ring-2 ring-zinc-900 ring-offset-2"
                      : "hover:bg-zinc-100",
                  )}
                >
                  <Avatar className="size-12 border border-zinc-200">
                    <AvatarImage src={option} alt="" />
                    <AvatarFallback className="bg-zinc-100 text-xs text-zinc-500">
                      {initials(displayName)}
                    </AvatarFallback>
                  </Avatar>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-zinc-400">
              Choose one of the available CrestInEnglish avatars.
            </p>
          </div>

          <Separator className="bg-zinc-100" />

          <div>
            <Label
              htmlFor="account-edit-name"
              className="mb-2 block text-xs font-medium text-zinc-500"
            >
              Full name
            </Label>
            <Input
              id="account-edit-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(validateName(event.target.value));
              }}
              onBlur={() => setNameError(validateName(name))}
              maxLength={32}
              autoComplete="name"
              disabled={saving}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? "account-name-error" : undefined}
              className={cn(
                "h-11",
                nameError && "border-red-300 focus-visible:ring-red-200",
              )}
            />
            {nameError ? (
              <p
                id="account-name-error"
                role="alert"
                className="mt-1.5 text-xs text-red-600"
              >
                {nameError}
              </p>
            ) : null}
            <p className="mt-1.5 text-right text-xs text-zinc-400">
              {name.trim().length}/32
            </p>
          </div>

          <Separator className="bg-zinc-100" />

          <div className="space-y-5">
            <p className="text-xs font-medium text-zinc-400">
              Managed securely
            </p>
            <div className="flex items-start gap-3">
              <Mail
                className="mt-0.5 size-4 shrink-0 text-zinc-400"
                aria-hidden
              />
              <div className="min-w-0">
                <p className="text-xs text-zinc-400">Email address</p>
                <p className="break-all text-sm font-medium text-zinc-700">
                  {user.email}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Email changes require a separate verified identity-change
                  process.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <GraduationCap
                className="mt-0.5 size-4 shrink-0 text-zinc-400"
                aria-hidden
              />
              <div>
                <p className="text-xs text-zinc-400">Academic profile</p>
                <p className="text-sm font-medium text-zinc-700">
                  {formatGrade(user.grade)} ·{" "}
                  {formatEducationSystem(user.educationSystem)}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Grade and education-system changes can affect course
                  eligibility and require review.
                </p>
              </div>
            </div>
          </div>
        </div>

        <SheetFooter className="flex-row border-t border-zinc-100 px-6 py-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="h-10 flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || !avatars.includes(avatar)}
            className="h-10 flex-1 bg-zinc-900 text-white hover:bg-zinc-800"
          >
            {saving ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                Saving…
              </>
            ) : (
              "Save changes"
            )}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const OTP_LENGTH = 6;

function joinWithAnd(items: string[]) {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function ChangePasswordSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<"password" | "otp">("password");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpDigits, setOtpDigits] = useState<string[]>(
    Array(OTP_LENGTH).fill(""),
  );
  const [busy, setBusy] = useState<"request" | "verify" | "resend" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [isMobile, setIsMobile] = useState(false);

  const otp = otpDigits.join("");
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 767px)");

    const updateScreenSize = () => setIsMobile(mediaQuery.matches);

    updateScreenSize();
    mediaQuery.addEventListener("change", updateScreenSize);

    return () => mediaQuery.removeEventListener("change", updateScreenSize);
  }, []);

  useEffect(() => {
    if (!open) return;

    React.startTransition(() => {
      setStage("password");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setOtpDigits(Array(OTP_LENGTH).fill(""));
      setBusy(null);
      setError(null);
      setResendSeconds(0);
    });
  }, [open]);

  useEffect(() => {
    if (!open || stage !== "otp" || resendSeconds <= 0) return;

    const timer = window.setTimeout(() => {
      setResendSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [open, stage, resendSeconds]);

  async function handleRequest() {
    setError(null);

    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Your new passwords do not match.");
      return;
    }

    setBusy("request");

    try {
      const response = await fetch("/api/account/change-password/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });

      await readApiResponse(response, "Unable to start the password change.");

      setStage("otp");
      setOtpDigits(Array(OTP_LENGTH).fill(""));
      setResendSeconds(60);
      toast.success("Verification code sent to your email.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to start the password change.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleVerify() {
    if (otp.length !== OTP_LENGTH) {
      setError("Enter the six-digit verification code.");
      return;
    }

    setBusy("verify");
    setError(null);

    try {
      const response = await fetch("/api/account/change-password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp }),
      });

      await readApiResponse(response, "Unable to verify the code.");

      toast.success("Your password has been changed successfully.");

      // Password change increments sessionVersion, invalidating existing
      // sessions. Sign out and send the user to sign in again.
      try {
        await signOut({ callbackUrl: "/sign-in" });
      } catch {
        router.replace("/sign-in");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to verify the code. Please try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleResend() {
    if (resendSeconds > 0 || busy) return;

    setBusy("resend");
    setError(null);

    try {
      const response = await fetch("/api/account/change-password/resend", {
        method: "POST",
      });

      await readApiResponse(
        response,
        "Unable to resend the verification code.",
      );

      setOtpDigits(Array(OTP_LENGTH).fill(""));
      otpRefs.current[0]?.focus();
      setResendSeconds(60);
      toast.success("A new verification code has been sent.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to resend the verification code.",
      );
    } finally {
      setBusy(null);
    }
  }

  function handleOtpChange(index: number, rawValue: string) {
    const digit = rawValue.replace(/\D/g, "").slice(-1);

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });

    if (digit && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(
    index: number,
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === "Backspace" && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH);
    if (!pasted) return;

    event.preventDefault();
    setOtpDigits(Array.from({ length: OTP_LENGTH }, (_, i) => pasted[i] ?? ""));
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  }

  const isBusy = busy !== null;

  const requirements = [
    { met: newPassword.length >= 8, hint: "8 or more characters" },
    { met: /[A-Z]/.test(newPassword), hint: "an uppercase letter" },
    { met: /[a-z]/.test(newPassword), hint: "a lowercase letter" },
    { met: /[0-9]/.test(newPassword), hint: "a number" },
    { met: /[^A-Za-z0-9\s]/.test(newPassword), hint: "a special character" },
  ];

  const metCount = requirements.filter((item) => item.met).length;
  const passwordReady = metCount === requirements.length;
  const passwordsMatch =
    confirmPassword.length > 0 && newPassword === confirmPassword;

  const missingHint = joinWithAnd(
    requirements.filter((item) => !item.met).map((item) => item.hint),
  );

  const canContinue =
    !isBusy && Boolean(currentPassword) && passwordReady && passwordsMatch;
  const canVerify = !isBusy && otp.length === OTP_LENGTH;

  // --- Body -----------------------------------------------------------------

  const formContent = (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 px-4">
      {stage === "password" ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label
              htmlFor="change-current-password"
              className="text-[13px] text-zinc-600"
            >
              Current password
            </Label>
            <input
              id="change-current-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your current password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={isBusy}
              required
              maxLength={128}
              className="w-full p-2.5 outline-none rounded-md border border-solid border-zinc-400 transition-all ease-in-out duration-200 focus:border-black! text-sm "
            />
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="change-new-password"
              className="text-[13px] font-medium text-zinc-700"
            >
              New password
            </Label>
            <input
              id="change-new-password"
              type="password"
              autoComplete="new-password"
              placeholder="Create a new password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={isBusy}
              required
              minLength={8}
              maxLength={128}
              className="w-full p-2.5 outline-none rounded-md border border-solid border-zinc-400 transition-all ease-in-out duration-200 focus:border-black! text-sm "
            />

            {newPassword.length > 0 ? (
              <p className="text-xs text-zinc-500">
                {passwordReady ? (
                  <span className="font-normal text-zinc-800 flex items-center gap-1 flex-row">
                    <CheckCircle2 fill="black" size={20} stroke="white" /> Hmm,
                    Nice Password
                  </span>
                ) : (
                  <>Still needs {missingHint}.</>
                )}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="change-confirm-password"
              className="text-[13px] font-medium text-zinc-700"
            >
              Confirm new password
            </Label>
            <input
              id="change-confirm-password"
              type="password"
              autoComplete="new-password"
              placeholder="Enter your new password again"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={isBusy}
              required
              maxLength={128}
              aria-invalid={confirmPassword.length > 0 && !passwordsMatch}
              className={cn(
                "w-full p-2.5 outline-none rounded-md border border-solid border-zinc-400 transition-all ease-in-out duration-200 focus:border-black! text-sm ",
                confirmPassword.length > 0 && !passwordsMatch
                  ? "border-red-300 focus-visible:ring-red-100"
                  : "border-zinc-200 focus-visible:border-zinc-400 focus-visible:ring-zinc-200",
              )}
            />
            {confirmPassword.length > 0 && !passwordsMatch ? (
              <p className="text-[12px] text-zinc-600">
                Your passwords don&apos;t match yet.
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-center gap-2 sm:gap-2.5">
            {otpDigits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  otpRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                maxLength={1}
                value={digit}
                onChange={(event) => handleOtpChange(index, event.target.value)}
                onKeyDown={(event) => handleOtpKeyDown(index, event)}
                onPaste={handleOtpPaste}
                disabled={isBusy}
                aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                className="h-14 w-11 rounded-2xl border border-zinc-200 bg-white text-center text-xl font-semibold text-zinc-900 shadow-sm outline-none transition focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-zinc-50 sm:w-12"
              />
            ))}
          </div>

          <div className="flex items-center justify-center gap-4 text-[12px] text-zinc-400">
            <span className="flex items-center gap-1">
              <Clock3 className="size-3.5" />
              Expires in 10 minutes
            </span>
          </div>

          <div className="flex flex-row justify-between items-center gap-1.5 border-t border-zinc-100 pt-5">
            <p className="text-[12px] text-zinc-400">Didn&apos;t get a code?</p>
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={isBusy || resendSeconds > 0}
              className={`text-sm ${busy === "resend" ? "text-zinc-500 disabled:cursor-not-allowed flex items-center gap-2 flex-row " : "underline text-black"}`}
            >
              {busy === "resend" ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Sending new code…
                </>
              ) : resendSeconds > 0 ? (
                `Resend available in ${resendSeconds}s`
              ) : (
                "Send a new code"
              )}
            </button>
          </div>
        </div>
      )}

      {error ? (
        <div
          role="alert"
          aria-live="polite"
          className="mt-5 flex items-start gap-2.5 rounded-2xl border border-red-100 bg-red-50/70 px-3.5 py-3 text-[12px] leading-relaxed text-red-700"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );

  // --- Footer -----------------------------------------------------------------

  const footerContent = (
    <div className="space-y-2 border-t border-zinc-100 bg-white px-6 w-full pb-[max(1rem,env(safe-area-inset-bottom))] pt-5 sm:px-8">
      {stage === "password" ? (
        <button
          onClick={() => void handleRequest()}
          disabled={!canContinue}
          className="bg-black disabled:bg-black/50 disabled:cursor-not-allowed font-medium flex items-center flex-row gap-2 text-white w-full py-2 rounded cursor-pointer text-center justify-center transition-all duration-150 hover:bg-black/80 px-3"
        >
          {busy === "request" ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Sending code…
            </>
          ) : (
            "Continue"
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleVerify()}
          disabled={!canVerify}
          className="bg-black disabled:bg-black/50 disabled:cursor-not-allowed font-medium flex text-center justify-center flex-row items-center gap-2 text-white w-full py-2 rounded cursor-pointer transition-all duration-150 hover:bg-black/80 px-3"
        >
          {busy === "verify" ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Verifying…
            </>
          ) : (
            "Verify and change"
          )}
        </button>
      )}

      <Button
        type="button"
        variant="ghost"
        onClick={() => onOpenChange(false)}
        disabled={isBusy}
        className="h-11 w-full rounded-full text-[14px] font-medium text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
      >
        Cancel
      </Button>
    </div>
  );

  if (isMobile) {
    return (
      <Drawer
        open={open}
        onOpenChange={(next) => {
          if (!isBusy) onOpenChange(next);
        }}
      >
        <DrawerContent className="flex flex-col gap-0 overflow-hidden bg-white">
          <DrawerHeader className="float-left!">
            <DialogTitle className="float-left">Change Password</DialogTitle>
          </DrawerHeader>
          {formContent}
          <DrawerFooter className="p-0">{footerContent}</DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isBusy) onOpenChange(next);
      }}
    >
      <DialogContent className="flex flex-col w-[600px] gap-0 overflow-hidden bg-white p-0">
        <DialogHeader className="p-4 text-left flex flex-col items-start gap-2">
          <DialogTitle className="text-xl font-medium">
            {stage === "password" ? "Change Password" : "Check Your Mail."}
          </DialogTitle>
          <DialogDescription className="text-xs font-normal">
            {stage === "password"
              ? "To be able to change your password you must fill all of these fields correctly."
              : "We've sent you a verifiying otp code in your mail, please check your mail, enter your code here."}
          </DialogDescription>
        </DialogHeader>
        {formContent}
        <DialogFooter className="p-0">{footerContent}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LoadingState() {
  return (
    <div className="mx-auto max-w-2xl animate-pulse space-y-9">
      <div className="flex items-center gap-4">
        <div className="size-16 rounded-full bg-zinc-100" />
        <div className="flex-1 space-y-2">
          <div className="h-5 w-40 rounded bg-zinc-100" />
          <div className="h-3.5 w-52 rounded bg-zinc-100" />
        </div>
      </div>
      {[100, 150, 90].map((height) => (
        <div key={height} className="space-y-3">
          <div className="h-3 w-32 rounded bg-zinc-100" />
          <div className="rounded-xl bg-zinc-50" style={{ height }} />
        </div>
      ))}
    </div>
  );
}

export default function MyAccountPage() {
  const { update: updateSession } = useSession();
  const [data, setData] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [passwordChangeOpen, setPasswordChangeOpen] = useState(false);

  const fetchAccount = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/account", { cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Unable to load your account.";
        throw new Error(message);
      }
      setData(payload as AccountData);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Something went wrong.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    React.startTransition(() => {
      void fetchAccount();
    });
  }, [fetchAccount]);

  async function handleProfileSaved(updated: AccountUser) {
    setData((current) => (current ? { ...current, user: updated } : current));
    // The auth JWT callback must reload name/avatar from MongoDB when
    // useSession().update() is called; see the accompanying README.
    try {
      await updateSession();
    } catch (cause) {
      console.error("[ACCOUNT] Session refresh failed:", cause);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut({ callbackUrl: "/" });
    } catch {
      setSigningOut(false);
      toast.error("Unable to sign out. Please try again.");
    }
  }

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto w-full max-w-7xl px-5 pb-24 pt-10 sm:px-8 lg:px-12 lg:pt-8">
        {loading ? (
          <LoadingState />
        ) : error || !data ? (
          <div className="mx-auto max-w-2xl py-20 text-center">
            <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full border border-zinc-100 bg-zinc-50">
              <AlertCircle className="size-5 text-zinc-400" aria-hidden />
            </div>
            <p className="text-sm font-semibold text-zinc-900">
              Unable to load your account
            </p>
            <p className="mx-auto mb-6 mt-1 max-w-md text-sm text-zinc-500">
              {error ?? "An unexpected error occurred."}
            </p>
            <Button variant="outline" onClick={() => void fetchAccount()}>
              Try again
            </Button>
          </div>
        ) : (
          <div className=" space-y-10">
            <header className="flex items-start gap-4 sm:gap-5">
              <Avatar className="size-16 shrink-0 border border-zinc-200 sm:size-[72px]">
                <AvatarImage src={data.user.avatar} alt={data.user.name} />
                <AvatarFallback className="bg-zinc-100 text-lg font-semibold text-zinc-700">
                  {initials(data.user.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 pt-1">
                <p className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-zinc-400">
                  Your account
                </p>
                <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-900">
                  {data.user.name}
                </h1>
                <p className="mt-0.5 truncate text-sm text-zinc-500">
                  {data.user.email}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {data.user.grade ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600">
                      <GraduationCap className="size-3" aria-hidden />
                      {formatGrade(data.user.grade)}
                    </span>
                  ) : null}
                  {data.user.educationSystem ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600">
                      <BookOpen className="size-3" aria-hidden />
                      {formatEducationSystem(data.user.educationSystem)}
                    </span>
                  ) : null}
                </div>
              </div>
            </header>

            <section aria-labelledby="personal-information-heading">
              <SectionHeading
                action={
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-zinc-500 transition hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    <PencilLine className="size-3.5" aria-hidden />
                    Edit
                  </button>
                }
              >
                <span id="personal-information-heading">
                  Personal information
                </span>
              </SectionHeading>
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80 bg-white px-5">
                <InfoRow
                  icon={UserRound}
                  label="Full name"
                  value={data.user.name}
                />
                <InfoRow
                  icon={Mail}
                  label="Email address"
                  value={data.user.email}
                />
                <InfoRow
                  icon={GraduationCap}
                  label="Grade"
                  value={formatGrade(data.user.grade)}
                />
                <InfoRow
                  icon={BookOpen}
                  label="Education system"
                  value={formatEducationSystem(data.user.educationSystem)}
                />
              </div>
              <Button
                variant="outline"
                onClick={() => setEditOpen(true)}
                className="mt-3 h-11 w-full justify-center gap-2 border-zinc-200 bg-zinc-50 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                <PencilLine className="size-4" aria-hidden />
                Edit personal information
              </Button>
            </section>

            <section aria-labelledby="subscription-details-heading">
              <SectionHeading>
                <span id="subscription-details-heading">
                  Subscription details
                </span>
              </SectionHeading>
              {data.enrollments.length === 0 ? (
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 px-6 py-9 text-center">
                  <BookOpen
                    className="mx-auto mb-3 size-5 text-zinc-400"
                    aria-hidden
                  />
                  <p className="text-sm font-semibold text-zinc-800">
                    No course enrollments yet
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                    When you enroll in a course, its access and billing
                    information will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.enrollments.map((enrollment) => (
                    <EnrollmentPanel
                      key={enrollment._id}
                      enrollment={enrollment}
                    />
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="account-security-heading">
              <SectionHeading>
                <span id="account-security-heading">Account & security</span>
              </SectionHeading>
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80 bg-white">
                <div className="flex items-center gap-3.5 px-5 py-4">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-50 text-zinc-400">
                    <ShieldCheck className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-zinc-400">Password</p>
                    <p className="mt-0.5 text-sm font-medium text-zinc-800">
                      Managed securely
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setPasswordChangeOpen(true)}
                      className="flex min-h-10 items-center text-xs font-medium hover:underline text-zinc-900 hover:text-black!"
                    >
                      Change password
                    </button>
                  </div>
                </div>
                {data.user.createdAt ? (
                  <div className="flex items-center gap-3.5 px-5 py-4">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-50 text-zinc-400">
                      <CalendarDays className="size-4" aria-hidden />
                    </div>
                    <div>
                      <p className="text-xs text-zinc-400">Member since</p>
                      <p className="mt-0.5 text-sm font-medium text-zinc-800">
                        {formatDate(data.user.createdAt) ?? "—"}
                      </p>
                    </div>
                  </div>
                ) : null}
                <div className="px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="flex min-h-11 w-full items-center gap-3.5 text-left disabled:opacity-60"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-red-100 bg-red-50 text-red-500">
                      {signingOut ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <LogOut className="size-4" aria-hidden />
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-zinc-400">Session</p>
                      <p className="mt-0.5 text-sm font-medium text-red-600">
                        {signingOut ? "Signing out…" : "Sign out"}
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {data ? (
        <>
          <EditProfileSheet
            open={editOpen}
            onOpenChange={setEditOpen}
            user={data.user}
            avatars={data.availableAvatars}
            onSaved={(user) => void handleProfileSaved(user)}
          />

          <ChangePasswordSheet
            open={passwordChangeOpen}
            onOpenChange={setPasswordChangeOpen}
          />
        </>
      ) : null}
    </main>
  );
}
