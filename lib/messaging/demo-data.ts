/**
 * DEMO DATA LAYER — delete this file once the real API routes exist.
 *
 * Every function below simulates one real endpoint from the spec. Each is
 * commented with the real route it stands in for, its method, and the
 * shape it should return, so swapping this out is a find-and-replace job:
 * replace the body of each function with a `fetch(...)` call and keep the
 * function signature the same — nothing in the UI layer needs to change.
 *
 * Latency and the occasional simulated failure are included on purpose so
 * loading / error states in the UI are exercised, not just the happy path.
 */

import type {
  AdminSummary,
  AnnouncementCourse,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
  InboxFilter,
  InboxItem,
  SendAnnouncementPayload,
  SentAnnouncement,
  StudentSearchPage,
  StudentSummary,
} from "@/types/messaging";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const wait = (ms = 450) => new Promise((resolve) => setTimeout(resolve, ms));

function id(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/** The signed-in admin, for the purposes of this demo. */
export const CURRENT_ADMIN: AdminSummary = {
  id: "admin_me",
  name: "Max Rahman",
  email: "max@crestinenglish.com",
};

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------

const OTHER_ADMINS: AdminSummary[] = [
  { id: "admin_sara", name: "Sara El-Sayed", email: "sara@crestinenglish.com" },
  { id: "admin_omar", name: "Omar Haddad", email: "omar@crestinenglish.com" },
  { id: "admin_lina", name: "Lina Farouk", email: "lina@crestinenglish.com" },
  { id: "admin_karim", name: "Karim Aziz", email: "karim@crestinenglish.com" },
];

const COURSES: AnnouncementCourse[] = [
  { id: "course_g9", name: "Grade 9 — General Track", eligibleStudentCount: 142 },
  { id: "course_g10az", name: "Grade 10 — Azhar Track", eligibleStudentCount: 88 },
  { id: "course_g12exam", name: "Grade 12 — Exam Prep Intensive", eligibleStudentCount: 56 },
];

function makeStudents(courseId: string, count: number): StudentSummary[] {
  const firstNames = ["Yousef", "Mariam", "Ahmed", "Nour", "Hassan", "Salma", "Khaled", "Dina", "Tarek", "Rania"];
  const lastNames = ["Abdelrahman", "Mostafa", "El-Gendy", "Sabry", "Ibrahim", "Fahmy", "Nabil", "Zaki"];
  return Array.from({ length: count }, (_, i) => {
    const first = firstNames[i % firstNames.length];
    const last = lastNames[Math.floor(i / firstNames.length) % lastNames.length];
    return {
      id: `${courseId}_student_${i}`,
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}.${last.toLowerCase()}${i}@student.crestinenglish.com`,
    };
  });
}

const STUDENTS_BY_COURSE: Record<string, StudentSummary[]> = Object.fromEntries(
  COURSES.map((c) => [c.id, makeStudents(c.id, c.eligibleStudentCount)])
);

let conversations: ConversationDetail[] = [
  {
    id: "conv_sara",
    participant: OTHER_ADMINS[0],
    messages: [
      {
        id: id("msg"),
        conversationId: "conv_sara",
        senderId: "admin_sara",
        body: "Hey — did the Grade 10 Azhar placement list get updated yet?",
        createdAt: daysAgo(1, 10),
      },
      {
        id: id("msg"),
        conversationId: "conv_sara",
        senderId: CURRENT_ADMIN.id,
        body: "Yep, pushed it this morning. 88 students eligible now.",
        createdAt: daysAgo(1, 9),
      },
    ],
  },
  {
    id: "conv_omar",
    participant: OTHER_ADMINS[1],
    messages: [
      {
        id: id("msg"),
        conversationId: "conv_omar",
        senderId: "admin_omar",
        body: "Can you review the exam-prep announcement before I send it?",
        createdAt: daysAgo(3, 14),
      },
    ],
  },
];

const conversationUnread: Record<string, number> = {
  conv_sara: 0,
  conv_omar: 1,
};

let sentAnnouncements: SentAnnouncement[] = [
  {
    id: id("ann"),
    courseId: "course_g9",
    courseName: "Grade 9 — General Track",
    subject: "Midterm schedule released",
    body: "The Grade 9 midterm schedule is now posted in your course calendar. Please review the dates and reach out if you have a conflict.",
    audienceType: "all",
    recipientCount: 142,
    createdAt: daysAgo(2, 11),
  },
  {
    id: id("ann"),
    courseId: "course_g12exam",
    courseName: "Grade 12 — Exam Prep Intensive",
    subject: "Extra review session — selected students",
    body: "You've been added to an extra review session this Thursday at 5 PM based on your last practice test. Attendance is optional but strongly recommended.",
    audienceType: "selected",
    recipientCount: 14,
    createdAt: daysAgo(6, 16),
  },
];

function daysAgo(days: number, hour = 9) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

const studentInbox: InboxItem[] = [
  {
    deliveryId: id("delivery"),
    subject: "Midterm schedule released",
    body: "The Grade 9 midterm schedule is now posted in your course calendar. Please review the dates and reach out if you have a conflict.",
    courseName: "Grade 9 — General Track",
    adminName: "Max Rahman",
    createdAt: daysAgo(2, 11),
    isRead: false,
    isArchived: false,
  },
  {
    deliveryId: id("delivery"),
    subject: "Welcome to the new term",
    body: "Welcome back! This term we're focusing on reading comprehension and timed writing. Materials for week one are already available.",
    courseName: "Grade 9 — General Track",
    adminName: "Sara El-Sayed",
    createdAt: daysAgo(9, 9),
    isRead: true,
    isArchived: false,
  },
  {
    deliveryId: id("delivery"),
    subject: "Field trip permission reminder",
    body: "A few permission slips are still outstanding for next week's trip. Please submit yours by Wednesday to keep your spot.",
    courseName: "Grade 9 — General Track",
    adminName: "Omar Haddad",
    createdAt: daysAgo(15, 13),
    isRead: true,
    isArchived: true,
  },
];

// ---------------------------------------------------------------------------
// Admin API — private conversations
// Real: GET/POST /api/admin/messages/conversations, /conversations/[id]
// ---------------------------------------------------------------------------

export const adminApi = {
  /** Real: GET /api/admin/messages/conversations */
  async getConversations(): Promise<ConversationSummary[]> {
    await wait();
    return conversations
      .map((c) => {
        const last = c.messages.at(-1) ?? null;
        return {
          id: c.id,
          participant: c.participant,
          lastMessage: last
            ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt }
            : null,
          unreadCount: conversationUnread[c.id] ?? 0,
          updatedAt: last?.createdAt ?? new Date().toISOString(),
        };
      })
      .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  },

  /** Real: GET /api/admin/messages/conversations/[conversationId] */
  async getConversation(conversationId: string): Promise<ConversationDetail> {
    await wait(300);
    const found = conversations.find((c) => c.id === conversationId);
    if (!found) throw new Error("Conversation not found");
    conversationUnread[conversationId] = 0;
    return found;
  },

  /** Real: PATCH /api/admin/messages/conversations/[conversationId] (send message) */
  async sendConversationMessage(conversationId: string, body: string): Promise<ConversationMessage> {
    await wait(350);
    const convo = conversations.find((c) => c.id === conversationId);
    if (!convo) throw new Error("Conversation not found");
    const message: ConversationMessage = {
      id: id("msg"),
      conversationId,
      senderId: CURRENT_ADMIN.id,
      body,
      createdAt: new Date().toISOString(),
    };
    convo.messages.push(message);
    return message;
  },

  /** Real: POST /api/admin/messages/conversations/recipients (search other admins) */
  async searchAdmins(query: string): Promise<AdminSummary[]> {
    await wait(250);
    const q = query.trim().toLowerCase();
    return OTHER_ADMINS.filter(
      (a) => !q || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)
    );
  },

  /** Real: POST /api/admin/messages/conversations (start or resume a conversation) */
  async startConversation(adminId: string): Promise<ConversationDetail> {
    await wait(300);
    const existing = conversations.find((c) => c.participant.id === adminId);
    if (existing) return existing;
    const participant = OTHER_ADMINS.find((a) => a.id === adminId);
    if (!participant) throw new Error("Admin not found");
    const convo: ConversationDetail = { id: id("conv"), participant, messages: [] };
    conversations = [convo, ...conversations];
    conversationUnread[convo.id] = 0;
    return convo;
  },

  // -------------------------------------------------------------------------
  // Course announcements
  // Real: POST /api/admin/messages/courses, /students, /api/admin/messages
  // -------------------------------------------------------------------------

  /** Real: POST /api/admin/messages/courses (published courses + eligible counts) */
  async getCourses(): Promise<AnnouncementCourse[]> {
    await wait(300);
    return COURSES;
  },

  /** Real: POST /api/admin/messages/students (searchable, paginated, eligibility-checked) */
  async searchStudents(courseId: string, query: string, page: number): Promise<StudentSearchPage> {
    await wait(350);
    const pageSize = 20;
    const all = STUDENTS_BY_COURSE[courseId] ?? [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? all.filter((s) => s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q))
      : all;
    const start = (page - 1) * pageSize;
    const slice = filtered.slice(start, start + pageSize);
    return {
      students: slice,
      page,
      pageSize,
      totalCount: filtered.length,
      hasMore: start + pageSize < filtered.length,
    };
  },

  /** Real: POST /api/admin/messages (send the announcement) */
  async sendAnnouncement(payload: SendAnnouncementPayload): Promise<SentAnnouncement> {
    await wait(600);
    const course = COURSES.find((c) => c.id === payload.courseId);
    if (!course) throw new Error("Course not found");
    const recipientCount =
      payload.audience.mode === "all" ? course.eligibleStudentCount : payload.audience.studentIds.length;
    const announcement: SentAnnouncement = {
      id: id("ann"),
      courseId: course.id,
      courseName: course.name,
      subject: payload.subject,
      body: payload.body,
      audienceType: payload.audience.mode,
      recipientCount,
      createdAt: new Date().toISOString(),
    };
    sentAnnouncements = [announcement, ...sentAnnouncements];
    return announcement;
  },

  /** Real: GET /api/admin/messages (sent announcements, admin-authored) */
  async getSentAnnouncements(): Promise<SentAnnouncement[]> {
    await wait(300);
    return sentAnnouncements;
  },
};

// ---------------------------------------------------------------------------
// Student API — inbox
// Real: GET /api/inbox, GET/PATCH /api/inbox/[deliveryId]
// ---------------------------------------------------------------------------

export const studentApi = {
  /** Real: GET /api/inbox?filter=... */
  async getInbox(filter: InboxFilter): Promise<InboxItem[]> {
    await wait(350);
    const items = studentInbox.filter((item) => {
      if (filter === "archived") return item.isArchived;
      if (filter === "unread") return !item.isRead && !item.isArchived;
      return !item.isArchived;
    });
    return [...items].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  },

  /** Real: GET /api/inbox/[deliveryId] */
  async getAnnouncement(deliveryId: string): Promise<InboxItem> {
    await wait(250);
    const found = studentInbox.find((i) => i.deliveryId === deliveryId);
    if (!found) throw new Error("Message not found");
    return found;
  },

  /** Real: PATCH /api/inbox/[deliveryId] { action: "read" } */
  async markRead(deliveryId: string): Promise<void> {
    await wait(150);
    const item = studentInbox.find((i) => i.deliveryId === deliveryId);
    if (item) item.isRead = true;
  },

  /** Real: PATCH /api/inbox/[deliveryId] { action: "archive" } */
  async archive(deliveryId: string): Promise<void> {
    await wait(200);
    const item = studentInbox.find((i) => i.deliveryId === deliveryId);
    if (item) item.isArchived = true;
  },

  /** Real: PATCH /api/inbox/[deliveryId] { action: "restore" } */
  async restore(deliveryId: string): Promise<void> {
    await wait(200);
    const item = studentInbox.find((i) => i.deliveryId === deliveryId);
    if (item) item.isArchived = false;
  },
};
