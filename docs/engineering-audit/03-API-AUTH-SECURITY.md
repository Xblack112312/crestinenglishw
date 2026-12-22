# API, auth, and security

## Authentication and authorization

NextAuth uses JWT sessions (`lib/auth.ts`). Credentials are parsed by strict Zod, checked with Argon2, and Google login accepts only `email_verified`; it will not silently link a credentials account. On each session materialization it reloads the user and rejects a changed `sessionVersion`. `requireAuth`, `requireAdmin`, and `requireCourseAccess` in `lib/server.ts` reload the database user; admin authorization is deny-by-default (`lib/authorization.ts`). There is no global middleware.

Signup/profile/password validation is in `lib/validation/auth.ts`. Registration, forgot-password and reset are rate-limited (`lib/rate-limit.ts`); endpoint-specific limits or CSRF mechanisms beyond NextAuth’s own flow were not found. Password reset stores a hash, expires and consumes it; reset increments session version.

## Endpoint inventory

| Method/path | Auth/authorization | Validation and effect |
|---|---|---|
| POST `/api/auth/signup` | public/rate-limited | Zod account, Argon2 hash, creates student |
| PATCH `/api/auth/complete-profile` | authenticated | strict grade/system; marks onboarding |
| POST `/api/auth/forgot-password`, `/reset-password` | public/rate-limited | Zod; reset token email/consume/password hash |
| `*` `/api/auth/[...nextauth]` | NextAuth | credentials/Google session endpoints |
| GET `/api/courses/getallcourses`, GET `/api/courses/:id` | public | course discovery/detail |
| POST `/api/courses/create` | source should be treated legacy/ambiguous | creates course; audit call sites before retaining alongside admin routes |
| POST `/api/checkout/create` | completed student | validates id/method, persists/reuses Payment/Enrollment, calls Paymob Intention |
| GET `/api/learning/courses` | authenticated student | own access/progress summaries |
| GET `/api/courses/:id/content`; POST `/playback` | enrolled student | `requireCourseAccess`; release content / signed Mux token |
| GET/POST quiz sessions; GET/POST quiz attempts | enrolled student | validates embedded release quiz and ownership; server grades |
| GET/POST `/api/admin/courses`; POST `/api/admin/courses/:id` | admin | create/list and course mutation |
| GET/POST `/api/admin/courses/:id/content` | admin | strict content action schema and optimistic timestamps |
| POST `/publish`, `/video-upload`, `/video-upload/cancel` | admin | publish snapshot; validated Mux Direct Upload lifecycle |
| POST `/api/webhooks/paymob`, `/mux` | HMAC/provider signature | provider state reconciliation; no end-user session |
| POST `/api/cloudinary/signature` | inspect before production use | server signs Cloudinary upload request |
| `*` `/api/inngest` | Inngest serve adapter | exposes billing functions to Inngest |

## Verified security observations

* Paid delivery routes use server-side enrollment ownership and future expiry checks; published status/release are also required (`lib/server.ts:103-138`). This prevents simple course-ID IDOR on those paths.
* Paymob transaction, subscription, and token HMACs are separately verified with SHA-512 construction before callback effects (`app/api/webhooks/paymob/route.ts:251-338`). Successful unmatched transaction callbacks return error rather than activate access.
* Content serializers omit quiz answers and private Mux IDs for learner delivery (`lib/content.ts:223-275`).
* Admin content, Mux upload, and publish handlers use `requireAdmin`; all role checks use DB state.

## Risks needing correction/verification

**High—no global protection means omissions matter.** Every new page/API must use the helper; route inventory should be regression-tested. **High—payment state is not uniformly transactionally activated:** the initial branch marks payment successful then independently updates Enrollment in the webhook (around `route.ts:1537-1669`); failure between writes can leave a successful payment without access. **Medium—discovery/legacy course endpoints require a route-by-route authorization review**, especially `api/courses/create`. **Medium—no source-defined security headers/CSP, upload content scanning, audit log, or rate limiting on checkout/provider-facing paths were found.**

Errors use JSON status responses and Sentry in some auth code; implementation does not provide one global error format. Do not expose `details` Zod structures to clients if they later include sensitive fields.
