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
}

export interface ComposeEmailInput {
  audience: Audience;
  recipient?: Person;
  course?: Course;
  studentIds?: string[];
  subject: string;
  body: string;
}

export const currentAdmin: Person = {
  id: "admin-max",
  name: "Max Hassan",
  email: "max@crestinenglish.com",
  src: "/images/avatar2.png",

  initials: "MH",
  color: "bg-sky-100 text-sky-700",
};

const administrators: Person[] = [
  {
    id: "admin-salma",
    name: "Salma Fathy",
    email: "salma@crestinenglish.com",
    initials: "SF",
    src: "/images/avatar1.png",
    color: "bg-violet-100 text-violet-700",
  },
  {
    id: "admin-omar",
    name: "Omar Adel",
    email: "omar@crestinenglish.com",
    initials: "OA",
    src: "/images/avatar.png",
    color: "bg-amber-100 text-amber-700",
  },
  {
    id: "admin-nour",
    name: "Nour El Sherif",
    email: "nour@crestinenglish.com",
    src: "/images/avatar3.png",
    initials: "NS",
    color: "bg-rose-100 text-rose-700",
  },
];

const students: Person[] = [
  {
    id: "student-layla",
    name: "Layla Ahmed",
    email: "layla.ahmed@example.com",
    initials: "LA",
    src: "/images/avatar1.png",
    color: "bg-emerald-100 text-emerald-700",
  },
  {
    id: "student-youssef",
    name: "Youssef Samir",
    email: "youssef.samir@example.com",
    initials: "YS",
    src: "/images/avatar2.png",
    color: "bg-blue-100 text-blue-700",
  },
  {
    id: "student-mariam",
    name: "Mariam Tarek",
    src: "/images/avatar.png",
    email: "mariam.tarek@example.com",
    initials: "MT",
    color: "bg-orange-100 text-orange-700",
  },
  {
    id: "student-adam",
    name: "Adam Mostafa",
    src: "/images/avatar3.png",
    email: "adam.mostafa@example.com",
    initials: "AM",
    color: "bg-indigo-100 text-indigo-700",
  },
  {
    id: "student-sarah",
    name: "Sarah Nabil",
    src: "/images/avatar4.png",
    email: "sarah.nabil@example.com",
    initials: "SN",
    color: "bg-pink-100 text-pink-700",
  },
  {
    id: "student-ziad",
    name: "Ziad Khaled",
    email: "ziad.khaled@example.com",
    src: "/images/avatar5.png",
    initials: "ZK",
    color: "bg-cyan-100 text-cyan-700",
  },
];

const courses: Course[] = [
  {
    id: "course-speaking",
    title: "Speak English with Confidence",
    eligibleCount: 128,
  },
  { id: "course-grammar", title: "Grammar Foundations", eligibleCount: 86 },
  { id: "course-writing", title: "Writing for Real Life", eligibleCount: 54 },
];

const messages: EmailMessage[] = [
  {
    id: "email-1",
    folder: "inbox",
    sender: administrators[0],
    recipientLabel: currentAdmin.name,
    src: "/images/avatar1.png",
    audience: "administrator",
    subject: "A quick review of the December announcement",
    preview:
      "I adjusted the first paragraph to make the deadline clearer for students.",
    body: [
      "Hi Max,",
      "I adjusted the first paragraph to make the deadline clearer for students. Could you take one last look before it goes out this afternoon?",
      "The rest of the copy is ready. I kept the tone warm and direct, and added the course name to the subject line.",
      "Thank you,\nSalma",
    ],
    sentAt: "2026-12-10T09:42:00+02:00",
    isRead: false,
  },
  {
    id: "email-2",
    folder: "inbox",
    sender: administrators[1],
    recipientLabel: currentAdmin.name,
    src: "/images/avatar.png",

    audience: "administrator",
    subject: "New lesson thumbnails are ready",
    preview:
      "The updated thumbnails for the speaking course are now in the shared folder.",
    body: [
      "Hello Max,",
      "The updated thumbnails for the speaking course are now in the shared folder. They follow the new lesson order and are ready to be reviewed before publishing.",
      "Let me know if you would like an alternate cover for the final module.",
      "Best,\nOmar",
    ],
    sentAt: "2026-12-09T15:25:00+02:00",
    isRead: true,
  },
  {
    id: "email-3",
    folder: "inbox",
    sender: administrators[2],
    recipientLabel: currentAdmin.name,
    audience: "administrator",
    src: "/images/avatar2.png",

    subject: "Student question trends this week",
    preview:
      "There has been a noticeable increase in questions about the writing assignment.",
    body: [
      "Hi Max,",
      "There has been a noticeable increase in questions about the writing assignment in Module 3. I have collected the common themes and think a short clarification email would help.",
      "I can draft it if you would like.",
      "Nour",
    ],
    sentAt: "2026-12-08T11:08:00+02:00",
    isRead: false,
  },
  {
    id: "email-4",
    folder: "sent",
    sender: currentAdmin,
    recipientLabel: "Speak English with Confidence",
    audience: "course",
    course: courses[0],
    src: "/images/avatar3.png",

    recipientCount: 128,
    subject: "Your live speaking practice begins Monday",
    preview: "Everything you need before the first live practice session.",
    body: [
      "Hello everyone,",
      "Our live speaking practice begins this Monday. Please take a few minutes to complete the preparation lesson before joining your first session.",
      "You will find the session time and joining instructions in the course area.",
      "See you there,\nMax",
    ],
    sentAt: "2026-12-07T10:00:00+02:00",
    isRead: true,
  },
  {
    id: "email-5",
    folder: "sent",
    sender: currentAdmin,
    recipientLabel: "Omar Adel",
    audience: "administrator",
    src: "/images/avatar4.png",

    subject: "Re: New course launch checklist",
    preview:
      "Thanks — I have added the remaining publishing notes to the checklist.",
    body: [
      "Hi Omar,",
      "Thanks — I have added the remaining publishing notes to the checklist. The new course looks ready from my side.",
      "Please send me a note once the final lesson is uploaded.",
      "Max",
    ],
    sentAt: "2026-12-06T16:15:00+02:00",
    isRead: true,
  },
  {
    id: "email-6",
    folder: "archived",
    sender: administrators[0],
    recipientLabel: currentAdmin.name,
    audience: "administrator",
    subject: "October content calendar",
    src: "/images/avatar4.png",

    preview: "Here is the final calendar for the October course updates.",
    body: [
      "Hi Max,",
      "Here is the final calendar for the October course updates. I am archiving this thread now that every item is published.",
      "Salma",
    ],
    sentAt: "2026-10-31T12:10:00+02:00",
    isRead: true,
  },
];

