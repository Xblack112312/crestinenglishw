import { InboxApiError } from "./errors";
import type { AdminConversation, AdminConversationMessage, AdminRecipient, EligibleStudent, InboxPagination, SentAnnouncement, StudentDelivery, StudentDeliveryDetail } from "./types";

type RequestOptions = { method?: "GET" | "POST" | "PATCH"; body?: unknown; signal?: AbortSignal };
async function request<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(url, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
    headers: options.body === undefined ? { Accept: "application/json", "Cache-Control": "no-store" } : { Accept: "application/json", "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json") ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    const data = payload && typeof payload === "object" ? payload as { error?: unknown; issues?: InboxApiError["issues"] } : null;
    throw new InboxApiError(typeof data?.error === "string" ? data.error : `Request failed (${response.status}).`, response.status, data?.issues);
  }
  if (payload === null) throw new InboxApiError("The server returned an invalid response.", response.status);
  return payload as T;
}

type Page = { success: true; pagination: InboxPagination } & Record<string, unknown>;
const query = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== "") params.set(key, String(value)); });
  return params.size ? `?${params}` : "";
};

export const inboxApi = {
  async courses(signal?: AbortSignal) {
    const data = await request<{ courses: Array<{ id: string; title: string; slug: string; eligibleStudentCount: number }> }>("/api/admin/messages/courses", { method: "POST", body: {}, signal });
    return data.courses;
  },
  async students(input: { courseId: string; search?: string; cursor?: string; limit?: number; signal?: AbortSignal }) {
    const data = await request<Page & { students: EligibleStudent[] }>("/api/admin/messages/students", { method: "POST", body: { courseId: input.courseId, search: input.search ?? "", cursor: input.cursor, limit: input.limit ?? 20 }, signal: input.signal });
    return { items: data.students, pagination: data.pagination };
  },
  async adminRecipients(input: { search?: string; cursor?: string; limit?: number; signal?: AbortSignal }) {
    const data = await request<Page & { admins: AdminRecipient[] }>("/api/admin/messages/conversations/recipients", { method: "POST", body: { search: input.search ?? "", cursor: input.cursor, limit: input.limit ?? 20 }, signal: input.signal });
    return { items: data.admins, pagination: data.pagination };
  },
  async conversations(signal?: AbortSignal) {
    const data = await request<{ conversations: AdminConversation[] }>("/api/admin/messages/conversations", { signal });
    return data.conversations;
  },
  async conversation(id: string, signal?: AbortSignal) {
    return request<{ conversation: { id: string }; messages: AdminConversationMessage[]; pagination: InboxPagination }>(`/api/admin/messages/conversations/${encodeURIComponent(id)}`, { signal });
  },
  sendPrivate(input: { recipientId: string; subject: string; body: string }) {
    return request<{ conversation: { id: string; lastMessageSubject: string }; sentMessage: { id: string; subject: string; body: string; createdAt: string } }>("/api/admin/messages/conversations", { method: "POST", body: input });
  },
  markConversationRead(id: string) {
    return request<{ success: true }>(`/api/admin/messages/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: { action: "read" } });
  },
  async sentAnnouncements(input: { cursor?: string; limit?: number; signal?: AbortSignal } = {}) {
    const data = await request<Page & { announcements: SentAnnouncement[] }>(`/api/admin/messages${query({ cursor: input.cursor, limit: input.limit ?? 30 })}`, { signal: input.signal });
    return { items: data.announcements, pagination: data.pagination };
  },
  sendAnnouncement(input: { courseId: string; recipientType: "all_course_students" | "selected_course_students"; selectedStudentIds?: string[]; subject: string; body: string }) {
    return request<{ announcement: { id: string; sender: { id: string; name: string; email: string; avatar: string | null }; course: { id: string; title: string }; subject: string; recipientType: "all_course_students" | "selected_course_students"; recipientCount: number; createdAt: string } }>("/api/admin/messages", { method: "POST", body: input });
  },
  async studentDeliveries(input: { folder?: "inbox" | "unread" | "archived"; cursor?: string; limit?: number; signal?: AbortSignal } = {}) {
    const data = await request<{ deliveries: StudentDelivery[]; pagination: InboxPagination; unreadCount: number; total: number }>(`/api/inbox${query({ folder: input.folder ?? "inbox", cursor: input.cursor, limit: input.limit ?? 30 })}`, { signal: input.signal });
    return data;
  },
  studentDelivery(id: string, signal?: AbortSignal) {
    return request<StudentDeliveryDetail>(`/api/inbox/${encodeURIComponent(id)}`, { signal });
  },
  updateStudentDelivery(id: string, action: "archive" | "unarchive") {
    return request<{ success: true }>(`/api/inbox/${encodeURIComponent(id)}`, { method: "PATCH", body: { action } });
  },
};
