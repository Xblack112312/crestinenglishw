
import { Types } from "mongoose";

import { courseAccessEnrollmentFilter } from "@/lib/server";
import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import User from "@/models/User";

interface GetEligibleStudentsOptions {
  courseId: string;
  selectedStudentIds?: string[];
}

export async function getEligibleCourseStudents({
  courseId,
  selectedStudentIds,
}: GetEligibleStudentsOptions) {
  // 1. Validate course ID.
  if (!/^[a-f\d]{24}$/i.test(courseId)) {
    throw new Error("Invalid course ID.");
  }

  // 2. Validate selected recipients.
  if (selectedStudentIds !== undefined) {
    if (
      !Array.isArray(selectedStudentIds) ||
      selectedStudentIds.length === 0
    ) {
      throw new Error("Select at least one student.");
    }

    if (
      !selectedStudentIds.every(
        (id) => typeof id === "string" && /^[a-f\d]{24}$/i.test(id),
      )
    ) {
      throw new Error("One or more student IDs are invalid.");
    }
  }

  const courseObjectId = new Types.ObjectId(courseId);
  const now = new Date();

  // 3. Verify that the course exists and is published.
  const course = await Course.findOne({
    _id: courseObjectId,
    status: "published",
  })
    .select("_id title")
    .lean();

  if (!course) {
    throw new Error("This course is not currently available.");
  }

  // 4. Normalize and deduplicate selected IDs.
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

  // 5. Find currently eligible enrollments.
  const enrollments = await Enrollment.find({
    ...courseAccessEnrollmentFilter(undefined, now),
    courseId: courseObjectId,
    ...(requestedIds
      ? { userId: { $in: requestedIds } }
      : {}),
  })
    .select("userId")
    .lean();

  const enrolledUserIds = enrollments.map(
    (enrollment) => enrollment.userId,
  );

  // 6. Only student accounts can receive course announcements.
  const students = enrolledUserIds.length
    ? await User.find({
        _id: { $in: enrolledUserIds },
        role: "student",
      })
        .select("_id name email avatar")
        .sort({ name: 1 })
        .lean()
    : [];

  const eligibleIds = new Set(
    students.map((student) => student._id.toString()),
  );

  // 7. Explicit selections must ALL remain eligible.
  if (requestedIds) {
    const invalidRecipients = requestedIds.filter(
      (id) => !eligibleIds.has(id.toString()),
    );

    if (invalidRecipients.length > 0) {
      throw new Error(
        "Some selected students no longer have access to this course. Refresh the recipient list.",
      );
    }
  }

  // 8. Determine final recipients.
  const recipientIds = requestedIds
    ? requestedIds.map((id) => id.toString())
    : students.map((student) => student._id.toString());

  if (recipientIds.length === 0) {
    throw new Error(
      "There are no eligible students enrolled in this course.",
    );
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
