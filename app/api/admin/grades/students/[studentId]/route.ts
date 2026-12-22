import { NextResponse } from "next/server";
import { Types } from "mongoose";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import {
  DEFAULT_GRADE_FILTERS,
  getGradebookData,
  getStudentProfile,
} from "@/lib/grades";
import { connectToDatabase } from "@/lib/database";

type Context = { params: Promise<{ studentId: string }> };
const noStoreHeaders = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, context: Context) {
  try {
    await requireAdmin();
    const { studentId } = await context.params;

    if (!Types.ObjectId.isValid(studentId)) {
      return NextResponse.json(
        { success: false, message: "Invalid student ID." },
        { status: 400, headers: noStoreHeaders },
      );
    }

    await connectToDatabase();
    const student = await getStudentProfile(studentId);
    if (!student) {
      return NextResponse.json(
        { success: false, message: "Student not found." },
        { status: 404, headers: noStoreHeaders },
      );
    }

    const result = await getGradebookData(
      DEFAULT_GRADE_FILTERS,
      {
        page: 1,
        limit: 5000,
        sort: "date",
        direction: "asc",
        includeCourseOptions: false,
      },
      [new Types.ObjectId(studentId)],
    );

    const gradedRecords = result.records.filter(
      (record) => record.submissionStatus !== "pending",
    );

    return NextResponse.json(
      {
        success: true,
        data: {
          student: {
            id: student._id.toString(),
            name: student.name,
            email: student.email,
            avatar: student.avatar,
            schoolGrade: student.grade ? Number(student.grade.replace("grade-", "")) : null,
            educationSystem: student.educationSystem ?? null,
            createdAt: student.createdAt?.toISOString() ?? null,
          },
          statistics: {
            averagePercentage: result.statistics.averageScore,
            totalGradedAssessments: gradedRecords.length,
            totalAssessmentRecords: result.statistics.totalAssessmentRecords,
            highestScore: result.statistics.highestScore,
            lowestScore: gradedRecords.length ? Math.min(...gradedRecords.map((record) => record.percentage)) : null,
            passRate: result.statistics.passRate,
            letterGradeDistribution: result.gradeDistribution,
          },
          assessmentHistory: result.records,
          performanceTrend: gradedRecords.map((record) => ({
            date: record.submittedAt ?? record.createdAt,
            percentage: record.percentage,
            assessmentName: record.assessmentName,
          })),
        },
      },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: noStoreHeaders });
    }

    console.error("Admin student grade details request failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to retrieve student grade details." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
