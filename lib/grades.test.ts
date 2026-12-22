import { describe, expect, it } from "vitest";

import {
  calculateLetterGrade,
  calculatePercentage,
  calculatePerformanceLevel,
  isPassing,
} from "@/lib/grades";

describe("grade calculations", () => {
  it("calculates and rounds a percentage from the canonical score", () => {
    expect(calculatePercentage(18, 20)).toBe(90);
    expect(calculatePercentage(2, 3)).toBe(66.67);
  });

  it("uses the established letter and performance boundaries", () => {
    expect(calculateLetterGrade(90)).toBe("A");
    expect(calculateLetterGrade(89.99)).toBe("B");
    expect(calculateLetterGrade(59.99)).toBe("F");
    expect(calculatePerformanceLevel(90)).toBe("excellent");
    expect(calculatePerformanceLevel(75)).toBe("good");
    expect(calculatePerformanceLevel(60)).toBe("average");
    expect(calculatePerformanceLevel(59.99)).toBe("needs-improvement");
    expect(isPassing(60)).toBe(true);
    expect(isPassing(59.99)).toBe(false);
  });

  it("rejects invalid score ranges", () => {
    expect(() => calculatePercentage(1, 0)).toThrow();
    expect(() => calculatePercentage(-1, 10)).toThrow();
    expect(() => calculatePercentage(11, 10)).toThrow();
  });
});
