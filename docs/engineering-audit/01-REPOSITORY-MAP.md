# Repository map

```
app/                         App Router pages, layouts, route handlers
  (root)/                    public home, course, checkout, learn
  (auth)/                    sign in/up and password/profile screens
  (account)/                 account and my-courses
  (dashboard)/               administrator dashboard/course UI
  api/                       auth, courses, checkout, webhooks, Inngest
components/                  shared UI, admin content and learner players
lib/                         auth, DB, authorization, validation, integrations, jobs
models/                      Mongoose documents
constants/ types/            UI constants and NextAuth augmentation
public/                      static assets
```

## Entry points

* `app/layout.tsx` establishes fonts, `Provider`, toast/UI global shell; `app/global-error.tsx` is the root error boundary.
* `app/api/auth/[...nextauth]/route.ts` exports NextAuth handlers from `lib/auth.ts`.
* `app/api/webhooks/paymob/route.ts` is a single callback dispatcher for transaction, subscription, and token payload shapes.
* `app/api/webhooks/mux/route.ts` receives Mux asset/upload callbacks.
* `app/api/inngest/route.ts` serves the three `billingFunctions` from `lib/inngest/functions/billing.ts`.

## Core libraries

`lib/database.ts` connects to the hard-coded database name `crestinegnlish` using `DATABASE_URL`; it disables Mongoose command buffering. `lib/server.ts` is the primary authorization/access layer. `lib/content.ts` implements hydrated embedded-content mutations/serialization; `lib/mux.ts` signs playback and validates Mux configuration. `lib/rate-limit.ts` selects Upstash or an in-memory fallback. `lib/schedule-next-invoice.ts` creates an invoice then emits scheduled Inngest events.

## Route inventory by ownership

Auth: signup, forgot/reset password, complete-profile, NextAuth. Public/student course: get all, course detail, checkout create, own content/playback, quiz session/attempt, learning courses. Admin: course CRUD, content mutation, publish, video upload/cancel. Provider: Paymob and Mux webhooks, Cloudinary signature, Inngest serve. Detailed method-level table is in `03`.

## Configuration and quality

Scripts: `dev`, `build`, `start`, `lint` and `test` (`vitest run`); no separate typecheck script. `tsconfig.json` enables `strict`, no emit, bundler resolution and incremental builds. ESLint uses Next core-web-vitals plus TypeScript. There is no Prettier configuration, CI workflow, Dockerfile, deployment manifest, migration, seed, or test configuration file discovered.
