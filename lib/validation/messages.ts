import { z } from "zod";

const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Invalid identifier.");

const messageSubjectSchema = z
  .string()
  .trim()
  .min(1, "Subject is required.")
  .max(160, "Subject must be at most 160 characters.");

const studentMessageBodySchema = z
  .string()
  .trim()
  .min(1, "Message cannot be empty.")
  .max(10_000, "Message must be at most 10,000 characters.");

export const createStudentMessageSchema = z.discriminatedUnion(
  "recipientType",
  [
    z
      .object({
        courseId: objectIdSchema,
        recipientType: z.literal("all_course_students"),
        subject: messageSubjectSchema,
        body: studentMessageBodySchema,
      })
      .strict(),
    z
      .object({
        courseId: objectIdSchema,
        recipientType: z.literal("selected_course_students"),
        selectedStudentIds: z.array(objectIdSchema).min(1).max(5_000),
        subject: messageSubjectSchema,
        body: studentMessageBodySchema,
      })
      .strict(),
  ],
);

export const eligibleStudentsQuerySchema = z
  .object({
    courseId: objectIdSchema,
    search: z.string().trim().max(100).optional(),
    cursor: objectIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const studentDeliveryActionSchema = z
  .object({
    action: z.enum(["archive", "unarchive"]),
  })
  .strict();

export const createAdminMessageSchema = z
  .object({
    recipientId: objectIdSchema,
    subject: z
      .string()
      .trim()
      .min(1, "Subject is required.")
      .max(160, "Subject must be at most 160 characters."),
    body: z
      .string()
      .trim()
      .min(1, "Message cannot be empty.")
      .max(5_000, "Message must be at most 5,000 characters."),
  })
  .strict();

export const adminRecipientsQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    cursor: objectIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const adminConversationActionSchema = z
  .object({
    action: z.literal("read"),
  })
  .strict();

export type CreateStudentMessageInput = z.infer<
  typeof createStudentMessageSchema
>;
export type CreateAdminMessageInput = z.infer<typeof createAdminMessageSchema>;
