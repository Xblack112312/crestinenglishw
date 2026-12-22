import type { AdminConversation, AdminConversationMessage, Course, EmailMessage, Person, SentAnnouncement, StudentDelivery, StudentDeliveryDetail } from "./types";

const colors = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700"];
export function toPerson(person: { id: string; name: string; email: string; avatar?: string | null }): Person {
  return { ...person, src: person.avatar ?? "", initials: person.name.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase(), color: colors[person.id.charCodeAt(0) % colors.length] };
}

export function deliveryToEmail(row: StudentDelivery): EmailMessage {
  const sender = toPerson({ id: row.messageId, name: row.senderName, email: row.senderEmail, avatar: row.senderAvatar });
  return { id: row.deliveryId, folder: row.archivedAt ? "archived" : "inbox", sender, src: sender.src, recipientLabel: "You", audience: "course", course: { id: "", title: row.courseTitle, eligibleCount: 0 }, subject: row.subject || "Course announcement", preview: row.preview, body: [], sentAt: row.deliveredAt, isRead: Boolean(row.readAt) };
}

export function deliveryDetailToEmail(detail: StudentDeliveryDetail, previous: EmailMessage): EmailMessage {
  const sender = detail.announcement.sender ? toPerson(detail.announcement.sender) : previous.sender;
  return { ...previous, sender, src: sender.src, subject: detail.announcement.subject || "Course announcement", body: detail.announcement.body.split(/\n\s*\n/), sentAt: detail.announcement.createdAt ?? detail.delivery.deliveredAt, isRead: Boolean(detail.delivery.readAt), folder: detail.delivery.archivedAt ? "archived" : "inbox", course: detail.announcement.course ? { id: detail.announcement.course.id, title: detail.announcement.course.title, eligibleCount: 0 } : undefined };
}

export function conversationToEmail(row: AdminConversation): EmailMessage | null {
  if (!row.participant) return null;
  const sender = toPerson(row.participant);
  return { id: row.id, conversationId: row.id, folder: "inbox", sender, src: sender.src, recipientLabel: "You", audience: "administrator", subject: row.lastMessageSubject || "(No subject)", preview: row.lastMessagePreview, body: [], sentAt: row.lastMessageAt ?? new Date(0).toISOString(), isRead: row.unreadCount === 0 };
}

export function conversationMessageToEmail(message: AdminConversationMessage, previous: EmailMessage): EmailMessage {
  const sender = toPerson({ id: message.senderId, name: message.senderName, email: message.senderEmail, avatar: message.senderAvatar });
  return { ...previous, id: message.id, sender, src: sender.src, subject: message.subject || "(No subject)", preview: message.body.replace(/\s+/g, " ").slice(0, 120), body: message.body.split(/\n\s*\n/), sentAt: message.createdAt ?? previous.sentAt, isRead: true };
}

export function sentAnnouncementToEmail(row: SentAnnouncement): EmailMessage {
  const sender = toPerson(row.sender);
  return { id: row.id, folder: "sent", sender, src: sender.src, recipientLabel: row.course.title, audience: "course", course: { ...row.course, eligibleCount: row.recipientCount }, subject: row.subject, preview: row.preview, body: row.body.split(/\n\s*\n/), sentAt: row.createdAt ?? new Date(0).toISOString(), isRead: true, recipientCount: row.recipientCount };
}

export function courseFromApi(course: { id: string; title: string; slug: string; eligibleStudentCount: number }): Course {
  return { id: course.id, title: course.title, slug: course.slug, eligibleCount: course.eligibleStudentCount };
}
