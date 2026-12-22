"use client";

/**
 * Student Grades — CrestInEnglish LMS Admin
 * -------------------------------------------------------------------------
 * Single-file implementation per spec: no extra component/hook/util files.
 * Everything (types, dummy data, small presentational pieces, filter panel,
 * student detail panel, edit dialog, and the page itself) lives here.
 *
 * The visual structure remains intentionally local to this page. Data access,
 * authorization, validation, and grade calculations live in the server API.
 */

import * as React from "react";
import { useEffect, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  Download,
  X,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  MoreVertical,
  CalendarDays,
  Mail,
  Pencil,
  Eye,
  UserRound,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  TrendingUp,
  Award,
  CheckCircle2,
  ClipboardList,
  RotateCcw,
  Inbox,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar as UIAvatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/* ========================================================================
   TYPES
   ======================================================================== */

type SchoolGrade = 7 | 8 | 9 | 10 | 11 | 12;
type EducationSystem = "general" | "azhar";
type AssessmentType = "quiz" | "assignment" | "exam" | "practice";
type LetterGrade = "A" | "B" | "C" | "D" | "F";
type SubmissionStatus = "submitted" | "pending" | "late";
type PerformanceLevel = "excellent" | "good" | "average" | "needs-improvement";

interface GradeRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  avatar: string;
  schoolGrade: SchoolGrade | null;
  educationSystem: EducationSystem | null;

  courseId: string;
  courseName: string;

  assessmentId: string;
  assessmentName: string;
  assessmentType: AssessmentType;

  score: number;
  maxScore: number;
  percentage: number;
  letterGrade: LetterGrade;
  performanceLevel: PerformanceLevel;

  submissionStatus: SubmissionStatus;

  submittedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface CourseOption {
  id: string;
  name: string;
}

interface GradeStatistics {
  studentsWithGrades: number;
  averageScore: number | null;
  highestScore: number | null;
  passRate: number | null;
  completedAssessments: number;
  totalAssessmentRecords: number;
}

interface GradeDistributionItem {
  letter: LetterGrade;
  count: number;
}

interface StudentDetails {
  student: {
    id: string;
    name: string;
    email: string;
    avatar: string;
    schoolGrade: SchoolGrade | null;
    educationSystem: EducationSystem | null;
    createdAt: string | null;
  };
  statistics: {
    averagePercentage: number | null;
    totalGradedAssessments: number;
    totalAssessmentRecords: number;
    highestScore: number | null;
    lowestScore: number | null;
    passRate: number | null;
    letterGradeDistribution: GradeDistributionItem[];
  };
  assessmentHistory: GradeRecord[];
  performanceTrend: { date: string; percentage: number; assessmentName: string }[];
}

/* ========================================================================
   CONSTANTS
   ======================================================================== */

const SCHOOL_GRADES: SchoolGrade[] = [7, 8, 9, 10, 11, 12];

const ASSESSMENT_TYPE_LABEL: Record<AssessmentType, string> = {
  quiz: "Quiz",
  assignment: "Assignment",
  exam: "Exam",
  practice: "Practice test",
};

const PERFORMANCE_LABEL: Record<PerformanceLevel, string> = {
  excellent: "Excellent",
  good: "Good",
  average: "Average",
  "needs-improvement": "Needs improvement",
};

const SUBMISSION_STATUS_LABEL: Record<SubmissionStatus, string> = {
  submitted: "Submitted",
  pending: "Pending",
  late: "Late",
};

/* ========================================================================
   SMALL PURE HELPERS
   ======================================================================== */

function formatDate(date?: Date): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function initialsFor(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function toggleArrayValue<T>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
}

function useIsMobile(breakpoint = 1024) {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [breakpoint]);
  return isMobile;
}

/* ========================================================================
   VISUAL TOKENS
   ======================================================================== */

const LETTER_STYLES: Record<LetterGrade, string> = {
  A: "bg-[#111111] text-white border-[#111111]",
  B: "bg-[#E5E5E5] text-[#111111] border-[#E5E5E5]",
  C: "bg-white text-[#333333] border-[#737373]",
  D: "bg-[#F7F7F7] text-[#333333] border-[#E5E5E5]",
  F: "bg-white text-[#737373] border-dashed border-[#737373]",
};

const PERFORMANCE_BAR_COLOR: Record<PerformanceLevel, string> = {
  excellent: "bg-[#111111]",
  good: "bg-[#333333]",
  average: "bg-[#737373]",
  "needs-improvement": "bg-[#B8B8B8]",
};

const PERFORMANCE_TEXT_COLOR: Record<PerformanceLevel, string> = {
  excellent: "text-[#111111]",
  good: "text-[#333333]",
  average: "text-[#737373]",
  "needs-improvement": "text-[#737373]",
};

const LETTER_BAR_COLOR: Record<LetterGrade, string> = {
  A: "bg-[#111111]",
  B: "bg-[#333333]",
  C: "bg-[#737373]",
  D: "bg-[#A3A3A3]",
  F: "bg-[#E5E5E5]",
};

const GRID_TEMPLATE =
  "minmax(0,2.2fr) minmax(74px,.75fr) minmax(0,1.25fr) minmax(0,1.35fr) minmax(76px,.85fr) 52px minmax(105px,1.1fr) minmax(104px,1fr) 40px";

/* ========================================================================
   SMALL PRESENTATIONAL COMPONENTS
   ======================================================================== */

function StudentAvatar({
  avatarSrc,
  name,
  size = 36,
}: {
  avatarSrc: string;
  name: string;
  size?: number;
}) {
  return (
    <UIAvatar style={{ width: size, height: size }} className="shrink-0 border border-[#E5E5E5]">
      <AvatarImage src={avatarSrc} alt={name} />
      <AvatarFallback className="bg-[#F7F7F7] text-xs font-medium text-[#737373]">
        {initialsFor(name)}
      </AvatarFallback>
    </UIAvatar>
  );
}

function LetterGradeBadge({ letter, pending }: { letter: LetterGrade; pending?: boolean }) {
  if (pending) {
    return (
      <span className="inline-flex h-7 min-w-[30px] items-center justify-center rounded-[2px] border border-dashed border-[#E5E5E5] text-xs font-medium text-[#737373]">
        —
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex h-7 min-w-[30px] items-center justify-center rounded-[2px] border px-1.5 text-xs font-semibold",
        LETTER_STYLES[letter]
      )}
    >
      {letter}
    </span>
  );
}

