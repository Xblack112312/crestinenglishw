"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, RotateCw } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/* -------------------------------------------------------------------------- */
/*  ROUTE CONTRACTS — verify these against the real project before shipping.   */
/* -------------------------------------------------------------------------- */
const ROUTES = {
  api: "/api/learning/courses",
  learn: (courseId: string) => `/learn/${encodeURIComponent(courseId)}`,
  catalog: "/courses", // ASSUMPTION: public catalog. Confirm in your app.
  signIn: "/sign-in", // ASSUMPTION: NextAuth sign-in page. Confirm in your app.
  home: "/",
} as const;

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
/* -------------------------------------------------------------------------- */
type Progress = {
  completedLessons: number;
  totalLessons: number;
  percentage: number;
};

type LearningCourse = {
  courseId: string;
  enrollmentId: string;
  enrollmentStatus: EnrollmentStatus;
  accessExpired: boolean;
  cancelAtPeriodEnd: boolean;
  renewalRequired: boolean;
  renewal: Renewal | null;
  title: string;
  slug: string;
  shortDescription: string;
  thumbnail: string | null;
  billingType: string;
  paymentMethod: string;
  amountMinor: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBillingAt: string | null;
  progress: Progress;
};

type ErrorReason =
  | "unauthenticated"
  | "forbidden"
  | "server"
  | "network"
  | "malformed";

type ViewState =
  | { kind: "loading" }
  | { kind: "ready"; courses: LearningCourse[] }
  | { kind: "error"; reason: ErrorReason };

/* -------------------------------------------------------------------------- */
/*  Runtime validation (API output is external input)                          */
/* -------------------------------------------------------------------------- */
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

const optString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

function parseCourse(raw: unknown): LearningCourse | null {
  if (!isRecord(raw)) return null;

  const { progress } = raw;

  if (
    typeof raw.courseId !== "string" ||
    raw.courseId === "" ||
    typeof raw.title !== "string" ||
    !isRecord(progress) ||
    !isCount(progress.completedLessons) ||
    !isCount(progress.totalLessons) ||
    typeof progress.percentage !== "number" ||
    !Number.isFinite(progress.percentage)
  ) {
    return null;
  }

  const enrollmentStatuses: EnrollmentStatus[] = [
    "active",
    "suspended",
    "past_due",
    "expired",
  ];

  if (
    !enrollmentStatuses.includes(raw.enrollmentStatus as EnrollmentStatus) ||
    typeof raw.accessExpired !== "boolean" ||
    typeof raw.cancelAtPeriodEnd !== "boolean" ||
    typeof raw.renewalRequired !== "boolean"
  ) {
    return null;
  }

  let renewal: Renewal | null = null;

  if (raw.renewal !== null) {
    if (
      !isRecord(raw.renewal) ||
      typeof raw.renewal.billingInvoiceId !== "string" ||
      !isCount(raw.renewal.amountMinor) ||
      typeof raw.renewal.currency !== "string" ||
      (raw.renewal.status !== "open" && raw.renewal.status !== "overdue")
    ) {
      return null;
    }

    renewal = {
      billingInvoiceId: raw.renewal.billingInvoiceId,
      amountMinor: raw.renewal.amountMinor,
      currency: raw.renewal.currency,
      billingPeriodEnd: optString(raw.renewal.billingPeriodEnd),
      status: raw.renewal.status,
    };
  }

  if (raw.renewalRequired && !renewal) {
    return null;
  }

  return {
    courseId: raw.courseId,
    enrollmentId: typeof raw.enrollmentId === "string" ? raw.enrollmentId : "",
    title: raw.title.trim() || "Untitled course",
    slug: typeof raw.slug === "string" ? raw.slug : "",
    shortDescription: optString(raw.shortDescription) ?? "",
    thumbnail: optString(raw.thumbnail),
    billingType: typeof raw.billingType === "string" ? raw.billingType : "",
    paymentMethod:
      typeof raw.paymentMethod === "string" ? raw.paymentMethod : "",
    amountMinor: isCount(raw.amountMinor) ? raw.amountMinor : 0,
    enrollmentStatus: raw.enrollmentStatus as EnrollmentStatus,
    accessExpired: raw.accessExpired,
    cancelAtPeriodEnd: raw.cancelAtPeriodEnd,
    renewalRequired: raw.renewalRequired,
    renewal,
    currency: typeof raw.currency === "string" ? raw.currency : "",
    currentPeriodStart: optString(raw.currentPeriodStart),
    currentPeriodEnd: optString(raw.currentPeriodEnd),
    nextBillingAt: optString(raw.nextBillingAt),
    progress: {
      completedLessons: progress.completedLessons,
      totalLessons: progress.totalLessons,
      percentage: Math.min(100, Math.max(0, progress.percentage)),
    },
  };
}

