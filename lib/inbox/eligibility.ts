import { Types } from "mongoose";

import { courseAccessEnrollmentFilter } from "@/lib/server";
import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import User from "@/models/User";

interface GetEligibleStudentsOptions {
  courseId: string;
  selectedStudentIds?: string[];
}

const isValidObjectId = (value: string) => /^[a-f\d]{24}$/i.test(value);


export class InboxEligibilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InboxEligibilityError";
  }
}


export async function getEligibleCourseStudents({
  courseId,
  selectedStudentIds,
}: GetEligibleStudentsOptions) {
  if (!isValidObjectId(courseId)) {
    throw new Error("Invalid course ID.");
  }

  if (
    selectedStudentIds !== undefined &&
    (selectedStudentIds.length === 0 ||
      !selectedStudentIds.every(
        (id) => typeof id === "string" && isValidObjectId(id),
      ))
  ) {
    throw new Error("Invalid or empty student selection.");
  }

  const courseObjectId = new Types.ObjectId(courseId);
  const now = new Date();

  const course = await Course.findOne({
    _id: courseObjectId,
    status: "published",
  })
    .select("_id title")
    .lean();

  if (!course) {
    throw new Error("This course is not currently available.");
  }

  const requestedIds = selectedStudentIds
    ? [
        ...new Map(
          selectedStudentIds.map((id) => [
            id.toLowerCase(),
            new Types.ObjectId(id),
          ]),
        ).values(),
      ]
    : undefined;

  const enrollments = await Enrollment.find({
    ...courseAccessEnrollmentFilter(undefined, now),
    courseId: courseObjectId,
    ...(requestedIds ? { userId: { $in: requestedIds } } : {}),
  })
    .select("userId")
    .lean();

  const enrolledUserIds = enrollments.map((enrollment) => enrollment.userId);

  const students = enrolledUserIds.length
    ? await User.find({
        _id: { $in: enrolledUserIds },
        role: "student",
      })
        .select("_id")
        .lean()
    : [];

  const eligibleIds = new Set(
    students.map((student) => student._id.toString()),
  );

  if (requestedIds) {
    const hasIneligibleRecipient = requestedIds.some(
      (id) => !eligibleIds.has(id.toString()),
    );

    if (hasIneligibleRecipient) {
      throw new Error(
        "Some selected students no longer have access to this course. Refresh the recipient list.",
      );
    }
  }

  const recipientIds = requestedIds
    ? requestedIds.map((id) => id.toString())
    : [...eligibleIds];

  if (recipientIds.length === 0) {
    throw new Error("There are no eligible students enrolled in this course.");
  }

  return {
    course: {
      id: course._id.toString(),
      title: course.title,
    },
    recipientIds,
    recipientCount: recipientIds.length,
  };
}
