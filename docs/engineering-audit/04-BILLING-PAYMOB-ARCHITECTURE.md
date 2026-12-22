# Billing and Paymob architecture

## Stored state

`Enrollment` is both access grant and subscription aggregate. Card means `billingType: recurring`; wallet means `manual`. `Payment` represents an initial or renewal attempt and must reference `BillingInvoice` if renewal. `BillingInvoice` represents one future period. `PaymobWebhookEvent` provides receipt/idempotency/lease state. There is no separate Subscription model; current fields support one current Paymob subscription per enrollment but not provider subscription history.

## Implemented flows

1. A completed student POSTs checkout data to `app/api/checkout/create/route.ts`. It validates object ID, card/wallet, configuration and course state, reuses/replaces eligible enrollment, creates a pending `Payment`, calls Paymob Intention, then saves intention/order IDs. Initial card creates/reuses a Paymob subscription plan and supplies it to intention; wallet does not.
2. Browser receives only a unified checkout URL. It does not activate access.
3. Paymob POSTs `/api/webhooks/paymob`. Dispatcher distinguishes subscription payload, token payload, or `obj` transaction (`route.ts:1711-1777`); HMAC must pass.
4. Transaction callback locates `Payment` by saved `paymobOrderId`, validates amount/currency and expected 3DS or wallet integration ID, records/reclaims an event keyed by callback hash, then handles refund/void/pending/failure/success.
5. Initial successful transaction confirms the Payment and activates only a `pending_payment` enrollment, assigns period dates/version and `lastSuccessfulPaymentId`; it then asks invoice scheduler to reload state. A subscription callback later maps subscription to enrollment, stores provider ID/status and parsed `next_billing`, then schedules an invoice only when active.
6. Renewal success calls `settleRenewalPayment`, a Mongo transaction which checks payment↔invoice↔enrollment identity, marks payment/invoice paid, advances period/version/access and then schedules the next invoice.

## Renewal and recovery flow

The local MIT worker creates and claims a renewal `Payment` before submitting its MOTO request, persists the Paymob intention/order identifiers, and leaves settlement authoritative to the verified transaction callback. A definitive decline can schedule another attempt only before the deadline and within the invoice-backed limit; ambiguous outcomes enter reconciliation instead of being charged again.

Students with an open or overdue invoice can recover access from My Courses with either a hosted 3DS card checkout or a wallet checkout. The invoice remains immutable: the chosen method is stored only on the customer-initiated `Payment` attempt. Settlement validates the invoice, payment, enrollment, amount, currency and period together, then restores only that enrollment and advances it once.

## Callback integrity and idempotency

Transaction HMAC concatenates the documented 20 fields; token uses eight fields and subscription uses body HMAC (`route.ts:251-338`). Event rows use a unique deterministic key, status `received/processing/processed/failed`, attempt count, 15-minute processing reclaim lease (`beginWebhookEvent`, around 396). Payment transaction ID has partial unique index. Renewal settlement executes in a Mongoose `withTransaction`; duplicate callbacks see paid/incremented state and avoid advancement. Initial activation is conditional/idempotency-checked but not wrapped with payment confirmation (see `03`).

Refunded and voided callbacks update Payment and can revoke matching active enrollment (`route.ts:1331-1421`). They do not model partial-refund accounting: partial refund is recorded as `refunded` and access is revoked, with no amount/reconciliation ledger. There is no cancellation route or Paymob cancel API call; `cancelAtPeriodEnd` exists but no caller was found. Pending payment expiry is set/updated in checkout, but no scheduled cleanup worker for abandoned checkouts was found.

## Dates and settlement guarantees

Initial activation uses payment paid time/start and adds `billingIntervalDays * 24h`; local default is 30. Provider `next_billing` is parsed specifically for Cairo date-only values (`cairoWallTimeToDate`/`parsePaymobNextBilling`, lines 100-227); subscription callback may overwrite next billing. Invoice due date is `nextBillingAt ?? currentPeriodEnd`; its coverage start is due and end is UTC-date plus interval (`lib/schedule-next-invoice.ts:45-54`). This mixes locally calculated UTC duration and provider/Cairo calendar semantics: DST/month-end divergence is possible.

Invoice identity is enrollment plus `periodVersion`; payment transaction identity is unique. In code, a paid invoice cannot be paid by a differing payment and renewal version increments once. `UNVERIFIED — requires further investigation.` whether Mongo runs as a replica set: without it `withTransaction` fails, so publish/settlement/deadline atomicity cannot operate. Index declarations do not prove production indexes.

## State reference

* Payment: pending → successful/failed/cancelled/expired/refunded. Renewal requires invoice. No schema transition validator; handlers impose it.
* Invoice: open → paid (settlement), overdue (deadline), void (no writer found). Reminder: pending → sending → sent, failed, or manual_review.
* Enrollment: pending_payment → active; active/past_due → suspended at unpaid deadline; cancellation/expired states declared but largely no writers found. Subscription: not_created/pending/active/past_due/cancelled/suspended/terminated/unknown, set by subscription callback.
* Event: received/failed → processing → processed or failed; stale processing can be reclaimed.
