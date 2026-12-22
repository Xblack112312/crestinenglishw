import { connection, NextResponse } from "next/server";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import {
  getGradebookData,
  GradeQueryValidationError,
  parseGradeFilters,
} from "@/lib/grades";
import { connectToDatabase } from "@/lib/database";

const noStoreHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  await connection();

  try {
    await requireAdmin();
    await connectToDatabase();

    const filters = parseGradeFilters(new URL(request.url).searchParams);
    const result = await getGradebookData(
      filters,
      {
        page: 1,
        limit: 1,
        sort: "date",
        direction: "desc",
        includeCourseOptions: false,
      },
    );

    return NextResponse.json(
      {
        success: true,
        data: {
          matchingRecords: result.total,
          statistics: result.statistics,
          gradeDistribution: result.gradeDistribution,
          schoolGradeDistribution: result.schoolGradeDistribution,
          performanceDistribution: result.performanceDistribution,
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

    console.error("Admin grade analytics request failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to retrieve grade analytics." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
