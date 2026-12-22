import { describe, expect, it } from "vitest";

import { calculateReleaseProgress } from "./progress";

describe("calculateReleaseProgress", () => {
  const modules = [
    {
      _id: "module-1",
      lessons: [{ _id: "lesson-1" }, { _id: "lesson-2" }],
    },
    {
      _id: "module-2",
      lessons: [{ _id: "lesson-3" }],
    },
  ];

  it("counts only unique completed lessons from the current release", () => {
    const result = calculateReleaseProgress(modules, [
      { moduleId: "module-1", lessonId: "lesson-1", status: "completed" },
      { moduleId: "module-1", lessonId: "lesson-1", status: "completed" },
      { moduleId: "module-1", lessonId: "lesson-2", status: "in_progress" },
      { moduleId: "old-module", lessonId: "old-lesson", status: "completed" },
    ]);

    expect(result.totalLessons).toBe(3);
    expect(result.completedLessons).toBe(1);
    expect(result.percentage).toBe(33);
    expect([...result.completedLessonKeys]).toEqual(["module-1:lesson-1"]);
  });

  it("returns zero for an empty release", () => {
    const result = calculateReleaseProgress([], [
      { moduleId: "module-1", lessonId: "lesson-1", status: "completed" },
    ]);

    expect(result.totalLessons).toBe(0);
    expect(result.completedLessons).toBe(0);
    expect(result.percentage).toBe(0);
  });
});
