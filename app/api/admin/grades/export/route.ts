import { connection, NextResponse } from "next/server";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import {
  getGradebookData,
  GradeQueryValidationError,
  parseGradeFilters,
  parseGradeSort,
} from "@/lib/grades";
import { connectToDatabase } from "@/lib/database";

const noStoreHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Type": "text/csv; charset=utf-8",
};

function csvCell(value: string | number | null): string {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function GET(request: Request) {
  await connection();

  try {
    await requireAdmin();
    await connectToDatabase();
    const params = new URL(request.url).searchParams;
    const filters = parseGradeFilters(params);
    const sorting = parseGradeSort(params);
    const result = await getGradebookData(
      filters,
      {
        page: 1,
        limit: 100,
        ...sorting,
        includeCourseOptions: false,
      },
    );

    if (result.total > 100_000) {
      return NextResponse.json(
        { success: false, message: "The export is too large. Narrow the filters and try again." },
        { status: 413, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const allRecords = result.total > result.records.length
      ? (await getGradebookData(
          filters,
          {
            page: 1,
            limit: Math.max(result.total, 1),
            ...sorting,
            includeCourseOptions: false,
          },
        )).records
      : result.records;

    const rows = [
      ["Student", "Email", "School grade", "Education system", "Course", "Assessment", "Type", "Score", "Max score", "Percentage", "Letter grade", "Performance", "Status", "Submission date"],
      ...allRecords.map((record) => [
        record.studentName,
        record.studentEmail,
        record.schoolGrade == null ? "" : `Grade ${record.schoolGrade}`,
        record.educationSystem === "azhar" ? "Al-Azhar" : record.educationSystem === "general" ? "General" : "",
        record.courseName,
        record.assessmentName,
        "Quiz",
        record.score,
        record.maxScore,
        `${record.percentage}%`,
        record.letterGrade,
        record.performanceLevel,
        record.submissionStatus,
        record.submittedAt ?? "",
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...noStoreHeaders,
        "Content-Disposition": `attachment; filename="student-grades-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: { "Cache-Control": "private, no-store" } });
    }
    if (error instanceof GradeQueryValidationError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: { "Cache-Control": "private, no-store" } });
    }

    console.error("Admin grade export failed:", error);
    return NextResponse.json(
      { success: false, message: "Unable to export grade records." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