function parseResponse(body: unknown): LearningCourse[] | null {
  if (
    !isRecord(body) ||
    body.success !== true ||
    !Array.isArray(body.courses)
  ) {
    return null;
  }
  const courses: LearningCourse[] = [];
  for (const item of body.courses) {
    const parsed = parseCourse(item);
    if (!parsed) return null;
    courses.push(parsed);
  }
  return courses;
}

/* -------------------------------------------------------------------------- */
/*  Formatting                                                                 */
/* -------------------------------------------------------------------------- */
const dateFormatter = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dateFormatter.format(d);
}

function formatPrice(amountMinor: number, currency: string): string | null {
  if (!currency) return null;
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(
      amountMinor / 100,
    );
  } catch {
    return null;
  }
}

function membershipLabel(c: LearningCourse): string {
  if (c.paymentMethod === "card" && c.billingType === "recurring") {
    return "Automatic card subscription";
  }
  if (c.paymentMethod === "wallet" && c.billingType !== "recurring") {
    return "Manual wallet renewal";
  }
  return "Course membership";
}

const pad = (n: number) => String(n).padStart(2, "0");

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */
const INK = "text-[#1b1a17]";
const ACCENT_TEXT = "text-gray-500";
const ACCENT_BG = "bg-black/75";
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black/75";

type EnrollmentStatus = "active" | "suspended" | "past_due" | "expired";

type Renewal = {
  billingInvoiceId: string;
  amountMinor: number;
  currency: string;
  billingPeriodEnd: string | null;
  status: "open" | "overdue";
};

