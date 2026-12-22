"use client";

import React, { useEffect, useMemo, useState, useCallback } from "react";
import { toast } from "sonner";
import {
  Search,
  SlidersHorizontal,
  X,
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  UserCog,
  Copy,
  Users,
  CalendarDays,
  Inbox,
  GraduationCap,
  CircleDashed,
  Globe,
  KeyRound,
  ChevronDown,
  RotateCcw,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
import { Calendar } from "@/components/ui/calendar";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";

import type { Avatar as AvatarAsset } from "@/lib/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// ---------------------------------------------------------------------------
// Schema — mirrors the production Mongoose User model
// ---------------------------------------------------------------------------

const GRADES = [
  "grade-7",
  "grade-8",
  "grade-9",
  "grade-10",
  "grade-11",
  "grade-12",
] as const;

type Grade = (typeof GRADES)[number];
type EducationSystem = "azhar" | "general";
type AuthProvider = "credentials" | "google";
type UserRole = "admin" | "student";

interface IUser {
  _id: string;
  name: string;
  email: string;
  avatar: AvatarAsset;
  grade?: Grade;
  educationSystem?: EducationSystem;
  provider: AuthProvider;
  role: UserRole;
  onboardingComplete: boolean;
  createdAt: Date;
  updatedAt: Date;
}

type IUserApiResponse = Omit<IUser, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
};

const GRADE_LABEL: Record<Grade, string> = {
  "grade-7": "Grade 7",
  "grade-8": "Grade 8",
  "grade-9": "Grade 9",
  "grade-10": "Grade 10",
  "grade-11": "Grade 11",
  "grade-12": "Grade 12",
};

