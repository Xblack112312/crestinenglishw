import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AlertCircle, PlusCircle } from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DeferredEnrollmentsChart } from "@/components/DeferredEnrollmentsChart";
import { RecentEnrollments } from "@/components/RecentEnrollments";
import { getDashboardOverview } from "@/lib/dashboard/overview";

const OverviewPage = () => {
  return (
    <Suspense fallback={<OverviewLoading />}>
      <LiveOverview />
    </Suspense>
  );
};

async function LiveOverview() {
  // The overview is intentionally request-time: its chart and table must read
  // the latest enrollments instead of being prerendered with a stale timestamp.
  await connection();

  let overview: Awaited<ReturnType<typeof getDashboardOverview>>;

  try {
    overview = await getDashboardOverview();
  } catch (error) {
    console.error("Dashboard overview failed:", error);

    return (
      <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 lg:p-8">
        <div className="flex items-start gap-3 border border-red-200 bg-red-50 p-5 text-red-900">
          <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <h1 className="font-semibold">Overview data is unavailable</h1>
            <p className="mt-1 text-sm text-red-800">
              We could not load the latest enrollments from the server. Please refresh and try again.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return <OverviewContent {...overview} />;
}

function OverviewLoading() {
  return (
    <div
      className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8"
      aria-busy="true"
      aria-label="Loading dashboard overview"
    >
      <div className="space-y-3">
        <div className="h-4 w-32 animate-pulse rounded bg-muted" />
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
      </div>
      <div className="h-[340px] animate-pulse rounded-xl border bg-muted/40" />
      <div className="h-[320px] animate-pulse rounded-xl border bg-muted/40" />
    </div>
  );
}

function OverviewContent({
  chartData,
  enrollments,
}: Awaited<ReturnType<typeof getDashboardOverview>>) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <header className="space-y-4">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href="/dashboard">Dashboard</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Overview</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
            <p className="text-sm text-muted-foreground">
              Monitor your courses and student enrollments.
            </p>
          </div>

          <Button asChild className="h-11 w-full hover:underline sm:h-9 sm:w-auto">
            <Link href="/dashboard/courses/add-course">
              <PlusCircle aria-hidden />
              Add Course
            </Link>
          </Button>
        </div>
      </header>

      {/* Chart */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-base">
            Course Enrollments
          </CardTitle>
          <CardDescription>
            Track student enrollments across your courses.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeferredEnrollmentsChart data={chartData} />
        </CardContent>
      </Card>

      {/* Table */}
      <RecentEnrollments data={enrollments} />
    </div>
  );
}

export default OverviewPage;
