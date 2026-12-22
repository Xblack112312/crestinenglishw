# Inngest and Resend jobs

`app/api/inngest/route.ts` serves `billingFunctions` through the shared `inngest` client (`lib/inngest/client.ts`, id `crestinenglish`). Event production is only `createAndScheduleNextBillingInvoice` in source.

| Function ID | Trigger/retries | Work and safeguards |
|---|---|---|
| `billing-send-renewal-reminder` | `billing/renewal.reminder`, 5 | Validates invoice/version and active enrollment; atomically claims invoice with 15-minute lease, persists exact email intent, calls Resend with `billing-reminder/<invoice>/<version>` idempotency key, then transactionally marks sent and enrollment marker. Backoff 5m→2h, max five attempts; ambiguous result beyond 24h provider idempotency window is manual review. |
| `billing-process-renewal-deadline` | `billing/renewal.deadline`, 5 | Transactionally rechecks due time, invoice/enrollment/version/cancellation and moves open/overdue invoice to overdue then active/past_due enrollment to suspended with access revocation. |
| `billing-recover-renewal-reminders` | cron `*/15 * * * *`, 3 | Finds up to 100 failed or expired sending claims, turns exhausted attempts into manual review, sends reminder events for eligible active enrollment/invoice pairs. |

`createAndScheduleNextBillingInvoice` upserts invoice from active enrollment and sends deterministic reminder/deadline IDs at five days before/due. Its DB upsert precedes Inngest send. If send fails after invoice creation, no job recovers unscheduled `pending` invoices: the recovery cron only searches `failed`/`sending`, not unsent `pending` invoices. This is a verified reliability gap. It also means an Inngest outage can leave no deadline revocation event.

Resend acceptance (`data.id`) is not delivery. The job records provider request acceptance, not bounce/open/delivery webhooks. A crash after Resend acceptance but before final update relies on idempotency within 24h; after that it deliberately stops to manual review, avoiding an unsafe duplicate email claim.

All jobs assume Mongo transactional support where `withTransaction` is used. See `04` for billing settlement and `12` for required service configuration.
