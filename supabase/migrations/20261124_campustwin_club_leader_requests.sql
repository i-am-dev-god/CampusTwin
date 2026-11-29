-- CampusTwin-only verification requests. This is an additive table; it does not
-- alter OS-GOD auth, existing application tables, or other websites' data.
create table if not exists public.campustwin_club_leader_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  club_id text not null check (char_length(btrim(club_id)) between 1 and 80),
  club_name text not null check (char_length(btrim(club_name)) between 2 and 120),
  leadership_role text not null check (leadership_role in ('club-leader', 'core-team')),
  verification_note text not null default '' check (char_length(verification_note) <= 600),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists campustwin_club_leader_requests_requester_created_idx
  on public.campustwin_club_leader_requests (requester_id, created_at desc);

alter table public.campustwin_club_leader_requests enable row level security;

revoke all on table public.campustwin_club_leader_requests from public, anon, authenticated;
grant select on table public.campustwin_club_leader_requests to authenticated;
grant insert (requester_id, club_id, club_name, leadership_role, verification_note)
  on table public.campustwin_club_leader_requests to authenticated;

drop policy if exists "CampusTwin users read their own leader requests"
  on public.campustwin_club_leader_requests;
create policy "CampusTwin users read their own leader requests"
  on public.campustwin_club_leader_requests
  for select
  to authenticated
  using (requester_id = (select auth.uid()));

drop policy if exists "CampusTwin users submit pending leader requests"
  on public.campustwin_club_leader_requests;
create policy "CampusTwin users submit pending leader requests"
  on public.campustwin_club_leader_requests
  for insert
  to authenticated
  with check (
    requester_id = (select auth.uid())
    and status = 'pending'
  );

comment on table public.campustwin_club_leader_requests is
  'CampusTwin-only club-role verification requests. Users can insert pending requests and read only their own rows; status changes require trusted database access.';
comment on column public.campustwin_club_leader_requests.status is
  'Only trusted database operators may change status; client roles have no UPDATE or DELETE grant or policy.';
