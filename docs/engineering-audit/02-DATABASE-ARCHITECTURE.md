# Database architecture

All models are Mongoose schemas under `models/`; timestamps are enabled unless noted. `unique: true` and schema indexes express desired indexes but do not prove a deployed index exists.

## Collections

| Model | Purpose, key fields and constraints | Consumers |
|---|---|---|
| `User` (`User.ts`) | `name` 2–32, unique lowercase `email` max 100, selected-out credentials `password`, enum avatar, optional grade/system, provider credentials/google, role admin/student, onboarding flag, selected-out integer `sessionVersion`. | `lib/auth.ts`, profile/auth routes, dashboards, billing email |
| `Course` (`Course.ts`) | Course metadata: title/slug/description/thumbnail, price/grade/system targeting, draft/published/archived status and publishing/audit references. | discovery, checkout, admin CRUD/publish |
| `Content` (`Content.ts`) | One `courseId` (unique) plus revision, modules, creator/updater. Modules/lessons are embedded discriminators. Optimistic concurrency is enabled. | admin content, publish, Mux handler |
| `CourseRelease` (`CourseRelease.ts`) | Published snapshot keyed by course/revision, modules copied from Content, published time/by. | `requireCourseAccess`, learner API |
| `Enrollment` (`Enrollment.ts`) | user/course, enrollment and Paymob subscription state, price/interval snapshot, period dates/version, cancellation/revocation. Unique `{userId,courseId}`; indexes status/period and user/status. | checkout, webhooks, access, invoices |
| `Payment` (`Payment.ts`) | one local Paymob checkout/settlement attempt: initial/renewal, invoice ref, method/type, amounts, provider IDs, state/times. Unique checkout ref/idempotency; partial unique `paymobTransactionId`; only one pending renewal per invoice. Hook requires invoice for renewal. | checkout/webhook |
| `BillingInvoice` (`BillingInvoice.ts`) | future billing period, amount snapshot, open/paid/overdue/void and reminder state/claim/payload/delivery fields. Unique `{enrollmentId,periodVersion}` plus due/user/enrollment/reminder indexes. | scheduling/jobs/webhook |
| `PaymobWebhookEvent` (`PaymentWebhookEvent.ts`) | HMAC-verified callback receipt/lease status, deterministic unique event key, provider IDs, SHA-256 payload hash, attempts/error. | Paymob webhook |
| `MuxWebhookEvent` (`MuxWebhookEvent.ts`) | Provider event id/type/hash, processing/processed/failed status and retry metadata; unique event ID. | Mux webhook |
| `PasswordResetToken` (`PasswordResetToken.ts`) | user ref, token hash, expiry/used timestamps; token-hash and expiry indexes. | reset routes |
| `LessonProgress` (`LessonProgress.ts`) | user/course/release/module/lesson progress and video position/completion. Unique progress identity/indexes. | learning route/UI |
| `QuizSession` (`QuizSession.ts`) | student’s bounded quiz session snapshot/release location, started/expires/submitted status. | quiz-session route |
| `QuizAttempt` (`QuizAttempt.ts`) | submitted answers/score/passed, user/course/release/session and quiz location; indexes for student/course/session queries. | quiz-attempt route |

## Embedded `Content` structure

`Content.modules[]` has title (required max 120), description max 5000, nonnegative order and `lessons[]` (max 200). A lesson has required title max 140, nonnegative order, optional 0–600 minutes and discriminator `type`: video, reading, quiz. Video stores signed-only Mux IDs/state, metadata, 200k transcript and ≤10k segments; reading intro ≤10k and ≤100 titled/body sections; quiz score 0–100, optional 1–600 minute limit and ≤100 questions. Questions require prompt, 2–6 options and validate that `correctOptionId` is an own option. Source: `models/Content.ts`.

## Relationships and caveats

Every financial document stores user/course/enrollment references redundantly and handlers compare them, improving mismatch detection. MongoDB has no foreign keys; deleting a course/user is not cascaded in source. There is no `Subscription` collection: subscription fields live on `Enrollment`, which is sufficient for one provider subscription per user-course enrollment, but lacks a history of replaced provider subscriptions.

See the ERD in `11`. Payment’s partial unique transaction index prevents one transaction settling two payments if deployed; there is no unique index on `BillingInvoice.paidByPaymentId`, so transaction code—not the schema alone—enforces a payment paying one invoice. Replica-set transactions are used in publishing, settlement, reminder finalization, and deadline processing.