function PerformanceIndicator({
  percentage,
  pending,
  performanceLevel,
}: {
  percentage: number;
  pending?: boolean;
  performanceLevel: PerformanceLevel;
}) {
  if (pending) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-20 bg-[#E5E5E5]" />
        <span className="text-xs text-[#737373]">—</span>
      </div>
    );
  }
  const level = performanceLevel;
  return (
    <div className="flex flex-col gap-1">
      <span className={cn("text-xs font-medium", PERFORMANCE_TEXT_COLOR[level])}>
        {PERFORMANCE_LABEL[level]}
      </span>
      <div className="h-1.5 w-24 overflow-hidden bg-[#E5E5E5]">
        <div
          className={cn("h-full", PERFORMANCE_BAR_COLOR[level])}
          style={{ width: `${Math.max(4, percentage)}%` }}
        />
      </div>
    </div>
  );
}

function ScoreCell({ record }: { record: GradeRecord }) {
  if (record.submissionStatus === "pending") {
    return <span className="text-xs italic text-[#737373]">Not submitted</span>;
  }
  return (
    <div className="flex flex-col">
      <span className="text-sm font-medium text-[#111111]">
        {record.score} / {record.maxScore}
      </span>
      <span className="text-xs text-[#737373]">{record.percentage}%</span>
    </div>
  );
}

function SubmissionDateCell({ record }: { record: GradeRecord }) {
  if (record.submissionStatus === "pending") {
    return <span className="text-xs italic text-[#737373]">Awaiting submission</span>;
  }
  return (
    <div className="flex underline  items-center gap-1 text-xs text-[#737373]">
      <CalendarDays className="h-3.5 w-3.5 text-[#A3A3A3]" />
      <span>{formatDate(record.submittedAt)}</span>
      {record.submissionStatus === "late" && (
        <span className="rounded-sm border border-[#737373] px-1 py-0.5 text-[10px] font-medium text-[#333333]">
          Late
        </span>
      )}
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  caption,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  caption?: string;
}) {
  return (
    <div className="min-w-0 px-4 py-5 sm:px-5">
      <div className="flex min-w-0 items-center gap-1.5 text-[#737373]">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate text-[11px] uppercase tracking-[0.12em] text-[#737373]">{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-[-0.04em] text-[#111111]">{value}</span>
      </div>
      {caption && <span className="mt-1 block text-[11px] text-[#737373]">{caption}</span>}
    </div>
  );
}

function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <div className="flex h-11 w-11 items-center justify-center border border-[#E5E5E5] bg-[#F7F7F7]">
        <Inbox className="h-5 w-5 text-[#737373]" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium text-[#333333]">No matching grade records</p>
        <p className="text-xs text-[#737373]">
          Try adjusting your filters or search term to see more results.
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onClear} className="mt-1">
        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
        Clear filters
      </Button>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey;
  dir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  const isActive = sortKey === activeKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className="inline-flex items-center gap-1 text-left hover:text-white"
    >
      {label}
      {isActive ? (
        dir === "asc" ? (
          <ChevronUp className="h-3 w-3" />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )
      ) : (
        <ChevronsUpDown className="h-3 w-3 opacity-0 group-hover:opacity-40" />
      )}
    </button>
  );
}

