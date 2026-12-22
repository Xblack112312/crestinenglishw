import { Types, type PipelineStage } from "mongoose";
import { z } from "zod";

import { getAvatarForUserId } from "@/lib/avatar";
import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import QuizAttempt from "@/models/QuizAttempt";
import User from "@/models/User";

export const SCHOOL_GRADES = [7, 8, 9, 10, 11, 12] as const;
export const EDUCATION_SYSTEMS = ["general", "azhar"] as const;
export const ASSESSMENT_TYPES = ["quiz", "assignment", "exam", "practice"] as const;
export const LETTER_GRADES = ["A", "B", "C", "D", "F"] as const;
export const PERFORMANCE_LEVELS = [
  "excellent",
  "good",
  "average",
  "needs-improvement",
] as const;
export const SUBMISSION_STATUSES = ["submitted", "pending", "late"] as const;

export type SchoolGrade = (typeof SCHOOL_GRADES)[number];
export type EducationSystem = (typeof EDUCATION_SYSTEMS)[number];
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];
export type LetterGrade = (typeof LETTER_GRADES)[number];
export type PerformanceLevel = (typeof PERFORMANCE_LEVELS)[number];
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export interface GradeRecordDTO {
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
  assessmentType: "quiz";
  score: number;
  maxScore: 100;
  percentage: number;
  letterGrade: LetterGrade;
  performanceLevel: PerformanceLevel;
  submissionStatus: SubmissionStatus;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GradeCourseOption {
  id: string;
  name: string;
}

export interface GradeStatistics {
  studentsWithGrades: number;
  averageScore: number | null;
  highestScore: number | null;
  passRate: number | null;
  completedAssessments: number;
  totalAssessmentRecords: number;
}

export interface GradeDistributionItem {
  letter: LetterGrade;
  count: number;
}

export interface SchoolGradeDistributionItem {
  grade: SchoolGrade;
  count: number;
}

export interface PerformanceDistributionItem {
  performance: PerformanceLevel;
  count: number;
}

export interface GradeFilters {
  search: string;
  schoolGrades: SchoolGrade[];
  educationSystems: EducationSystem[];
  courseIds: string[];
  assessmentTypes: AssessmentType[];
  performanceLevels: PerformanceLevel[];
  letterGrades: LetterGrade[];
  submissionStatuses: SubmissionStatus[];
  dateRange: "all" | "7d" | "30d" | "90d" | "custom";
  customFrom: string;
  customTo: string;
}

export const DEFAULT_GRADE_FILTERS: GradeFilters = {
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

export type GradeSortKey = "name" | "schoolGrade" | "score" | "date";
export type GradeSortDirection = "asc" | "desc";

export class GradeQueryValidationError extends Error {
  status = 400 as const;
}

const filterEnumSchema = z.enum([
  "general",
  "azhar",
  "quiz",
  "assignment",
  "exam",
  "practice",
  "excellent",
  "good",
  "average",
  "needs-improvement",
  "A",
  "B",
  "C",
  "D",
  "F",
  "submitted",
  "pending",
  "late",
]);

function splitParam(params: URLSearchParams, ...keys: string[]): string[] {
  return keys.flatMap((key) =>
    params
      .getAll(key)
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function parseDateOnly(value: string, label: string, endOfDay: boolean) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new GradeQueryValidationError(`${label} must use YYYY-MM-DD.`);
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(
    Date.UTC(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0),
  );

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new GradeQueryValidationError(`${label} is not a valid date.`);
  }

  return date;
}

function parseSchoolGrades(values: string[]): SchoolGrade[] {
  return unique(
    values.map((value) => {
      const normalized = value.replace(/^grade-/, "");
      const grade = Number(normalized);
      if (!SCHOOL_GRADES.includes(grade as SchoolGrade)) {
        throw new GradeQueryValidationError("Invalid school grade filter.");
      }
      return grade as SchoolGrade;
    }),
  );
}

function parseEnumValues<T extends string>(
  values: string[],
  allowed: readonly T[],
  label: string,
): T[] {
  return unique(
    values.map((value) => {
      if (!allowed.includes(value as T)) {
        throw new GradeQueryValidationError(`Invalid ${label} filter.`);
      }
      return value as T;
    }),
  );
}

export function parseGradeFilters(params: URLSearchParams): GradeFilters {
  const search = params.get("search")?.trim() ?? "";
  if (search.length > 100) {
    throw new GradeQueryValidationError("Search must be at most 100 characters.");
  }

  const dateRange = params.get("dateRange") ?? "all";
  if (!["all", "7d", "30d", "90d", "custom"].includes(dateRange)) {
    throw new GradeQueryValidationError("Invalid date range filter.");
  }

  const customFrom = params.get("from") ?? params.get("customFrom") ?? "";
  const customTo = params.get("to") ?? params.get("customTo") ?? "";
  if (dateRange === "custom") {
    if (!customFrom && !customTo) {
      throw new GradeQueryValidationError("A custom date range is required.");
    }
    const from = customFrom ? parseDateOnly(customFrom, "Start date", false) : null;
    const to = customTo ? parseDateOnly(customTo, "End date", true) : null;
    if (from && to && from > to) {
      throw new GradeQueryValidationError("Start date must be before end date.");
    }
  }

  const enumValues = splitParam(params, "educationSystem", "educationSystems", "assessmentType", "assessmentTypes", "performance", "performanceLevels", "letterGrade", "letterGrades", "submissionStatus", "submissionStatuses");
  const enumValidation = filterEnumSchema.array().safeParse(enumValues);
  if (!enumValidation.success) {
    throw new GradeQueryValidationError("Invalid grade filter.");
  }

  return {
    search,
    schoolGrades: parseSchoolGrades(splitParam(params, "schoolGrade", "schoolGrades")),
    educationSystems: parseEnumValues(splitParam(params, "educationSystem", "educationSystems"), EDUCATION_SYSTEMS, "education system"),
    courseIds: unique(splitParam(params, "courseId", "courseIds")),
    assessmentTypes: parseEnumValues(splitParam(params, "assessmentType", "assessmentTypes"), ASSESSMENT_TYPES, "assessment type"),
    performanceLevels: parseEnumValues(splitParam(params, "performance", "performanceLevels"), PERFORMANCE_LEVELS, "performance"),
    letterGrades: parseEnumValues(splitParam(params, "letterGrade", "letterGrades"), LETTER_GRADES, "letter grade"),
    submissionStatuses: parseEnumValues(splitParam(params, "submissionStatus", "submissionStatuses"), SUBMISSION_STATUSES, "submission status"),
    dateRange: dateRange as GradeFilters["dateRange"],
    customFrom,
    customTo,
  };
}

export function parseGradePagination(params: URLSearchParams) {
  const page = Number(params.get("page") ?? 1);
  const limit = Number(params.get("limit") ?? 20);

  if (!Number.isInteger(page) || page < 1 || page > 100_000) {
    throw new GradeQueryValidationError("Page must be a positive integer.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new GradeQueryValidationError("Limit must be between 1 and 100.");
  }

  return { page, limit };
}

export function parseGradeSort(params: URLSearchParams) {
  const sort = params.get("sort") ?? "date";
  const direction = params.get("direction") ?? params.get("sortDirection") ?? "desc";
  const allowed: GradeSortKey[] = ["name", "schoolGrade", "score", "date"];

  if (!allowed.includes(sort as GradeSortKey)) {
    throw new GradeQueryValidationError("Invalid sort field.");
  }
  if (direction !== "asc" && direction !== "desc") {
    throw new GradeQueryValidationError("Invalid sort direction.");
  }

  return {
    sort: sort as GradeSortKey,
    direction: direction as GradeSortDirection,
  };
}

export function calculatePercentage(score: number, maxScore: number): number {
  if (!Number.isFinite(maxScore) || maxScore <= 0) {
    throw new Error("Maximum score must be greater than zero.");
  }
  if (!Number.isFinite(score) || score < 0 || score > maxScore) {
    throw new Error("Score must be between zero and the maximum score.");
  }
  return Number(((score / maxScore) * 100).toFixed(2));
}

export function calculateLetterGrade(percentage: number): LetterGrade {
  if (percentage >= 90) return "A";
  if (percentage >= 80) return "B";
  if (percentage >= 70) return "C";
  if (percentage >= 60) return "D";
  return "F";
}

export function calculatePerformanceLevel(percentage: number): PerformanceLevel {
  if (percentage >= 90) return "excellent";
  if (percentage >= 75) return "good";
  if (percentage >= 60) return "average";
  return "needs-improvement";
}

export function isPassing(percentage: number): boolean {
  return percentage >= 60;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function gradeValueToNumber(value: unknown): SchoolGrade | null {
  if (typeof value !== "string") return null;
  const match = /^grade-(7|8|9|10|11|12)$/.exec(value);
  return match ? (Number(match[1]) as SchoolGrade) : null;
}

function getDateBounds(filters: GradeFilters, now = new Date()): { from?: Date; to?: Date } {
  if (filters.dateRange === "custom") {
    return {
      from: filters.customFrom ? parseDateOnly(filters.customFrom, "Start date", false) : undefined,
      to: filters.customTo ? new Date(parseDateOnly(filters.customTo, "End date", true).getTime() + 1) : undefined,
    };
  }
  if (filters.dateRange === "all") return {};

  const days = filters.dateRange === "7d" ? 7 : filters.dateRange === "30d" ? 30 : 90;
  return { from: new Date(now.getTime() - days * 24 * 60 * 60 * 1000) };
}

async function resolveMatchingUserIds(filters: GradeFilters): Promise<Types.ObjectId[] | null> {
  const hasUserFilters = Boolean(filters.search.trim()) || filters.schoolGrades.length > 0 || filters.educationSystems.length > 0;
  if (!hasUserFilters) return null;

  const userFilter: Record<string, unknown> = { role: "student" };
  if (filters.schoolGrades.length) {
    userFilter.grade = { $in: filters.schoolGrades.map((grade) => `grade-${grade}`) };
  }
  if (filters.educationSystems.length) {
    userFilter.educationSystem = { $in: filters.educationSystems };
  }
  if (filters.search.trim()) {
    const search = new RegExp(escapeRegExp(filters.search.trim()), "i");
    userFilter.$or = [{ name: search }, { email: search }];
  }

  const users = await User.find(userFilter).select("_id").lean();
  return users.map((user) => user._id);
}

function buildScoreOr(values: string[], kind: "letter" | "performance") {
  return values.map((value) => {
    if (kind === "letter") {
      if (value === "A") return { scorePercent: { $gte: 90 } };
      if (value === "B") return { scorePercent: { $gte: 80, $lt: 90 } };
      if (value === "C") return { scorePercent: { $gte: 70, $lt: 80 } };
      if (value === "D") return { scorePercent: { $gte: 60, $lt: 70 } };
      return { scorePercent: { $lt: 60 } };
    }
    if (value === "excellent") return { scorePercent: { $gte: 90 } };
    if (value === "good") return { scorePercent: { $gte: 75, $lt: 90 } };
    if (value === "average") return { scorePercent: { $gte: 60, $lt: 75 } };
    return { scorePercent: { $lt: 60 } };
  });
}

async function buildMatch(filters: GradeFilters, forcedUserIds?: Types.ObjectId[]) {
  const matchingUserIds = forcedUserIds ?? (await resolveMatchingUserIds(filters));
  const match: Record<string, unknown> = {};
  const andConditions: Record<string, unknown>[] = [];

  if (matchingUserIds) {
    match.userId = { $in: matchingUserIds };
  }

  if (filters.courseIds.length) {
    if (filters.courseIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw new GradeQueryValidationError("Invalid course filter.");
    }
    match.courseId = { $in: filters.courseIds.map((id) => new Types.ObjectId(id)) };
  }

  if (filters.assessmentTypes.length && !filters.assessmentTypes.includes("quiz")) {
    match._id = { $in: [] };
  }

  if (filters.performanceLevels.length) {
    andConditions.push({ $or: buildScoreOr(filters.performanceLevels, "performance") });
  }
  if (filters.letterGrades.length) {
    andConditions.push({ $or: buildScoreOr(filters.letterGrades, "letter") });
  }

  if (filters.submissionStatuses.length) {
    const statusConditions = filters.submissionStatuses
      .filter((status) => status !== "pending")
      .map((status) => ({ timedOut: status === "late" }));
    if (statusConditions.length === 0) {
      match._id = { $in: [] };
    } else if (statusConditions.length === 1) {
      Object.assign(match, statusConditions[0]);
    } else {
      andConditions.push({ $or: statusConditions });
    }
  }

  const dateBounds = getDateBounds(filters);
  if (dateBounds.from || dateBounds.to) {
    match.submittedAt = {
      ...(dateBounds.from ? { $gte: dateBounds.from } : {}),
      ...(dateBounds.to ? { $lt: dateBounds.to } : {}),
    };
  }

  if (andConditions.length) match.$and = andConditions;

  return match;
}

function gradeExpression() {
  return {
    $switch: {
      branches: [
        { case: { $gte: ["$scorePercent", 90] }, then: "A" },
        { case: { $gte: ["$scorePercent", 80] }, then: "B" },
        { case: { $gte: ["$scorePercent", 70] }, then: "C" },
        { case: { $gte: ["$scorePercent", 60] }, then: "D" },
      ],
      default: "F",
    },
  };
}

function performanceExpression() {
  return {
    $switch: {
      branches: [
        { case: { $gte: ["$scorePercent", 90] }, then: "excellent" },
        { case: { $gte: ["$scorePercent", 75] }, then: "good" },
        { case: { $gte: ["$scorePercent", 60] }, then: "average" },
      ],
      default: "needs-improvement",
    },
  };
}

function sortSpec(sort: GradeSortKey, direction: GradeSortDirection) {
  const field =
    sort === "name"
      ? "student.name"
      : sort === "schoolGrade"
        ? "student.gradeNumber"
        : sort === "score"
          ? "scorePercent"
          : "submittedAt";
  return { [field]: direction === "asc" ? 1 : -1, _id: 1 };
}

interface ReleaseLesson {
  _id?: Types.ObjectId | string;
  title?: string;
}

interface ReleaseModule {
  _id?: Types.ObjectId | string;
  lessons?: ReleaseLesson[];
}

interface ReleaseShape {
  _id: Types.ObjectId | string;
  modules?: ReleaseModule[];
}

function assessmentName(
  release: ReleaseShape | undefined,
  moduleId: unknown,
  lessonId: unknown,
): string {
  const matchedModule = release?.modules?.find((item) => String(item._id) === String(moduleId));
  const lesson = matchedModule?.lessons?.find((item) => String(item._id) === String(lessonId));
  return lesson?.title?.trim() || "Quiz assessment";
}

function dateToIso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizePercentage(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(2)) : 0;
}

async function serializeRecords(rawRecords: unknown[]): Promise<GradeRecordDTO[]> {
  const records = rawRecords as Array<Record<string, unknown>>;
  const releaseIds = unique(
    records
      .map((record) => String(record.courseReleaseId ?? ""))
      .filter((id) => Types.ObjectId.isValid(id)),
  );
  const releases = (await CourseRelease.find({ _id: { $in: releaseIds } }).select("modules").lean()) as unknown as ReleaseShape[];
  const releaseMap = new Map(releases.map((release) => [String(release._id), release]));

  return records.map((record) => {
    const student = (record.student ?? {}) as Record<string, unknown>;
    const course = (record.course ?? {}) as Record<string, unknown>;
    const studentId = String(record.userId);
    const score = normalizePercentage(record.scorePercent);
    const submittedAt = dateToIso(record.submittedAt);
    const createdAt = dateToIso(record.createdAt) ?? submittedAt ?? new Date(0).toISOString();
    const updatedAt = dateToIso(record.updatedAt) ?? createdAt;

    return {
      id: String(record._id),
      studentId,
      studentName: typeof student.name === "string" ? student.name : "Unknown student",
      studentEmail: typeof student.email === "string" ? student.email : "",
      avatar: typeof student.avatar === "string" ? student.avatar : getAvatarForUserId(studentId),
      schoolGrade: gradeValueToNumber(student.grade),
      educationSystem: EDUCATION_SYSTEMS.includes(student.educationSystem as EducationSystem)
        ? (student.educationSystem as EducationSystem)
        : null,
      courseId: String(record.courseId),
      courseName: typeof course.title === "string" ? course.title : "Unknown course",
      assessmentId: String(record.lessonId),
      assessmentName: assessmentName(
        releaseMap.get(String(record.courseReleaseId)),
        record.moduleId,
        record.lessonId,
      ),
      assessmentType: "quiz",
      score,
      maxScore: 100,
      percentage: score,
      letterGrade: calculateLetterGrade(score),
      performanceLevel: calculatePerformanceLevel(score),
      submissionStatus: record.timedOut === true ? "late" : "submitted",
      submittedAt,
      createdAt,
      updatedAt,
    };
  });
}

function emptyGradeDistribution(): GradeDistributionItem[] {
  return LETTER_GRADES.map((letter) => ({ letter, count: 0 }));
}

function emptySchoolGradeDistribution(): SchoolGradeDistributionItem[] {
  return SCHOOL_GRADES.map((grade) => ({ grade, count: 0 }));
}

function emptyPerformanceDistribution(): PerformanceDistributionItem[] {
  return PERFORMANCE_LEVELS.map((performance) => ({ performance, count: 0 }));
}

function makeStatistics(raw: Record<string, unknown> | undefined): GradeStatistics {
  const total = Number(raw?.totalAssessmentRecords ?? 0);
  const average = raw?.averageScore == null ? null : normalizePercentage(raw.averageScore);
  const highest = raw?.highestScore == null ? null : normalizePercentage(raw.highestScore);
  const passed = Number(raw?.passedRecords ?? 0);

  return {
    studentsWithGrades: Number(raw?.studentsWithGrades ?? 0),
    averageScore: average,
    highestScore: highest,
    passRate: total ? Number(((passed / total) * 100).toFixed(2)) : null,
    completedAssessments: total,
    totalAssessmentRecords: total,
  };
}

export interface GradebookQueryResult {
  records: GradeRecordDTO[];
  total: number;
  statistics: GradeStatistics;
  gradeDistribution: GradeDistributionItem[];
  schoolGradeDistribution: SchoolGradeDistributionItem[];
  performanceDistribution: PerformanceDistributionItem[];
  courseOptions: GradeCourseOption[];
}

export async function getGradebookData(
  filters: GradeFilters,
  options: {
    page: number;
    limit: number;
    sort: GradeSortKey;
    direction: GradeSortDirection;
    includeCourseOptions?: boolean;
  },
  forcedUserIds?: Types.ObjectId[],
): Promise<GradebookQueryResult> {
  const match = await buildMatch(filters, forcedUserIds);
  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: User.collection.name,
        let: { userId: "$userId" },
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$userId"] } } },
          { $project: { _id: 1, name: 1, email: 1, avatar: 1, grade: 1, educationSystem: 1 } },
        ],
        as: "student",
      },
    },
    { $unwind: { path: "$student", preserveNullAndEmptyArrays: true } },
    {
      $set: {
        "student.gradeNumber": {
          $convert: {
            input: { $substrBytes: [{ $ifNull: ["$student.grade", ""] }, 6, 2] },
            to: "int",
            onError: null,
            onNull: null,
          },
        },
      },
    },
    {
      $facet: {
        records: [
          { $sort: sortSpec(options.sort, options.direction) },
          { $skip: (options.page - 1) * options.limit },
          { $limit: options.limit },
          {
            $lookup: {
              from: Course.collection.name,
              localField: "courseId",
              foreignField: "_id",
              pipeline: [{ $project: { _id: 1, title: 1 } }],
              as: "course",
            },
          },
          { $unwind: { path: "$course", preserveNullAndEmptyArrays: true } },
        ],
        total: [{ $count: "count" }],
        overview: [
          {
            $group: {
              _id: null,
              totalAssessmentRecords: { $sum: 1 },
              studentIds: { $addToSet: "$userId" },
              averageScore: { $avg: "$scorePercent" },
              highestScore: { $max: "$scorePercent" },
              passedRecords: {
                $sum: { $cond: [{ $gte: ["$scorePercent", 60] }, 1, 0] },
              },
            },
          },
          {
            $project: {
              _id: 0,
              totalAssessmentRecords: 1,
              averageScore: 1,
              highestScore: 1,
              passedRecords: 1,
              studentsWithGrades: { $size: "$studentIds" },
            },
          },
        ],
        gradeDistribution: [
          { $group: { _id: gradeExpression(), count: { $sum: 1 } } },
        ],
        schoolGradeDistribution: [
          { $match: { "student.grade": { $in: SCHOOL_GRADES.map((grade) => `grade-${grade}`) } } },
          { $group: { _id: "$student.grade", count: { $sum: 1 } } },
        ],
        performanceDistribution: [
          { $group: { _id: performanceExpression(), count: { $sum: 1 } } },
        ],
      },
    },
  ] as PipelineStage[];

  const [result] = await QuizAttempt.aggregate(pipeline).allowDiskUse(true);
  const raw = (result ?? {}) as Record<string, unknown[]>;
  const gradeDistribution = emptyGradeDistribution();
  for (const item of (raw.gradeDistribution ?? []) as Array<Record<string, unknown>>) {
    const letter = item._id as LetterGrade;
    const target = gradeDistribution.find((entry) => entry.letter === letter);
    if (target) target.count = Number(item.count ?? 0);
  }

  const schoolGradeDistribution = emptySchoolGradeDistribution();
  for (const item of (raw.schoolGradeDistribution ?? []) as Array<Record<string, unknown>>) {
    const grade = gradeValueToNumber(item._id);
    const target = schoolGradeDistribution.find((entry) => entry.grade === grade);
    if (target) target.count = Number(item.count ?? 0);
  }

  const performanceDistribution = emptyPerformanceDistribution();
  for (const item of (raw.performanceDistribution ?? []) as Array<Record<string, unknown>>) {
    const performance = item._id as PerformanceLevel;
    const target = performanceDistribution.find((entry) => entry.performance === performance);
    if (target) target.count = Number(item.count ?? 0);
  }

  const courseOptions = options.includeCourseOptions === false
    ? []
    : ((await Course.find({}).select("_id title").sort({ title: 1 }).lean()) as unknown as Array<{ _id: Types.ObjectId; title: string }>).map((course) => ({
        id: course._id.toString(),
        name: course.title,
      }));

  return {
    records: await serializeRecords(raw.records ?? []),
    total: Number((raw.total?.[0] as Record<string, unknown> | undefined)?.count ?? 0),
    statistics: makeStatistics(raw.overview?.[0] as Record<string, unknown> | undefined),
    gradeDistribution,
    schoolGradeDistribution,
    performanceDistribution,
    courseOptions,
  };
}

export async function getStudentProfile(studentId: string) {
  if (!Types.ObjectId.isValid(studentId)) return null;
  return User.findOne({ _id: studentId, role: "student" })
    .select("_id name email avatar grade educationSystem createdAt")
    .lean();
}
