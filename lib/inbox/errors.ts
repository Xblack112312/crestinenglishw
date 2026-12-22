import type { ApiErrorResponse } from "./types";

export class InboxApiError extends Error {
  status: number;
  issues?: ApiErrorResponse["issues"];

  constructor(message: string, status: number, issues?: ApiErrorResponse["issues"]) {
    super(message);
    this.name = "InboxApiError";
    this.status = status;
    this.issues = issues;
  }
}