function MiniBarChart({ data }: { data: { letter: LetterGrade; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="flex h-20 items-end justify-between gap-2">
      {data.map((d) => (
        <div key={d.letter} className="flex flex-1 flex-col items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#737373]">{d.count}</span>
          <div className="flex h-12 w-full items-end overflow-hidden border border-[#E5E5E5] bg-white">
            <div
              className={cn(
                "w-full transition-all",
                d.count === 0 ? "bg-transparent" : LETTER_BAR_COLOR[d.letter]
              )}
              style={{ height: `${(d.count / max) * 100}%` }}
            />
          </div>
          <span className="text-[11px] text-[#737373]">{d.letter}</span>
        </div>
      ))}
    </div>
  );
}

function TrendSparkline({ points }: { points: { date: Date; percentage: number }[] }) {
  if (points.length < 2) {
    return (
      <div className="flex h-24 items-center justify-center text-xs text-[#737373]">
        Not enough history yet to show a trend.
      </div>
    );
  }
  const width = 320;
  const height = 88;
  const padding = 10;
  const xs = points.map((_, i) => padding + (i * (width - padding * 2)) / (points.length - 1));
  const ys = points.map(
    (p) => height - padding - (p.percentage / 100) * (height - padding * 2)
  );
  const path = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x},${ys[i]}`).join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Score trend over time">
      <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="#E5E5E5" strokeWidth={1} />
      <path d={path} fill="none" stroke="#111111" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
      {xs.map((x, i) => (
        <circle key={i} cx={x} cy={ys[i]} r={2.5} fill="#111111" />
      ))}
    </svg>
  );
}

function FilterCheckboxGroup<T extends string | number>({
  groupLabel,
  options,
  selected,
  onToggle,
}: {
  groupLabel: string;
  options: { value: T; label: string }[];
  selected: T[];
  onToggle: (value: T) => void;
}) {
  return (
    <div className="space-y-2.5">
      <p className="text-xs font-medium text-[#333333]">{groupLabel}</p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((opt) => {
          const checked = selected.includes(opt.value);
          const id = `${groupLabel}-${opt.value}`.toLowerCase().replace(/\s+/g, "-");
          return (
            <label
              key={String(opt.value)}
              htmlFor={id}
              className={cn(
                "flex min-h-10 min-w-0 cursor-pointer select-none items-center gap-2 border px-3 py-2 text-xs transition-colors",
                checked
                  ? "border-[#111111] bg-[#F7F7F7] font-medium text-[#111111]"
                  : "border-[#E5E5E5] bg-white text-[#333333] hover:border-[#737373]"
              )}
            >
              <Checkbox
                id={id}
                checked={checked}
                onCheckedChange={() => onToggle(opt.value)}
                className="size-4 rounded-[2px] border-[#737373] data-checked:border-[#111111] data-checked:bg-[#111111]"
              />
              <span className="min-w-0 truncate">{opt.label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/* ========================================================================
   FILTER STATE
   ======================================================================== */

type DateRangeOption = "all" | "7d" | "30d" | "90d" | "custom";
type SortKey = "name" | "schoolGrade" | "score" | "date";
type SortDir = "asc" | "desc";

interface FilterState {
  search: string;
  schoolGrades: SchoolGrade[];
  educationSystems: EducationSystem[];
  courseIds: string[];
  assessmentTypes: AssessmentType[];
  performanceLevels: PerformanceLevel[];
  letterGrades: LetterGrade[];
  submissionStatuses: SubmissionStatus[];
  dateRange: DateRangeOption;
  customFrom: string;
  customTo: string;
}

const DEFAULT_FILTERS: FilterState = {
  search: "",
  schoolGrades: [],
  educationSystems: [],
  courseIds: [],
  assessmentTypes: [],
  performanceLevels: [],
  letterGrades: [],
  submissionStatuses: [],
  dateRange: "all",
  customFrom: "",
  customTo: "",
};

function activeFilterCount(f: FilterState): number {
  return (
    f.schoolGrades.length +
    f.educationSystems.length +
    f.courseIds.length +
    f.assessmentTypes.length +
    f.performanceLevels.length +
    f.letterGrades.length +
    f.submissionStatuses.length +
    (f.dateRange !== "all" ? 1 : 0)
  );
}

/* ========================================================================
   FILTER PANEL (shared content for Sheet + Drawer)
   ======================================================================== */

function FilterSection({
  number,
  title,
  children,
}: {
  number: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-baseline gap-3 border-b border-[#E5E5E5] pb-3">
        <span className="font-mono text-[11px] font-medium tracking-[0.16em] text-[#737373]">{number}</span>
        <h3 className="text-sm font-semibold tracking-tight text-[#111111]">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function FilterPanelBody({
  filters,
  setFilters,
  courses,
  resultCount,
  avgScore,
  letterDistribution,
  analyticsLoading,
  analyticsError,
}: {
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  courses: CourseOption[];
  resultCount: number;
  avgScore: number | null;
  letterDistribution: { letter: LetterGrade; count: number }[];
  analyticsLoading: boolean;
  analyticsError: string | null;
}) {
  const toggleSchoolGrade = (value: SchoolGrade) => setFilters((prev) => ({ ...prev, schoolGrades: toggleArrayValue(prev.schoolGrades, value) }));
  const toggleEducationSystem = (value: EducationSystem) => setFilters((prev) => ({ ...prev, educationSystems: toggleArrayValue(prev.educationSystems, value) }));
  const toggleCourse = (value: string) => setFilters((prev) => ({ ...prev, courseIds: toggleArrayValue(prev.courseIds, value) }));
  const toggleAssessmentType = (value: AssessmentType) => setFilters((prev) => ({ ...prev, assessmentTypes: toggleArrayValue(prev.assessmentTypes, value) }));
  const togglePerformance = (value: PerformanceLevel) => setFilters((prev) => ({ ...prev, performanceLevels: toggleArrayValue(prev.performanceLevels, value) }));
  const toggleLetterGrade = (value: LetterGrade) => setFilters((prev) => ({ ...prev, letterGrades: toggleArrayValue(prev.letterGrades, value) }));
  const toggleSubmissionStatus = (value: SubmissionStatus) => setFilters((prev) => ({ ...prev, submissionStatuses: toggleArrayValue(prev.submissionStatuses, value) }));

  return (
    <div className="space-y-8 pb-6">
      <div className="sticky top-0 z-10 -mx-4 bg-white px-4 pb-4 pt-1 sm:-mx-6 sm:px-6">
        <label htmlFor="filter-student-search" className="mb-2 block text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">
          Find a student
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]" aria-hidden="true" />
          <Input
            id="filter-student-search"
            placeholder="Search by name or email…"
            value={filters.search}
            onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
            className="h-12 border-[#E5E5E5] bg-white pl-11 pr-4 text-sm text-[#111111] shadow-none placeholder:text-[#737373] focus-visible:border-[#111111] focus-visible:ring-2 focus-visible:ring-[#111111]/10"
          />
        </div>
      </div>

      <div className="border border-[#E5E5E5] border-t-2 border-t-[#111111] bg-[#F7F7F7] p-4 sm:p-5">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">Live analytics</p>
            <p className="mt-1 text-xs text-[#737373]">Updates as you refine the gradebook.</p>
          </div>
          <span className="shrink-0 text-[11px] font-medium text-[#737373]">
            {analyticsLoading ? "Updating…" : `${resultCount} matching`}
          </span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-[#E5E5E5] border-y border-[#E5E5E5] bg-white">
          <div className="px-3 py-4">
            <p className="text-3xl font-semibold tracking-[-0.05em] text-[#111111]">{resultCount}</p>
            <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#737373]">Records</p>
          </div>
          <div className="px-3 py-4">
            <p className="text-3xl font-semibold tracking-[-0.05em] text-[#111111]">
              {avgScore ?? "—"}{avgScore !== null && "%"}
            </p>
            <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-[#737373]">Avg. score</p>
          </div>
        </div>
        <div className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs font-medium text-[#333333]">Grade distribution</p>
            <span className="text-[11px] text-[#737373]">A through F</span>
          </div>
          {analyticsError ? (
            <p className="border border-dashed border-[#737373] px-3 py-4 text-center text-xs text-[#333333]">{analyticsError}</p>
          ) : resultCount > 0 ? (
            <MiniBarChart data={letterDistribution} />
          ) : (
            <p className="border border-dashed border-[#E5E5E5] px-3 py-4 text-center text-xs text-[#737373]">No records match yet.</p>
          )}
        </div>
      </div>

      <FilterSection number="01" title="Student information">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FilterCheckboxGroup
            groupLabel="School grade"
            options={SCHOOL_GRADES.map((g) => ({ value: g, label: `Grade ${g}` }))}
            selected={filters.schoolGrades}
            onToggle={toggleSchoolGrade}
          />
          <FilterCheckboxGroup
            groupLabel="Education system"
            options={[
              { value: "general" as EducationSystem, label: "General" },
              { value: "azhar" as EducationSystem, label: "Al-Azhar" },
            ]}
            selected={filters.educationSystems}
            onToggle={toggleEducationSystem}
          />
          <div className="sm:col-span-2">
            <FilterCheckboxGroup
              groupLabel="Course"
              options={courses.map((c) => ({ value: c.id, label: c.name }))}
              selected={filters.courseIds}
              onToggle={toggleCourse}
            />
          </div>
        </div>
      </FilterSection>

      <FilterSection number="02" title="Assessment">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FilterCheckboxGroup
            groupLabel="Assessment type"
            options={(Object.keys(ASSESSMENT_TYPE_LABEL) as AssessmentType[]).map((t) => ({
              value: t,
              label: ASSESSMENT_TYPE_LABEL[t],
            }))}
            selected={filters.assessmentTypes}
            onToggle={toggleAssessmentType}
          />
          <FilterCheckboxGroup
            groupLabel="Submission status"
            options={(Object.keys(SUBMISSION_STATUS_LABEL) as SubmissionStatus[]).map((s) => ({
              value: s,
              label: SUBMISSION_STATUS_LABEL[s],
            }))}
            selected={filters.submissionStatuses}
            onToggle={toggleSubmissionStatus}
          />
          <div className="space-y-2 sm:col-span-2">
            <p className="text-xs font-medium text-[#333333]">Submission date</p>
            <Select
              value={filters.dateRange}
              onValueChange={(v: DateRangeOption) => setFilters((f) => ({ ...f, dateRange: v }))}
            >
              <SelectTrigger className="h-11 border-[#E5E5E5] bg-white shadow-none focus:ring-[#111111]/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All time</SelectItem>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="90d">Last 90 days</SelectItem>
                <SelectItem value="custom">Custom range</SelectItem>
              </SelectContent>
            </Select>
            {filters.dateRange === "custom" && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pt-1">
                <Input
                  type="date"
                  value={filters.customFrom}
                  onChange={(e) => setFilters((f) => ({ ...f, customFrom: e.target.value }))}
                  className="h-11 min-w-0 border-[#E5E5E5] bg-white text-xs shadow-none focus-visible:border-[#111111] focus-visible:ring-[#111111]/10"
                  aria-label="Submission date from"
                />
                <span className="text-xs text-[#737373]">to</span>
                <Input
                  type="date"
                  value={filters.customTo}
                  onChange={(e) => setFilters((f) => ({ ...f, customTo: e.target.value }))}
                  className="h-11 min-w-0 border-[#E5E5E5] bg-white text-xs shadow-none focus-visible:border-[#111111] focus-visible:ring-[#111111]/10"
                  aria-label="Submission date to"
                />
              </div>
            )}
          </div>
        </div>
      </FilterSection>

      <FilterSection number="03" title="Performance">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FilterCheckboxGroup
            groupLabel="Performance level"
            options={(Object.keys(PERFORMANCE_LABEL) as PerformanceLevel[]).map((p) => ({
              value: p,
              label: PERFORMANCE_LABEL[p],
            }))}
            selected={filters.performanceLevels}
            onToggle={togglePerformance}
          />
          <FilterCheckboxGroup
            groupLabel="Letter grade"
            options={(["A", "B", "C", "D", "F"] as LetterGrade[]).map((l) => ({ value: l, label: l }))}
            selected={filters.letterGrades}
            onToggle={toggleLetterGrade}
          />
        </div>
      </FilterSection>

    </div>
  );
}

/* ========================================================================
   STUDENT DETAIL CONTENT (shared for Sheet + Drawer)
   ======================================================================== */

function StudentDetailBody({
  details,
  onEditRecord,
  onCopyEmail,
}: {
  details: StudentDetails;
  onEditRecord: (r: GradeRecord) => void;
  onCopyEmail: (email: string) => void;
}) {
  const student = details.student;
  const history = [...details.assessmentHistory].sort(
    (a, b) => (b.submittedAt ?? b.createdAt).getTime() - (a.submittedAt ?? a.createdAt).getTime()
  );
  const trend = details.performanceTrend.map((point) => ({
    date: new Date(point.date),
    percentage: point.percentage,
  }));

  return (
    <div className="space-y-8 pb-4">
      <div className="flex items-start gap-4 border-b border-[#E5E5E5] pb-6">
        <StudentAvatar avatarSrc={student.avatar} name={student.name} size={48} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold tracking-tight text-[#111111]">{student.name}</p>
          <button
            type="button"
            onClick={() => onCopyEmail(student.email)}
            className="mt-1 flex min-h-7 max-w-full items-center gap-1 text-xs text-[#737373] hover:text-[#111111]"
          >
            <Mail className="h-3 w-3 shrink-0" />
            <span className="truncate">{student.email}</span>
          </button>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge variant="outline" className="rounded-[2px] border-[#E5E5E5] font-normal text-[#333333]">
              {student.schoolGrade == null ? "Grade not set" : `Grade ${student.schoolGrade}`}
            </Badge>
            <Badge variant="outline" className="rounded-[2px] border-[#E5E5E5] font-normal text-[#333333]">
              {student.educationSystem === "azhar" ? "Al-Azhar" : student.educationSystem === "general" ? "General" : "System not set"}
            </Badge>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">Academic performance</p>
        <div className="grid grid-cols-2 divide-x divide-y divide-[#E5E5E5] border-y border-[#E5E5E5] sm:grid-cols-4 sm:divide-y-0">
          <div className="p-3">
            <p className="text-xl font-semibold tracking-tight text-[#111111]">{details.statistics.averagePercentage ?? "—"}{details.statistics.averagePercentage !== null && "%"}</p>
            <p className="mt-1 text-[11px] text-[#737373]">Average</p>
          </div>
          <div className="p-3">
            <p className="text-xl font-semibold tracking-tight text-[#111111]">{details.statistics.totalAssessmentRecords}</p>
            <p className="mt-1 text-[11px] text-[#737373]">Assessments</p>
          </div>
          <div className="p-3">
            <p className="text-xl font-semibold tracking-tight text-[#111111]">{details.statistics.highestScore ?? "—"}{details.statistics.highestScore !== null && "%"}</p>
            <p className="mt-1 text-[11px] text-[#737373]">Highest</p>
          </div>
          <div className="p-3">
            <p className="text-xl font-semibold tracking-tight text-[#111111]">{details.statistics.lowestScore ?? "—"}{details.statistics.lowestScore !== null && "%"}</p>
            <p className="mt-1 text-[11px] text-[#737373]">Lowest</p>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">Grade distribution</p>
        <MiniBarChart data={details.statistics.letterGradeDistribution} />
      </div>

      <div>
        <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">Score trend</p>
        <div className="border border-[#E5E5E5] p-3">
          <TrendSparkline points={trend} />
        </div>
      </div>

      <Separator />

      <div>
        <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-[#737373]">Assessment history</p>
        <div className="space-y-2">
          {history.length === 0 ? (
            <p className="border border-dashed border-[#E5E5E5] px-3 py-8 text-center text-xs text-[#737373]">
              No assessment history is available for this student.
            </p>
          ) : history.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-3 border border-[#E5E5E5] px-3 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[#333333]">{r.courseName}</p>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#737373]">
                  <span className="truncate">{r.assessmentName}</span>
                  <Badge variant="outline" className="h-4 shrink-0 rounded-[2px] border-[#E5E5E5] px-1 text-[10px] font-normal text-[#737373]">
                    {ASSESSMENT_TYPE_LABEL[r.assessmentType]}
                  </Badge>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <ScoreCell record={r} />
                <LetterGradeBadge letter={r.letterGrade} pending={r.submissionStatus === "pending"} />
                <span className="hidden text-xs text-[#737373] sm:inline">{formatDate(r.submittedAt)}</span>
                <Button variant="ghost" size="icon-sm" className="text-[#737373] hover:text-[#111111]" onClick={() => onEditRecord(r)}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ========================================================================
   EDIT SCORE DIALOG
   ======================================================================== */

function EditScoreDialog({
  record,
  open,
  onOpenChange,
  onSave,
  saving,
}: {
  record: GradeRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (recordId: string, newScore: number) => Promise<void>;
  saving: boolean;
}) {
  const [value, setValue] = useState(
    record && record.submissionStatus !== "pending" ? String(record.score) : "",
  );
  const [error, setError] = useState<string | null>(null);

  if (!record) return null;

  const validate = (raw: string): string | null => {
    if (raw.trim() === "") return "Enter a score.";
    const num = Number(raw);
    if (Number.isNaN(num)) return "Score must be a number.";
    if (num < 0) return "Score cannot be negative.";
    if (num > record.maxScore) return `Score cannot exceed ${record.maxScore}.`;
    return null;
  };

  const handleSave = async () => {
    const err = validate(value);
    if (err) {
      setError(err);
      return;
    }
    try {
      await onSave(record.id, Number(value));
      onOpenChange(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the score.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-[#E5E5E5] sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{record.submissionStatus === "pending" ? "Enter score" : "Edit score"}</DialogTitle>
          <DialogDescription>
            {record.assessmentName} · {record.studentName}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="flex items-center justify-between border border-[#E5E5E5] bg-[#F7F7F7] px-3 py-3 text-sm">
            <span className="text-[#737373]">Maximum score</span>
            <span className="font-medium text-[#333333]">{record.maxScore}</span>
          </div>
          {record.submissionStatus !== "pending" && (
            <div className="flex items-center justify-between border border-[#E5E5E5] bg-[#F7F7F7] px-3 py-3 text-sm">
              <span className="text-[#737373]">Current score</span>
              <span className="font-medium text-[#333333]">
                {record.score} / {record.maxScore} ({record.percentage}%)
              </span>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#333333]">New score</label>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={record.maxScore}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              placeholder={`0–${record.maxScore}`}
            />
            {error && <p className="text-xs text-[#333333]">{error}</p>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save score"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ApiGradeRecord = Omit<GradeRecord, "submittedAt" | "createdAt" | "updatedAt"> & {
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

interface GradebookApiData {
  records: ApiGradeRecord[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  statistics: GradeStatistics;
  gradeDistribution: GradeDistributionItem[];
  courseOptions: CourseOption[];
}

function mapGradeRecord(record: ApiGradeRecord | GradeRecord): GradeRecord {
  return {
    ...record,
    submittedAt: record.submittedAt ? new Date(record.submittedAt) : undefined,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  };
}

function buildGradeQuery(filters: FilterState, extras: Record<string, string> = {}) {
  const params = new URLSearchParams(extras);
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.schoolGrades.length) params.set("schoolGrades", filters.schoolGrades.join(","));
  if (filters.educationSystems.length) params.set("educationSystems", filters.educationSystems.join(","));
  if (filters.courseIds.length) params.set("courseIds", filters.courseIds.join(","));
  if (filters.assessmentTypes.length) params.set("assessmentTypes", filters.assessmentTypes.join(","));
  if (filters.performanceLevels.length) params.set("performanceLevels", filters.performanceLevels.join(","));
  if (filters.letterGrades.length) params.set("letterGrades", filters.letterGrades.join(","));
  if (filters.submissionStatuses.length) params.set("submissionStatuses", filters.submissionStatuses.join(","));
  if (filters.dateRange !== "all") {
    params.set("dateRange", filters.dateRange);
    if (filters.dateRange === "custom") {
      if (filters.customFrom) params.set("from", filters.customFrom);
      if (filters.customTo) params.set("to", filters.customTo);
    }
  }
  return params;
}

/* ========================================================================
   MAIN PAGE
   ======================================================================== */

export default function StudentGradesPage() {
  const isMobile = useIsMobile();

  const [records, setRecords] = useState<GradeRecord[]>([]);
  const [statistics, setStatistics] = useState<GradeStatistics>({
    studentsWithGrades: 0,
    averageScore: null,
    highestScore: null,
    passRate: null,
    completedAssessments: 0,
    totalAssessmentRecords: 0,
  });
  const [gradeDistribution, setGradeDistribution] = useState<GradeDistributionItem[]>(
    (["A", "B", "C", "D", "F"] as LetterGrade[]).map((letter) => ({ letter, count: 0 })),
  );
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 0 });
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [analyticsPreview, setAnalyticsPreview] = useState({
    matchingRecords: 0,
    statistics,
    gradeDistribution,
  });
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentDetails, setStudentDetails] = useState<StudentDetails | null>(null);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [editingRecord, setEditingRecord] = useState<GradeRecord | null>(null);
  const [savingRecordId, setSavingRecordId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const query = buildGradeQuery(filters, {
          page: String(page),
          limit: String(pageSize),
          sort: sortKey,
          direction: sortDir,
        });
        const response = await fetch(`/api/admin/grades?${query.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = (await response.json()) as { success?: boolean; data?: GradebookApiData; message?: string };
        if (!response.ok || !payload.success || !payload.data) {
          throw new Error(payload.message ?? "Unable to load grade records.");
        }
        setRecords(payload.data.records.map(mapGradeRecord));
        setPagination(payload.data.pagination);
        setStatistics(payload.data.statistics);
        setGradeDistribution(payload.data.gradeDistribution);
        setCourses(payload.data.courseOptions);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoadError(error instanceof Error ? error.message : "Unable to load grade records.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filters, page, pageSize, sortKey, sortDir, refreshToken]);

  useEffect(() => {
    if (!filterPanelOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const response = await fetch(`/api/admin/grades/analytics?${buildGradeQuery(draftFilters).toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = (await response.json()) as {
          success?: boolean;
          data?: { matchingRecords: number; statistics: GradeStatistics; gradeDistribution: GradeDistributionItem[] };
          message?: string;
        };
        if (!response.ok || !payload.success || !payload.data) {
          throw new Error(payload.message ?? "Unable to load filter analytics.");
        }
        setAnalyticsPreview(payload.data);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAnalyticsError(error instanceof Error ? error.message : "Unable to load filter analytics.");
      } finally {
        if (!controller.signal.aborted) setAnalyticsLoading(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [draftFilters, filterPanelOpen]);

  function handleSort(key: SortKey) {
    setPage(1);
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  }

  async function handleSaveScore(recordId: string, newScore: number) {
    setSavingRecordId(recordId);
    try {
      const response = await fetch(`/api/admin/grades/${recordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score: newScore }),
      });
      const payload = (await response.json()) as { success?: boolean; data?: { record?: ApiGradeRecord | null }; message?: string };
      if (!response.ok || !payload.success || !payload.data?.record) {
        throw new Error(payload.message ?? "Unable to save the score.");
      }
      const updatedRecord = mapGradeRecord(payload.data.record);
      setRecords((previous) => previous.map((record) => record.id === recordId ? updatedRecord : record));
      setStudentDetails((previous) => previous ? {
        ...previous,
        assessmentHistory: previous.assessmentHistory.map((record) => record.id === recordId ? updatedRecord : record),
      } : previous);
      toast.success(`Score updated for ${updatedRecord.studentName}`);
      setRefreshToken((value) => value + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save the score.");
      throw error;
    } finally {
      setSavingRecordId(null);
    }
  }

  function handleCopyEmail(email: string) {
    navigator.clipboard
      .writeText(email)
      .then(() => toast.success("Email copied to clipboard"))
      .catch(() => toast.error("Couldn't copy email"));
  }

  async function handleExportCsv() {
    try {
      const response = await fetch(`/api/admin/grades/export?${buildGradeQuery(filters, { sort: sortKey, direction: sortDir }).toString()}`, { cache: "no-store" });
      if (!response.ok) {
        const payload = (await response.json()) as { message?: string };
        throw new Error(payload.message ?? "Unable to export grade records.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `student-grades-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${pagination.total} records`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to export grade records.");
    }
  }

  function removeFilterChip(key: keyof FilterState, value?: string | number) {
    setPage(1);
    setFilters((f) => {
      if (key === "dateRange") return { ...f, dateRange: "all", customFrom: "", customTo: "" };
      if (key === "schoolGrades") return { ...f, schoolGrades: f.schoolGrades.filter((item) => item !== value) };
      if (key === "educationSystems") return { ...f, educationSystems: f.educationSystems.filter((item) => item !== value) };
      if (key === "courseIds") return { ...f, courseIds: f.courseIds.filter((item) => item !== value) };
      if (key === "assessmentTypes") return { ...f, assessmentTypes: f.assessmentTypes.filter((item) => item !== value) };
      if (key === "performanceLevels") return { ...f, performanceLevels: f.performanceLevels.filter((item) => item !== value) };
      if (key === "letterGrades") return { ...f, letterGrades: f.letterGrades.filter((item) => item !== value) };
      if (key === "submissionStatuses") return { ...f, submissionStatuses: f.submissionStatuses.filter((item) => item !== value) };
      return f;
    });
  }

  function handleOpenStudent(studentId: string) {
    setSelectedStudentId(studentId);
    setStudentDetails(null);
    setStudentError(null);
    setStudentLoading(true);
    void fetch(`/api/admin/grades/students/${studentId}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { success?: boolean; data?: StudentDetails; message?: string };
        if (!response.ok || !payload.success || !payload.data) throw new Error(payload.message ?? "Unable to load student details.");
        setStudentDetails({
          ...payload.data,
          assessmentHistory: payload.data.assessmentHistory.map(mapGradeRecord),
        });
      })
      .catch((error: unknown) => setStudentError(error instanceof Error ? error.message : "Unable to load student details."))
      .finally(() => setStudentLoading(false));
  }

  const chips: { key: keyof FilterState; value: string | number | undefined; label: string }[] = [
    ...filters.schoolGrades.map((g) => ({ key: "schoolGrades" as const, value: g, label: `Grade ${g}` })),
    ...filters.educationSystems.map((e) => ({
      key: "educationSystems" as const,
      value: e,
      label: e === "azhar" ? "Al-Azhar" : "General",
    })),
    ...filters.courseIds.map((id) => ({
      key: "courseIds" as const,
      value: id,
      label: courses.find((c) => c.id === id)?.name ?? id,
    })),
    ...filters.assessmentTypes.map((t) => ({
      key: "assessmentTypes" as const,
      value: t,
      label: ASSESSMENT_TYPE_LABEL[t],
    })),
    ...filters.performanceLevels.map((p) => ({
      key: "performanceLevels" as const,
      value: p,
      label: PERFORMANCE_LABEL[p],
    })),
    ...filters.letterGrades.map((l) => ({ key: "letterGrades" as const, value: l, label: `Grade ${l}` })),
    ...filters.submissionStatuses.map((s) => ({
      key: "submissionStatuses" as const,
      value: s,
      label: SUBMISSION_STATUS_LABEL[s],
    })),
    ...(filters.dateRange !== "all"
      ? [
          {
            key: "dateRange" as const,
            value: undefined,
            label:
              filters.dateRange === "custom"
                ? "Custom range"
                : filters.dateRange === "7d"
                ? "Last 7 days"
                : filters.dateRange === "30d"
                ? "Last 30 days"
                : "Last 90 days",
          },
        ]
      : []),
  ];

  const activeCount = activeFilterCount(filters);
  const totalPages = Math.max(1, pagination.totalPages);
  const currentPage = Math.min(page, totalPages);
  const paginated = records;

  function openFilterPanel() {
    setDraftFilters(filters);
    setAnalyticsPreview({ matchingRecords: pagination.total, statistics, gradeDistribution });
    setAnalyticsError(null);
    setFilterPanelOpen(true);
  }

  function applyDraftFilters() {
    setFilters(draftFilters);
    setPage(1);
    setFilterPanelOpen(false);
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#F7F7F7]">
      <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        {/* ---------------- Header ---------------- */}
        <div className="mb-8 flex flex-col gap-6 border-t-2 border-[#111111] pt-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.18em] text-[#737373]">Academic operations / gradebook</p>
            <h1 className="text-3xl font-semibold tracking-[-0.05em] text-[#111111] sm:text-4xl">Student Grades</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-[#737373]">
              Monitor academic performance, review assessment results, and track student progress.
            </p>
            <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-2xl font-semibold tracking-[-0.04em] text-[#111111]">{statistics.studentsWithGrades}</span>
              <span className="text-xs uppercase tracking-[0.12em] text-[#737373]">students with grade records</span>
            </div>
          </div>
          <Button onClick={handleExportCsv} className="h-11 w-full bg-[#111111] text-white hover:bg-[#333333] sm:w-auto">
            <Download className="mr-1.5 h-4 w-4" />
            Export grades
          </Button>
        </div>

        {/* ---------------- Performance overview ---------------- */}
        <div className="mb-8 grid grid-cols-2 divide-x divide-y divide-[#E5E5E5] border-y border-[#E5E5E5] bg-white sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-5">
          <StatTile icon={GraduationCap} label="Students with grades" value={String(statistics.studentsWithGrades)} />
          <StatTile
            icon={TrendingUp}
            label="Average score"
            value={statistics.averageScore !== null ? `${statistics.averageScore}%` : "—"}
          />
          <StatTile
            icon={Award}
            label="Highest score"
            value={statistics.highestScore !== null ? `${statistics.highestScore}%` : "—"}
          />
          <StatTile
            icon={CheckCircle2}
            label="Pass rate"
            value={statistics.passRate !== null ? `${statistics.passRate}%` : "—"}
            caption="Score of 60% or above"
          />
          <StatTile icon={ClipboardList} label="Assessments completed" value={String(statistics.completedAssessments)} />
        </div>

        {/* ---------------- Toolbar ---------------- */}
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]" />
            <Input
              aria-label="Search students"
              value={filters.search}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, search: e.target.value })); }}
              placeholder="Search students…"
              className="h-11 border-[#E5E5E5] bg-white pl-11 text-sm shadow-none placeholder:text-[#737373] focus-visible:border-[#111111] focus-visible:ring-2 focus-visible:ring-[#111111]/10"
            />
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <div className="w-full lg:hidden sm:w-[160px]">
              <Select value={sortKey} onValueChange={(v: SortKey) => handleSort(v)}>
                <SelectTrigger className="h-11 w-full border-[#E5E5E5] bg-white shadow-none focus:ring-[#111111]/10">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="score">Score</SelectItem>
                  <SelectItem value="date">Submission date</SelectItem>
                  <SelectItem value="schoolGrade">School grade</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" className="relative h-11 w-full border-[#E5E5E5] bg-white hover:border-[#111111] hover:bg-white sm:w-auto" onClick={openFilterPanel}>
              <SlidersHorizontal className="mr-1.5 h-4 w-4" />
              Filters
              {activeCount > 0 && (
                <span className="ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-[2px] bg-[#111111] px-1 text-[11px] font-medium text-white">
                  {activeCount}
                </span>
              )}
            </Button>
          </div>
        </div>

        {/* ---------------- Active filter chips ---------------- */}
        {(chips.length > 0 || filters.search) && (
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {filters.search && (
              <Badge variant="outline" className="gap-1 rounded-[2px] border-[#E5E5E5] bg-white font-normal text-[#333333]">
                “{filters.search}”
                <button aria-label="Remove search filter" className="flex size-5 items-center justify-center" onClick={() => { setPage(1); setFilters((f) => ({ ...f, search: "" })); }}>
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {chips.map((c, i) => (
              <Badge key={`${c.key}-${String(c.value)}-${i}`} variant="outline" className="gap-1 rounded-[2px] border-[#E5E5E5] bg-white font-normal text-[#333333]">
                {c.label}
                <button aria-label={`Remove ${c.label} filter`} className="flex size-5 items-center justify-center" onClick={() => removeFilterChip(c.key, c.value)}>
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {(chips.length > 0 || filters.search) && (
              <button
                onClick={() => { setPage(1); setFilters(DEFAULT_FILTERS); }}
                className="text-xs text-[#737373] underline-offset-2 hover:text-[#111111] hover:underline"
              >
                Clear all
              </button>
            )}
          </div>
        )}

        {/* ---------------- Gradebook ---------------- */}
        <div className="overflow-hidden border border-[#E5E5E5] bg-white">
          {/* Desktop header */}
          <div
            className="hidden grid-cols-[var(--grid)] items-center gap-3 border-b border-[#111111] bg-[#111111] px-5 py-3 text-[10px] font-medium uppercase tracking-[0.12em] text-white xl:grid group"
            style={{ "--grid": GRID_TEMPLATE } as React.CSSProperties}
          >
            <SortHeader label="Student" sortKey="name" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
            <SortHeader label="School grade" sortKey="schoolGrade" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
            <span>Course</span>
            <span>Assessment</span>
            <SortHeader label="Score" sortKey="score" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
            <span>Letter</span>
            <span>Performance</span>
            <SortHeader label="Submitted" sortKey="date" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
            <span />
          </div>

          {loadError ? (
            <div className="px-6 py-16 text-center text-sm text-[#333333]">{loadError}</div>
          ) : loading && paginated.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-[#737373]">Loading grade records…</div>
          ) : paginated.length === 0 ? (
            <EmptyState onClear={() => { setPage(1); setFilters(DEFAULT_FILTERS); }} />
          ) : (
            <>
              {/* Desktop rows */}
              <div className="hidden xl:block">
                {paginated.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => handleOpenStudent(r.studentId)}
                    className="grid cursor-pointer grid-cols-[var(--grid)] items-center gap-3 border-b border-[#E5E5E5] px-5 py-4 last:border-0 hover:bg-[#F7F7F7]"
                    style={{ "--grid": GRID_TEMPLATE } as React.CSSProperties}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <StudentAvatar avatarSrc={r.avatar} name={r.studentName} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#111111]">{r.studentName}</p>
                        <p className="truncate text-xs text-[#737373]">{r.studentEmail}</p>
                      </div>
                    </div>
                    <span className="truncate text-sm text-[#333333]">{r.schoolGrade == null ? "Grade —" : `Grade ${r.schoolGrade}`}</span>
                    <span className="min-w-0 truncate text-sm text-[#333333]">{r.courseName}</span>
                    <span className="min-w-0 truncate text-sm text-[#333333]">{r.assessmentName}</span>
                    <ScoreCell record={r} />
                    <LetterGradeBadge letter={r.letterGrade} pending={r.submissionStatus === "pending"} />
                    <PerformanceIndicator percentage={r.percentage} performanceLevel={r.performanceLevel} pending={r.submissionStatus === "pending"} />
                    <SubmissionDateCell record={r} />
                    <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
                      <RowActionsMenu
                        record={r}
                        onViewDetails={() => handleOpenStudent(r.studentId)}
                        onEditScore={() => setEditingRecord(r)}
                        onCopyEmail={() => handleCopyEmail(r.studentEmail)}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Mobile / tablet cards */}
              <div className="divide-y divide-[#E5E5E5] xl:hidden">
                {paginated.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => handleOpenStudent(r.studentId)}
                    className="flex cursor-pointer flex-col gap-4 p-4 active:bg-[#F7F7F7] sm:p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <StudentAvatar avatarSrc={r.avatar} name={r.studentName} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#111111]">{r.studentName}</p>
                          <p className="truncate text-xs text-[#737373]">{r.studentEmail}</p>
                        </div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <RowActionsMenu
                          record={r}
                          onViewDetails={() => handleOpenStudent(r.studentId)}
                          onEditScore={() => setEditingRecord(r)}
                          onCopyEmail={() => handleCopyEmail(r.studentEmail)}
                        />
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#737373]">
                      <span className="shrink-0">{r.schoolGrade == null ? "Grade —" : `Grade ${r.schoolGrade}`}</span>
                      <span className="min-w-0 truncate">{r.courseName}</span>
                    </div>
                    <p className="truncate border-l-2 border-[#111111] pl-3 text-xs text-[#737373]">{r.assessmentName}</p>
                    <div className="flex min-w-0 items-center justify-between gap-3 border-t border-[#E5E5E5] pt-3">
                      <ScoreCell record={r} />
                      <LetterGradeBadge letter={r.letterGrade} pending={r.submissionStatus === "pending"} />
                      <PerformanceIndicator percentage={r.percentage} performanceLevel={r.performanceLevel} pending={r.submissionStatus === "pending"} />
                    </div>
                    <SubmissionDateCell record={r} />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* ---------------- Pagination ---------------- */}
        {pagination.total > 0 && (
          <div className="mt-4 flex flex-col items-start justify-between gap-3 border-t border-[#E5E5E5] pt-4 sm:flex-row sm:items-center">
            <p className="text-xs text-[#737373]">
              Showing {(currentPage - 1) * pageSize + 1}–
              {Math.min(currentPage * pageSize, pagination.total)} of {pagination.total}
            </p>
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:gap-3">
              <Select value={String(pageSize)} onValueChange={(v) => { setPage(1); setPageSize(Number(v)); }}>
                <SelectTrigger className="h-9 w-[108px] border-[#E5E5E5] bg-white text-xs shadow-none focus:ring-[#111111]/10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10 / page</SelectItem>
                  <SelectItem value="25">25 / page</SelectItem>
                  <SelectItem value="50">50 / page</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 border-[#E5E5E5]"
                  disabled={currentPage === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="min-w-[54px] px-2 text-center text-xs text-[#737373]">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 border-[#E5E5E5]"
                  disabled={currentPage === totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ---------------- Filter panel: Sheet (desktop) / Drawer (mobile) ---------------- */}
      {isMobile ? (
        <Drawer open={filterPanelOpen} onOpenChange={setFilterPanelOpen}>
          <DrawerContent className="h-[92dvh] max-h-[92dvh] min-h-0 gap-0 rounded-t-[18px]">
            <DrawerHeader className="shrink-0 border-b border-[#E5E5E5] px-4 pb-4 pt-5 text-left">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#737373]">Gradebook controls</p>
              <DrawerTitle className="mt-1 text-xl font-semibold tracking-tight text-[#111111]">Filter records</DrawerTitle>
              <DrawerDescription className="mt-1 text-xs leading-5 text-[#737373]">Refine the gradebook and preview live analytics.</DrawerDescription>
            </DrawerHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4">
              <FilterPanelBody
                filters={draftFilters}
                setFilters={setDraftFilters}
                courses={courses}
                resultCount={analyticsPreview.matchingRecords}
                avgScore={analyticsPreview.statistics.averageScore}
                letterDistribution={analyticsPreview.gradeDistribution}
                analyticsLoading={analyticsLoading}
                analyticsError={analyticsError}
              />
            </div>
            <DrawerFooter className="shrink-0 flex-row gap-2 border-t border-[#E5E5E5] bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
              <Button variant="outline" className="h-11 min-w-0 flex-1 border-[#E5E5E5]" onClick={() => setDraftFilters(DEFAULT_FILTERS)}>
                Clear all
              </Button>
              <Button className="h-11 min-w-0 flex-1 bg-[#111111] hover:bg-[#333333]" onClick={applyDraftFilters}>
                Show {analyticsPreview.matchingRecords} results
              </Button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      ) : (
        <Sheet open={filterPanelOpen} onOpenChange={setFilterPanelOpen}>
          <SheetContent side="right" className="h-dvh w-full max-w-[540px] gap-0 p-0 sm:max-w-[540px]">
            <SheetHeader className="shrink-0 border-b border-[#E5E5E5] px-6 pb-5 pt-7 text-left">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#737373]">Gradebook controls</p>
              <SheetTitle className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-[#111111]">Filter records</SheetTitle>
              <SheetDescription className="mt-1 text-sm leading-6 text-[#737373]">Refine the gradebook and preview live analytics as you adjust filters.</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-5">
              <FilterPanelBody
                filters={draftFilters}
                setFilters={setDraftFilters}
                courses={courses}
                resultCount={analyticsPreview.matchingRecords}
                avgScore={analyticsPreview.statistics.averageScore}
                letterDistribution={analyticsPreview.gradeDistribution}
                analyticsLoading={analyticsLoading}
                analyticsError={analyticsError}
              />
            </div>
            <div className="shrink-0 border-t border-[#E5E5E5] bg-white px-6 pb-6 pt-4">
              <div className="flex gap-2">
                <Button variant="outline" className="h-11 flex-1 border-[#E5E5E5]" onClick={() => setDraftFilters(DEFAULT_FILTERS)}>
                  Clear all
                </Button>
                <Button className="h-11 flex-[1.4] bg-[#111111] hover:bg-[#333333]" onClick={applyDraftFilters}>
                  Show {analyticsPreview.matchingRecords} results
                </Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* ---------------- Student detail: Sheet (desktop) / Drawer (mobile) ---------------- */}
      {isMobile ? (
        <Drawer open={!!selectedStudentId} onOpenChange={(o) => !o && setSelectedStudentId(null)}>
          <DrawerContent className="h-[92dvh] max-h-[92dvh] min-h-0 gap-0 rounded-t-[18px]">
            <DrawerHeader className="shrink-0 border-b border-[#E5E5E5] px-4 pb-4 pt-5 text-left">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#737373]">Student record</p>
              <DrawerTitle className="mt-1 text-xl font-semibold tracking-tight text-[#111111]">Student details</DrawerTitle>
            </DrawerHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {studentLoading ? (
                <p className="py-12 text-center text-sm text-[#737373]">Loading student details…</p>
              ) : studentError ? (
                <p className="border border-dashed border-[#737373] px-3 py-12 text-center text-sm text-[#333333]">{studentError}</p>
              ) : studentDetails ? (
                <StudentDetailBody
                  details={studentDetails}
                  onEditRecord={(r) => setEditingRecord(r)}
                  onCopyEmail={handleCopyEmail}
                />
              ) : null}
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <Sheet open={!!selectedStudentId} onOpenChange={(o) => !o && setSelectedStudentId(null)}>
          <SheetContent className="h-dvh w-full max-w-[560px] gap-0 p-0 sm:max-w-[560px]">
            <SheetHeader className="shrink-0 border-b border-[#E5E5E5] px-6 pb-5 pt-7 text-left">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#737373]">Student record</p>
              <SheetTitle className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-[#111111]">Student details</SheetTitle>
              <SheetDescription className="sr-only">Academic performance and assessment history</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-6 pb-6">
              {studentLoading ? (
                <p className="py-12 text-center text-sm text-[#737373]">Loading student details…</p>
              ) : studentError ? (
                <p className="border border-dashed border-[#737373] px-3 py-12 text-center text-sm text-[#333333]">{studentError}</p>
              ) : studentDetails ? (
                <StudentDetailBody
                  details={studentDetails}
                  onEditRecord={(r) => setEditingRecord(r)}
                  onCopyEmail={handleCopyEmail}
                />
              ) : null}
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* ---------------- Edit score dialog ---------------- */}
      <EditScoreDialog
        key={editingRecord?.id ?? "no-record"}
        record={editingRecord}
        open={!!editingRecord}
        onOpenChange={(o) => !o && setEditingRecord(null)}
        onSave={handleSaveScore}
        saving={editingRecord ? savingRecordId === editingRecord.id : false}
      />
    </div>
  );
}

/* ========================================================================
   ROW ACTIONS MENU
   ======================================================================== */

function RowActionsMenu({
  record,
  onViewDetails,
  onEditScore,
  onCopyEmail,
}: {
  record: GradeRecord;
  onViewDetails: () => void;
  onEditScore: () => void;
  onCopyEmail: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-[#737373] hover:text-[#111111]">
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={onViewDetails}>
          <Eye className="mr-2 h-3.5 w-3.5" />
          View grade details
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onEditScore}>
          <Pencil className="mr-2 h-3.5 w-3.5" />
          {record.submissionStatus === "pending" ? "Enter score" : "Edit score"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onViewDetails}>
          <UserRound className="mr-2 h-3.5 w-3.5" />
          View student profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onCopyEmail}>
          <Mail className="mr-2 h-3.5 w-3.5" />
          Copy student email
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