export function getInboxEmails() {
  return messages.filter((email) => email.folder === "inbox");
}
export function getSentEmails() {
  return messages.filter((email) => email.folder === "sent");
}
export function getEmailById(id: string) {
  return messages.find((email) => email.id === id);
}
export function getCourses() {
  return courses;
}
export function searchAdmins(query: string) {
  const q = query.toLowerCase();
  return administrators.filter((person) =>
    `${person.name} ${person.email}`.toLowerCase().includes(q),
  );
}
export function searchStudents(query: string) {
  const q = query.toLowerCase();
  return students.filter((person) =>
    `${person.name} ${person.email}`.toLowerCase().includes(q),
  );
}
export function markEmailAsRead(id: string) {
  return { id, isRead: true };
}
export function archiveEmail(id: string) {
  return { id, folder: "archived" as const };
}
export function restoreEmail(id: string) {
  return { id, folder: "inbox" as const };
}

export async function sendMockEmail(
  input: ComposeEmailInput,
): Promise<EmailMessage> {
  await new Promise((resolve) => setTimeout(resolve, 650));
  const isCourse = input.audience === "course";
  const recipientCount = isCourse
    ? input.studentIds?.length
      ? input.studentIds.length
      : input.course?.eligibleCount
    : undefined;
  return {
    id: `email-${Date.now()}`,
    folder: "sent",
    sender: currentAdmin,
    recipientLabel: isCourse
      ? (input.course?.title ?? "Course audience")
      : (input.recipient?.name ?? "Administrator"),
    audience: input.audience,
    src: "/images/avatar1.png",
    course: input.course,
    recipientCount,
    subject: input.subject.trim(),
    preview: input.body.trim().replace(/\s+/g, " ").slice(0, 92),
    body: input.body.trim().split(/\n\s*\n/),
    sentAt: new Date().toISOString(),
    isRead: true,
  };
}

export function getStudentDemoEmails() {
  return messages
    .filter((email) => email.folder === "sent" && email.audience === "course")
    .concat([
      {
        id: "student-1",
        folder: "inbox" as const,
        sender: administrators[0],
        recipientLabel: "Layla Ahmed",
        src: "/images/avatar1.png",
        audience: "course" as const,
        course: courses[1],
        subject: "A small reminder before your grammar checkpoint",
        preview:
          "Your checkpoint opens tomorrow morning and takes about 20 minutes.",
        body: [
          "Hello Layla,",
          "Your grammar checkpoint opens tomorrow morning and takes about 20 minutes to complete. Review the examples from Lessons 4 and 5 before you begin.",
          "You can take it any time before Friday at 8 PM.",
          "Warmly,\nSalma",
        ],
        sentAt: "2026-12-10T08:30:00+02:00",
        isRead: false,
      },
      {
        id: "student-2",
        folder: "inbox" as const,
        sender: administrators[2],
        recipientLabel: "Layla Ahmed",
        audience: "course" as const,
        src: "/images/avatar.png",
        course: courses[2],
        subject: "Feedback on your last writing task",
        preview:
          "Your structure is becoming much clearer — here are two details to focus on next.",
        body: [
          "Hello Layla,",
          "Your structure is becoming much clearer. For the next task, focus on making the transition between your second and third paragraphs more explicit.",
          "I have left an example in the course feedback area for you.",
          "Nour",
        ],
        sentAt: "2026-12-07T14:20:00+02:00",
        isRead: true,
      },
      {
        id: "student-3",
        folder: "archived" as const,
        sender: administrators[1],
        src: "/images/avatar2.png",
        recipientLabel: "Layla Ahmed",
        audience: "course" as const,
        course: courses[0],
        subject: "Welcome to live speaking practice",
        preview: "A quick introduction to the weekly speaking sessions.",
        body: [
          "Hello Layla,",
          "Welcome to live speaking practice. This message contains everything you need for your first session, including how to prepare and where to join.",
          "We are looking forward to meeting you.\nOmar",
        ],
        sentAt: "2026-11-24T10:00:00+02:00",
        isRead: true,
      },
    ]);
}
