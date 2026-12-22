# Architecture diagrams

## System

```mermaid
flowchart LR
 Browser-->Next[Next App Router]
 Next-->Auth[NextAuth / Argon2]
 Next-->Mongo[(MongoDB/Mongoose)]
 Next-->Paymob[Paymob Intention]
 Paymob-->Webhook[/Paymob webhook/]
 Webhook-->Mongo
 Webhook-->Inngest
 Inngest-->Resend
 Admin-->Mux[Mux Direct Upload]
 Mux-->MuxHook[/Mux webhook/]
 MuxHook-->Mongo
 Next-->Mux
```

## ERD

```mermaid
erDiagram
 USER ||--o{ ENROLLMENT : owns
 COURSE ||--o{ ENROLLMENT : grants
 ENROLLMENT ||--o{ PAYMENT : attempts
 ENROLLMENT ||--o{ BILLING_INVOICE : period
 PAYMENT }o--|| BILLING_INVOICE : settles
 PAYMENT ||--o{ PAYMOB_WEBHOOK_EVENT : callback
 COURSE ||--|| CONTENT : mutable_content
 COURSE ||--o{ COURSE_RELEASE : published_snapshot
 USER ||--o{ LESSON_PROGRESS : records
 COURSE_RELEASE ||--o{ LESSON_PROGRESS : targets
 USER ||--o{ QUIZ_SESSION : starts
 QUIZ_SESSION ||--o{ QUIZ_ATTEMPT : results
 USER ||--o{ PASSWORD_RESET_TOKEN : resets
```

## Authentication/access

```mermaid
sequenceDiagram
 participant B as Browser
 participant A as NextAuth
 participant D as User DB
 B->>A: credentials or verified Google
 A->>D: user/password/provider lookup
 A-->>B: JWT(sessionVersion)
 B->>A: protected request
 A->>D: reload user/sessionVersion
 A->>D: enrollment active, unrevoked, future end
 D-->>B: content/playback only if access passes
```

## Initial payment

```mermaid
sequenceDiagram
 participant S as Student
 participant C as Checkout route
 participant D as Mongo
 participant P as Paymob
 S->>C: POST method/course
 C->>D: pending Enrollment + Payment
 C->>P: create Intention (card also plan)
 P-->>S: hosted checkout redirect
 P->>C: verified transaction webhook
 C->>D: validate order/amount/integration; confirm payment
 C->>D: activate pending enrollment
 C->>D: create/schedule next invoice when eligible
```

## Renewal/jobs

```mermaid
flowchart TD
 SubscriptionCallback-->EnrollmentActive
 EnrollmentActive-->InvoiceUpsert
 InvoiceUpsert-->ReminderEvent[Inngest +5-day reminder]
 InvoiceUpsert-->DeadlineEvent[Inngest deadline]
 ReminderEvent-->Claim[atomic invoice claim]
 Claim-->Resend
 Resend-->Sent[mark sent]
 DeadlineEvent-->Overdue[overdue invoice + suspended enrollment]
 MOTO[Paymob recurring transaction]-.missing demonstrated correlation.->Settlement
 Wallet[manual renewal checkout]-.no route discovered.->Settlement
 Settlement-->InvoicePaid
 InvoicePaid-->Advance[advance period/version]
 Advance-->InvoiceUpsert
```

## Webhook processing

```mermaid
flowchart TD
 Post-->Classify{subscription/token/transaction}
 Classify-->HMAC[verify callback-specific HMAC]
 HMAC--invalid-->Reject[401/400]
 HMAC--valid-->Match[match enrollment/payment]
 Match--unmatched transaction-->Error[do not activate]
 Match-->Event[unique webhook event + lease]
 Event-->State[refund/void/pending/fail/success]
 State-->Txn[renewal settlement transaction]
 Txn-->Processed[mark event processed]
```
