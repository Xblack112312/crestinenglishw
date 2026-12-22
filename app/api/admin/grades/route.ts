import { connection, NextResponse } from "next/server";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import {
  getGradebookData,
  GradeQueryValidationError,
  parseGradeFilters,
  parseGradePagination,
  parseGradeSort,
} from "@/lib/grades";
import { connectToDatabase } from "@/lib/database";

const noStoreHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  await connection();

  try {
    await requireAdmin();
    await connectToDatabase();

    const params = new URL(request.url).searchParams;
    const filters = parseGradeFilters(params);
    const pagination = parseGradePagination(params);
    const sorting = parseGradeSort(params);
    const result = await getGradebookData(filters, {
      ...pagination,
      ...sorting,
      includeCourseOptions: true,
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          records: result.records,
          pagination: {
            page: pagination.page,
            limit: pagination.limit,
            total: result.total,
            totalPages: result.total ? Math.ceil(result.total / pagination.limit) : 0,
          },
          statistics: result.statistics,
          gradeDistribution: result.gradeDistribution,
          schoolGradeDistribution: result.schoolGradeDistribution,
          performanceDistribution: result.performanceDistribution,
          courseOptions: result.courseOptions,
        },
      },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: noStoreHeaders });
    }
    if (error instanceof GradeQueryValidationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: noStoreHeaders });
    }

    console.error("Admin gradebook request failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to retrieve grade records." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
