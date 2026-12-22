# Project overview

## What is implemented

CrestInEnglish is a Next.js App Router learning application for Egyptian grades 7–12, with `general` and `azhar` education-system targeting. Students can register or use Google, complete a profile, browse published course records, start a Paymob checkout, and—only after a verified payment webhook—receive time-bounded access to a published immutable course release. They can view signed Mux video, readings, and server-scored quizzes. Administrators can create/edit/publish courses, edit embedded content, and manage Mux Direct Uploads. Evidence: `models/User.ts`, `Course.ts`, `Enrollment.ts`, `app/(root)/*`, `app/(dashboard)/*`, and `app/api/**`.

Card enrollment is modeled as a Paymob recurring subscription and wallet as manual renewal. The code includes invoice/reminder/deadline machinery, but the UI/API to initiate a wallet renewal and a local correlation strategy for a provider-created MOTO renewal are not demonstrated; treat recurring renewal as incomplete (see `04`).

## Stack and assembly

Next 16.4.6, React 19.3, TypeScript strict, Tailwind v4/shadcn-Radix UI, Mongoose 9/MongoDB, NextAuth v4 JWT sessions, Argon2, Zod, Paymob HTTP APIs, Mux, Inngest, Resend, Upstash rate limiting, Cloudinary, and Sentry are declared in `package.json`. `app/layout.tsx` is the root; route groups separate public, auth, account, and admin dashboard layouts. Server route handlers call Mongoose through `lib/database.ts`; models are global-cached for hot reload.

`next.config.ts` enables cache components, partial prefetching, Turbopack Tailwind, Sentry wrapping, and experimental agent options. There is no middleware file: protection is per page/route through `lib/server.ts`.

## Current worktree qualification

Branch is `main...origin/main`. Before this audit it already had modifications to checkout, content/playback, Paymob webhook, models/config and several untracked learning/billing/Inngest files. Findings describe that working tree. They are not a claim about the committed `main` revision.

## Roles and important invariants

Only `student` and `admin` roles exist (`models/User.ts:19`). Server authorization reloads the DB user rather than trusting the JWT role (`lib/server.ts:29-64`). Student access requires an `active`, unrevoked enrollment with a future `currentPeriodEnd`, plus a published course and release (`lib/server.ts:84-138`). Access is not granted by the checkout browser redirect.

Implemented constraints include one enrollment per user/course, one content document per course, immutable-by-schema billing identity fields, a unique invoice per enrollment period version, unique payment checkout/idempotency keys, and a partial unique Paymob transaction ID. Mongo indexes are declared by schemas; `UNVERIFIED — requires further investigation.` whether they exist in deployed MongoDB.

## Status assessment

| Area | Assessment |
|---|---|
| Auth/profile/admin guards | Implemented, DB-backed roles and rate limits on auth recovery/register paths |
| Course authoring/publish/release | Implemented; publishing uses Mongo transaction |
| Learner delivery/quizzes | Implemented in current untracked worktree; no full E2E evidence |
| Initial Paymob checkout | Implemented with local pending Payment/Enrollment and verified webhook activation |
| Recurring billing | Partially implemented; subscription callback schedules invoices, but MOTO transaction correlation depends on a local `paymobOrderId` match |
| Reminder/deadline | Implemented with Inngest retries and invoice claim lease; operational scheduling recovery is incomplete |
| Refund/cancel | Callback state handling exists; no user/admin cancellation endpoint or refund operation found |
