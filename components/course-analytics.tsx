"use client";

import {
  Activity,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  CircleDollarSign,
  CreditCard,
  GraduationCap,
  RefreshCw,
  Target,
  TrendingUp,
  Users,
  WalletCards,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface CourseAnalytics {
  success: boolean;
  generatedAt: string;
  course: {
    id: string;
    title: string;
    price: number;
    billingIntervalDays: number;
  };
  summary: {
    totalEnrolled: number;
    activeLearners: number;
    engagedLearners: number;
    totalRevenue: number;
    successfulPayments: number;
    averageRevenuePerLearner: number;
    averageProgress: number;
    completionRate: number;
    completedLearners: number;
    quizAttempts: number;
    averageQuizScore: number;
    quizPassRate: number;
    last30DayEnrollments: number;
    enrollmentGrowth: number;
    last30DayRevenue: number;
    revenueGrowth: number;
  };
  charts: {
    enrollmentTrend: {
      month: string;
      newEnrollments: number;
      totalEnrolled: number;
    }[];
    revenueTrend: { month: string; revenue: number; payments: number }[];
    activityTrend: {
      month: string;
      lessonActivity: number;
      completedLessons: number;
      activeLearners: number;
    }[];
    quizTrend: {
      month: string;
      attempts: number;
      averageScore: number;
      passRate: number;
    }[];
    enrollmentStatus: { label: string; learners: number }[];
    progressDistribution: { label: string; learners: number }[];
    scoreDistribution: { label: string; attempts: number }[];
    paymentMethods: { label: string; revenue: number; payments: number }[];
    audience: { label: string; learners: number }[];
  };
}

type AnalyticsStateProps = {
  analytics: CourseAnalytics | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

const neutralChartConfig = {
  value: { label: "Value", color: "#111111" },
  revenue: { label: "Revenue", color: "#111111" },
  enrollments: { label: "New enrollments", color: "#111111" },
  totalEnrolled: { label: "Total enrolled", color: "#737373" },
  activity: { label: "Lesson activity", color: "#111111" },
  completed: { label: "Completed lessons", color: "#737373" },
  score: { label: "Average score", color: "#111111" },
} satisfies ChartConfig;

const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const moneyFormatter = new Intl.NumberFormat("en-EG", {
  style: "currency",
  currency: "EGP",
  maximumFractionDigits: 0,
});

function formatNumber(value: number) {
  return compactNumber.format(value);
}

function formatMoney(value: number) {
  return moneyFormatter.format(value);
}

function GrowthPill({ value }: { value: number }) {
  const positive = value >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        positive ? "text-emerald-700" : "text-red-600",
      )}
    >
      <TrendingUp className={cn("size-3", !positive && "rotate-180")} aria-hidden />
      {positive ? "+" : ""}{value}%
    </span>
  );
}

function KpiCard({
  label,
  value,
  detail,
  icon: Icon,
  dark = false,
}: {
  label: string;
  value: string;
  detail?: React.ReactNode;
  icon: typeof Users;
  dark?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4 shadow-sm transition-shadow hover:shadow-md",
        dark
          ? "border-black bg-black text-white shadow-black/10"
          : "border-border/80 bg-card",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-xl",
            dark ? "bg-white/10 text-white" : "bg-muted text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        {detail && (
          <span className={cn(dark ? "text-white/70" : "text-muted-foreground")}>
            {detail}
          </span>
        )}
      </div>
      <p className={cn("mt-4 text-xs", dark ? "text-white/65" : "text-muted-foreground")}>
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </p>
    </div>
  );
}

