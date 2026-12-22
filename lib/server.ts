import { Types } from "mongoose";
import { getServerSession } from "next-auth";
import { hasPermission, type Permission } from "@/lib/authorization";
import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import User, { type IUser, type UserRole } from "@/models/User";

export class AuthorizationError extends Error {
  constructor(
    public status: 401 | 403,
    message: string,
  ) {
    super(message);
  }
}

export class CourseAccessError extends Error {
  constructor(
    public status: 403 | 404,
    message: string,
  ) {
    super(message);
  }
}

export async function getCurrentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  await connectToDatabase();
  return User.findById(session.user.id)
    .select(
      "name email avatar role grade educationSystem provider onboardingComplete createdAt",
    )
    .lean();
}

export async function requireAuth() {
  const user = await getCurrentUser();
  if (!user) throw new AuthorizationError(401, "Unauthorized");
  return user;
}

/** Database is the authorization source of truth; session role is intentionally never read here. */
export async function requireRole(role: UserRole) {
  const user = await requireAuth();
  if (user.role !== role) throw new AuthorizationError(403, "Forbidden");
  return user;
}

export async function requireAdmin() {
  return requirePermission("admin:access");
}

/** The database role, rather than a client-visible session claim, is authoritative. */
export async function requirePermission(permission: Permission) {
  const user = await requireAuth();
  if (!hasPermission(user.role, permission)) {
    throw new AuthorizationError(403, "Forbidden");
  }
  return user;
}

export async function requireCompletedProfile() {
  const user = await requireAuth();
  if (!user.onboardingComplete)
    throw new AuthorizationError(403, "Profile completion required");
  return user;
}

/**
 * Shared MongoDB filter for an enrollment that currently grants
 * course access.
 *
 * Keep this predicate consistent across:
 * - Course content retrieval
 * - Mux playback authorization
 * - My Courses listing
 *
 * This function only builds a query. It never changes enrollment state.
 */

export function courseAccessEnrollmentFilter(
  userId?: Types.ObjectId,
  now: Date = new Date(),
) {
  return {
    ...(userId ? { userId } : {}),
    status: "active" as const,
    accessRevokedAt: null,
    currentPeriodEnd: {
      $gt: now,
    },
  };
}

/**
 * Authorizes a student against their own currently paid course enrollment.
 * This is intentionally separate from admin authorization: administrator
 * previews use their own explicitly admin-protected path.
 */
export async function requireCourseAccess(courseId: string) {
  if (!Types.ObjectId.isValid(courseId)) {
    throw new CourseAccessError(404, "Course not found.");
  }

  const user = await requireRole("student");
  const now = new Date();

  const enrollment = await Enrollment.findOne({
    ...courseAccessEnrollmentFilter(user._id, now),
    courseId,
  });

  const periodEnd = enrollment?.currentPeriodEnd;
  if (
    !enrollment ||
    !(periodEnd instanceof Date) ||
    Number.isNaN(periodEnd.getTime()) ||
    periodEnd <= now
  ) {
    throw new CourseAccessError(403, "Course access is not available.");
  }

  const [course, release] = await Promise.all([
    Course.exists({ _id: courseId, status: "published" }),
    CourseRelease.findOne({ courseId }).sort({
      publishedAt: -1,
      revision: -1,
    }),
  ]);

  if (!course || !release) {
    throw new CourseAccessError(404, "Course not found.");
  }

  return { user, enrollment, release };
}

export function safeUser(
  user: Pick<
    IUser,
    | "name"
    | "email"
    | "role"
    | "grade"
    | "educationSystem"
    | "provider"
    | "onboardingComplete"
  > & { _id: { toString(): string } },
) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    grade: user.grade,
    educationSystem: user.educationSystem,
    provider: user.provider,
    onboardingComplete: user.onboardingComplete,
  };
}
