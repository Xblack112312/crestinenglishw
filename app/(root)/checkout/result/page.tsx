import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CircleAlert, Clock3, CircleCheck } from "lucide-react";

import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import Course from "@/models/Course";
import Payment from "@/models/Payment";

type PageProps = {
  searchParams: Promise<{ reference?: string | string[] }>;
};

type ResultState = "success" | "pending" | "failed";

function getReference(value: string | string[] | undefined) {
  if (typeof value !== "string") return null;

  const reference = value.trim();

  return /^crest_[a-f\d-]{36}$/i.test(reference) ? reference : null;
}

function resultCopy(state: ResultState) {
  switch (state) {
    case "success":
      return {
        eyebrow: "Payment complete",
        title: "You’re all set.",
        description:
          "Your payment has been confirmed and your course is ready when you are.",
      };
    case "pending":
      return {
        eyebrow: "Payment received",
        title: "We’re confirming your payment.",
        description:
          "This normally takes a moment. Your course will become available as soon as confirmation arrives.",
      };
    default:
      return {
        eyebrow: "Payment not completed",
        title: "Your enrollment is not active yet.",
        description:
          "No payment was confirmed. You can safely try again when you’re ready.",
      };
  }
}

export default function CheckoutResultPage({ searchParams }: PageProps) {
  return (
    <main className="min-h-screen px-5 py-6 text-[#171717] sm:px-8 sm:py-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-6xl flex-col bg-white sm:min-h-[calc(100vh-4rem)]">
        <header className="flex items-center justify-end border-b border-black/10 px-6 py-5 sm:px-10">
          <span className="text-xs font-medium tracking-[0.16em] text-black/45 uppercase">
            Secure payment
          </span>
        </header>
        <Suspense fallback={<CheckoutResultFallback />}>
          <CheckoutResultContent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

function CheckoutResultFallback() {
  return (
    <section className="flex flex-1 items-center px-6 py-14 sm:px-10 lg:px-20">
      <div className="max-w-2xl">
        <div className="flex size-12 items-center justify-center border border-black/15">
          <Clock3 className="size-6" strokeWidth={1.7} aria-hidden />
        </div>
        <p className="mt-8 text-xs font-semibold tracking-[0.18em] text-black/45 uppercase">
          Payment received
        </p>
        <h1 className="mt-3 max-w-xl text-4xl font-semibold tracking-[-0.045em] sm:text-6xl">
          We’re confirming your payment.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-black/55 sm:text-lg">
          This normally takes a moment.
        </p>
      </div>
    </section>
  );
}

async function CheckoutResultContent({ searchParams }: PageProps) {
  const { reference: rawReference } = await searchParams;
  const reference = getReference(rawReference);

  if (!reference) notFound();

  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=${encodeURIComponent(`/checkout/result?reference=${reference}`)}`);
  }

  await connectToDatabase();

  const payment = await Payment.findOne({
    checkoutReference: reference,
    userId: session.user.id,
  })
    .select("status courseId failureMessage")
    .lean();

  if (!payment) notFound();

  const course = await Course.findById(payment.courseId)
    .select("title")
    .lean();

  const state: ResultState =
    payment.status === "successful"
      ? "success"
      : payment.status === "pending"
        ? "pending"
        : "failed";
  const copy = resultCopy(state);
  const courseTitle = course?.title ?? "your course";
  const courseHref = `/checkout/${payment.courseId.toString()}`;
  const learnHref = `/learn/${payment.courseId.toString()}`;

  const Icon =
    state === "success"
      ? CircleCheck
      : state === "pending"
        ? Clock3
        : CircleAlert;

  return (
    <section className="flex flex-1 items-center px-6 py-14 sm:px-10 lg:px-20">
      <div className="grid w-full gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.52fr)] lg:items-end lg:gap-20">
        <div className="max-w-2xl">
          <div className="flex size-12 items-center justify-center border border-black/15">
            <Icon className="size-6" strokeWidth={1.7} aria-hidden />
          </div>

          <p className="mt-8 text-xs font-semibold tracking-[0.18em] text-black/45 uppercase">
            {copy.eyebrow}
          </p>
          <h1 className="mt-3 max-w-xl text-4xl font-semibold tracking-[-0.045em] sm:text-6xl">
            {copy.title}
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-black/55 sm:text-lg">
            {copy.description}
          </p>

          {state === "failed" && payment.failureMessage && (
            <p className="mt-4 text-sm text-black/55">
              {payment.failureMessage}
            </p>
          )}

          <div className="mt-10 flex flex-wrap gap-3">
            {state === "success" ? (
              <Link
                href={learnHref}
                className="inline-flex min-h-12 items-center gap-2 bg-[#171717] px-5 text-sm font-semibold text-white transition-colors hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
              >
                Start Learning <ArrowRight className="size-4" aria-hidden />
              </Link>
            ) : state === "failed" ? (
              <Link
                href={courseHref}
                className="inline-flex min-h-12 items-center gap-2 bg-[#171717] px-5 text-sm font-semibold text-white transition-colors hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
              >
                Try payment again <ArrowRight className="size-4" aria-hidden />
              </Link>
            ) : (
              <Link
                href="/my-courses"
                className="inline-flex min-h-12 items-center border border-black/15 px-5 text-sm font-semibold transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
              >
                Go to my courses
              </Link>
            )}

            {state !== "success" && (
              <Link
                href="/my-courses"
                className="inline-flex min-h-12 items-center px-3 text-sm font-medium text-black/60 transition-colors hover:text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
              >
                My courses
              </Link>
            )}
          </div>
        </div>

        <aside className="border-t border-black/10 pt-6 lg:border-t-0 lg:border-l lg:pl-10 lg:pt-0">
          <p className="text-xs font-medium tracking-[0.16em] text-black/45 uppercase">
            Course
          </p>
          <p className="mt-3 text-2xl font-semibold tracking-tight">
            {courseTitle}
          </p>
          <p className="mt-6 text-sm leading-6 text-black/50">
            We use verified server-side payment status to protect your
            enrollment and course access.
          </p>
        </aside>
      </div>
    </section>
  );
}