function ChartCard({
  title,
  description,
  children,
  className,
  action,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  return (
    <section className={cn("min-w-0 rounded-2xl border bg-card p-4 shadow-sm sm:p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ChartEmpty({ label }: { label: string }) {
  return (
    <div className="flex h-[220px] flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-5 text-center">
      <BarChart3 className="size-5 text-muted-foreground" aria-hidden />
      <p className="mt-2 text-sm font-medium">No {label.toLowerCase()} yet</p>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
        This chart will fill in automatically as students interact with the course.
      </p>
    </div>
  );
}

function EmptyAnalytics({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed bg-muted/20 px-5 py-8 text-center">
      <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-black text-white">
        <BarChart3 className="size-5" aria-hidden />
      </div>
      <h3 className="mt-4 text-sm font-semibold">
        {error ? "Analytics are temporarily unavailable" : "Analytics are loading"}
      </h3>
      <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
        {error ?? "We are gathering the latest enrollment, revenue, progress, and activity data."}
      </p>
      {error && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="size-3.5" aria-hidden /> Try again
        </Button>
      )}
    </div>
  );
}

export function CourseAnalyticsOverview({
  analytics,
  loading,
  error,
  onRetry,
}: AnalyticsStateProps) {
  if (loading && !analytics) {
    return (
      <section className="space-y-3" aria-busy="true" aria-label="Loading course analytics">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Course performance</h3>
            <p className="text-xs text-muted-foreground">Loading the latest snapshot…</p>
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[94px] rounded-xl" />
          ))}
        </div>
      </section>
    );
  }

  if (!analytics) {
    return <EmptyAnalytics error={error} onRetry={onRetry} />;
  }

  const { summary } = analytics;
  return (
    <section className="space-y-3" aria-label="Course performance overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Course performance</h3>
          <p className="text-xs text-muted-foreground">
            A live snapshot of learners, revenue, and progress.
          </p>
        </div>
        <Badge variant="outline" className="rounded-full text-[11px] font-normal">
          Updated just now
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <KpiCard label="Enrolled" value={formatNumber(summary.totalEnrolled)} icon={Users} />
        <KpiCard label="Active now" value={formatNumber(summary.activeLearners)} icon={Activity} />
        <KpiCard label="Revenue" value={formatMoney(summary.totalRevenue)} icon={CircleDollarSign} dark />
        <KpiCard label="Avg. progress" value={`${summary.averageProgress}%`} icon={Target} />
      </div>

      <div className="grid gap-2 rounded-xl border bg-muted/20 p-3 text-xs sm:grid-cols-3">
        <div>
          <span className="text-muted-foreground">Completion rate</span>
          <p className="mt-1 font-semibold tabular-nums">{summary.completionRate}%</p>
        </div>
        <div>
          <span className="text-muted-foreground">Avg. revenue / learner</span>
          <p className="mt-1 font-semibold tabular-nums">{formatMoney(summary.averageRevenuePerLearner)}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Quiz pass rate</span>
          <p className="mt-1 font-semibold tabular-nums">{summary.quizPassRate}%</p>
        </div>
      </div>
    </section>
  );
}

