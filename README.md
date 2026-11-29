# CampusTwin

CampusTwin is an interactive smart-campus concept, starting with the part that works before a map exists: a polished student dashboard for campus events, clubs, notices, and useful contacts.

## What’s in this prototype

- Responsive CampusTwin dashboard with an understated cyberpunk accent system.
- The opening dashboard prioritizes fixed Quick access links and useful next-step information over recommendations.
- Overview, Events, Clubs & communities, My Class, Campus directory, and Campus bulletin pages.
- Event summaries with an “At a glance” panel, event-type filters, and a collapsible club-wise view.
- My Class focuses on a visually prioritized personal deadline list and a section-only class-representative update board. Campus announcements remain separate and are identified as campus-wide notices. A local Student / Class Representative switch previews role-specific controls; it is not authentication or access control. New class-representative posts are highlighted for the student view until marked read. A CR can optionally pin one section update at a time for 1–30 days; the expiry is required and a new pin replaces the previous pin.
- Clubs page includes a compact upcoming-event glance. The Club Leader profile records the signup role as self-reported, supports a separate club-role verification request, and displays review status. It is reachable from dashboard and Clubs prompts, the sidebar, the account avatar, and global search (try “club,” “leader,” “profile,” or “verification”). Event publishing and member-management remain locked until verified roles and secure shared actions are implemented; Developer Mode alone exposes a local-only event-post preview.
- Supabase email/password sign-up, sign-in, email confirmation, password reset, and sign-out. CampusTwin uses the existing OS-GOD Supabase Auth project, so the account pool is shared.
- Account-free Developer Mode from the sign-in screen: it opens the full prototype with a local-only developer profile, enables preview-only club-event publishing, and keeps developer data in a separate browser-local storage namespace. The sidebar’s Club leader preview opens the profile directly; role selection and verification requests remain browser-local and do not verify leadership or grant permissions. Class Representative actions remain preview-only. No Developer Mode sign-in, user, or content is written to Supabase.
- Global search across sample campus content with a direct Club Leader profile result; event detail/RSVP, club join state, unread notices, and a feedback/idea form.
- A dedicated Update log screen records itemized changes from the original launch to the latest update, newest first; page changes use a short, reduced-motion-aware transition.
- Personal selections, task completion, and preview posts are stored in this browser, scoped per signed-in account. Email authentication is implemented, but campus content, roles, publishing, and registrations are not yet stored in a shared CampusTwin database.
- The recommended map-free shortlist and later phases are in [`docs/feature-scope.md`](docs/feature-scope.md).

## Run locally

```bash
npm install
npm run dev
```

Vite listens on `0.0.0.0` for the live preview. To make a production build:

```bash
npm run build
```

### Supabase authentication setup

Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The publishable key is intended for browser use; **never** put a Supabase `service_role`/secret key in Vite variables. GitHub Pages uses the same public client values in its build workflow. Without these variables, the app stays in local demo mode.

CampusTwin currently uses the existing `os-god` Supabase Auth project. Accounts therefore share that project's Auth user pool, and its existing new-user trigger creates the project's standard display-name profile row. Sign-up stores a self-reported CampusTwin profile label (`student` or `club-leader`) in user metadata; this metadata is not an authorization source. The optional migration at [`supabase/migrations/20261124_campustwin_club_leader_requests.sql`](supabase/migrations/20261124_campustwin_club_leader_requests.sql) adds only a `campustwin_`-prefixed request table, with row-level security that lets signed-in users insert pending requests and read their own requests. Client users cannot update or delete requests or set an approved status. The migration is not applied automatically; inspect and run it in the `os-god` SQL Editor only when ready to enable requests. It is additive and namespaced; to roll it back, drop only `public.campustwin_club_leader_requests` (this permanently deletes those requests, so export them first). A trusted database operator must review and change status outside CampusTwin—there is no administrator profile or dashboard. CampusTwin does not change existing application tables or store event/class content in Supabase yet. The Student / Class Representative switch is still a demo-only control, not a permission system.

### Account-free Developer Mode

On a configured sign-in screen, choose **Start Developer Mode** to enter without creating an account or authenticating with Supabase. Developer Mode uses a synthetic local profile and its own browser-local storage keys; event posts, class-representative preview actions, registrations, and other preview changes stay in this browser. To reach the Club leader profile, use its sidebar link, search for “leader” or “profile,” or choose **Club leader preview** in the sidebar role switcher. That preview selection only opens and labels the local profile; it does not verify a role or grant permissions. Local verification requests stay in this browser and are not sent to a reviewer. The **Start from start** control in the sidebar returns to the Dashboard as a Student and closes open overlays, but deliberately keeps saved local preview data. Exiting Developer Mode returns to the normal sign-in/session flow. Club-event publishing is available only in this local developer preview and is not a real role or authorization grant.

## GitHub Pages

Merging to `main` triggers `.github/workflows/deploy-pages.yml`, which builds the Vite app with the repository base path and publishes it to [i-am-dev-god.github.io/CampusTwin](https://i-am-dev-god.github.io/CampusTwin/). The repository’s Pages source is configured for GitHub Actions.

Before adopting this for a real institution, replace example people, venues, dates, and `campus.example` contact details with college-approved information; design trusted role assignments and connect an approved database for publishing and registrations.
