# Risks and roadmap

## Verified defects / high-confidence risks

| Severity | Issue | Evidence / correction |
|---|---|---|
| Critical | Automatic MOTO charge cannot be reliably settled locally | Webhook requires `Payment.paymobOrderId`; no source creates/correlates it for provider-initiated renewal. Define a provider-supported correlation key and reconciliation workflow before enabling recurring charges (`04`). |
| Critical | Manual wallet renewal initiation absent | No endpoint/UI found to create renewal Payment for an open wallet invoice. Add authenticated invoice-owned checkout flow and tests. |
| High | Initial settlement is not one DB transaction | Payment confirmation and enrollment activation are separate conditional writes in Paymob webhook. Move all financial/access state to a single replica-set transaction; preserve idempotency. |
| High | Invoice can be created but never scheduled | `createAndScheduleNextBillingInvoice` writes before `inngest.send`; recovery excludes pending reminders. Persist scheduling state or cron-recover all due unscheduled invoices. |
| High | Transactions require replica set | `withTransaction` is used across financial/publish flows; verify Atlas/production topology, retries, indexes, and failure alerts. |
| Medium | Partial refund semantics are unsafe | Any refunded callback is terminal/refokes with no partial accounting; define exact Paymob/refund policy. |
| Medium | No cancellation operation | Model flags exist but no API/Paymob cancellation path found; implement separate provider cancellation and LMS access policy. |
| Medium | Time model can diverge | Cairo date-only parsing meets UTC-day arithmetic; test DST/month ends and decide authoritative provider/local period. |
| Medium | Minimal tests | Only 31 pure unit tests; add financial/access integration and E2E suite. |

## Roadmap in dependency order

1. **Production blockers:** confirm replica set/indexes, webhook endpoints/HMAC/integration IDs, Inngest/Resend/Mux configuration; disable recurring/wallet renewal UI until end-to-end settlement exists.
2. **Correctness/security:** make initial settlement transactional; implement provider transaction-to-invoice correlation and owned manual renewal checkout; add reconciliation queue/dashboard; explicitly model cancellation/refund policy.
3. **Billing reliability:** persist event scheduling status/recover pending invoices, add abandoned checkout expiry worker, payment/provider reconciliation and alerts, date/calendar test matrix.
4. **Core LMS:** test publish/release lifecycle, progress and quiz policies; decide release pinning for enrolled students.
5. **Testing/observability:** add Mongo replica-set tests, provider contract fixtures, E2E tests, structured financial audit logs and dashboards.
6. **Maintainability:** consolidate legacy/new course APIs, document all environment/bootstrap steps, add CI lint/typecheck/build and dependency update policy.
