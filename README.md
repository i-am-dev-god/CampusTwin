# CampusTwin

CampusTwin is an interactive smart-campus concept, starting with the part that works before a map exists: a polished student dashboard for campus events, clubs, notices, and useful contacts.

## What’s in this prototype

- Responsive CampusTwin dashboard with an understated cyberpunk accent system.
- The opening dashboard prioritizes fixed Quick access links and useful next-step information over recommendations.
- Overview, Events, Clubs & communities, My Class, Campus directory, and Campus bulletin pages.
- Event summaries with an “At a glance” panel, event-type filters, and a collapsible club-wise view.
- My Class focuses on a visually prioritized personal deadline list and a section-only class-representative update board. Campus announcements remain separate and are identified as campus-wide notices. A local Student / Class Representative switch previews role-specific controls; it is not authentication or access control. New class-representative posts are highlighted for the student view until marked read. A CR can optionally pin one section update at a time for 1–30 days; the expiry is required and a new pin replaces the previous pin.
- Clubs page includes a compact upcoming-event glance and a separate Club leader application/status path. Unverified accounts do not see the private Club leader profile; it unlocks only after first-time administrator acceptance and an in-person-verified assignment. The current leader can later transfer ownership on the web (the recipient must accept). Verified leaders can publish shared events for assigned clubs; member-management is not included.
- Supabase email/password sign-up, sign-in, email confirmation, password reset, and sign-out. CampusTwin uses the existing OS-GOD Supabase Auth project, so the account pool is shared.
- Account-free Developer Mode from the sign-in screen: it opens the prototype with a local-only profile and separate browser-local storage. The role dropdown, profile avatar, and global search expose an Administrator profile preview with sample content, leader-review, assignment, moderation, and change-history screens. Preview edits exist only in bounded in-memory state and clear on exit or refresh; full admin handoff, real permissions, and all Supabase writes are unavailable. The Club leader application/status path remains local-only, and Class Representative actions remain preview-only.
- Global search across sample campus content with a Club leader application result for unverified accounts and a private profile result only for verified leaders; event detail/RSVP, club join state, unread notices, and a feedback/idea form.
- A dedicated Update log screen records itemized changes from the original launch to the latest update, newest first; page changes use a short, reduced-motion-aware transition.
- Interaction motion is restrained and performance-oriented: short opacity/transform transitions, no perpetual decorative loops, visible keyboard focus, and a global `prefers-reduced-motion` override. The page-entry transition is 280 ms; interactive controls use roughly 150–220 ms.
- A visually separate, full-campus administrator console manages events, clubs, announcements, directory listings, class deadlines, and class updates in shared Supabase storage. It also reviews Club Leader applications, controls verified assignments, moderates leader events, handles the administrator request queue, and exposes a server-side audit log. Draft and hidden content is not returned to students.
- Existing, confirmed accounts can request administrator access. The sole active administrator may confirm a full handoff; the receiving account gets the one administrator slot and the incumbent loses access in the same database transaction. The first administrator is deliberately provisioned later through trusted Supabase SQL—not public signup, profile metadata, browser storage, or a service key in the client.
- Administrator-managed sample portal entries are seeded into shared storage by the admin migration. RSVPs, personal completion state, and the optional Class Representative posting switch remain browser-local previews; the representative switch is not authorization.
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

CampusTwin currently uses the existing `os-god` Supabase Auth project. Accounts share that project's Auth user pool, and sign-up's `student` or `club-leader` metadata is self-reported—not an authorization source. The CampusTwin migrations are optional and must be applied manually in the `os-god` SQL Editor. Apply them in this order:

1. [`20261124_campustwin_club_leader_requests.sql`](supabase/migrations/20261124_campustwin_club_leader_requests.sql) — private Club Leader applications.
2. [`20261125_campustwin_club_leader_access_transfers.sql`](supabase/migrations/20261125_campustwin_club_leader_access_transfers.sql) — verified assignments, leader ownership transfers, and shared leader events.
3. [`20261125000100_campustwin_admin_console.sql`](supabase/migrations/20261125000100_campustwin_admin_console.sql) — the sole administrator slot, queued access requests, shared content registry and initial sample entries, review/moderation RPCs, row-level security, and audit log.

Nothing is applied automatically. The admin migration depends on both earlier Club Leader migrations. In a connected, signed-in portal, the managed content registry is authoritative: only entries returned as published are shown, and sample content is not substituted if the registry request fails. The browser-only local demo and Developer Mode continue to use bundled samples. The migration creates exactly one administrator slot and does **not** bootstrap an account. After you create and confirm your own CampusTwin account later, a trusted Supabase project operator can provision it once with this SQL. Replace the placeholder with the confirmed account email; confirm that this inserts exactly one row. If the singleton slot is already populated, this statement inserts nothing and must not be changed into an overwrite:

```sql
insert into public.campustwin_administrators (singleton_id, user_id)
select 1, account.id
from auth.users as account
where lower(account.email) = lower('<confirmed-account-email>')
  and account.email_confirmed_at is not null
  and not exists (
    select 1 from public.campustwin_administrators where singleton_id = 1
  );
```

Once provisioned, an existing confirmed account can submit **Request admin access** from the signed-in portal. Requests are private to the applicant and active administrator. Accepting one requires a second, explicit confirmation and atomically moves the singleton slot: the applicant becomes the sole administrator and the incumbent immediately loses administrator access. There is no public self-promotion, second-admin role, or browser-side permission flag. Never place a Supabase service-role/secret key in the browser.

The administrator console writes campus events, clubs, announcements, directory listings, class deadlines, and class updates to the shared content registry. Students receive only published payloads; drafts and hidden entries are not exposed. It also handles first-time Club Leader application review after in-person verification, assignment revocation, transfer cancellation, leader-event moderation, and audit review. First leader allocation still requires physical verification; a self-reported signup role, an approved application by itself, or a browser-local preview does not unlock the leader profile. After first allocation, the current leader can initiate later club transfers; the receiving confirmed account must accept, and the current leader retains access until then. Verified leaders can publish shared events only for active assigned clubs.

For a full rollback, first export any data, then remove only these CampusTwin objects in dependency order; do not drop or alter OS-GOD tables. The Student / Class Representative switch and its optional posts remain a clearly labelled browser-only preview, not a permission system.

### Account-free Developer Mode

On a configured sign-in screen, choose **Start Developer Mode** to enter without creating an account or authenticating with Supabase. Developer Mode uses a synthetic local profile and browser-local storage for existing portal previews; applications are saved only in this browser and never sent for review. The role dropdown, profile avatar, and global search expose an **Administrator profile preview** with sample content and simulated leader review, assignment, moderation, and change-history screens. Those admin-preview edits are kept in memory only and clear on refresh or exit; full administrator handoff, real permissions, leader publishing, and all admin RPC/database writes remain unavailable. The Club leader application/status page remains local-only. **Start from start** returns to Dashboard and closes overlays without erasing other already-saved portal preview data. Exiting Developer Mode returns to the normal sign-in/session flow.

## GitHub Pages

Merging to `main` triggers `.github/workflows/deploy-pages.yml`, which builds the Vite app with the repository base path and publishes it to [i-am-dev-god.github.io/CampusTwin](https://i-am-dev-god.github.io/CampusTwin/). The repository’s Pages source is configured for GitHub Actions.

Before adopting this for a real institution, replace example people, venues, dates, and `campus.example` contact details with college-approved information. Have the institution review the verification and transfer policies and approve the Supabase project/migrations; RSVPs, personal task completion, and Class Representative preview posts are still browser-local rather than production campus workflows.
