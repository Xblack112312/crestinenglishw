# Integrations and deployment

| Integration | Use and files | Configuration names |
|---|---|---|
| MongoDB/Mongoose | all persistence; `lib/database.ts` uses fixed DB name `crestinegnlish` | `DATABASE_URL` |
| NextAuth/Google | JWT credentials/Google auth; `lib/auth.ts` | `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Paymob | checkout Intention/subscription-plan HTTP, HMAC callbacks | `PAYMOB_HMAC_SECRET`, integration/API settings referenced by checkout, `PAYMOB_SUBSCRIPTION_WEBHOOK_URL` |
| Paymob Payouts | OAuth, live budget inquiry, wallet/card disbursement, authenticated callbacks; `app/api/payouts/` and `lib/paymob-payout.ts` | `PAYMOB_PAYOUT_ENABLED`, `PAYMOB_PAYOUT_BASE_URL`, `PAYMOB_PAYOUT_CLIENT_ID`, `PAYMOB_PAYOUT_CLIENT_SECRET`, `PAYMOB_PAYOUT_USERNAME`, `PAYMOB_PAYOUT_PASSWORD`, `PAYMOB_PAYOUT_CALLBACK_HMAC_SECRET`, `PAYMOB_PAYOUT_CALLBACK_HMAC_FIELDS` |
| Mux | Direct Upload, signed playback, webhook/transcripts | `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY`, `MUX_WEBHOOK_SECRET`, `APP_ORIGIN` |
| Inngest | hosted event scheduling/function retries | Inngest runtime config is not explicitly read in repo |
| Resend | billing reminders and password email helpers | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APP_URL` |
| Upstash | rate limiter, with local fallback | variables are used through `lib/rate-limit.ts`; inspect deployment secret names separately |
| Cloudinary | signed upload signature endpoint/library | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Sentry | Next client/server instrumentation and build upload | `NEXT_PUBLIC_SENTRY_DSN` plus Sentry build credentials external to source |

`APP_URL`/`APP_ORIGIN` are distinct; provider callback and CORS origins must align with the deployed canonical origin. No `.env` values were read or documented. No infrastructure-as-code, Vercel configuration, cron manifest, CI pipeline, reverse-proxy configuration, or deployment runbook was found. `next.config.ts` enables Sentry source-map upload and automatic Vercel cron monitor instrumentation, but the app uses Inngest cron instead of a defined Vercel cron.

Production requirements include publicly reachable HTTPS Mux/Paymob webhook URLs, Inngest event serving/credentials, Resend verified sender, Mongo replica set for transactions, Mongo indexes built, and durable provider alert/reconciliation operations. `UNVERIFIED — requires further investigation.` all live dashboard/webhook/integration settings.
