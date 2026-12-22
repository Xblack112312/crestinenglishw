
export type RecordValue = Record<string, unknown>;

export function isRecord(value: unknown): value is RecordValue {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export function getId(value: unknown): string {
  if (typeof value === "string") return value;

  if (
    value !== null &&
    typeof value === "object" &&
    "toString" in value &&
    typeof value.toString === "function"
  ) {
    return value.toString();
  }

  return "";
}

export function findQuizInRelease(
  release: unknown,
  moduleId: string,
  lessonId: string,
) {
  if (!isRecord(release) || !Array.isArray(release.modules)) {
    return null;
  }

  const modules = release.modules.filter(isRecord);

  const courseModule = modules.find(
    (item) => getId(item._id) === moduleId,
  );

  if (!courseModule || !Array.isArray(courseModule.lessons)) {
    return null;
  }

  const lessons = courseModule.lessons.filter(isRecord);

  const lesson = lessons.find(
    (item) => getId(item._id) === lessonId,
  );

  if (
    !lesson ||
    lesson.type !== "quiz" ||
    !isRecord(lesson.content)
  ) {
    return null;
  }

  const content = lesson.content;

  if (!Array.isArray(content.questions)) {
    return null;
  }

  const questions = content.questions.filter(isRecord);

  if (questions.length !== content.questions.length) {
    return null;
  }

  return {
    module,
    lesson,
    content,
    questions,
  };
}
