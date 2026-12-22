export type EmailFolder = "inbox" | "sent" | "archived";
export type Audience = "administrator" | "course";

export interface Person {
  id: string;
  name: string;
  email: string;
  initials: string;
  color: string;
  src: string;
}

export interface Course {
  id: string;
  title: string;
  eligibleCount: number;
  slug?: string;
}

export interface EmailMessage {
  id: string;
  folder: EmailFolder;
  sender: Person;
  src: string;
  recipientLabel: string;
  audience: Audience;
  course?: Course;
  subject: string;
  preview: string;
  body: string[];
  sentAt: string;
  isRead: boolean;
  recipientCount?: number;
  conversationId?: string;
  thread?: AdminConversationMessage[];
}

export interface InboxPagination {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface AdminRecipient {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

export type EligibleStudent = AdminRecipient;

export interface StudentDelivery {
  deliveryId: string;
  messageId: string;
  subject: string;
  preview: string;
  courseTitle: string;
  senderName: string;
  senderEmail: string;
  senderAvatar: string | null;
  deliveredAt: string;
  readAt: string | null;
  archivedAt: string | null;
}

export interface StudentAnnouncement {
  id: string;
  subject: string;
  body: string;
  createdAt: string | null;
  course: { id: string; title: string } | null;
  sender: { id: string; name: string; email: string; avatar: string | null } | null;
}

export interface StudentDeliveryDetail {
  delivery: { id: string; deliveredAt: string; readAt: string | null; archivedAt: string | null };
  announcement: StudentAnnouncement;
}

export interface AdminConversationMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  senderAvatar: string | null;
  subject: string;
  body: string;
  createdAt: string | null;
  isOwn: boolean;
}

export interface AdminConversation {
  id: string;
  participant: AdminRecipient | null;
  lastMessageSubject: string;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unreadCount: number;
}

export interface SentAnnouncement {
  id: string;
  sender: { id: string; name: string; email: string; avatar: string | null };
  course: { id: string; title: string };
  subject: string;
  body: string;
  preview: string;
  recipientType: "all_course_students" | "selected_course_students";
  recipientCount: number;
  createdAt: string | null;
}

export interface ApiErrorResponse {
  success: false;
  error: string;
  issues?: Array<{ message: string; path: Array<string | number> }>;
}

export interface ApiPage<T> {
  items: T[];
  pagination: InboxPagination;
}
