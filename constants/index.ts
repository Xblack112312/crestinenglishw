export type EnrollmentTrendPoint = {
  month: string;
  enrollments: number;
};

export type EnrollmentStatus =
  | "Active"
  | "Completed"
  | "Past due"
  | "Suspended"
  | "Expired"
  | "Cancelled";

export type Enrollment = {
  id: string;
  student: string;
  email: string;
  course: string;
  /** ISO date (YYYY-MM-DD) */
  enrolledAt: string;
  /** 0 – 100 */
  progress: number;
  status: EnrollmentStatus;
};
