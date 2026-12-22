# Frontend architecture

The App Router uses route groups that do not alter URLs: `(root)` public pages (home, course detail, checkout, learn), `(auth)` account entry/recovery, `(account)` account/my courses, and `(dashboard)` admin pages. Each has a group layout; root layout owns global CSS/providers. Client interactivity is concentrated in forms, `CheckoutClient`, course details, dashboard shell/content editors, and learner player components. UI primitives under `components/ui` are shadcn/Radix wrappers; navigation is `Navbar`/`Sidebar`; Sonner supplies notifications.

Server pages load initial route state where implemented, while interactive clients use fetch to API handlers. The authoring client uses response-level optimistic timestamps rather than a global state store. No Redux/Zustand/React Query package is declared. Tailwind v4 is imported through `app/globals.css`; responsive behavior is CSS/class based. `loading.tsx` exists for checkout and `global-error.tsx` is the global error boundary; route-specific error boundaries were not found.

`components/admin/content/MuxAdminPreviewPlayer.tsx` is separate from student `MuxVideoPlayer.tsx`, which is correct because their authorization/token use differs. `QuizPlayer` should never receive answer fields—the content API serializer controls that boundary. No full browser test proves UI fetch/error states or responsive layout.

Concrete maintainability concern: legacy-looking public course endpoints coexist with newer `/api/admin/courses` and learner routes; centralize or document ownership before adding more mutations. Large course editor/page components should be reviewed for duplicate request/error code, but no behavior-changing refactor was made.
