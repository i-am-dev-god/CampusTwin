-- Apply after 20261124_campustwin_club_leader_requests.sql and
-- 20261125_campustwin_club_leader_access_transfers.sql.
-- CampusTwin's administrator is a single, database-authoritative account.
-- Provision the first account only through trusted Supabase SQL; never from a
-- browser role, profile field, local storage value, or public signup.

do $migration$
begin
  if to_regclass('public.campustwin_club_leader_requests') is null
    or to_regclass('public.campustwin_club_leader_assignments') is null
    or to_regclass('public.campustwin_club_leader_transfers') is null
    or to_regclass('public.campustwin_club_events') is null then
    raise exception 'Apply both CampusTwin Club Leader migrations before the administrator console migration';
  end if;
end
$migration$;

create table if not exists public.campustwin_administrators (
  singleton_id smallint primary key default 1 check (singleton_id = 1),
  user_id uuid not null unique references auth.users (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.campustwin_administrators enable row level security;
revoke all on table public.campustwin_administrators from public, anon, authenticated;
grant select on table public.campustwin_administrators to authenticated;

drop policy if exists "CampusTwin administrators read their own active assignment"
  on public.campustwin_administrators;
create policy "CampusTwin administrators read their own active assignment"
  on public.campustwin_administrators
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.campustwin_is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $function$
  select auth.uid() is not null
    and exists (
      select 1
        from public.campustwin_administrators as administrator
        where administrator.singleton_id = 1
          and administrator.user_id = auth.uid()
    );
$function$;

revoke all on function public.campustwin_is_admin() from public, anon;
grant execute on function public.campustwin_is_admin() to authenticated;

create table if not exists public.campustwin_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_email text not null default '',
  action text not null check (char_length(action) between 1 and 80),
  resource_type text not null check (char_length(resource_type) between 1 and 80),
  resource_id text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists campustwin_admin_audit_created_idx
  on public.campustwin_admin_audit_log (created_at desc);
create index if not exists campustwin_admin_audit_actor_idx
  on public.campustwin_admin_audit_log (actor_user_id, created_at desc);

alter table public.campustwin_admin_audit_log enable row level security;
revoke all on table public.campustwin_admin_audit_log from public, anon, authenticated;
grant select on table public.campustwin_admin_audit_log to authenticated;

drop policy if exists "Only active CampusTwin administrators read audit entries"
  on public.campustwin_admin_audit_log;
create policy "Only active CampusTwin administrators read audit entries"
  on public.campustwin_admin_audit_log
  for select
  to authenticated
  using ((select public.campustwin_is_admin()));

create or replace function public.campustwin_record_admin_audit(
  p_action text,
  p_resource_type text,
  p_resource_id text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  insert into public.campustwin_admin_audit_log (
    actor_user_id, actor_email, action, resource_type, resource_id, details
  ) values (
    auth.uid(),
    coalesce(auth.jwt() ->> 'email', ''),
    left(coalesce(p_action, 'admin_action'), 80),
    left(coalesce(p_resource_type, 'unknown'), 80),
    p_resource_id,
    case when jsonb_typeof(p_details) = 'object' then p_details else '{}'::jsonb end
  );
end
$function$;

revoke all on function public.campustwin_record_admin_audit(text, text, text, jsonb) from public, anon, authenticated;

create table if not exists public.campustwin_admin_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  requester_email text not null default '',
  request_note text not null default '' check (char_length(request_note) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  reviewer_id uuid references auth.users (id) on delete set null,
  reviewer_message text not null default '' check (char_length(reviewer_message) <= 1000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index if not exists campustwin_admin_requests_one_pending_per_user_idx
  on public.campustwin_admin_requests (requester_id)
  where status = 'pending';
create index if not exists campustwin_admin_requests_queue_idx
  on public.campustwin_admin_requests (status, created_at desc);

alter table public.campustwin_admin_requests enable row level security;
revoke all on table public.campustwin_admin_requests from public, anon, authenticated;
grant select on table public.campustwin_admin_requests to authenticated;

drop policy if exists "CampusTwin members and administrators read access requests"
  on public.campustwin_admin_requests;
create policy "CampusTwin members and administrators read access requests"
  on public.campustwin_admin_requests
  for select
  to authenticated
  using (
    requester_id = (select auth.uid())
    or (select public.campustwin_is_admin())
  );

create or replace function public.campustwin_submit_admin_request(p_request_note text default '')
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_request_id uuid;
begin
  if v_actor is null then
    raise exception 'Sign in to request CampusTwin administrator access';
  end if;
  if public.campustwin_is_admin() then
    raise exception 'This account already has active administrator access';
  end if;
  if char_length(coalesce(p_request_note, '')) > 1000 then
    raise exception 'The request note must be 1000 characters or fewer';
  end if;
  if not exists (
    select 1 from auth.users as account
    where account.id = v_actor and account.email_confirmed_at is not null
  ) then
    raise exception 'Confirm your account email before requesting administrator access';
  end if;

  insert into public.campustwin_admin_requests (requester_id, requester_email, request_note)
  values (v_actor, v_email, btrim(coalesce(p_request_note, '')))
  returning id into v_request_id;

  perform public.campustwin_record_admin_audit(
    'admin_access_requested', 'admin_request', v_request_id::text, '{}'::jsonb
  );
  return v_request_id;
exception
  when unique_violation then
    raise exception 'This account already has a pending administrator access request';
end
$function$;

revoke all on function public.campustwin_submit_admin_request(text) from public, anon;
grant execute on function public.campustwin_submit_admin_request(text) to authenticated;

create table if not exists public.campustwin_admin_content (
  content_type text not null check (content_type in ('event', 'club', 'announcement', 'directory', 'deadline', 'class_update')),
  content_id text not null check (char_length(btrim(content_id)) between 1 and 120),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 100000),
  status text not null default 'published' check (status in ('published', 'draft', 'hidden')),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (content_type, content_id)
);

create index if not exists campustwin_admin_content_status_type_idx
  on public.campustwin_admin_content (status, content_type, updated_at desc);

alter table public.campustwin_admin_content enable row level security;
revoke all on table public.campustwin_admin_content from public, anon, authenticated;
grant select, insert, update, delete on table public.campustwin_admin_content to authenticated;

drop policy if exists "Only active CampusTwin administrators read managed content"
  on public.campustwin_admin_content;
create policy "Only active CampusTwin administrators read managed content"
  on public.campustwin_admin_content
  for select
  to authenticated
  using ((select public.campustwin_is_admin()));

drop policy if exists "Only active CampusTwin administrators create managed content"
  on public.campustwin_admin_content;
create policy "Only active CampusTwin administrators create managed content"
  on public.campustwin_admin_content
  for insert
  to authenticated
  with check ((select public.campustwin_is_admin()));

drop policy if exists "Only active CampusTwin administrators update managed content"
  on public.campustwin_admin_content;
create policy "Only active CampusTwin administrators update managed content"
  on public.campustwin_admin_content
  for update
  to authenticated
  using ((select public.campustwin_is_admin()))
  with check ((select public.campustwin_is_admin()));

drop policy if exists "Only active CampusTwin administrators delete managed content"
  on public.campustwin_admin_content;
create policy "Only active CampusTwin administrators delete managed content"
  on public.campustwin_admin_content
  for delete
  to authenticated
  using ((select public.campustwin_is_admin()));

create or replace function public.campustwin_prepare_admin_content()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if auth.uid() is not null and not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can change shared campus content';
  end if;
  if tg_op = 'UPDATE' and (new.content_type <> old.content_type or new.content_id <> old.content_id) then
    raise exception 'Managed content identifiers cannot be changed';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end
$function$;

revoke all on function public.campustwin_prepare_admin_content() from public, anon, authenticated;

drop trigger if exists campustwin_prepare_admin_content on public.campustwin_admin_content;
create trigger campustwin_prepare_admin_content
  before insert or update on public.campustwin_admin_content
  for each row execute function public.campustwin_prepare_admin_content();

create or replace function public.campustwin_audit_admin_content_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_action text;
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if tg_op = 'INSERT' then
    v_action := 'content_created';
    perform public.campustwin_record_admin_audit(
      v_action, new.content_type, new.content_id,
      jsonb_build_object('status', new.status)
    );
    return new;
  elsif tg_op = 'DELETE' then
    v_action := 'content_deleted';
    perform public.campustwin_record_admin_audit(
      v_action, old.content_type, old.content_id,
      jsonb_build_object('status', old.status)
    );
    return old;
  end if;
  v_action := 'content_updated';
  perform public.campustwin_record_admin_audit(
    v_action, new.content_type, new.content_id,
    jsonb_build_object('status', new.status)
  );
  return new;
end
$function$;

revoke all on function public.campustwin_audit_admin_content_change() from public, anon, authenticated;

drop trigger if exists campustwin_audit_admin_content_change on public.campustwin_admin_content;
create trigger campustwin_audit_admin_content_change
  after insert or update or delete on public.campustwin_admin_content
  for each row execute function public.campustwin_audit_admin_content_change();

create or replace function public.campustwin_get_public_content()
returns table (
  content_type text,
  content_id text,
  payload jsonb,
  status text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select
    content.content_type,
    content.content_id,
    content.payload,
    'published'::text,
    content.updated_at
  from public.campustwin_admin_content as content
  where content.status = 'published';
$function$;

revoke all on function public.campustwin_get_public_content() from public, anon, authenticated;
grant execute on function public.campustwin_get_public_content() to anon, authenticated;

-- Keep reviewer metadata additive to the existing request contract.
alter table public.campustwin_club_leader_requests
  add column if not exists reviewer_id uuid references auth.users (id) on delete set null;
alter table public.campustwin_club_leader_requests
  add column if not exists reviewed_at timestamptz;

alter table public.campustwin_club_leader_assignments
  add column if not exists is_active boolean not null default true;

create index if not exists campustwin_club_leader_assignments_active_idx
  on public.campustwin_club_leader_assignments (leader_user_id, club_name)
  where is_active;

alter table public.campustwin_club_leader_requests enable row level security;
grant select on table public.campustwin_club_leader_requests to authenticated;
drop policy if exists "CampusTwin administrators read all leader applications"
  on public.campustwin_club_leader_requests;
create policy "CampusTwin administrators read all leader applications"
  on public.campustwin_club_leader_requests
  for select
  to authenticated
  using ((select public.campustwin_is_admin()));

drop policy if exists "CampusTwin leaders read their verified assignments"
  on public.campustwin_club_leader_assignments;
create policy "CampusTwin leaders read their verified assignments"
  on public.campustwin_club_leader_assignments
  for select
  to authenticated
  using (leader_user_id = (select auth.uid()) and is_active);
drop policy if exists "CampusTwin administrators read all leader assignments"
  on public.campustwin_club_leader_assignments;
create policy "CampusTwin administrators read all leader assignments"
  on public.campustwin_club_leader_assignments
  for select
  to authenticated
  using ((select public.campustwin_is_admin()));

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
drop policy if exists "CampusTwin administrators read all leader transfers"
  on public.campustwin_club_leader_transfers;
create policy "CampusTwin administrators read all leader transfers"
  on public.campustwin_club_leader_transfers
  for select
  to authenticated
  using ((select public.campustwin_is_admin()));

alter table public.campustwin_club_events
  add column if not exists is_published boolean not null default true;
alter table public.campustwin_club_events
  add column if not exists moderated_by uuid references auth.users (id) on delete set null;
alter table public.campustwin_club_events
  add column if not exists moderated_at timestamptz;

alter table public.campustwin_club_events enable row level security;
drop policy if exists "CampusTwin users read active club events"
  on public.campustwin_club_events;
drop policy if exists "CampusTwin users read published active club events"
  on public.campustwin_club_events;
create policy "CampusTwin users read published active club events"
  on public.campustwin_club_events
  for select
  to anon
  using (ends_at > now() and is_published);
drop policy if exists "CampusTwin accounts and admins read club events"
  on public.campustwin_club_events;
create policy "CampusTwin accounts and admins read club events"
  on public.campustwin_club_events
  for select
  to authenticated
  using ((ends_at > now() and is_published) or (select public.campustwin_is_admin()));

create or replace function public.campustwin_admin_review_club_leader_request(
  p_request_id uuid,
  p_decision text,
  p_reviewer_message text default '',
  p_verified_club_id text default null,
  p_physical_verified boolean default false
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_request public.campustwin_club_leader_requests%rowtype;
  v_assignment public.campustwin_club_leader_assignments%rowtype;
  v_confirmed_at timestamptz;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_message text := btrim(coalesce(p_reviewer_message, ''));
  v_club_id text := btrim(coalesce(p_verified_club_id, ''));
begin
  if v_actor is null or not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can review Club Leader applications';
  end if;
  if v_decision not in ('accept', 'reject', 'message') then
    raise exception 'Choose accept, reject, or message';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'The administrator message must be 1000 characters or fewer';
  end if;

  select * into v_request
    from public.campustwin_club_leader_requests as request
    where request.id = p_request_id
    for update;
  if not found or v_request.status not in ('pending', 'approved') then
    raise exception 'This Club Leader application is no longer waiting for review';
  end if;
  if v_request.requester_id = v_actor then
    raise exception 'An administrator cannot approve their own Club Leader application';
  end if;

  if v_decision = 'message' then
    update public.campustwin_club_leader_requests
      set reviewer_message = v_message,
          reviewer_id = v_actor,
          reviewed_at = now()
      where id = p_request_id;
    perform public.campustwin_record_admin_audit(
      'leader_application_message_sent', 'club_leader_request', p_request_id::text, '{}'::jsonb
    );
    return;
  end if;

  if v_decision = 'reject' then
    update public.campustwin_club_leader_requests
      set status = 'rejected',
          reviewer_message = v_message,
          reviewer_id = v_actor,
          reviewed_at = now()
      where id = p_request_id;
    perform public.campustwin_record_admin_audit(
      'leader_application_rejected', 'club_leader_request', p_request_id::text, '{}'::jsonb
    );
    return;
  end if;

  if p_physical_verified is distinct from true then
    raise exception 'Confirm the required in-person verification before assigning first-time leader access';
  end if;
  if char_length(v_club_id) not between 1 and 80 then
    raise exception 'Provide a canonical club identifier between 1 and 80 characters';
  end if;
  select account.email_confirmed_at into v_confirmed_at
    from auth.users as account
    where account.id = v_request.requester_id;
  if v_confirmed_at is null then
    raise exception 'The applicant must have a confirmed CampusTwin account';
  end if;
  if exists (
    select 1 from public.campustwin_club_leader_assignments as assignment
    where assignment.request_id = p_request_id
  ) then
    raise exception 'This application already has a leader assignment; submit a new application for another club';
  end if;

  update public.campustwin_club_leader_requests
    set status = 'approved',
        reviewer_message = v_message,
        verified_club_id = v_club_id,
        reviewer_id = v_actor,
        reviewed_at = now()
    where id = p_request_id;

  insert into public.campustwin_club_leader_assignments as current_assignment (
    club_id, club_name, request_id, leader_user_id, first_verified_at, verified_by, is_active
  ) values (
    v_club_id, v_request.club_name, p_request_id, v_request.requester_id, now(), v_actor, true
  )
  on conflict (club_id) do update
    set club_name = excluded.club_name,
        request_id = excluded.request_id,
        leader_user_id = excluded.leader_user_id,
        first_verified_at = excluded.first_verified_at,
        verified_by = excluded.verified_by,
        updated_at = now(),
        is_active = true
    where not current_assignment.is_active
  returning * into v_assignment;
  if not found then
    raise exception 'That club already has an active verified leader assignment';
  end if;

  perform public.campustwin_record_admin_audit(
    'leader_application_accepted', 'club_leader_request', p_request_id::text,
    jsonb_build_object('club_id', v_club_id, 'applicant_id', v_request.requester_id)
  );
exception
  when unique_violation then
    raise exception 'That club already has a verified assignment or this request has already been assigned';
end
$function$;

create or replace function public.campustwin_admin_revoke_club_leader_assignment(p_club_id text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_assignment public.campustwin_club_leader_assignments%rowtype;
begin
  if v_actor is null or not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can revoke Club Leader access';
  end if;
  update public.campustwin_club_leader_assignments as assignment
    set is_active = false, updated_at = now()
    where assignment.club_id = p_club_id and assignment.is_active
    returning * into v_assignment;
  if not found then
    raise exception 'No active leader assignment exists for this club';
  end if;
  perform public.campustwin_record_admin_audit(
    'leader_assignment_revoked', 'club_leader_assignment', v_assignment.club_id,
    jsonb_build_object('leader_user_id', v_assignment.leader_user_id)
  );
end
$function$;

create or replace function public.campustwin_admin_cancel_club_leader_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_transfer public.campustwin_club_leader_transfers%rowtype;
begin
  if v_actor is null or not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can cancel a Club Leader transfer';
  end if;
  update public.campustwin_club_leader_transfers as transfer
    set status = 'cancelled', responded_at = now()
    where transfer.id = p_transfer_id and transfer.status = 'pending'
    returning * into v_transfer;
  if not found then
    raise exception 'This Club Leader transfer is no longer pending';
  end if;
  perform public.campustwin_record_admin_audit(
    'leader_transfer_cancelled_by_admin', 'club_leader_transfer', v_transfer.id::text,
    jsonb_build_object('club_id', v_transfer.club_id)
  );
end
$function$;

create or replace function public.campustwin_admin_moderate_club_event(p_event_id uuid, p_is_published boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_event public.campustwin_club_events%rowtype;
begin
  if v_actor is null or not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can moderate Club Leader events';
  end if;
  update public.campustwin_club_events as event
    set is_published = p_is_published,
        moderated_by = v_actor,
        moderated_at = now()
    where event.id = p_event_id
    returning * into v_event;
  if not found then
    raise exception 'Club event not found';
  end if;
  perform public.campustwin_record_admin_audit(
    case when v_event.is_published then 'leader_event_published' else 'leader_event_hidden' end,
    'club_event', v_event.id::text,
    jsonb_build_object('club_id', v_event.club_id)
  );
end
$function$;

create or replace function public.campustwin_admin_transfer_control(p_request_id uuid, p_reviewer_message text default '')
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_current_admin uuid;
  v_request public.campustwin_admin_requests%rowtype;
  v_confirmed_at timestamptz;
  v_message text := btrim(coalesce(p_reviewer_message, ''));
begin
  if v_actor is null then
    raise exception 'Sign in before transferring CampusTwin administrator control';
  end if;
  select administrator.user_id into v_current_admin
    from public.campustwin_administrators as administrator
    where administrator.singleton_id = 1
    for update;
  if not found or v_current_admin <> v_actor then
    raise exception 'Only the current active CampusTwin administrator can transfer control';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'The handoff message must be 1000 characters or fewer';
  end if;

  select * into v_request
    from public.campustwin_admin_requests as request
    where request.id = p_request_id and request.status = 'pending'
    for update;
  if not found then
    raise exception 'This administrator request is no longer pending';
  end if;
  if v_request.requester_id = v_actor then
    raise exception 'The active administrator cannot transfer control to the same account';
  end if;
  select account.email_confirmed_at into v_confirmed_at
    from auth.users as account
    where account.id = v_request.requester_id;
  if v_confirmed_at is null then
    raise exception 'The receiving account must be confirmed and active';
  end if;

  update public.campustwin_admin_requests
    set status = 'approved', reviewer_id = v_actor, reviewer_message = v_message, reviewed_at = now()
    where id = p_request_id;
  update public.campustwin_administrators
    set user_id = v_request.requester_id, updated_at = now()
    where singleton_id = 1 and user_id = v_actor;
  if not found then
    raise exception 'Administrator control changed during the handoff; refresh and retry';
  end if;

  perform public.campustwin_record_admin_audit(
    'admin_control_transferred', 'administrator', v_request.requester_id::text,
    jsonb_build_object('request_id', p_request_id, 'previous_admin_id', v_actor)
  );
end
$function$;

create or replace function public.campustwin_admin_user_summaries(p_user_ids uuid[])
returns table (user_id uuid, email text, display_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $function$
begin
  if not public.campustwin_is_admin() then
    raise exception 'Only the active CampusTwin administrator can read user summaries';
  end if;
  if coalesce(cardinality(p_user_ids), 0) > 500 then
    raise exception 'Request at most 500 account summaries at a time';
  end if;
  return query
    select
      account.id as user_id,
      coalesce(account.email, '') as email,
      coalesce(
        nullif(btrim(account.raw_user_meta_data ->> 'name'), ''),
        nullif(btrim(account.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(account.raw_user_meta_data ->> 'user_name'), ''),
        nullif(split_part(coalesce(account.email, ''), '@', 1), ''),
        'CampusTwin member'
      ) as display_name
    from auth.users as account
    where account.id = any(coalesce(p_user_ids, '{}'::uuid[]));
end
$function$;

revoke all on function public.campustwin_admin_review_club_leader_request(uuid, text, text, text, boolean) from public, anon;
revoke all on function public.campustwin_admin_revoke_club_leader_assignment(text) from public, anon;
revoke all on function public.campustwin_admin_cancel_club_leader_transfer(uuid) from public, anon;
revoke all on function public.campustwin_admin_moderate_club_event(uuid, boolean) from public, anon;
revoke all on function public.campustwin_admin_transfer_control(uuid, text) from public, anon;
revoke all on function public.campustwin_admin_user_summaries(uuid[]) from public, anon;
grant execute on function public.campustwin_admin_review_club_leader_request(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.campustwin_admin_revoke_club_leader_assignment(text) to authenticated;
grant execute on function public.campustwin_admin_cancel_club_leader_transfer(uuid) to authenticated;
grant execute on function public.campustwin_admin_moderate_club_event(uuid, boolean) to authenticated;
grant execute on function public.campustwin_admin_transfer_control(uuid, text) to authenticated;
grant execute on function public.campustwin_admin_user_summaries(uuid[]) to authenticated;

-- Ensure that losing admin access also removes any associated permission through
-- the existing leader feature: leaders can see/use only active assignments.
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
      and assignment.is_active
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
    select 1 from public.campustwin_club_leader_transfers as transfer
    where transfer.club_id = p_club_id and transfer.status = 'pending'
  ) then
    raise exception 'A transfer is already waiting for this club';
  end if;

  insert into public.campustwin_club_leader_transfers (
    club_id, club_name, from_user_id, to_user_id, recipient_email
  ) values (p_club_id, v_club_name, v_actor, v_recipient, v_email)
  returning id into v_transfer_id;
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
    set leader_user_id = v_actor, updated_at = now()
    where club_id = v_transfer.club_id and leader_user_id = v_transfer.from_user_id and is_active;
  if not found then
    raise exception 'The current ownership changed; refresh and ask the current leader to send a new transfer';
  end if;
  update public.campustwin_club_leader_transfers
    set status = 'accepted', responded_at = now()
    where id = v_transfer.id;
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
        select 1 from public.campustwin_club_leader_assignments as assignment
        where assignment.club_id = transfer.club_id
          and assignment.leader_user_id = v_actor
          and assignment.is_active
      );
  if not found then
    raise exception 'This transfer is unavailable to this account';
  end if;
end
$function$;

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
    where club_id = p_club_id and leader_user_id = v_actor and is_active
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

comment on table public.campustwin_administrators is
  'The one authoritative CampusTwin administrator. Only trusted SQL provisioning and the guarded full-handoff function can change this row.';
comment on table public.campustwin_admin_requests is
  'Existing confirmed CampusTwin accounts may request sole administrator control; only the active administrator can complete a full handoff.';
comment on table public.campustwin_admin_content is
  'Shared campus content managed by the active CampusTwin administrator. Draft and hidden payloads are never returned by the public-content RPC.';
comment on table public.campustwin_admin_audit_log is
  'Server-side audit trail for administrator content, permission, review, and ownership changes.';
comment on function public.campustwin_admin_transfer_control(uuid, text) is
  'Atomically accepts a queued administrator request, transfers the single administrator slot, and revokes the prior administrator in the same transaction.';
-- Seed the existing sample portal entries into the shared content registry.
insert into public.campustwin_admin_content (content_type, content_id, payload) values
  ('event', 'open-lab', '{"id":"open-lab","title":"Open Lab: Student Project Workshop","category":"Workshop","summary":"An open workshop for students to develop, test, and share project ideas.","host":"Innovation Guild","time":"4:30 PM","venue":"Innovation Studio · North Wing","dayOffset":0,"duration":"90 minutes","color":"lime","icon":"Lightbulb","seats":"Drop in"}'::jsonb),
  ('event', 'afterhours', '{"id":"afterhours","title":"Campus Afterhours: Student Showcase","category":"Culture","summary":"A showcase of student music, short films, publications, and creative work.","host":"Student Collective","time":"6:00 PM","venue":"The Commons · Level 1","dayOffset":1,"duration":"2 hours","color":"violet","icon":"Sparkles","seats":"Open to all"}'::jsonb),
  ('event', 'ai-ethics', '{"id":"ai-ethics","title":"AI and Ethics: Emerging Issues","category":"Talk","summary":"A panel discussion on the social and practical implications of artificial intelligence.","host":"First Principles","time":"11:00 AM","venue":"Seminar Hall · East Block","dayOffset":2,"duration":"60 minutes","color":"cyan","icon":"BrainCircuit","seats":"38 spots left"}'::jsonb),
  ('event', 'midnight-build', '{"id":"midnight-build","title":"24-Hour Student Hackathon","category":"Hackathon","summary":"Form a team and develop a prototype in this student-led, 24-hour hackathon.","host":"Byte Society","time":"9:00 AM","venue":"Digital Futures Lab","dayOffset":4,"duration":"24 hours","color":"pink","icon":"Code2","seats":"Registration open"}'::jsonb),
  ('event', 'makers-market', '{"id":"makers-market","title":"Student Makers Market","category":"Community","summary":"Browse and support student-made art, crafts, and food at this campus market.","host":"The Green Room","time":"10:00 AM","venue":"The Courtyard","dayOffset":5,"duration":"3 hours","color":"orange","icon":"Leaf","seats":"Free entry"}'::jsonb),
  ('event', 'photo-walk', '{"id":"photo-walk","title":"Photography Workshop: Light and Composition","category":"Workshop","summary":"A practical session on composition and visual storytelling. Mobile cameras are welcome.","host":"Frame by Frame","time":"3:00 PM","venue":"Meet at the Arts Lounge","dayOffset":8,"duration":"75 minutes","color":"blue","icon":"Camera","seats":"12 spots left"}'::jsonb),
  ('club', 'first-principles', '{"id":"first-principles","name":"First Principles","category":"Ideas & debate","description":"A student discussion group covering technology, society, and current issues through weekly sessions.","members":84,"next":"Open discussion · Wed, 5:00 PM","icon":"Lightbulb","color":"violet","initials":"FP"}'::jsonb),
  ('club', 'byte-society', '{"id":"byte-society","name":"Byte Society","category":"Technology","description":"A technology group for peer learning, collaborative projects, and beginner-friendly build sessions.","members":126,"next":"Build night · Fri, 6:00 PM","icon":"Code2","color":"cyan","initials":"BY"}'::jsonb),
  ('club', 'green-room', '{"id":"green-room","name":"The Green Room","category":"Environment","description":"A sustainability group organising practical projects that support a greener campus.","members":58,"next":"Seed swap · Sat, 10:00 AM","icon":"Leaf","color":"lime","initials":"GR"}'::jsonb),
  ('club', 'frame-by-frame', '{"id":"frame-by-frame","name":"Frame by Frame","category":"Arts & culture","description":"A photography and film group for developing creative skills and sharing student work.","members":47,"next":"Photo walk · Next week","icon":"Camera","color":"orange","initials":"FF"}'::jsonb),
  ('club', 'frequency', '{"id":"frequency","name":"Frequency","category":"Music","description":"A student music group for collaborative practice, open sessions, and campus performances.","members":69,"next":"Jam session · Thu, 7:00 PM","icon":"Music2","color":"pink","initials":"FQ"}'::jsonb),
  ('club', 'open-canvas', '{"id":"open-canvas","name":"Open Canvas","category":"Arts & culture","description":"An arts group hosting accessible studio sessions and collaborative creative projects.","members":73,"next":"Studio hours · Tue, 4:00 PM","icon":"Palette","color":"blue","initials":"OC"}'::jsonb),
  ('announcement', 'library-hours', '{"id":"library-hours","category":"Library","title":"Extended Library Hours During Project Week","body":"The Learning Commons will remain open until 10:00 PM this week. Quiet study desks are available on a first-come basis.","time":"Today · 9:15 AM","author":"Learning Commons","color":"cyan","icon":"BookOpen"}'::jsonb),
  ('announcement', 'council-nominations', '{"id":"council-nominations","category":"Student life","title":"Student Council Nominations Now Open","body":"Submit a nomination by Friday. The Student Life office has published eligibility details and application guidance.","time":"Yesterday · 2:40 PM","author":"Office of Student Life","color":"violet","icon":"Megaphone"}'::jsonb),
  ('announcement', 'wellbeing-circle', '{"id":"wellbeing-circle","category":"Wellbeing","title":"Peer Wellbeing Drop-in: Thursday","body":"Students are invited to meet the peer wellbeing team for an informal drop-in on Thursday afternoon.","time":"Mon · 11:05 AM","author":"Wellbeing & Health","color":"pink","icon":"Heart"}'::jsonb),
  ('announcement', 'open-studio', '{"id":"open-studio","category":"Clubs","title":"Open Studio Hours Resume This Month","body":"Open Canvas will host a beginner-friendly session. Art materials will be provided while supplies last.","time":"Fri · 4:20 PM","author":"Open Canvas","color":"orange","icon":"Palette"}'::jsonb),
  ('directory', 'learning-commons', '{"id":"learning-commons","name":"Learning Commons","category":"Academic","detail":"Library · study spaces · research support","note":"Today · 8:00 AM – 10:00 PM","contact":"library@campus.example","icon":"BookOpen","color":"cyan","initials":"LC"}'::jsonb),
  ('directory', 'student-success', '{"id":"student-success","name":"Student Success Desk","category":"Support","detail":"Advising · enrolment · student services","note":"Walk-ins welcome · 9:00 AM – 5:00 PM","contact":"success@campus.example","icon":"HeartHandshake","color":"pink","initials":"SS"}'::jsonb),
  ('directory', 'innovation-studio', '{"id":"innovation-studio","name":"Innovation Studio","category":"Spaces","detail":"Prototyping · maker equipment · project teams","note":"Open studio · bring your student ID","contact":"innovation@campus.example","icon":"Cpu","color":"violet","initials":"IS"}'::jsonb),
  ('directory', 'it-help', '{"id":"it-help","name":"Campus IT Helpdesk","category":"Support","detail":"Wi-Fi · accounts · classroom technology","note":"Replies usually within one working day","contact":"helpdesk@campus.example","icon":"Laptop","color":"blue","initials":"IT"}'::jsonb),
  ('directory', 'wellbeing', '{"id":"wellbeing","name":"Wellbeing & Health","category":"Support","detail":"Wellbeing conversations · health resources","note":"Private, student-first support","contact":"wellbeing@campus.example","icon":"HeartPulse","color":"orange","initials":"WH"}'::jsonb),
  ('directory', 'faculty-computing', '{"id":"faculty-computing","name":"Faculty of Computing","category":"People","detail":"Department office · academic enquiries","note":"Office hours · Mon–Fri, 10:00 AM – 4:00 PM","contact":"computing@campus.example","icon":"GraduationCap","color":"lime","initials":"FC"}'::jsonb),
  ('directory', 'campus-dining', '{"id":"campus-dining","name":"Campus Dining","category":"Spaces","detail":"Daily menu · dietary information · feedback","note":"Today’s menu updated by the dining team","contact":"dining@campus.example","icon":"Utensils","color":"pink","initials":"CD"}'::jsonb),
  ('directory', 'career-studio', '{"id":"career-studio","name":"Career Studio","category":"People","detail":"Internships · CV reviews · career conversations","note":"Book an appointment with the student team","contact":"careers@campus.example","icon":"BriefcaseBusiness","color":"cyan","initials":"CS"}'::jsonb),
  ('deadline', 'graph-worksheet', '{"id":"graph-worksheet","course":"Data Structures","title":"Graph traversal worksheet","dayOffset":1,"dueTime":"5:00 PM","kind":"ASSIGNMENT"}'::jsonb),
  ('deadline', 'database-lab', '{"id":"database-lab","course":"Database Systems","title":"Submit lab queries","dayOffset":3,"dueTime":"11:59 PM","kind":"LAB"}'::jsonb),
  ('deadline', 'web-prototype', '{"id":"web-prototype","course":"Web Engineering","title":"Prototype review","dayOffset":5,"dueTime":"2:00 PM","kind":"REVIEW"}'::jsonb),
  ('class_update', 'lab-room-change', '{"id":"lab-room-change","category":"ROOM CHANGE","title":"Friday’s database lab is in Lab 3","body":"The session still starts at 1:30 PM. Use the north entrance while the main lab is being serviced.","time":"Today · 9:10 AM","author":"Class representative","icon":"Building2","color":"orange"}'::jsonb),
  ('class_update', 'project-check-in', '{"id":"project-check-in","category":"CLASS REMINDER","title":"Bring your project brief to Thursday’s tutorial","body":"We will use the first ten minutes to pair up for peer feedback. A draft is enough.","time":"Yesterday · 4:25 PM","author":"Class representative","icon":"BookOpen","color":"cyan"}'::jsonb)
on conflict (content_type, content_id) do nothing;
