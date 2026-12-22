export type IdLike = string | { toString(): string };

export type ReleaseLesson = {
  _id: IdLike;
};

export type ReleaseModule = {
  _id: IdLike;
  lessons?: readonly ReleaseLesson[];
};

export type LessonProgressRecord = {
  moduleId: IdLike;
  lessonId: IdLike;
  status: string;
};

export type ReleaseProgress = {
  totalLessons: number;
  validLessonKeys: Set<string>;
  completedLessonKeys: Set<string>;
  completedLessons: number;
  percentage: number;
};

export function lessonKey(moduleId: IdLike, lessonId: IdLike) {
  return `${moduleId.toString()}:${lessonId.toString()}`;
}

/**
 * Calculates progress only against the currently published immutable release.
 * Stale, duplicated, or unrelated LessonProgress records are ignored.
 */
export function calculateReleaseProgress(
  modules: readonly ReleaseModule[] | null | undefined,
  records: readonly LessonProgressRecord[],
): ReleaseProgress {
  const validLessonKeys = new Set<string>();
  let totalLessons = 0;

  for (const courseModule of modules ?? []) {
    for (const lesson of courseModule.lessons ?? []) {
      totalLessons += 1;
      validLessonKeys.add(lessonKey(courseModule._id, lesson._id));
    }
  }

  const completedLessonKeys = new Set<string>();

  for (const record of records) {
    if (record.status !== "completed") continue;

    const key = lessonKey(record.moduleId, record.lessonId);
    if (validLessonKeys.has(key)) completedLessonKeys.add(key);
  }

  const completedLessons = completedLessonKeys.size;

  return {
    totalLessons,
    validLessonKeys,
    completedLessonKeys,
    completedLessons,
    percentage:
      totalLessons === 0
        ? 0
        : Math.round((completedLessons / totalLessons) * 100),
  };
}
