# Courses, content, and learning

## Authoring and publication

Admin routes create/edit `Course`; `Content` is a single embedded module/lesson document. `app/api/admin/courses/[courseId]/content/route.ts` uses strict Zod actions for module/lesson CRUD and whole-structure reorder, and optimistic `expectedUpdatedAt`; `lib/content.ts` increments revision on save. Video metadata mutations intentionally use hydrated documents because embedded discriminator positional updates conflict with strict schemas.

Publishing (`app/api/admin/courses/[courseId]/publish/route.ts`) requires nonempty modules/lessons; ready signed Mux videos, valid reading content, and scored quiz questions. It transactionally snapshots `Content.modules` into `CourseRelease` for the current revision and marks course published. Learners always consume latest release, not mutable Content (`lib/server.ts:126-138`). Later republishing therefore changes the release learners see; there is no enrollment-pinned release field.

Course metadata includes targeting/pricing in `models/Course.ts`; public discovery/details route behavior should be read with their handlers when changing visibility. Course access does not appear to enforce grade/system match after enrollment; checkout should remain the policy gate.

## Student delivery

`app/(root)/learn/[courseId]/page.tsx` and `components/student/learning/LearningStudio.tsx` consume learner APIs. Content and playback authorize independently with `requireCourseAccess`. The content serializer omits answers and private Mux fields; quiz routes look up quiz definitions from the immutable release and score on the server. `QuizSession` captures a limited submission window; `QuizAttempt` persists result/answers. `LessonProgress` provides per-release lesson/video progress.

## Video/Mux lifecycle

Admin requests a validated Direct Upload (`video-upload/route.ts`), browser uploads direct to Mux, and webhook updates stored upload/asset/playback/transcript metadata through `lib/content.ts`. Only signed playback is permitted by the schema. Playback endpoint issues a short-lived signed token after course access; `MuxVideoPlayer` uses it. Mux webhook verification and event idempotency use `MuxWebhookEvent` (`app/api/webhooks/mux/route.ts`). README accurately notes that English generated transcript data is handled and Arabic transcription is not implemented.

Known operational caveat: Mux webhook URL/CORS and signing keys are external configuration; `UNVERIFIED — requires further investigation.` no live Mux state was inspected.
