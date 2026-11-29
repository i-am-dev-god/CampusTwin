-- Apply after 20261124_campustwin_club_leader_requests.sql.
-- First-time assignment rows are accepted only when a trusted operator has set
-- the linked request to approved and recorded its verified_club_id after the
-- required in-person verification. Later transfers are self-service.
-- This migration does not add an admin dashboard or modify OS-GOD application tables.

do $migration$
begin
  if to_regclass('public.campustwin_club_leader_requests') is null then
    raise exception 'Apply 20261124_campustwin_club_leader_requests.sql before this migration';
  end if;
end
$migration$;

alter table public.campustwin_club_leader_requests
  add column if not exists reviewer_message text not null default '';

alter table public.campustwin_club_leader_requests
  add column if not exists verified_club_id text;

comment on column public.campustwin_club_leader_requests.reviewer_message is
  'Trusted administrator note for the applicant, including optional in-person verification meeting details. Client roles cannot write this field.';
comment on column public.campustwin_club_leader_requests.verified_club_id is
  'Canonical club identifier assigned by a trusted administrator after first-time physical verification. It is not client writable.';

create table if not exists public.campustwin_club_leader_assignments (
  club_id text primary key check (char_length(btrim(club_id)) between 1 and 80),
  club_name text not null check (char_length(btrim(club_name)) between 2 and 120),
  request_id uuid not null unique references public.campustwin_club_leader_requests (id) on delete restrict,
  leader_user_id uuid not null references auth.users (id) on delete restrict,
  first_verified_at timestamptz not null default now(),
  verified_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create or replace function public.campustwin_validate_initial_club_leader_assignment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_requester_id uuid;
  v_request_status text;
  v_verified_club_id text;
begin
  select request.requester_id, request.status, request.verified_club_id
    into v_requester_id, v_request_status, v_verified_club_id
    from public.campustwin_club_leader_requests as request
    where request.id = new.request_id;
  if not found then
    raise exception 'A first Club Leader assignment must reference an existing application';
  end if;
  if v_request_status <> 'approved' then
    raise exception 'A first Club Leader assignment requires an accepted application';
  end if;
  if v_requester_id <> new.leader_user_id then
    raise exception 'The first verified leader must be the applicant who was physically verified';
  end if;
  if nullif(btrim(v_verified_club_id), '') is null or btrim(v_verified_club_id) <> btrim(new.club_id) then
    raise exception 'A trusted administrator must record the verified club identifier before assignment';
  end if;
  return new;
end
$function$;

revoke all on function public.campustwin_validate_initial_club_leader_assignment() from public, anon, authenticated;

drop trigger if exists campustwin_validate_initial_club_leader_assignment
  on public.campustwin_club_leader_assignments;
create trigger campustwin_validate_initial_club_leader_assignment
  before insert on public.campustwin_club_leader_assignments
  for each row execute function public.campustwin_validate_initial_club_leader_assignment();

create index if not exists campustwin_club_leader_assignments_leader_idx
  on public.campustwin_club_leader_assignments (leader_user_id);

alter table public.campustwin_club_leader_assignments enable row level security;
revoke all on table public.campustwin_club_leader_assignments from public, anon, authenticated;
grant select on table public.campustwin_club_leader_assignments to authenticated;

drop policy if exists "CampusTwin leaders read their verified assignments"
  on public.campustwin_club_leader_assignments;
create policy "CampusTwin leaders read their verified assignments"
  on public.campustwin_club_leader_assignments
  for select
  to authenticated
  using (leader_user_id = (select auth.uid()));

comment on table public.campustwin_club_leader_assignments is
  'The authoritative access list for Club Leader profiles. A trusted administrator provisions the first account after physical verification and approval; an insert trigger verifies the linked approved request and canonical club ID. Transfers use the guarded RPC functions below.';

create table if not exists public.campustwin_club_leader_transfers (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.campustwin_club_leader_assignments (club_id) on delete restrict,
  club_name text not null,
  from_user_id uuid not null references auth.users (id) on delete restrict,
  to_user_id uuid not null references auth.users (id) on delete restrict,
  recipient_email text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint campustwin_club_leader_transfer_distinct_users check (from_user_id <> to_user_id)
);

create index if not exists campustwin_club_leader_transfers_target_status_idx
  on public.campustwin_club_leader_transfers (to_user_id, status, created_at desc);
create index if not exists campustwin_club_leader_transfers_source_status_idx
  on public.campustwin_club_leader_transfers (from_user_id, status, created_at desc);
create unique index if not exists campustwin_club_leader_transfers_one_pending_per_club_idx
  on public.campustwin_club_leader_transfers (club_id)
  where status = 'pending';

alter table public.campustwin_club_leader_transfers enable row level security;
revoke all on table public.campustwin_club_leader_transfers from public, anon, authenticated;
grant select on table public.campustwin_club_leader_transfers to authenticated;

drop policy if exists "CampusTwin transfer participants read their handoffs"
  on public.campustwin_club_leader_transfers;
create policy "CampusTwin transfer participants read their handoffs"
  on public.campustwin_club_leader_transfers
  for select
  to authenticated
  using (
    from_user_id = (select auth.uid())
    or to_user_id = (select auth.uid())
  );

comment on table public.campustwin_club_leader_transfers is
  'Audited account-to-account ownership handoffs. The current verified leader initiates; the receiving account must accept. No administrator action is required for later transfers.';

create or replace function public.campustwin_request_club_leader_transfer(
  p_club_id text,
  p_recipient_email text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_recipient uuid;
  v_club_name text;
  v_transfer_id uuid;
  v_email text := lower(btrim(coalesce(p_recipient_email, '')));
begin
  if v_actor is null then
    raise exception 'Sign in before transferring Club Leader ownership';
  end if;
  if p_club_id is null or btrim(p_club_id) = '' or v_email = '' then
    raise exception 'Choose a club and enter the receiving account email';
  end if;

  select assignment.club_name
    into v_club_name
    from public.campustwin_club_leader_assignments as assignment
    where assignment.club_id = p_club_id
      and assignment.leader_user_id = v_actor
    for update;
  if not found then
    raise exception 'Only the current verified Club Leader can transfer this club';
  end if;

  select auth_user.id
    into v_recipient
    from auth.users as auth_user
    where lower(auth_user.email) = v_email
      and auth_user.email_confirmed_at is not null
    limit 1;
  if v_recipient is null then
    raise exception 'The receiving email must belong to an existing, email-confirmed CampusTwin account';
  end if;
  if v_recipient = v_actor then
    raise exception 'Choose a different CampusTwin account';
  end if;
  if exists (
    select 1
      from public.campustwin_club_leader_transfers as transfer
      where transfer.club_id = p_club_id
        and transfer.status = 'pending'
  ) then
    raise exception 'A transfer is already waiting for this club';
  end if;

  insert into public.campustwin_club_leader_transfers (
    club_id, club_name, from_user_id, to_user_id, recipient_email
  ) values (
    p_club_id, v_club_name, v_actor, v_recipient, v_email
  ) returning id into v_transfer_id;

  return v_transfer_id;
exception
  when unique_violation then
    raise exception 'A transfer is already waiting for this club';
end
$function$;

create or replace function public.campustwin_accept_club_leader_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_transfer public.campustwin_club_leader_transfers%rowtype;
begin
  if v_actor is null then
    raise exception 'Sign in to accept a Club Leader transfer';
  end if;

  select * into v_transfer
    from public.campustwin_club_leader_transfers
    where id = p_transfer_id
    for update;
  if not found or v_transfer.status <> 'pending' or v_transfer.to_user_id <> v_actor then
    raise exception 'This transfer is unavailable to this account';
  end if;

  update public.campustwin_club_leader_assignments
    set leader_user_id = v_actor,
        updated_at = now()
    where club_id = v_transfer.club_id
      and leader_user_id = v_transfer.from_user_id;
  if not found then
    raise exception 'The current ownership changed; refresh and ask the current leader to send a new transfer';
  end if;

  update public.campustwin_club_leader_transfers
    set status = 'accepted', responded_at = now()
    where id = v_transfer.id;
end
$function$;

create or replace function public.campustwin_decline_club_leader_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Sign in to decline a Club Leader transfer';
  end if;

  update public.campustwin_club_leader_transfers
    set status = 'declined', responded_at = now()
    where id = p_transfer_id
      and to_user_id = v_actor
      and status = 'pending';
  if not found then
    raise exception 'This transfer is unavailable to this account';
  end if;
end
$function$;

create or replace function public.campustwin_cancel_club_leader_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Sign in to cancel a Club Leader transfer';
  end if;

  update public.campustwin_club_leader_transfers as transfer
    set status = 'cancelled', responded_at = now()
    where transfer.id = p_transfer_id
      and transfer.from_user_id = v_actor
      and transfer.status = 'pending'
      and exists (
        select 1
          from public.campustwin_club_leader_assignments as assignment
          where assignment.club_id = transfer.club_id
            and assignment.leader_user_id = v_actor
      );
  if not found then
    raise exception 'This transfer is unavailable to this account';
  end if;
end
$function$;

create table if not exists public.campustwin_club_events (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.campustwin_club_leader_assignments (club_id) on delete restrict,
  club_name text not null,
  title text not null check (char_length(btrim(title)) between 1 and 90),
  venue text not null check (char_length(btrim(venue)) between 1 and 100),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint campustwin_club_event_time_order check (ends_at > starts_at)
);

create index if not exists campustwin_club_events_ends_at_idx
  on public.campustwin_club_events (ends_at);

alter table public.campustwin_club_events enable row level security;
revoke all on table public.campustwin_club_events from public, anon, authenticated;
grant select on table public.campustwin_club_events to anon, authenticated;

drop policy if exists "CampusTwin users read active club events"
  on public.campustwin_club_events;
create policy "CampusTwin users read active club events"
  on public.campustwin_club_events
  for select
  to anon, authenticated
  using (ends_at > now());

comment on table public.campustwin_club_events is
  'Shared CampusTwin club events. Authenticated users can read active events; publishing is through a verified-leader-only RPC.';

create or replace function public.campustwin_publish_club_event(
  p_club_id text,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_venue text
)
returns public.campustwin_club_events
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_club public.campustwin_club_leader_assignments%rowtype;
  v_event public.campustwin_club_events%rowtype;
begin
  if v_actor is null then
    raise exception 'Sign in to publish a club event';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 90
    or char_length(btrim(coalesce(p_venue, ''))) not between 1 and 100 then
    raise exception 'Enter an event title and venue within the allowed lengths';
  end if;
  if p_starts_at is null or p_ends_at is null or p_starts_at <= now() or p_ends_at <= p_starts_at then
    raise exception 'Choose a future start time and an end time after it';
  end if;

  select * into v_club
    from public.campustwin_club_leader_assignments
    where club_id = p_club_id
      and leader_user_id = v_actor
    for update;
  if not found then
    raise exception 'Only the current verified Club Leader can publish for this club';
  end if;

  insert into public.campustwin_club_events (
    club_id, club_name, title, venue, starts_at, ends_at, created_by
  ) values (
    v_club.club_id, v_club.club_name, btrim(p_title), btrim(p_venue), p_starts_at, p_ends_at, v_actor
  ) returning * into v_event;

  return v_event;
end
$function$;

revoke all on function public.campustwin_request_club_leader_transfer(text, text) from public, anon;
revoke all on function public.campustwin_accept_club_leader_transfer(uuid) from public, anon;
revoke all on function public.campustwin_decline_club_leader_transfer(uuid) from public, anon;
revoke all on function public.campustwin_cancel_club_leader_transfer(uuid) from public, anon;
revoke all on function public.campustwin_publish_club_event(text, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.campustwin_request_club_leader_transfer(text, text) to authenticated;
grant execute on function public.campustwin_accept_club_leader_transfer(uuid) to authenticated;
grant execute on function public.campustwin_decline_club_leader_transfer(uuid) to authenticated;
grant execute on function public.campustwin_cancel_club_leader_transfer(uuid) to authenticated;
grant execute on function public.campustwin_publish_club_event(text, text, timestamptz, timestamptz, text) to authenticated;