const EDUCATION_LABEL: Record<EducationSystem, string> = {
  azhar: "Al-Azhar",
  general: "General",
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatDate(date: Date): string {
  return dateFormatter.format(date);
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
}

type DateRangeKey = "all" | "7d" | "30d" | "90d" | "custom";

interface FilterState {
  search: string;
  role: UserRole | "all";
  grade: Grade | "all";
  educationSystem: EducationSystem | "all";
  provider: AuthProvider | "all";
  onboarding: "all" | "complete" | "incomplete";
  dateRange: DateRangeKey;
  customFrom?: Date;
  customTo?: Date;
}

const DEFAULT_FILTERS: FilterState = {
  search: "",
  role: "all",
  grade: "all",
  educationSystem: "all",
  provider: "all",
  onboarding: "all",
  dateRange: "all",
};

function matchesDateRange(user: IUser, filters: FilterState): boolean {
  if (filters.dateRange === "all") return true;
  const now = new Date("2026-12-20T09:00:00Z").getTime();
  const created = user.createdAt.getTime();

  if (filters.dateRange === "7d") return now - created <= 7 * 86400000;
  if (filters.dateRange === "30d") return now - created <= 30 * 86400000;
  if (filters.dateRange === "90d") return now - created <= 90 * 86400000;
  if (filters.dateRange === "custom") {
    if (filters.customFrom && created < filters.customFrom.getTime())
      return false;
    if (filters.customTo && created > filters.customTo.getTime() + 86399999)
      return false;
    return true;
  }
  return true;
}

function applyFilters(users: IUser[], filters: FilterState): IUser[] {
  const q = filters.search.trim().toLowerCase();
  return users.filter((u) => {
    if (
      q &&
      !(u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    ) {
      return false;
    }
    if (filters.role !== "all" && u.role !== filters.role) return false;
    if (filters.grade !== "all" && u.grade !== filters.grade) return false;
    if (
      filters.educationSystem !== "all" &&
      u.educationSystem !== filters.educationSystem
    )
      return false;
    if (filters.provider !== "all" && u.provider !== filters.provider)
      return false;
    if (filters.onboarding === "complete" && !u.onboardingComplete)
      return false;
    if (filters.onboarding === "incomplete" && u.onboardingComplete)
      return false;
    if (!matchesDateRange(u, filters)) return false;
    return true;
  });
}

function countActiveFilters(filters: FilterState): number {
  let n = 0;
  if (filters.search.trim()) n += 1;
  if (filters.role !== "all") n += 1;
  if (filters.grade !== "all") n += 1;
  if (filters.educationSystem !== "all") n += 1;
  if (filters.provider !== "all") n += 1;
  if (filters.onboarding !== "all") n += 1;
  if (filters.dateRange !== "all") n += 1;
  return n;
}

function useIsDesktop(breakpoint = 1024): boolean {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(`(min-width: ${breakpoint}px)`);
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [breakpoint]);
  return isDesktop;
}

type SortKey = "name" | "createdAt";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 10;

const CHART_CONFIG: ChartConfig = {
  count: {
    label: "Students",
    color: "#2F4A3E",
  },
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const AllStudentPage = () => {
  const [users, setUsers] = useState<IUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters] =
    useState<FilterState>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [detailsUser, setDetailsUser] = useState<IUser | null>(null);

  const fetchUsers = async () => {
    try {
      setIsLoading(true);

      const response = await fetch("/api/auth/users", {
        method: "GET",
        cache: "no-store",
      });

      const results = await response.json();

      if (!response.ok || !results?.success) {
        toast.error("Something Went Wrong", {
          description: results?.message,
        });
        return;
      }

      if (!Array.isArray(results.users)) {
        throw new Error("Invalid users response.");
      }

      const apiUsers = results.users as IUserApiResponse[];

      const normalizedUsers: IUser[] = apiUsers.map((user) => ({
        ...user,
        createdAt: new Date(user.createdAt),
        updatedAt: new Date(user.updatedAt),
      }));

      setUsers(normalizedUsers);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Something Went Wrong.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    React.startTransition(() => {
      void fetchUsers();
    });
  }, []);

  const isDesktop = useIsDesktop(1024);

  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), 650);
    return () => clearTimeout(timer);
  }, []);

  const filteredUsers = useMemo(
    () => applyFilters(users, filters),
    [users, filters],
  );
  const draftFilteredUsers = useMemo(
    () => applyFilters(users, draftFilters),
    [users, draftFilters],
  );

  const sortedUsers = useMemo(() => {
    const copy = [...filteredUsers];

    copy.sort((a, b) => {
      let cmp = 0;

      if (sortKey === "name") {
        cmp = a.name.localeCompare(b.name);
      }

      if (sortKey === "createdAt") {
        cmp = a.createdAt.getTime() - b.createdAt.getTime();
      }

      return sortDir === "asc" ? cmp : -cmp;
    });

    return copy;
  }, [filteredUsers, sortKey, sortDir]);

  const visibleUsers = sortedUsers.slice(0, visibleCount);
  const activeFilterCount = countActiveFilters(filters);

  const toggleSort = useCallback((key: SortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        return prevKey;
      }
      setSortDir("asc");
      return key;
    });
  }, []);

  const handleRoleChange = useCallback(
    (userId: string, nextRole: UserRole) => {
      setUsers((prev) =>
        prev.map((u) =>
          u._id === userId
            ? {
                ...u,
                role: nextRole,
                grade:
                  nextRole === "admin" ? undefined : (u.grade ?? "grade-9"),
                educationSystem:
                  nextRole === "admin"
                    ? undefined
                    : (u.educationSystem ?? "general"),
              }
            : u,
        ),
      );
      const user = users.find((u) => u._id === userId);
      toast.success(`Role updated`, {
        description: `${user?.name ?? "This user"} is now ${
          nextRole === "admin" ? "an admin" : "a student"
        }.`,
      });
    },
    [users],
  );

  const handleCopyEmail = useCallback((email: string) => {
    void navigator.clipboard.writeText(email);
    toast.success("Email copied", { description: email });
  }, []);

  const applyDraftFilters = () => {
    setFilters(draftFilters);
    setFilterOpen(false);
  };

  const clearDraftFilters = () => setDraftFilters(DEFAULT_FILTERS);

  const removeFilter = (key: keyof FilterState) => {
    setFilters((prev) => ({ ...prev, [key]: DEFAULT_FILTERS[key] }));
  };

  const gradeDistribution = useMemo(() => {
    const counts = new Map<Grade, number>(GRADES.map((g) => [g, 0]));
    draftFilteredUsers.forEach((u) => {
      if (u.grade) counts.set(u.grade, (counts.get(u.grade) ?? 0) + 1);
    });
    return GRADES.map((g) => ({
      grade: GRADE_LABEL[g].replace("Grade ", "G"),
      count: counts.get(g) ?? 0,
    }));
  }, [draftFilteredUsers]);

  const handleChangingUserRole = async (
    userId: string,
    role: "admin" | "student",
  ) => {
    try {
      const response = await fetch(`/api/admin/users/${userId}/role`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role }),
      });

      const data = await response.json();

      if (!response.ok || !data?.success) {
        toast.error("Something Went Wrong", {
          description: data?.message,
        });
        return;
      }

      toast.success("Done!", {
        description: data?.message,
      });

      await fetchUsers();
    } catch (error) {
      toast.error(
        error instanceof Error ? error?.message : "Something Went Wrong.",
      );
      return;
    }
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
        <div className="mx-auto max-w-[1400px]">
          {/* ---------------------------------------------------------- */}
          {/* Heading                                                    */}
          {/* ---------------------------------------------------------- */}
          <header className="mb-8 flex flex-col gap-4 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-[#EAEAE4] bg-white px-3 py-1 text-xs font-medium text-[#6B6963]">
                <Users className="h-3.5 w-3.5" />
                {isLoading ? (
                  <Skeleton className="h-3 w-16 bg-[#EFEEE9]" />
                ) : (
                  <span className="font-normal! underline">
                    {users.length} students.
                  </span>
                )}
              </div>
              <h1 className="text-[28px] font-semibold tracking-[-0.01em] text-[#242424] sm:text-[32px]">
                Students.
              </h1>
              <p className="mt-1.5 max-w-md text-[14.5px] leading-relaxed text-[#86847F]">
                Manage student accounts, review profiles, and
                control&nbsp;account permissions.
              </p>
            </div>
          </header>

          {/* ---------------------------------------------------------- */}
          {/* Controls                                                   */}
          {/* ---------------------------------------------------------- */}
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9C9A94]" />
              <Input
                value={filters.search}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, search: e.target.value }))
                }
                placeholder="Search by name or email"
                className="h-9 rounded-md border-[#EAEAE4] bg-white pl-9 text-[14px] text-zinc-800! placeholder:text-[#9C9A94] focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25 focus-visible:ring-offset-0"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden text-sm text-[#86847F] sm:inline">
                {isLoading ? "Loading…" : `${filteredUsers.length} matching`}
              </span>
              <Button
                variant="outline"
                onClick={() => setFilterOpen(true)}
                className="relative h-10 gap-2 rounded-xl border-[#EAEAE4] bg-white text-[#242424] hover:bg-[#F3F2EF] focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filters
                {activeFilterCount > 0 && (
                  <Badge className="ml-1 h-5 min-w-5 rounded-full border-none bg-[#2F4A3E] px-1.5 text-[11px] font-semibold text-white hover:bg-[#2F4A3E]">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </div>
          </div>

          {/* Active filter chips */}
          {activeFilterCount > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-2">
              {filters.search.trim() && (
                <FilterChip
                  label={`Search: “${filters.search.trim()}”`}
                  onRemove={() => removeFilter("search")}
                />
              )}
              {filters.role !== "all" && (
                <FilterChip
                  label={`Role: ${filters.role === "admin" ? "Admin" : "Student"}`}
                  onRemove={() => removeFilter("role")}
                />
              )}
              {filters.grade !== "all" && (
                <FilterChip
                  label={GRADE_LABEL[filters.grade]}
                  onRemove={() => removeFilter("grade")}
                />
              )}
              {filters.educationSystem !== "all" && (
                <FilterChip
                  label={EDUCATION_LABEL[filters.educationSystem]}
                  onRemove={() => removeFilter("educationSystem")}
                />
              )}
              {filters.provider !== "all" && (
                <FilterChip
                  label={
                    filters.provider === "google"
                      ? "Google"
                      : "Email & password"
                  }
                  onRemove={() => removeFilter("provider")}
                />
              )}
              {filters.onboarding !== "all" && (
                <FilterChip
                  label={
                    filters.onboarding === "complete"
                      ? "Onboarded"
                      : "Not onboarded"
                  }
                  onRemove={() => removeFilter("onboarding")}
                />
              )}
              {filters.dateRange !== "all" && (
                <FilterChip
                  label={
                    filters.dateRange === "7d"
                      ? "Last 7 days"
                      : filters.dateRange === "30d"
                        ? "Last 30 days"
                        : filters.dateRange === "90d"
                          ? "Last 90 days"
                          : "Custom range"
                  }
                  onRemove={() => removeFilter("dateRange")}
                />
              )}
              <button
                onClick={() => setFilters(DEFAULT_FILTERS)}
                className="text-xs font-medium text-[#86847F] underline-offset-2 transition hover:text-[#242424] hover:underline"
              >
                Clear all
              </button>
            </div>
          )}

          {/* ---------------------------------------------------------- */}
          {/* Records container                                          */}
          {/* ---------------------------------------------------------- */}

          <div className="overflow-hidden rounded-[22px] border border-[#EAEAE4] bg-white shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
            {/* Desktop shadcn table */}
            <div className="hidden lg:block">
              <Table className="min-w-[1000px] table-fixed">
                <TableHeader>
                  <TableRow className="border-b border-[#D8D7D0] bg-[#F3F2EF] hover:bg-[#F3F2EF]">
                    <TableHead className="w-[26%] border-r border-[#D8D7D0] px-4 py-3">
                      <HeaderCell
                        label="Name"
                        sortable
                        sortKey="name"
                        activeKey={sortKey}
                        dir={sortDir}
                        onSort={toggleSort}
                      />
                    </TableHead>

                    <TableHead className="w-[10%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell label="Role" />
                    </TableHead>

                    <TableHead className="w-[10%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell label="Grade" />
                    </TableHead>

                    <TableHead className="w-[13%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell label="Education" />
                    </TableHead>

                    <TableHead className="w-[11%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell label="Account" />
                    </TableHead>

                    <TableHead className="w-[13%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell label="Onboarding" />
                    </TableHead>

                    <TableHead className="w-[12%] border-r border-[#D8D7D0] px-3 py-3">
                      <HeaderCell
                        label="Created"
                        sortable
                        sortKey="createdAt"
                        activeKey={sortKey}
                        dir={sortDir}
                        onSort={toggleSort}
                      />
                    </TableHead>

                    <TableHead className="w-[44px] px-2 py-3 text-center">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {!isLoading &&
                    visibleUsers.map((user) => (
                      <TableRow
                        key={user._id}
                        className="border-b border-[#F2F1ED] transition-colors motion-safe:duration-150 hover:bg-[#FAFAF8]"
                      >
                        <TableCell className="min-w-0 px-4 py-3.5">
                          <NameCell
                            user={user}
                            onView={() => setDetailsUser(user)}
                          />
                        </TableCell>

                        <TableCell className="px-3 py-3.5">
                          <RoleBadge role={user.role} />
                        </TableCell>

                        <TableCell className="px-3 py-3.5 text-xs text-zinc-700">
                          {user.grade ? (
                            GRADE_LABEL[user.grade]
                          ) : (
                            <Muted>—</Muted>
                          )}
                        </TableCell>

                        <TableCell className="px-3 py-3.5 text-xs text-zinc-700">
                          {user.educationSystem ? (
                            EDUCATION_LABEL[user.educationSystem]
                          ) : (
                            <Muted>—</Muted>
                          )}
                        </TableCell>

                        <TableCell className="px-3 py-3.5">
                          <ProviderTag provider={user.provider} />
                        </TableCell>

                        <TableCell className="px-3 py-3.5">
                          <OnboardingTag complete={user.onboardingComplete} />
                        </TableCell>

                        <TableCell className="whitespace-nowrap px-3 py-3.5">
                          <div className="flex items-center gap-1 text-xs cursor-pointer transition-all duration-200 ease-out underline text-[#86847F]">
                            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                            {formatDate(user.createdAt)}
                          </div>
                        </TableCell>

                        <TableCell className="px-2 py-3.5 text-center">
                          <RowActions
                            user={user}
                            onCopyEmail={() => handleCopyEmail(user.email)}
                            onRoleChange={(r) => handleChangingUserRole(user._id, r)}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>

            {/* Loading skeleton */}
            {isLoading && (
              <div className="divide-y divide-[#F2F1ED]">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-4 px-6 py-4">
                    <Skeleton className="h-9 w-9 shrink-0 rounded-full bg-[#F0EFEB]" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-36 bg-[#F0EFEB]" />
                      <Skeleton className="h-3 w-48 bg-[#F0EFEB]" />
                    </div>
                    <Skeleton className="hidden h-6 w-20 rounded-full bg-[#F0EFEB] lg:block" />
                    <Skeleton className="hidden h-3 w-16 bg-[#F0EFEB] lg:block" />
                  </div>
                ))}
              </div>
            )}

            {/* Empty state */}
            {!isLoading && visibleUsers.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F3F2EF]">
                  <Inbox className="h-5 w-5 text-[#9C9A94]" />
                </div>

                <div className="space-y-1">
                  <p className="text-[14.5px] font-medium text-[#242424]">
                    No students match these filters
                  </p>
                  <p className="text-[13.5px] text-[#86847F]">
                    Try removing a filter or searching a different name.
                  </p>
                </div>

                {activeFilterCount > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    className="mt-1 gap-1.5 rounded-lg border-[#EAEAE4] text-[#242424] hover:bg-[#F3F2EF]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Clear filters
                  </Button>
                )}
              </div>
            )}

            {/* Mobile / tablet stacked records */}
            {!isLoading && visibleUsers.length > 0 && (
              <div className="divide-y divide-[#F2F1ED] lg:hidden">
                {visibleUsers.map((user) => (
                  <div
                    key={user._id}
                    className="flex items-start gap-3 px-4 py-4 sm:px-6"
                  >
                    <UserAvatar user={user} className="h-10 w-10" />

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-medium text-[#242424]">
                            {user.name}
                          </p>
                          <p className="truncate text-[12.5px] text-[#86847F]">
                            {user.email}
                          </p>
                        </div>

                        <RowActions
                          user={user}
                          onCopyEmail={() => handleCopyEmail(user.email)}
                          onRoleChange={(r) => handleRoleChange(user._id, r)}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <RoleBadge role={user.role} />
                        <ProviderTag provider={user.provider} compact />

                        <OnboardingTag
                          complete={user.onboardingComplete}
                          compact
                        />

                        {user.grade && (
                          <span className="rounded-full border border-[#EAEAE4] px-2 py-0.5 text-[11px] text-[#6B6963]">
                            {GRADE_LABEL[user.grade]}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[12px] text-[#9C9A94]">
                        <CalendarDays className="h-3 w-3" />
                        {formatDate(user.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Footer: load more */}
            {!isLoading &&
              visibleUsers.length > 0 &&
              visibleCount < sortedUsers.length && (
                <div className="flex items-center justify-center border-t border-[#F2F1ED] py-4">
                  <Button
                    variant="outline"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="gap-1.5 rounded-lg border-[#EAEAE4] text-[13.5px] text-[#4A4944] hover:bg-[#F3F2EF]"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                    Show{" "}
                    {Math.min(
                      PAGE_SIZE,
                      sortedUsers.length - visibleCount,
                    )}{" "}
                    more
                  </Button>
                </div>
              )}
          </div>

          <p className="mt-3 text-center text-[12.5px] text-[#9C9A94] lg:text-left">
            Showing {visibleUsers.length} of {sortedUsers.length} matching
            students
          </p>
        </div>
      </div>

      <Dialog
        open={detailsUser !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsUser(null);
        }}
      >
        <DialogContent className="rounded-2xl border-[#EAEAE4] bg-white">
          <DialogHeader>
            <DialogTitle>{detailsUser?.name ?? "Student details"}</DialogTitle>
            <DialogDescription>
              Account information from the database.
            </DialogDescription>
          </DialogHeader>
          {detailsUser && (
            <dl className="space-y-3 text-sm">
              <DetailRow label="Email" value={detailsUser.email} />
              <DetailRow
                label="Role"
                value={detailsUser.role === "admin" ? "Admin" : "Student"}
              />
              <DetailRow
                label="Grade"
                value={detailsUser.grade ? GRADE_LABEL[detailsUser.grade] : "—"}
              />
              <DetailRow
                label="Education"
                value={
                  detailsUser.educationSystem
                    ? EDUCATION_LABEL[detailsUser.educationSystem]
                    : "—"
                }
              />
              <DetailRow
                label="Onboarding"
                value={detailsUser.onboardingComplete ? "Completed" : "Pending"}
              />
            </dl>
          )}
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------------------------ */}
      {/* Filter Command Center — desktop Dialog / mobile Drawer        */}
      {/* ------------------------------------------------------------ */}
      {isDesktop ? (
        <Dialog
          open={filterOpen}
          onOpenChange={(open) => {
            if (open) setDraftFilters(filters);
            setFilterOpen(open);
          }}
        >
          <DialogContent className="max-w-2xl overflow-hidden rounded-2xl border-[#EAEAE4] bg-white p-0">
            <DialogHeader className="border-[#EAEAE4] px-6 pt-6 pb-4">
              <DialogTitle className="text-[18px] font-semibold text-[#242424]">
                Filter students
              </DialogTitle>
              <DialogDescription className="sr-only">asd</DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto px-6">
              <FilterFields
                draftFilteredUsers={draftFilteredUsers}
                gradeDistribution={gradeDistribution}
                draft={draftFilters}
                setDraft={setDraftFilters}
              />
            </div>
            <DialogFooter className="flex-row items-center justify-between border-t border-[#EAEAE4] px-6 py-4">
              <button
                onClick={clearDraftFilters}
                className="text-[13px] font-medium text-[#86847F] transition hover:text-[#242424]"
              >
                Clear all filters
              </button>
              <Button
                onClick={applyDraftFilters}
                className="rounded-md bg-zinc-900 px-6 text-white hover:bg-black focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/30"
              >
                Show {draftFilteredUsers.length} Students
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer
          open={filterOpen}
          onOpenChange={(open) => {
            if (open) setDraftFilters(filters);
            setFilterOpen(open);
          }}
        >
          <DrawerContent className="border-[#EAEAE4] bg-white">
            <DrawerHeader className="text-left">
              <DrawerTitle className="text-[18px] font-semibold text-[#242424]">
                Filter students
              </DrawerTitle>
              <DrawerDescription className="text-[13.5px] text-[#86847F]">
                Combine filters to narrow the list. Results update&nbsp;live.
              </DrawerDescription>
            </DrawerHeader>
            <div className="max-h-[55vh] overflow-y-auto px-4 pb-4">
              <FilterFields
                draftFilteredUsers={draftFilteredUsers}
                gradeDistribution={gradeDistribution}
                draft={draftFilters}
                setDraft={setDraftFilters}
              />
              <Separator className="my-5 bg-[#EAEAE4]" />
              <ResultsPreview
                count={draftFilteredUsers.length}
                distribution={gradeDistribution}
              />
            </div>
            <DrawerFooter className="flex-row items-center justify-between border-t border-[#EAEAE4] pt-4">
              <button
                onClick={clearDraftFilters}
                className="text-[13px] font-medium text-[#86847F]"
              >
                Clear all
              </button>
              <Button
                onClick={applyDraftFilters}
                className="rounded-xl bg-[#242424] px-5 text-white hover:bg-[#161616]"
              >
                Show {draftFilteredUsers.length}
              </Button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      )}
    </TooltipProvider>
  );
};

export default AllStudentPage;

// ---------------------------------------------------------------------------
// Subcomponents
// ---------------------------------------------------------------------------

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-[#C6C4BD]">{children}</span>;
}

function UserAvatar({ user, className }: { user: IUser; className?: string }) {
  return (
    <Avatar className={className}>
      <AvatarImage src={user.avatar} alt={user.name} className="object-cover" />
      <AvatarFallback className="bg-[#F0EFEB] text-[12px] font-medium text-[#6B6963]">
        {initialsFor(user.name)}
      </AvatarFallback>
    </Avatar>
  );
}

function NameCell({ user, onView }: { user: IUser; onView: () => void }) {
  return (
    <button
      onClick={onView}
      className="flex min-w-0 items-center gap-x-2 rounded-lg py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/30"
    >
      <UserAvatar user={user} className="h-9 w-9 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-medium text-[#242424]">
          {user.name}
        </span>
        <span className="block truncate w-44 text-xs text-[#9C9A94]">
          {user.email}
        </span>
      </span>
    </button>
  );
}

function HeaderCell({
  label,
  sortable,
  sortKey: key,
  activeKey,
  dir,
  onSort,
}: {
  label: string;
  sortable?: boolean;
  sortKey?: SortKey;
  activeKey?: SortKey;
  dir?: SortDir;
  onSort?: (key: SortKey) => void;
}) {
  if (!sortable || !key || !onSort) {
    return (
      <span className="text-[11.5px] font-medium text-[#86847F]">{label}</span>
    );
  }
  const isActive = activeKey === key;
  return (
    <button
      onClick={() => onSort(key)}
      className="flex items-center gap-1 text-[11.5px] font-medium text-[#86847F] outline-none transition hover:text-[#242424] focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25"
    >
      {label}
      {isActive ? (
        dir === "asc" ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-50" />
      )}
    </button>
  );
}

function RoleBadge({ role }: { role: UserRole }) {
  if (role === "admin") {
    return (
      <Badge className="rounded-full border-none bg-[#2F4A3E]/10 px-2.5 py-0.5 text-xs font-medium text-[#2F4A3E] hover:bg-[#2F4A3E]/10">
        <span className="w-1.5 h-1.5 bg-red-600 rounded-full"></span>
        Admin
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="rounded-full border-[#EAEAE4] px-2.5 py-0.5 text-xs font-medium text-[#6B6963]"
    >
      <span className="w-1.5 h-1.5 bg-green-600 rounded-full"></span>
      Student
    </Badge>
  );
}

function ProviderTag({
  provider,
  compact,
}: {
  provider: AuthProvider;
  compact?: boolean;
}) {
  const Icon = provider === "google" ? Globe : KeyRound;
  const label = provider === "google" ? "Google" : "Email";
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[#6B6963] ${
        compact
          ? "rounded-full border border-[#EAEAE4] px-2 py-0.5 text-[11px]"
          : "text-[13px]"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  );
}

function OnboardingTag({
  complete,
  compact,
}: {
  complete: boolean;
  compact?: boolean;
}) {
  if (complete) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-[#2F4A3E] ${
          compact
            ? "rounded-full border border-[#EAEAE4] px-2 py-0.5 text-xs"
            : "text-xs"
        }`}
      >
        <Check className="h-4 text-zinc-900  w-4 shrink-0" />
        Completed
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[#9C9A94] ${
        compact
          ? "rounded-full border border-[#EAEAE4] px-2 py-0.5 text-xs"
          : "text-xs"
      }`}
    >
      <CircleDashed className="h-4 w-4 shrink-0" />
      Pending
    </span>
  );
}

function RowActions({
  user,
  onCopyEmail,
  onRoleChange,
}: {
  user: IUser;
  onCopyEmail: () => void;
  onRoleChange: (role: UserRole) => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 rounded-lg text-[#86847F] hover:bg-[#F3F2EF] hover:text-[#242424] focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="left">More actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-52 rounded-xl border-[#EAEAE4]"
      >
        <DropdownMenuLabel className="text-[12px] text-[#9C9A94]">
          {user.name}
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={onCopyEmail} className="gap-2 text-[13.5px]">
          <Copy className="h-4 w-4" />
          Copy email
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2 text-[13.5px]">
            <UserCog className="h-4 w-4" />
            Change role
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="rounded-xl border-[#EAEAE4]">
            <DropdownMenuRadioGroup
              value={user.role}
              onValueChange={(v) => onRoleChange(v as UserRole)}
            >
              <DropdownMenuRadioItem value="student" className="text-[13.5px]">
                Student
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="admin" className="text-[13.5px]">
                Admin
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAE4] bg-white py-1 pl-3 pr-1.5 text-[12.5px] text-[#4A4944]">
      {label}
      <button
        onClick={onRemove}
        aria-label={`Remove filter: ${label}`}
        className="flex h-4 w-4 items-center justify-center rounded-full text-[#9C9A94] transition hover:bg-[#F3F2EF] hover:text-[#242424] focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-[#86847F]">{label}</dt>
      <dd className="font-medium text-[#242424]">{value}</dd>
    </div>
  );
}

function FilterFields({
  draft,
  setDraft,
  draftFilteredUsers,
  gradeDistribution,
}: {
  draft: FilterState;
  setDraft: React.Dispatch<React.SetStateAction<FilterState>>;
  draftFilteredUsers: IUser[];
  gradeDistribution: Array<{ grade: string; count: number }>;
}) {
  return (
    <div className="space-y-5">
      <FilterSection title="Search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9C9A94]" />
          <Input
            value={draft.search}
            onChange={(e) =>
              setDraft((p) => ({ ...p, search: e.target.value }))
            }
            placeholder="Name or email"
            className="h-9 rounded-md text-sm! text-zinc-800 border-[#EAEAE4] pl-9 focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25"
          />
        </div>
      </FilterSection>

      <ResultsPreview
        count={draftFilteredUsers.length}
        distribution={gradeDistribution}
      />

      <div className="grid grid-cols-2 gap-4">
        <FilterSection title="Role">
          <Select
            value={draft.role}
            onValueChange={(v) =>
              setDraft((p) => ({ ...p, role: v as FilterState["role"] }))
            }
          >
            <SelectTrigger className="h-9 w-full rounded-md border-[#EAEAE4] text-[13.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              <SelectItem value="student">Student</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </FilterSection>

        <FilterSection title="Grade">
          <Select
            value={draft.grade}
            onValueChange={(v) =>
              setDraft((p) => ({ ...p, grade: v as FilterState["grade"] }))
            }
          >
            <SelectTrigger className="h-9 rounded-md w-full border-[#EAEAE4] text-[13.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All grades</SelectItem>
              {GRADES.map((g) => (
                <SelectItem key={g} value={g}>
                  {GRADE_LABEL[g]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterSection>

        <FilterSection title="Education system">
          <Select
            value={draft.educationSystem}
            onValueChange={(v) =>
              setDraft((p) => ({
                ...p,
                educationSystem: v as FilterState["educationSystem"],
              }))
            }
          >
            <SelectTrigger className="h-9 rounded-md w-full border-[#EAEAE4] text-[13.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All systems</SelectItem>
              <SelectItem value="general">General</SelectItem>
              <SelectItem value="azhar">Al-Azhar</SelectItem>
            </SelectContent>
          </Select>
        </FilterSection>

        <FilterSection title="Account type">
          <Select
            value={draft.provider}
            onValueChange={(v) =>
              setDraft((p) => ({
                ...p,
                provider: v as FilterState["provider"],
              }))
            }
          >
            <SelectTrigger className="h-9 rounded-md w-full border-[#EAEAE4] text-[13.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              <SelectItem value="google">Google</SelectItem>
              <SelectItem value="credentials">Email & password</SelectItem>
            </SelectContent>
          </Select>
        </FilterSection>
      </div>

      <FilterSection title="Onboarding status">
        <div className="flex flex-wrap gap-4">
          {(
            [
              ["all", "All"],
              ["complete", "Completed"],
              ["incomplete", "Not completed"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className="flex items-center gap-2 text-[13.5px] text-[#4A4944]"
            >
              <Checkbox
                checked={draft.onboarding === value}
                onCheckedChange={(checked) =>
                  checked && setDraft((p) => ({ ...p, onboarding: value }))
                }
                className="border-[#D8D6D0] data-[state=checked]:border-[#2F4A3E] data-[state=checked]:bg-[#2F4A3E]"
              />
              {label}
            </label>
          ))}
        </div>
      </FilterSection>

      <FilterSection title="Account created">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "All time"],
              ["7d", "Last 7 days"],
              ["30d", "Last 30 days"],
              ["90d", "Last 90 days"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setDraft((p) => ({ ...p, dateRange: value }))}
              className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25 ${
                draft.dateRange === value
                  ? "border-[#2F4A3E] bg-[#2F4A3E]/10 text-[#2F4A3E]"
                  : "border-[#EAEAE4] text-[#6B6963] hover:bg-[#F3F2EF]"
              }`}
            >
              {label}
            </button>
          ))}
          <Popover>
            <PopoverTrigger asChild>
              <button
                onClick={() => setDraft((p) => ({ ...p, dateRange: "custom" }))}
                className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition focus-visible:ring-2 focus-visible:ring-[#2F4A3E]/25 ${
                  draft.dateRange === "custom"
                    ? "border-[#2F4A3E] bg-[#2F4A3E]/10 text-[#2F4A3E]"
                    : "border-[#EAEAE4] text-[#6B6963] hover:bg-[#F3F2EF]"
                }`}
              >
                {draft.dateRange === "custom" && draft.customFrom
                  ? `${formatDate(draft.customFrom)} – ${
                      draft.customTo ? formatDate(draft.customTo) : "…"
                    }`
                  : "Custom range"}
              </button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto rounded-xl border-[#EAEAE4] p-0"
              align="start"
            >
              <Calendar
                mode="range"
                selected={{ from: draft.customFrom, to: draft.customTo }}
                onSelect={(range) =>
                  setDraft((p) => ({
                    ...p,
                    dateRange: "custom",
                    customFrom: range?.from,
                    customTo: range?.to,
                  }))
                }
                numberOfMonths={1}
              />
            </PopoverContent>
          </Popover>
        </div>
      </FilterSection>
    </div>
  );
}

function FilterSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <p className="text-[12px] font-medium text-[#9C9A94]">{title}</p>
      {children}
    </div>
  );
}

function ResultsPreview({
  count,
  distribution,
}: {
  count: number;
  distribution: { grade: string; count: number }[];
}) {
  const hasAnyStudents = distribution.some((d) => d.count > 0);
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-[12px] font-medium text-[#9C9A94]">
          Matching students
        </p>
        <p className="text-[22px] font-semibold tracking-tight text-[#242424]">
          {count}
        </p>
      </div>
      {hasAnyStudents ? (
        <ChartContainer config={CHART_CONFIG} className="h-[120px] w-full">
          <BarChart
            data={distribution}
            margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="#EAEAE4" />
            <XAxis
              dataKey="grade"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "#9C9A94" }}
            />
            <ChartTooltip
              cursor={{ fill: "rgba(47,74,62,0.06)" }}
              content={<ChartTooltipContent indicator="line" />}
            />
            <Bar
              dataKey="count"
              fill="var(--color-count)"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
          </BarChart>
        </ChartContainer>
      ) : (
        <div className="flex h-[120px] items-center justify-center rounded-xl border border-dashed border-[#EAEAE4] text-[12.5px] text-[#9C9A94]">
          <div className="flex items-center gap-1.5">
            <GraduationCap className="h-3.5 w-3.5" />
            No grade data for this selection
          </div>
        </div>
      )}
    </div>
  );
}
