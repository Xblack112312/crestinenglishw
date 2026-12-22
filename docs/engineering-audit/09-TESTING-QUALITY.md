# Testing and quality

The only test file discovered is `lib/billing/renewal-guards.test.ts`. It unit-tests pure invoice/enrollment deadline/reminder guard functions. On this audit, `npm test` ran Vitest 4.1.12 successfully: **1 file, 31 tests passed**. This does not exercise Mongo, route handlers, Paymob HMAC vectors, Inngest, Resend, Mux, browser flows, or concurrency.

TypeScript is `strict: true` and ESLint is configured with Next core-web-vitals/TypeScript; neither lint nor build was run in this audit, so their status is `UNVERIFIED — requires further investigation.` No coverage reporter, integration test harness, E2E suite, mocks directory, fixture factory, or CI definition was found.

Priority missing tests:

1. Paymob transaction/subscription/token valid and invalid HMAC vectors; integration/amount/order/currency mismatch; unknown success must not activate access.
2. Replica-set integration tests for concurrent duplicate callbacks, partial unique transaction index, invoice paid race, transaction rollback, and initial payment/enrollment atomicity.
3. Automatic MOTO/wallet renewal correlation tests (currently expose the missing path), deadlines, Inngest-send failure recovery, Resend ambiguous response/lease reclaim.
4. Auth/profile role and course-ID ownership tests; learner cannot obtain answer keys, unpublished content, or signed playback.
5. Browser E2E: signup/profile, checkout redirects without access, webhook then access, admin publish, quiz expiry/scoring.