export function CourseAnalyticsDashboard({
  analytics,
  loading,
  error,
  onRetry,
}: AnalyticsStateProps) {
  if (!analytics) {
    return (
      <div aria-busy={loading}>
        <EmptyAnalytics error={error} onRetry={onRetry} />
      </div>
    );
  }

  const { summary, charts } = analytics;
  const hasEnrollments = summary.totalEnrolled > 0;
  const hasRevenue = summary.totalRevenue > 0 || charts.revenueTrend.some((point) => point.revenue > 0);
  const hasActivity = charts.activityTrend.some((point) => point.lessonActivity > 0);
  const hasQuizzes = summary.quizAttempts > 0;
  const hasStatusData = charts.enrollmentStatus.some((item) => item.learners > 0);
  const hasProgress = charts.progressDistribution.some((item) => item.learners > 0);

  return (
    <div className="space-y-4" aria-busy={loading}>
      <div className="rounded-2xl bg-black p-5 text-white shadow-lg shadow-black/10 sm:p-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-white/55">
              Performance dashboard
            </p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
              {analytics.course.title}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/65">
              Everything that matters for this course in one place: acquisition, earnings,
              learning progress, and student engagement.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-white/10 bg-white/10 px-4 py-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/50">Last 30 days</p>
            <div className="mt-2 flex items-end gap-3">
              <div>
                <p className="text-2xl font-semibold tabular-nums">{formatNumber(summary.last30DayEnrollments)}</p>
                <p className="text-xs text-white/55">new learners</p>
              </div>
              <div className="h-8 w-px bg-white/15" />
              <div>
                <p className="text-2xl font-semibold tabular-nums">{formatMoney(summary.last30DayRevenue)}</p>
                <p className="text-xs text-white/55">revenue</p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
            <p className="text-xs text-white/55">Total enrolled</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{formatNumber(summary.totalEnrolled)}</p>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-white/65">
              <GrowthPill value={summary.enrollmentGrowth} />
              <span className="text-white/45">vs prior 30d</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
            <p className="text-xs text-white/55">Total revenue</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{formatMoney(summary.totalRevenue)}</p>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-white/65">
              <GrowthPill value={summary.revenueGrowth} />
              <span className="text-white/45">vs prior 30d</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
            <p className="text-xs text-white/55">Course completion</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{summary.completionRate}%</p>
            <p className="mt-1 text-[11px] text-white/45">{summary.completedLearners} learners finished</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.07] p-3">
            <p className="text-xs text-white/55">Quiz average</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{summary.averageQuizScore}%</p>
            <p className="mt-1 text-[11px] text-white/45">{summary.quizPassRate}% pass rate</p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active learners" value={formatNumber(summary.activeLearners)} detail={`${summary.engagedLearners} engaged`} icon={Activity} />
        <KpiCard label="Avg. revenue / learner" value={formatMoney(summary.averageRevenuePerLearner)} detail={`${summary.successfulPayments} payments`} icon={CircleDollarSign} />
        <KpiCard label="Average progress" value={`${summary.averageProgress}%`} detail={`${summary.completedLearners} complete`} icon={BookOpenCheck} />
        <KpiCard label="Quiz attempts" value={formatNumber(summary.quizAttempts)} detail={`${summary.averageQuizScore}% avg.`} icon={GraduationCap} />
      </div>

      <ChartCard
        title="Enrollment trend"
        description="New learners added each month, with the running total overlaid."
        action={<span className="text-xs font-medium tabular-nums text-muted-foreground">{formatNumber(summary.totalEnrolled)} total</span>}
      >
        {hasEnrollments ? (
          <ChartContainer config={neutralChartConfig} className="aspect-auto h-[240px] w-full">
            <AreaChart data={charts.enrollmentTrend} margin={{ top: 10, right: 8, bottom: 0, left: -22 }}>
              <defs>
                <linearGradient id="enrollment-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#111111" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="#111111" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={9} tick={{ fontSize: 11 }} minTickGap={24} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
              <Area type="monotone" dataKey="newEnrollments" name="New enrollments" stroke="var(--color-enrollments)" fill="url(#enrollment-fill)" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
              <Area type="monotone" dataKey="totalEnrolled" name="Total enrolled" stroke="var(--color-totalEnrolled)" fill="none" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
            </AreaChart>
          </ChartContainer>
        ) : (
          <ChartEmpty label="enrollments" />
        )}
      </ChartCard>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Revenue trend" description="Successful payments received from this course, in EGP.">
          {hasRevenue ? (
            <ChartContainer config={neutralChartConfig} className="aspect-auto h-[220px] w-full">
              <BarChart data={charts.revenueTrend} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={9} tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={(value) => `${value / 1000}k`} />
                <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
                <Bar dataKey="revenue" name="Revenue (EGP)" fill="var(--color-revenue)" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ChartContainer>
          ) : (
            <ChartEmpty label="revenue" />
          )}
        </ChartCard>

        <ChartCard title="Learner progress" description="How far enrolled learners have moved through the course.">
          {hasProgress ? (
            <ChartContainer config={neutralChartConfig} className="aspect-auto h-[220px] w-full">
              <BarChart data={charts.progressDistribution} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={9} tick={{ fontSize: 10 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
                <Bar dataKey="learners" name="Learners" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ChartContainer>
          ) : (
            <ChartEmpty label="progress data" />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Enrollment status" description="Current access state for every learner who enrolled.">
          {hasStatusData ? (
            <div className="flex min-h-[220px] items-center gap-4">
              <ChartContainer config={neutralChartConfig} className="aspect-square h-[210px] max-w-[58%] shrink-0">
                <PieChart>
                  <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                  <Pie data={charts.enrollmentStatus} dataKey="learners" nameKey="label" innerRadius={56} outerRadius={82} paddingAngle={3} strokeWidth={0}>
                    {charts.enrollmentStatus.map((entry, index) => (
                      <Cell key={entry.label} fill={["#111111", "#525252", "#a3a3a3", "#d4d4d4", "#e5e5e5"][index] ?? "#111111"} />
                    ))}
                  </Pie>
                </PieChart>
              </ChartContainer>
              <div className="min-w-0 space-y-2">
                {charts.enrollmentStatus.map((entry, index) => (
                  <div key={entry.label} className="flex items-center gap-2 text-xs">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: ["#111111", "#525252", "#a3a3a3", "#d4d4d4", "#e5e5e5"][index] ?? "#111111" }} />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.label}</span>
                    <span className="font-semibold tabular-nums">{entry.learners}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <ChartEmpty label="status data" />
          )}
        </ChartCard>

        <ChartCard title="Quiz performance" description="Score distribution across all submitted quiz attempts.">
          {hasQuizzes ? (
            <ChartContainer config={neutralChartConfig} className="aspect-auto h-[220px] w-full">
              <BarChart data={charts.scoreDistribution} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={9} tick={{ fontSize: 10 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
                <Bar dataKey="attempts" name="Attempts" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ChartContainer>
          ) : (
            <ChartEmpty label="quiz attempts" />
          )}
        </ChartCard>
      </div>

      <ChartCard title="Student activity" description="Monthly lesson activity and completed lessons across the course.">
        {hasActivity ? (
          <ChartContainer config={neutralChartConfig} className="aspect-auto h-[240px] w-full">
            <AreaChart data={charts.activityTrend} margin={{ top: 10, right: 8, bottom: 0, left: -22 }}>
              <defs>
                <linearGradient id="activity-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#111111" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="#111111" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={9} tick={{ fontSize: 11 }} minTickGap={24} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
              <Area type="monotone" dataKey="lessonActivity" name="Lesson activity" stroke="var(--color-activity)" fill="url(#activity-fill)" strokeWidth={2.5} dot={false} />
              <Area type="monotone" dataKey="completedLessons" name="Completed lessons" stroke="var(--color-completed)" fill="none" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
            </AreaChart>
          </ChartContainer>
        ) : (
          <ChartEmpty label="student activity" />
        )}
      </ChartCard>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Revenue mix" description="How successful course payments were collected.">
          {charts.paymentMethods.length ? (
            <div className="space-y-4 py-2">
              {charts.paymentMethods.map((method, index) => {
                const share = summary.totalRevenue ? (method.revenue / summary.totalRevenue) * 100 : 0;
                return (
                  <div key={method.label}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-2">
                        {method.label === "Card" ? <CreditCard className="size-4 text-muted-foreground" aria-hidden /> : <WalletCards className="size-4 text-muted-foreground" aria-hidden />}
                        <span className="font-medium">{method.label}</span>
                      </div>
                      <span className="font-semibold tabular-nums">{formatMoney(method.revenue)}</span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", index === 0 ? "bg-black" : "bg-neutral-400")} style={{ width: `${Math.max(share, method.revenue ? 3 : 0)}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{method.payments} successful payments · {share.toFixed(1)}% of revenue</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <ChartEmpty label="payment data" />
          )}
        </ChartCard>

        <ChartCard title="Learner audience" description="Grade and education-system mix of enrolled learners.">
          {charts.audience.length ? (
            <div className="space-y-2.5 py-1">
              {charts.audience.slice(0, 6).map((item, index) => {
                const share = summary.totalEnrolled ? (item.learners / summary.totalEnrolled) * 100 : 0;
                return (
                  <div key={item.label} className="flex items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold tabular-nums">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="truncate font-medium">{item.label}</span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">{item.learners}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-black" style={{ width: `${Math.max(share, item.learners ? 3 : 0)}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <ChartEmpty label="audience data" />
          )}
        </ChartCard>
      </div>

      <div className="flex items-start gap-3 rounded-xl border bg-muted/20 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
        <p>
          Revenue includes successful initial payments and renewals. Progress and completion are calculated from recorded lesson progress, while quiz metrics use submitted attempts only.
        </p>
      </div>
    </div>
  );
}
