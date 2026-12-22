/**
 * Shared types for the Admin Messaging + Student Inbox feature.
 *
 * These mirror the *intended* real API contracts described in the spec.
 * When you wire this up to Mongoose/API routes, keep these shapes — or
 * generate them from your actual response payloads and delete this file.
 */

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export interface AdminSummary {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

export interface StudentSummary {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

// ---------------------------------------------------------------------------
// Private admin <-> admin conversations
// ---------------------------------------------------------------------------

export interface ConversationMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string; // ISO timestamp
}

export interface ConversationSummary {
  id: string;
  participant: AdminSummary; // the *other* admin
  lastMessage: Pick<ConversationMessage, "body" | "senderId" | "createdAt"> | null;
  unreadCount: number;
  updatedAt: string;
}

export interface ConversationDetail {
  id: string;
  participant: AdminSummary;
  messages: ConversationMessage[];
}

// ---------------------------------------------------------------------------
// Course announcements
// ---------------------------------------------------------------------------

export interface AnnouncementCourse {
  id: string;
  name: string;
  eligibleStudentCount: number;
}

export type AnnouncementAudience =
  | { mode: "all" }
  | { mode: "selected"; studentIds: string[] };

export interface SendAnnouncementPayload {
  courseId: string;
  audience: AnnouncementAudience;
  subject: string;
  body: string;
}

export interface SentAnnouncement {
  id: string;
  courseId: string;
  courseName: string;
  subject: string;
  body: string;
  audienceType: "all" | "selected";
  recipientCount: number;
  createdAt: string;
}

export interface StudentSearchPage {
  students: StudentSummary[];
  page: number;
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// Student inbox
// ---------------------------------------------------------------------------

export type InboxFilter = "all" | "unread" | "archived";

export interface InboxItem {
  deliveryId: string;
  subject: string;
  body: string;
  courseName: string;
  adminName: string;
  adminAvatarUrl?: string;
  createdAt: string;
  isRead: boolean;
  isArchived: boolean;
}
