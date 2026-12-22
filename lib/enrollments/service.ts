import { Types } from "mongoose";

import BillingInvoice from "@/models/BillingInvoice";
import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import LessonProgress from "@/models/LessonProgress";
import Payment from "@/models/Payment";
import User from "@/models/User";

function toObjectId(value: string): Types.ObjectId | null {
  if (!Types.ObjectId.isValid(value)) {
    return null;
  }

  return new Types.ObjectId(value);
}

function escapeRegex(value: string): RegExp {
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escapedValue, "i");
}

export async function listEnrollments(params: URLSearchParams) {
  const requestedPage = Number(params.get("page") || 1);
  const requestedLimit = Number(params.get("limit") || 20);
  const page = Math.max(1, Math.min(10000, requestedPage));
  const limit = Math.max(1, Math.min(50, requestedLimit));
  const query = params.get("q")?.trim().slice(0, 100) ?? "";
  const filter: Record<string, unknown> = {};
  const statuses = params.getAll("status");
  const allowedStatuses = [
    "pending_payment",
    "active",
    "past_due",
    "expired",
    "cancelled",
    "suspended",
  ];

  if (statuses.some((status) => !allowedStatuses.includes(status))) {
    throw new Error("INVALID_FILTER");
  }

  if (statuses.length > 0) {
    filter.status = { $in: statuses };
  }

  const billingTypes = params.getAll("billingType");
  if (
    billingTypes.some(
      (billingType) => !["recurring", "manual"].includes(billingType),
    )
  ) {
    throw new Error("INVALID_FILTER");
  }

  if (billingTypes.length > 0) {
    filter.billingType = { $in: billingTypes };
  }

  const methods = params.getAll("paymentMethod");
  if (methods.some((method) => !["card", "wallet"].includes(method))) {
    throw new Error("INVALID_FILTER");
  }

  if (methods.length > 0) {
    filter.paymentMethod = { $in: methods };
  }

  const requestedCourseIds = params.getAll("courseId");
  if (requestedCourseIds.length > 0) {
    const validCourseIds = requestedCourseIds.map(toObjectId);
    if (validCourseIds.some((id) => id === null)) {
      throw new Error("INVALID_FILTER");
    }

    filter.courseId = {
      $in: validCourseIds.filter(
        (courseId): courseId is Types.ObjectId => courseId !== null,
      ),
    };
  }

  if (params.get("access") === "revoked") {
    filter.accessRevokedAt = { $ne: null };
  }

  if (params.get("access") === "active") {
    filter.accessRevokedAt = null;
  }

  if (params.get("cancelAtPeriodEnd") === "true") {
    filter.cancelAtPeriodEnd = true;
  }

  if (params.get("cancelAtPeriodEnd") === "false") {
    filter.cancelAtPeriodEnd = false;
  }

  if (query) {
    const regex = escapeRegex(query);
    const queryObjectId = toObjectId(query);
    const [users, courses, enrollments, invoices, payments] = await Promise.all(
      [
        User.find({
          $or: [{ name: regex }, { email: regex }],
        })
          .select("_id")
          .limit(1000)
          .lean(),
        Course.find({ title: regex })
          .select("_id")
          .limit(1000)
          .lean(),
        queryObjectId
          ? Enrollment.find({ _id: queryObjectId })
              .select("_id")
              .lean()
          : [],
        queryObjectId
          ? BillingInvoice.find({ _id: queryObjectId })
              .select("enrollmentId")
              .limit(1000)
              .lean()
          : [],
        Payment.find({
          $or: [
            { paymobOrderId: regex },
            { paymobTransactionId: regex },
          ],
        })
          .select("enrollmentId")
          .limit(1000)
          .lean(),
      ],
    );
    const paymentEnrollmentIds = payments.map((item) => item.enrollmentId);
    const invoiceEnrollmentIds = invoices.map((item) => item.enrollmentId);
    filter.$or = [
      { userId: { $in: users.map((item) => item._id) } },
      { courseId: { $in: courses.map((item) => item._id) } },
      ...(queryObjectId
        ? [
            { _id: queryObjectId },
            { userId: queryObjectId },
            { courseId: queryObjectId },
          ]
        : []),
      { paymobSubscriptionId: regex },
      { paymobPlanId: regex },
      {
        _id: {
          $in: [
            ...paymentEnrollmentIds,
            ...invoiceEnrollmentIds,
            ...enrollments.map((item) => item._id),
          ],
        },
      },
    ];
  }

  const sort = params.get("sort") === "oldest"
    ? { createdAt: 1 as const, _id: 1 as const }
    : { createdAt: -1 as const, _id: -1 as const };
  const [total, rows] = await Promise.all([
    Enrollment.countDocuments(filter),
    Enrollment.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .select({
        userId: 1,
        courseId: 1,
        status: 1,
        billingType: 1,
        paymentMethod: 1,
        amountMinor: 1,
        currency: 1,
        currentPeriodStart: 1,
        currentPeriodEnd: 1,
        nextBillingAt: 1,
        periodVersion: 1,
        paymobSubscriptionId: 1,
        paymobPlanId: 1,
        lastSuccessfulPaymentId: 1,
        cancelAtPeriodEnd: 1,
        accessRevokedAt: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .lean(),
  ]);
  const enrolledCourseIds = await Enrollment.distinct("courseId");
  const courseOptions = await Course.find({ _id: { $in: enrolledCourseIds } })
    .select("title")
    .sort({ title: 1 })
    .lean();
  const userIds = rows.map((row) => row.userId);
  const courseIds = rows.map((row) => row.courseId);
  const enrollmentIds = rows.map((row) => row._id);
  const [users, courses, invoices, payments, releases] = await Promise.all([
    User.find({ _id: { $in: userIds } })
      .select("name email avatar grade educationSystem")
      .lean(),
    Course.find({ _id: { $in: courseIds } })
      .select("title thumbnail")
      .lean(),
    BillingInvoice.find({ enrollmentId: { $in: enrollmentIds } })
      .sort({ periodVersion: -1, createdAt: -1 })
      .select("enrollmentId status dueAt paidAt amountMinor currency createdAt")
      .lean(),
    Payment.find({
      enrollmentId: { $in: enrollmentIds },
      status: "successful",
    })
      .sort({ paidAt: -1, createdAt: -1 })
      .select({
        _id: 1,
        enrollmentId: 1,
        billingInvoiceId: 1,
        paymentMethod: 1,
        status: 1,
        amountMinor: 1,
        currency: 1,
        paidAt: 1,
        createdAt: 1,
        paymobTransactionId: 1,
        paymobOrderId: 1,
      })
      .lean(),
    CourseRelease.find({ courseId: { $in: courseIds } })
      .sort({ publishedAt: -1, revision: -1 })
      .select("courseId modules")
      .lean(),
  ]);
  const userMap = new Map(users.map((item) => [item._id.toString(), item]));
  const courseMap = new Map(courses.map((item) => [item._id.toString(), item]));
  const latestInvoice = new Map<string, (typeof invoices)[number]>();
  for (const invoice of invoices) {
    const enrollmentId = invoice.enrollmentId.toString();
    if (!latestInvoice.has(enrollmentId)) {
      latestInvoice.set(enrollmentId, invoice);
    }
  }
  const currentInvoiceIds = [...latestInvoice.values()].map(
    (invoice) => invoice._id,
  );
  const invoicePayments = currentInvoiceIds.length > 0
    ? await Payment.find({
        billingInvoiceId: { $in: currentInvoiceIds },
      })
        .sort({ createdAt: -1 })
        .select({
          _id: 1,
          enrollmentId: 1,
          billingInvoiceId: 1,
          paymentMethod: 1,
          status: 1,
          amountMinor: 1,
          currency: 1,
          paidAt: 1,
          createdAt: 1,
          paymobTransactionId: 1,
          paymobOrderId: 1,
        })
        .lean()
    : [];
  const latestInvoicePayment = new Map<string, (typeof invoicePayments)[number]>();
  for (const payment of invoicePayments) {
    const invoiceId = payment.billingInvoiceId?.toString();
    if (invoiceId && !latestInvoicePayment.has(invoiceId)) {
      latestInvoicePayment.set(invoiceId, payment);
    }
  }
  const latestPayment = new Map<string, (typeof payments)[number]>();
  for (const payment of payments) {
    const enrollmentId = payment.enrollmentId.toString();
    if (!latestPayment.has(enrollmentId)) {
      latestPayment.set(enrollmentId, payment);
    }
  }

  const releaseMap = new Map<
    string,
    { total: number; releaseId: string; lessonIds: Set<string> }
  >();
  for (const release of releases) {
    const key = release.courseId.toString();
    if (!releaseMap.has(key)) {
      releaseMap.set(key, {
        total: release.modules.reduce(
          (sum: number, mod: { lessons?: unknown[] }) => sum + (mod.lessons?.length || 0),
          0,
        ),
        releaseId: release._id.toString(),
        lessonIds: new Set(
          release.modules.flatMap(
            (module: { lessons: { _id: Types.ObjectId }[] }) =>
              module.lessons.map((lesson) => lesson._id.toString()),
          ),
        ),
      });
    }
  }
  const progressScopes = rows.flatMap((row) => {
    const release = releaseMap.get(row.courseId.toString());
    if (!release || release.lessonIds.size === 0) {
      return [];
    }

    return [
      {
        userId: row.userId,
        courseId: row.courseId,
        courseReleaseId: release.releaseId,
        lessonId: { $in: [...release.lessonIds] },
        status: "completed",
      },
    ];
  });
  const progressRows = progressScopes.length
    ? await LessonProgress.find({ $or: progressScopes })
        .select("userId courseId courseReleaseId lessonId")
        .lean()
    : [];
  const completedMap = new Map<string, number>();
  for (const progress of progressRows) {
    const courseId = progress.courseId.toString();
    const release = releaseMap.get(courseId);
    if (
      !release ||
      release.releaseId !== progress.courseReleaseId.toString() ||
      !release.lessonIds.has(progress.lessonId.toString())
    ) {
      continue;
    }
    const key = `${progress.userId.toString()}:${courseId}`;
    completedMap.set(key, (completedMap.get(key) || 0) + 1);
  }
  return {
    enrollments: rows.map((row) => {
      const id = row._id.toString();
      const student = userMap.get(row.userId.toString());
      const course = courseMap.get(row.courseId.toString());
      const invoice = latestInvoice.get(id);
      const payment = latestPayment.get(id);
      const release = releaseMap.get(row.courseId.toString());
      const progressKey = `${row.userId.toString()}:${row.courseId.toString()}`;
      const completedLessons = completedMap.get(progressKey) ?? 0;
      const invoicePayment = invoice
        ? latestInvoicePayment.get(invoice._id.toString())
        : undefined;

      return {
        id,
        userId: row.userId.toString(),
        student: student
          ? {
              id: row.userId.toString(),
              name: student.name,
              email: student.email,
              avatar: student.avatar,
              grade: student.grade ?? null,
              educationSystem: student.educationSystem ?? null,
            }
          : null,
        course: course
          ? {
              id: row.courseId.toString(),
              name: course.title,
              thumbnail: course.thumbnail || null,
              totalLessons: release?.total || 0,
            }
          : null,
        status: row.status,
        billingType: row.billingType,
        paymentMethod: row.paymentMethod,
        amountMinor: row.amountMinor,
        currency: row.currency,
        createdAt: row.createdAt,
        currentPeriodStart: row.currentPeriodStart,
        currentPeriodEnd: row.currentPeriodEnd,
        nextBillingAt: row.nextBillingAt,
        cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        accessRevokedAt: row.accessRevokedAt,
        paymobSubscriptionId: row.paymobSubscriptionId || null,
        paymobPlanId: row.paymobPlanId || null,
        completedLessons,
        latestInvoice: invoice
          ? {
              id: invoice._id.toString(),
              status: invoice.status,
              amountMinor: invoice.amountMinor,
              currency: invoice.currency,
              dueAt: invoice.dueAt,
              paidAt: invoice.paidAt,
              payment: invoicePayment
                ? {
                    id: invoicePayment._id.toString(),
                    status: invoicePayment.status,
                    paymentMethod: invoicePayment.paymentMethod,
                    amountMinor: invoicePayment.amountMinor,
                    currency: invoicePayment.currency,
                    paidAt: invoicePayment.paidAt,
                    createdAt: invoicePayment.createdAt,
                    transactionId: invoicePayment.paymobTransactionId ?? null,
                    orderId: invoicePayment.paymobOrderId ?? null,
                  }
                : null,
            }
          : null,
        lastSuccessfulPayment:
          payment?.status === "successful"
            ? {
                id: payment._id.toString(),
                invoiceId: payment.billingInvoiceId?.toString() ?? null,
                paymentMethod: payment.paymentMethod,
                status: payment.status,
                amountMinor: payment.amountMinor,
                currency: payment.currency,
                paidAt: payment.paidAt,
                createdAt: payment.createdAt,
                transactionId: payment.paymobTransactionId ?? null,
                orderId: payment.paymobOrderId ?? null,
              }
            : null,
        progressPercent: release?.total
          ? Math.round((completedLessons / release.total) * 100)
          : 0,
      };
    }),
    courseOptions: courseOptions.map((course) => ({
      id: course._id.toString(),
      name: course.title,
    })),
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
    },
  };
}
