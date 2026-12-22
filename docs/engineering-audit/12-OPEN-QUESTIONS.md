# Open questions and verification checklist

All items below are `UNVERIFIED — requires further investigation.`

1. Does production MongoDB run as a replica set and have every schema-declared unique/partial index built? What is the backup/restore and migration process?
2. Which Paymob API keys, 3DS/wallet/MOTO integration IDs, subscription plan settings, callback URLs, HMAC format/version, and event retry policies are configured? Never record values in source documentation.
3. Does Paymob include an order/reference in automatic MOTO callbacks that can be deterministically tied to the local enrollment/invoice? If not, what provider API/webhook should reconcile it?
4. Are Paymob card-token callbacks actually delivered to this endpoint, and is a token intentionally never stored locally?
5. What is the intended cancellation policy: provider cancellation timing, `cancelAtPeriodEnd`, access end, reactivation, refund/partial refund and chargeback behavior?
6. What is the authoritative billing calendar—Paymob or local 30×24h—especially Cairo DST, month-end and provider date-only `next_billing`?
7. Are Inngest production credentials/project, function URL and event schedule enabled? Are failed/undelivered event alerts observed?
8. Is the Resend sender domain verified, what is the delivery/bounce handling process, and who resolves `manual_review` reminders?
9. Are Mux webhook signature/version, Direct Upload CORS origin, playback signing key, retention/transcript policies and asset deletion lifecycle configured?
10. Is Cloudinary actively used by UI, and which upload restrictions/presets/moderation are configured?
11. What hosting/CDN domain, TLS, environment separation, Sentry DSN/release/source-map policy, logs, alerting and incident ownership exist?
12. Who can become an `admin`, and is there an audited provisioning/deprovisioning path? No role-management endpoint was found.
13. Is grade/system targeting visibility-only or an enrollment eligibility rule? Code does not conclusively establish the intended business policy.
14. What data-retention/privacy requirements apply to students, quiz answers, payment callback records, and transcripts?
15. Does deployed code match this dirty local worktree? Several material feature files were untracked at audit start.
