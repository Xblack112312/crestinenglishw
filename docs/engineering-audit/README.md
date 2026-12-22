# CrestInEnglish engineering audit

This dossier records the implementation observed in the working tree on 4 December 2026. It is an investigation, not a specification: `UNVERIFIED — requires further investigation.` marks provider, deployment, or database facts that source cannot prove. No application source was changed for this audit.

Read `00-PROJECT-OVERVIEW.md` first, then the repository map and database report. Billing is split between `04` (Paymob settlement) and `05` (Inngest/Resend). `10` is the prioritized hand-off list; `12` is the external-information checklist.

| File | Subject |
|---|---|
| 00-PROJECT-OVERVIEW.md | Product, stack, implemented/partial work |
| 01-REPOSITORY-MAP.md | Entrypoints and source map |
| 02-DATABASE-ARCHITECTURE.md | All Mongoose collections and relationships |
| 03-API-AUTH-SECURITY.md | Endpoint inventory and security audit |
| 04-BILLING-PAYMOB-ARCHITECTURE.md | Checkout, callbacks, settlement and dates |
| 05-INNGEST-RESEND-JOBS.md | Scheduled reminders and deadline jobs |
| 06-COURSES-CONTENT-LEARNING.md | Publishing and learning delivery |
| 07-FRONTEND-ARCHITECTURE.md | App Router UI architecture |
| 08-INTEGRATIONS-DEPLOYMENT.md | External services and operations |
| 09-TESTING-QUALITY.md | Test evidence and gaps |
| 10-RISKS-AND-ROADMAP.md | Risks and dependency-ordered roadmap |
| 11-ARCHITECTURE-DIAGRAMS.md | Mermaid reference diagrams |
| 12-OPEN-QUESTIONS.md | Facts unavailable from source |
