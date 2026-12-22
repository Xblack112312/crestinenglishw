import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { z } from "zod";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import {
  calculatePercentage,
  calculateLetterGrade,
  calculatePerformanceLevel,
  getGradebookData,
  DEFAULT_GRADE_FILTERS,
} from "@/lib/grades";
import { connectToDatabase } from "@/lib/database";
import QuizAttempt from "@/models/QuizAttempt";

type Context = { params: Promise<{ gradeRecordId: string }> };
const noStoreHeaders = { "Cache-Control": "private, no-store" };

const updateScoreSchema = z.object({
  score: z.number().finite().min(0).max(100),
}).strict();

export async function PATCH(request: Request, context: Context) {
  try {
    const admin = await requireAdmin();
    const { gradeRecordId } = await context.params;

    if (!Types.ObjectId.isValid(gradeRecordId)) {
      return NextResponse.json(
        { success: false, message: "Invalid grade record ID." },
        { status: 400, headers: noStoreHeaders },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = updateScoreSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Score must be a number between 0 and 100." },
        { status: 400, headers: noStoreHeaders },
      );
    }

    await connectToDatabase();
    const attempt = await QuizAttempt.findById(gradeRecordId).select("userId scorePercent passingScore").lean();
    if (!attempt) {
      return NextResponse.json(
        { success: false, message: "Grade record not found." },
        { status: 404, headers: noStoreHeaders },
      );
    }

    const percentage = calculatePercentage(parsed.data.score, 100);
    const updated = await QuizAttempt.findOneAndUpdate(
      { _id: gradeRecordId },
      {
        $set: {
          scorePercent: percentage,
          passed: percentage >= attempt.passingScore,
        },
      },
      { new: true, runValidators: true },
    );

    if (!updated) {
      return NextResponse.json(
        { success: false, message: "Grade record was no longer available." },
        { status: 404, headers: noStoreHeaders },
      );
    }

    const refreshed = await getGradebookData(
      DEFAULT_GRADE_FILTERS,
      {
        page: 1,
        limit: 5000,
        sort: "date",
        direction: "desc",
        includeCourseOptions: false,
      },
      [attempt.userId],
    );
    const record = refreshed.records.find((item) => item.id === gradeRecordId);

    return NextResponse.json(
      {
        success: true,
        data: {
          record: record ?? null,
          changedBy: admin._id.toString(),
          derived: {
            percentage,
            letterGrade: calculateLetterGrade(percentage),
            performanceLevel: calculatePerformanceLevel(percentage),
          },
        },
      },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: noStoreHeaders });
    }

    console.error("Admin grade update failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to update the grade record." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