export default function MyCoursesPage() {
  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [brokenImages, setBrokenImages] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const requestId = useRef(0);

  const [isMobile, setIsMobile] = useState<boolean | null>(null);

  const [closedRecoveryCourseId, setClosedRecoveryCourseId] = useState<
    string | null
  >(null);

  const [renewing, setRenewing] = useState(false);

  const [renewalError, setRenewalError] = useState<string | null>(null);
  const [recoveryMethod, setRecoveryMethod] = useState<"card" | "wallet">(
    "card",
  );

  const expiredCourse = useMemo(
    () =>
      state.kind === "ready"
        ? state.courses.find((course) => course.accessExpired) ?? null
        : null,
    [state],
  );

  const expiryOpen =
    expiredCourse !== null && closedRecoveryCourseId !== expiredCourse.courseId;

  const setRecoveryOpen = (open: boolean) => {
    setClosedRecoveryCourseId(open ? null : (expiredCourse?.courseId ?? null));
  };

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 767px)");

    const updateScreenSize = () => {
      setIsMobile(mediaQuery.matches);
    };

    updateScreenSize();

    mediaQuery.addEventListener("change", updateScreenSize);

    return () => {
      mediaQuery.removeEventListener("change", updateScreenSize);
    };
  }, []);

  // Single data-fetching boundary. Re-runs only when `attempt` changes (retry).
  useEffect(() => {
    const controller = new AbortController();
    const id = ++requestId.current;
    const isStale = () => controller.signal.aborted || id !== requestId.current;

    const fail = (reason: ErrorReason) => {
      if (isStale()) return;
      
      setState({ kind: "error", reason });
    };

    (async () => {
      let res: Response;
      try {
        res = await fetch(ROUTES.api, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) return;
        fail("network");
        return;
      }
      if (isStale()) return;

      if (res.status === 401) return fail("unauthenticated");
      if (res.status === 403) return fail("forbidden");
      if (!res.ok) return fail("server");

      let body: unknown;
      try {
        body = await res.json();
      } catch {
        return fail("malformed");
      }
      if (isStale()) return;

      const courses = parseResponse(body);
      if (!courses) return fail("malformed");
      setState({ kind: "ready", courses });
    })();

    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const markBroken = useCallback((url: string) => {
    setBrokenImages((prev) => new Set(prev).add(url));
  }, []);

  const allCourses = state.kind === "ready" ? state.courses : null;

  const courses =
    allCourses === null
      ? null
      : allCourses.filter((course) => !course.accessExpired);
      
  const overview = useMemo(() => {
    if (!courses) return null;
    const completed = courses.reduce(
      (s, c) => s + c.progress.completedLessons,
      0,
    );
    const total = courses.reduce((s, c) => s + c.progress.totalLessons, 0);
    return {
      count: courses.length,
      completed,
      total,
      percentage: total > 0 ? Math.round((completed / total) * 100) : null,
    };
  }, [courses]);

  async function startRecoveryCheckout(course: LearningCourse) {
    if (!course.renewal) {
      setRenewalError("No available renewal invoice was found.");
      return;
    }

    setRenewing(true);
    setRenewalError(null);

    try {
      const response = await fetch("/api/checkout/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          courseId: course.courseId,
          checkoutType: "renewal",
          billingInvoiceId: course.renewal.billingInvoiceId,
          paymentMethod: recoveryMethod,
          phoneNumber,
        }),
      });

      const data: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          isRecord(data) && typeof data.message === "string"
            ? data.message
            : "Unable to start renewal checkout.";

        throw new Error(message);
      }

      if (!isRecord(data) || typeof data.checkoutUrl !== "string") {
        throw new Error("The payment provider did not return a checkout URL.");
      }

      window.location.assign(data.checkoutUrl);
    } catch (error) {
      setRenewalError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setRenewing(false);
    }
  }

  /* ---- inline render helpers (plain functions, not components) ---- */
  const renderThumb = (c: LearningCourse, sizes: string, priority = false) => {
    const usable = c.thumbnail && !brokenImages.has(c.thumbnail);
    if (usable && c.thumbnail) {
      return (
        <Image
          src={c.thumbnail}
          alt={`Cover image for ${c.title}`}
          priority={priority}
          sizes={sizes}
          fill
          unoptimized
          onError={() => markBroken(c.thumbnail as string)}
          className="object-cover transition-transform duration-700 ease-out motion-reduce:transition-none group-hover:scale-[1.03]"
        />
      );
    }
    return (
      <div
        role="img"
        aria-label={`No cover image for ${c.title}`}
        className="flex h-full w-full items-end justify-between bg-[#1b1a17] p-5 text-[#f6f2ea]"
      >
        <span className="font-serif text-7xl leading-none sm:text-8xl">
          {c.title.trim().charAt(0).toUpperCase()}
        </span>
        <span className="text-[10px] tracking-[0.22em] uppercase opacity-60">
          CrestInEnglish
        </span>
      </div>
    );
  };

  const renderProgress = (c: LearningCourse, large = false) => {
    const { completedLessons, totalLessons, percentage } = c.progress;
    if (totalLessons === 0) {
      return (
        <p className="text-sm text-[#6b665c]">No published lessons yet.</p>
      );
    }

    return (
      <div>
        <div className="flex items-baseline justify-between gap-4">
          <span
            className={`font-serif leading-none tabular-nums ${INK} ${
              large ? "text-5xl" : "text-2xl"
            }`}
          >
            {Math.round(percentage)}
            <span
              className={`${large ? "text-2xl" : "text-base"} ${ACCENT_TEXT}`}
            >
              %
            </span>
          </span>
          <span className="text-xs tracking-[0.14em] text-[#6b665c] uppercase tabular-nums">
            {completedLessons} of {totalLessons}{" "}
            {totalLessons === 1 ? "lesson" : "lessons"}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={`${c.title} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percentage)}
          aria-valuetext={`${completedLessons} of ${totalLessons} lessons completed`}
          className="mt-3 h-1 w-full overflow-hidden bg-[#1b1a17]/10"
        >
          <div
            className={`h-full ${ACCENT_BG} transition-[width] duration-700 ease-out motion-reduce:transition-none`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>
    );
  };

  const expiryContent = (
    <div className="mt-6 space-y-6">
      {expiredCourse && (
        <div className="border-y border-[#1b1a17]/15 py-6">
          <p className="text-xs tracking-[0.2em] text-gray-500 uppercase">
            Expired course
          </p>

          <h3 className="mt-3 font-serif text-2xl">{expiredCourse.title}</h3>

          {expiredCourse.shortDescription && (
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              {expiredCourse.shortDescription}
            </p>
          )}

          <div className="mt-5 grid grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] tracking-widest text-gray-500 uppercase">
                Access ended
              </p>

              <p className="mt-1 text-sm">
                {formatDate(expiredCourse.currentPeriodEnd) ?? "Previously"}
              </p>
            </div>

            <div>
              <p className="text-[10px] tracking-widest text-gray-500 uppercase">
                Membership
              </p>

              <p className="mt-1 text-sm">{membershipLabel(expiredCourse)}</p>
            </div>
          </div>

          {expiredCourse.renewal && (
            <div className="mt-5 border-t border-[#1b1a17]/10 pt-4">
              <p className="text-[10px] tracking-widest text-gray-500 uppercase">
                Outstanding renewal
              </p>

              <p className="mt-1 font-serif text-2xl">
                {formatPrice(
                  expiredCourse.renewal.amountMinor,
                  expiredCourse.renewal.currency,
                ) ?? "Price unavailable"}
              </p>

              <p className="mt-1 text-xs text-gray-500">
                Invoice status: {expiredCourse.renewal.status}
              </p>
            </div>
          )}
        </div>
      )}

      {expiredCourse?.renewalRequired && expiredCourse.renewal && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void startRecoveryCheckout(expiredCourse);
            }}
            className="space-y-5"
          >
            <div>
              <h3 className="font-serif text-xl">Choose a payment method</h3>

              <p className="mt-2 text-sm leading-relaxed text-gray-600">
                Your course access has been paused because we could not
                complete this renewal. Pay the outstanding invoice to restore
                access. This does not change your future renewal preference.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Payment method">
              {(["card", "wallet"] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  role="radio"
                  aria-checked={recoveryMethod === method}
                  onClick={() => setRecoveryMethod(method)}
                  className={`min-h-12 border px-3 text-sm font-medium transition-colors ${
                    recoveryMethod === method
                      ? "border-[#1b1a17] bg-[#1b1a17] text-white"
                      : "border-[#1b1a17]/15 hover:bg-[#1b1a17]/5"
                  } ${FOCUS}`}
                >
                  {method === "card" ? "Bank card" : "Mobile wallet"}
                </button>
              ))}
            </div>

            <div>
              <label
                htmlFor="renewal-phone"
                className="mb-2 block text-sm font-medium"
              >
                Mobile number
              </label>

              <input
                id="renewal-phone"
                type="tel"
                autoComplete="tel"
                required
                value={phoneNumber}
                onChange={(event) => setPhoneNumber(event.target.value)}
                placeholder="01012345678"
                className="h-12 w-full border border-[#1b1a17]/15 bg-transparent px-4 text-sm outline-none transition-colors focus:border-[#1b1a17]"
              />
            </div>

            {renewalError && (
              <p role="alert" className="text-sm text-red-600">
                {renewalError}
              </p>
            )}

            <button
              type="submit"
              disabled={renewing || !phoneNumber.trim()}
              className={`flex min-h-12 w-full items-center justify-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-white transition-colors hover:bg-black/75 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
            >
              {renewing ? "Preparing payment..." : "Retry payment"}

              {!renewing && <ArrowRight className="size-4" aria-hidden />}
            </button>
          </form>
        )}

      {expiredCourse && !expiredCourse.renewalRequired && (
        <div>
          <h3 className="font-serif text-xl">Renewal options</h3>

          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            {expiredCourse.cancelAtPeriodEnd
              ? "Your membership ended following its scheduled cancellation."
              : "There is currently no eligible renewal invoice. Please contact support for assistance."}
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={() => setRecoveryOpen(false)}
        className="min-h-12 w-full border border-[#1b1a17]/15 text-sm font-medium transition-colors hover:bg-[#1b1a17]/5"
      >
        Close
      </button>
    </div>
  );

  const actionLabel = (c: LearningCourse) =>
    c.progress.totalLessons === 0
      ? "Open course"
      : c.progress.completedLessons > 0
        ? "Continue learning"
        : "Start learning";

  /* ---- layout ---- */
  return (
    <main className={`bg-white! ${INK}`}>
      {isMobile !== null &&
        (isMobile ? (
          /* MOBILE: Bottom drawer */
          <Drawer open={expiryOpen} onOpenChange={setRecoveryOpen}>
            <DrawerContent className="max-h-[90dvh]">
              <div className="mx-auto w-full max-w-lg overflow-y-auto px-5 pb-8">
                <DrawerHeader className="px-0 text-left">
                  <p className="text-xs font-medium tracking-[0.25em] uppercase text-gray-500">
                    Membership update
                  </p>

                  <DrawerTitle className="font-serif text-3xl">
                    Your learning journey is waiting.
                  </DrawerTitle>

                  <DrawerDescription className="text-sm leading-relaxed">
                    {expiredCourse
                      ? `Your access to ${expiredCourse.title} has ended. Renew your membership to continue learning.`
                      : "Your course access has ended."}
                  </DrawerDescription>
                </DrawerHeader>

                {expiryContent}
              </div>
            </DrawerContent>
          </Drawer>
        ) : (
          /* DESKTOP: Centered dialog */
          <Dialog open={expiryOpen} onOpenChange={setRecoveryOpen}>
            <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
              <DialogHeader className="text-left">
                <p className="text-xs font-medium tracking-[0.25em] uppercase text-gray-500">
                  Membership update
                </p>

                <DialogTitle className="font-serif text-3xl">
                  Your learning journey is waiting.
                </DialogTitle>

                <DialogDescription className="text-sm leading-relaxed">
                  {expiredCourse
                    ? `Your access to ${expiredCourse.title} has ended. Renew your membership to continue learning.`
                    : "Your course access has ended."}
                </DialogDescription>
              </DialogHeader>

              {expiryContent}
            </DialogContent>
          </Dialog>
        ))}

      <div className="mx-auto w-full max-w-7xl px-5 pt-10 pb-24 sm:px-8 lg:px-12 lg:pt-8">
        <header className="grid gap-8 border-b border-[#1b1a17]/15 pb-10 lg:grid-cols-12 lg:items-end lg:pb-8">
          <div className="lg:col-span-8">
            <p
              className={`text-xs font-medium tracking-[0.28em] uppercase ${ACCENT_TEXT}`}
            >
              Your learning space
            </p>
            <h1 className="mt-5 text-lg leading-[0.98] tracking-tight text-balance">
              Your next chapter starts{" "}
              <span className={`italic ${ACCENT_TEXT}`}>here.</span>
            </h1>
          </div>
          <p className="max-w-sm text-base leading-relaxed text-[#4a463e] lg:col-span-4 lg:justify-self-end">
            Every course is another chance to think deeper, communicate better,
            and move forward.
          </p>
        </header>

        {/* Loading */}
        {state.kind === "loading" && (
          <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            className="animate-pulse"
          >
            <span className="sr-only">Loading your courses…</span>
            <div className="grid grid-cols-3 gap-6 border-b border-[#1b1a17]/15 py-8 sm:gap-10">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-3">
                  <div className="h-10 w-16 bg-[#1b1a17]/10 sm:h-14 sm:w-24" />
                  <div className="h-3 w-20 bg-[#1b1a17]/10" />
                </div>
              ))}
            </div>
            <div className="grid gap-8 py-12 lg:grid-cols-12 lg:gap-14">
              <div className="aspect-[4/3] bg-[#1b1a17]/10 lg:col-span-7" />
              <div className="space-y-5 lg:col-span-5">
                <div className="h-3 w-24 bg-[#1b1a17]/10" />
                <div className="h-12 w-full bg-[#1b1a17]/10" />
                <div className="h-12 w-3/4 bg-[#1b1a17]/10" />
                <div className="h-4 w-full bg-[#1b1a17]/10" />
                <div className="h-4 w-5/6 bg-[#1b1a17]/10" />
                <div className="h-1 w-full bg-[#1b1a17]/10" />
                <div className="h-12 w-48 bg-[#1b1a17]/10" />
              </div>
            </div>
          </div>
        )}

        {/* Errors */}
        {state.kind === "error" && (
          <section
            role="alert"
            className="grid gap-8 py-16 lg:grid-cols-12 lg:py-24"
          >
            <p className="font-serif text-7xl leading-none text-[#1b1a17]/15 lg:col-span-3 lg:text-9xl">
              {state.reason === "unauthenticated"
                ? "401"
                : state.reason === "forbidden"
                  ? "403"
                  : "—"}
            </p>
            <div className="lg:col-span-7">
              <h2 className="font-serif text-3xl leading-tight sm:text-4xl">
                {state.reason === "unauthenticated" &&
                  "Please sign in to see your courses."}
                {state.reason === "forbidden" &&
                  "This account can’t access student learning."}
                {state.reason === "server" && "We couldn’t load your courses."}
                {state.reason === "network" && "You seem to be offline."}
                {state.reason === "malformed" &&
                  "Something came back unexpectedly."}
              </h2>
              <p className="mt-4 max-w-lg text-[#4a463e]">
                {state.reason === "unauthenticated" &&
                  "Your session has ended or you haven’t signed in yet. Sign in to pick up where you left off."}
                {state.reason === "forbidden" &&
                  "Student learning is available to student accounts only. If you expected access, contact support."}
                {state.reason === "server" &&
                  "Something went wrong on our side. Your progress is safe — please try again."}
                {state.reason === "network" &&
                  "Check your connection and try again."}
                {state.reason === "malformed" &&
                  "We received data we couldn’t safely display. Please try again in a moment."}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                {state.reason === "unauthenticated" && (
                  <Link
                    href={ROUTES.signIn}
                    className={`inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-[#f6f2ea] transition-colors hover:bg-black/75 active:translate-y-px ${FOCUS}`}
                  >
                    Sign in <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )}
                {state.reason === "forbidden" && (
                  <Link
                    href={ROUTES.home}
                    className={`inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-[#f6f2ea] transition-colors hover:bg-black/75 active:translate-y-px ${FOCUS}`}
                  >
                    Back to home <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )}
                {state.reason !== "unauthenticated" &&
                  state.reason !== "forbidden" && (
                    <button
                      type="button"
                      onClick={retry}
                      className={`inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-[#f6f2ea] transition-colors hover:bg-black/75 active:translate-y-px ${FOCUS}`}
                    >
                      <RotateCw className="size-4" aria-hidden /> Try again
                    </button>
                  )}
              </div>
            </div>
          </section>
        )}

        {/* Empty */}
        {courses && courses.length === 0 && (
          <section className="grid gap-10 py-16 lg:grid-cols-12 lg:items-center lg:py-24">
            <div
              aria-hidden
              className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#1b1a17] lg:col-span-6"
            >
              <span className="font-serif text-[9rem] leading-none text-[#f6f2ea]/10 italic sm:text-[14rem]">
                Aa
              </span>
              <span
                className={`absolute bottom-6 left-6 h-1 w-16 ${ACCENT_BG}`}
              />
            </div>
            <div className="lg:col-span-6 lg:pl-8">
              <p
                className={`text-xs font-medium tracking-[0.28em] uppercase ${ACCENT_TEXT}`}
              >
                A blank first page
              </p>
              <h2 className="mt-4 font-serif text-4xl leading-tight text-balance sm:text-5xl">
                Your library is waiting for its first course.
              </h2>
              <p className="mt-5 max-w-md text-[#4a463e]">
                Choose a course and it will appear here, with your progress kept
                up to date as you learn.
              </p>
              <Link
                href={ROUTES.catalog}
                className={`mt-8 inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-[#f6f2ea] transition-colors hover:bg-black/75 active:translate-y-px ${FOCUS}`}
              >
                Browse courses <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </section>
        )}

        {/* Courses */}
        {courses && courses.length > 0 && overview && (
          <>
            {/* Overview — editorial figures, derived only from API data */}
            <section
              aria-label="Learning overview"
              className="grid grid-cols-3 gap-6 border-b border-[#1b1a17]/15 py-6 sm:gap-10"
            >
              <div>
                <p className="font-serif text-lg leading-none tabular-nums">
                  {pad(overview.count)}
                </p>
                <p className="mt-3 text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                  {overview.count === 1 ? "Course" : "Courses"}
                </p>
              </div>
              <div>
                <p className="font-serif text-lg leading-none tabular-nums">
                  {overview.completed}
                  <span className="text-[#1b1a17]/30">/{overview.total}</span>
                </p>
                <p className="mt-3 text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                  Lessons completed
                </p>
              </div>
              <div>
                <p className="font-serif text-lg leading-none tabular-nums">
                  {overview.percentage === null ? (
                    <span aria-label="Not available">—</span>
                  ) : (
                    <>
                      {overview.percentage}
                      <span className={ACCENT_TEXT}>%</span>
                    </>
                  )}
                </p>
                <p className="mt-3 text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                  Overall progress
                </p>
              </div>
            </section>

            {/* Featured course */}
            {(() => {
              const c = courses[0];
              const price = formatPrice(c.amountMinor, c.currency);
              const accessUntil = formatDate(c.currentPeriodEnd);
              const nextCharge =
                c.paymentMethod === "card" && c.billingType === "recurring"
                  ? formatDate(c.nextBillingAt)
                  : null;
              return (
                <article
                  aria-labelledby={`course-${c.courseId}`}
                  className="group grid gap-8 py-12 lg:grid-cols-12 lg:gap-14 lg:py-16"
                >
                  <Link
                    href={ROUTES.learn(c.courseId)}
                    tabIndex={-1}
                    aria-hidden
                    className="relative block aspect-[4/3] overflow-hidden bg-[#1b1a17]/5 lg:col-span-7"
                  >
                    {renderThumb(c, "(min-width: 1024px) 58vw, 100vw", true)}
                    <span className="absolute top-4 left-4 bg-[#f6f2ea] px-3 py-1 font-serif text-lg leading-none">
                      01
                    </span>
                  </Link>

                  <div className="flex flex-col justify-center lg:col-span-5">
                    <p
                      className={`text-xs font-medium tracking-[0.28em] uppercase ${ACCENT_TEXT}`}
                    >
                      Featured course
                    </p>
                    <h2
                      id={`course-${c.courseId}`}
                      className="mt-4 font-serif text-4xl leading-[1.05] tracking-tight text-balance sm:text-5xl"
                    >
                      {c.title}
                    </h2>
                    {c.shortDescription && (
                      <p className="mt-5 max-w-prose text-base leading-relaxed text-[#4a463e]">
                        {c.shortDescription}
                      </p>
                    )}

                    <div className="mt-8">{renderProgress(c, true)}</div>

                    <Link
                      href={ROUTES.learn(c.courseId)}
                      className={`mt-8 inline-flex min-h-12 w-full items-center justify-between gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-[#f6f2ea] transition-colors hover:bg-black/75 active:translate-y-px sm:w-auto sm:justify-start ${FOCUS}`}
                    >
                      {actionLabel(c)}
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>

                    <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[#1b1a17]/15 pt-6 text-sm">
                      <div>
                        <dt className="text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                          Membership
                        </dt>
                        <dd className="mt-1">{membershipLabel(c)}</dd>
                      </div>
                      {accessUntil && (
                        <div>
                          <dt className="text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                            Access until
                          </dt>
                          <dd className="mt-1">{accessUntil}</dd>
                        </div>
                      )}
                      {price && (
                        <div>
                          <dt className="text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                            Plan price
                          </dt>
                          <dd className="mt-1 tabular-nums">{price}</dd>
                        </div>
                      )}
                      {nextCharge && (
                        <div>
                          <dt className="text-[11px] tracking-[0.2em] text-[#6b665c] uppercase">
                            Next card charge
                          </dt>
                          <dd className="mt-1">{nextCharge}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </article>
              );
            })()}

            {/* Remaining courses — compact numbered index */}
            {courses.length > 1 && (
              <section
                aria-labelledby="more-courses"
                className="border-t border-[#1b1a17]/15 pt-10"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <h2
                    id="more-courses"
                    className="font-serif text-3xl sm:text-4xl"
                  >
                    More in your library
                  </h2>
                  <p className="text-xs tracking-[0.2em] text-[#6b665c] uppercase">
                    {courses.length - 1} more
                  </p>
                </div>

                <ol className="mt-8 divide-y divide-[#1b1a17]/15 border-y border-[#1b1a17]/15">
                  {courses.slice(1).map((c, i) => {
                    const accessUntil = formatDate(c.currentPeriodEnd);
                    return (
                      <li key={c.enrollmentId || c.courseId}>
                        <article
                          aria-labelledby={`course-${c.courseId}`}
                          className="group grid gap-5 py-6 sm:grid-cols-[auto_minmax(0,14rem)_minmax(0,1fr)] sm:items-center sm:gap-8 lg:grid-cols-[3rem_16rem_minmax(0,1fr)_14rem]"
                        >
                          <span className="hidden font-serif text-3xl text-[#1b1a17]/30 tabular-nums lg:block">
                            {pad(i + 2)}
                          </span>
                          <Link
                            href={ROUTES.learn(c.courseId)}
                            tabIndex={-1}
                            aria-hidden
                            className="relative block aspect-[16/10] w-full overflow-hidden bg-[#1b1a17]/5 sm:col-start-1 sm:row-start-1 lg:col-start-2"
                          >
                            {renderThumb(
                              c,
                              "(min-width: 1024px) 16rem, (min-width: 640px) 14rem, 100vw",
                            )}
                          </Link>
                          <div className="min-w-0 sm:col-start-2 lg:col-start-3">
                            <h3
                              id={`course-${c.courseId}`}
                              className="font-serif text-2xl leading-tight"
                            >
                              <span className="mr-2 text-base text-[#1b1a17]/40 tabular-nums lg:hidden">
                                {pad(i + 2)}
                              </span>
                              {c.title}
                            </h3>
                            {c.shortDescription && (
                              <p className="mt-2 line-clamp-2 max-w-prose text-sm leading-relaxed text-[#4a463e]">
                                {c.shortDescription}
                              </p>
                            )}
                            <p className="mt-2 text-xs text-[#6b665c]">
                              {membershipLabel(c)}
                              {accessUntil
                                ? ` · Access until ${accessUntil}`
                                : ""}
                            </p>
                          </div>
                          <div className="space-y-4 sm:col-span-2 sm:col-start-2 lg:col-span-1 lg:col-start-4">
                            {renderProgress(c)}
                            <Link
                              href={ROUTES.learn(c.courseId)}
                              className={`inline-flex min-h-11 items-center gap-1.5 text-sm font-medium underline-offset-4 transition-colors hover:text-black/75 hover:underline ${FOCUS}`}
                            >
                              {actionLabel(c)}
                              <ArrowUpRight className="size-4" aria-hidden />
                            </Link>
                          </div>
                        </article>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
