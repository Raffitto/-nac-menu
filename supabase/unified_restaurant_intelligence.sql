-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- NAC Unified Restaurant Intelligence Platform
-- Review events, session attribution, daily snapshots, staff config, unified BI RPCs
-- Safe to re-run. Requires: menu_events, nac_business_day_* helpers, foodics tables (optional)

-- ---------------------------------------------------------------------------
-- review_events
-- ---------------------------------------------------------------------------
create table if not exists public.review_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in (
      'review_page_open',
      'review_generate',
      'review_copy',
      'review_google_click',
      'review_regenerate',
      'review_language_change'
    )
  ),
  branch_id text not null default 'khobar',
  employee_name text,
  employee_role text,
  review_session_id text not null,
  session_id text,
  language text,
  generated_text_length int,
  device_type text,
  user_agent text,
  source_url text,
  business_day_key date not null default (public.nac_business_day_key()),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_review_events_branch_day
  on public.review_events (branch_id, business_day_key desc);
create index if not exists idx_review_events_type_created
  on public.review_events (event_type, created_at desc);
create index if not exists idx_review_events_review_session
  on public.review_events (review_session_id);
create index if not exists idx_review_events_menu_session
  on public.review_events (session_id) where session_id is not null;
create index if not exists idx_review_events_created
  on public.review_events (created_at desc);

-- One page_open per review session (client should still dedupe)
create unique index if not exists uq_review_page_open_session
  on public.review_events (review_session_id)
  where event_type = 'review_page_open';

alter table public.review_events enable row level security;

drop policy if exists review_events_anon_insert on public.review_events;
drop policy if exists "anon_insert_review_events" on public.review_events;
drop policy if exists review_events_insert_anon on public.review_events;
drop policy if exists review_events_insert_authenticated on public.review_events;
create policy review_events_insert_anon on public.review_events
  for insert to anon
  with check (public.nac_normalize_branch_id(branch_id) = 'khobar');
create policy review_events_insert_authenticated on public.review_events
  for insert to authenticated
  with check (public.nac_menu_can_edit_branch(branch_id));

drop policy if exists review_events_auth_select on public.review_events;
create policy review_events_auth_select on public.review_events
  for select to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

grant insert on public.review_events to anon, authenticated;
grant select on public.review_events to authenticated;

create or replace function public.review_events_guest_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch text;
begin
  declare
    v_actor text := nullif(current_setting('role', true), '');
  begin
    if v_actor is null or v_actor = 'none' then
      v_actor := session_user;
    end if;
    if v_actor not in ('postgres', 'nac_restaurant_api') then
      if v_actor = 'anon' or coalesce(public.nac_auth_email(), '') = '' then
        new.branch_id := 'khobar';
      else
        new.branch_id := public.menu_analytics_caller_branch(null);
      end if;
    end if;
  end;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  new.branch_id := v_branch;
  if new.metadata is not null and jsonb_typeof(new.metadata) = 'object' then
    new.metadata := new.metadata
      - 'session_id'
      - 'menu_session_id'
      - 'sessionId'
      - 'guest_session_id'
      - 'raw_session_id'
      - 'linked_session_id';
  end if;
  new.session_id := public.menu_session_pseudonym(v_branch, new.session_id);
  return new;
end;
$$;

revoke all on function public.review_events_guest_row() from public;
drop trigger if exists review_events_guest_row on public.review_events;
create trigger review_events_guest_row
  before insert on public.review_events
  for each row
  execute function public.review_events_guest_row();

-- ---------------------------------------------------------------------------
-- review_session_links — lightweight menu ↔ review attribution
-- ---------------------------------------------------------------------------
create table if not exists public.review_session_links (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null default 'khobar',
  menu_session_id text not null,
  review_session_id text not null,
  employee_name text,
  employee_role text,
  attribution_confidence text not null default 'low'
    check (attribution_confidence in ('low', 'medium', 'high')),
  linked_session_id text generated always as (menu_session_id) stored,
  linked_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  unique (menu_session_id, review_session_id)
);

create index if not exists idx_review_links_branch on public.review_session_links (branch_id, linked_at desc);
create index if not exists idx_review_links_menu on public.review_session_links (menu_session_id);
create index if not exists idx_review_links_review on public.review_session_links (review_session_id);

alter table public.review_session_links enable row level security;

drop policy if exists review_links_anon_insert on public.review_session_links;
drop policy if exists review_links_auth_select on public.review_session_links;
drop policy if exists review_links_insert on public.review_session_links;
create policy review_links_insert on public.review_session_links
  for insert to anon, authenticated
  with check (
    menu_session_id ~ '^[0-9a-f]{64}$'
    and (
      (current_user = 'anon' and public.nac_normalize_branch_id(branch_id) = 'khobar')
      or (current_user = 'authenticated' and public.nac_menu_can_edit_branch(branch_id))
    )
  );

drop policy if exists review_links_select on public.review_session_links;
create policy review_links_select on public.review_session_links
  for select to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

grant insert on public.review_session_links to anon, authenticated;
grant select on public.review_session_links to authenticated;

-- ---------------------------------------------------------------------------
-- review_portal_staff — centralized staff / QR config
-- ---------------------------------------------------------------------------
create table if not exists public.review_portal_staff (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  employee_name text not null,
  role text not null default 'waiter',
  active boolean not null default true,
  url_slug text not null,
  qr_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, url_slug)
);

create index if not exists idx_review_staff_branch_active
  on public.review_portal_staff (branch_id, active);

alter table public.review_portal_staff enable row level security;

drop policy if exists review_staff_anon_read on public.review_portal_staff;
drop policy if exists review_staff_auth_all on public.review_portal_staff;
drop policy if exists review_staff_select on public.review_portal_staff;
drop policy if exists review_staff_insert on public.review_portal_staff;
drop policy if exists review_staff_update on public.review_portal_staff;
drop policy if exists review_staff_delete on public.review_portal_staff;

create policy review_staff_anon_read on public.review_portal_staff
  for select to anon
  using (active = true and public.nac_normalize_branch_id(branch_id) = 'khobar');

create policy review_staff_select on public.review_portal_staff
  for select to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

create policy review_staff_insert on public.review_portal_staff
  for insert to authenticated
  with check (public.nac_menu_can_edit_branch(branch_id));

create policy review_staff_update on public.review_portal_staff
  for update to authenticated
  using (public.nac_menu_can_edit_branch(branch_id))
  with check (public.nac_menu_can_edit_branch(branch_id));

create policy review_staff_delete on public.review_portal_staff
  for delete to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

revoke all on public.review_portal_staff from public;
grant select on public.review_portal_staff to anon;
grant select, insert, update, delete on public.review_portal_staff to authenticated;

-- Seed Khobar staff (idempotent)
insert into public.review_portal_staff (branch_id, employee_name, role, url_slug, qr_metadata)
values
  ('khobar', 'Default', 'reception', 'default', '{"label":"NAC Khobar"}'::jsonb)
on conflict (branch_id, url_slug) do nothing;

-- ---------------------------------------------------------------------------
-- daily_branch_snapshots
-- ---------------------------------------------------------------------------
create table if not exists public.daily_branch_snapshots (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  business_day_key date not null,
  snapshot jsonb not null default '{}'::jsonb,
  snapshot_created_at timestamptz not null default now(),
  unique (branch_id, business_day_key)
);

create index if not exists idx_daily_snapshots_branch_day
  on public.daily_branch_snapshots (branch_id, business_day_key desc);

alter table public.daily_branch_snapshots enable row level security;

drop policy if exists daily_snapshots_auth on public.daily_branch_snapshots;
create policy daily_snapshots_auth on public.daily_branch_snapshots
  for all to authenticated
  using (public.nac_menu_can_edit_branch(branch_id))
  with check (public.nac_menu_can_edit_branch(branch_id));

grant select, insert, update on public.daily_branch_snapshots to authenticated;

-- ---------------------------------------------------------------------------
-- get_review_intelligence
-- ---------------------------------------------------------------------------
create or replace function public.nac_menu_company_scope()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.nac_menu_staff_all_branches(), false);
$$;
revoke all on function public.nac_menu_company_scope() from public;

create or replace function public.get_review_intelligence(
  p_branch text default null,
  p_hours int default 24
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
begin
  return (
    select jsonb_build_object('branch', v_branch, 'events', count(*)::bigint)
    from public.review_events
    where branch_id = v_branch
  );
end;
$$;
revoke all on function public.get_review_intelligence(text, int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_review_intelligence(text, int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_review_intelligence(text, int) to authenticated';
  end if;
end
$naclock$;


-- ---------------------------------------------------------------------------
-- generate_daily_branch_snapshot
-- ---------------------------------------------------------------------------
create or replace function public.generate_daily_branch_snapshot(
  p_branch text,
  p_business_day_key date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
begin
  return jsonb_build_object('branch', v_branch, 'written', false);
end;
$$;
revoke all on function public.generate_daily_branch_snapshot(text, date) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.generate_daily_branch_snapshot(text, date) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.generate_daily_branch_snapshot(text, date) to authenticated';
  end if;
end
$naclock$;


-- ---------------------------------------------------------------------------
-- get_unified_business_day_summary
-- ---------------------------------------------------------------------------
create or replace function public.get_unified_business_day_summary(
  p_branch text default null,
  p_business_day_key date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
begin
  return jsonb_build_object('branch', v_branch, 'events', (
    select count(*)::bigint from public.menu_events where branch_id = v_branch
  ));
end;
$$;
revoke all on function public.get_unified_business_day_summary(text, date) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_unified_business_day_summary(text, date) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_unified_business_day_summary(text, date) to authenticated';
  end if;
end
$naclock$;


-- ---------------------------------------------------------------------------
-- get_branch_comparison — cross-branch intelligence
-- ---------------------------------------------------------------------------
create or replace function public.get_branch_comparison(p_hours int default 24)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.nac_auth_email(), '') = '' or not public.nac_menu_company_scope() then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('branch_id', branch_id, 'events', events) order by branch_id), '[]'::jsonb)
    from (
      select b.branch_id, count(m.id)::bigint as events
      from unnest(array['khobar', 'riyadh', 'jeddah']) as b(branch_id)
      left join public.menu_events m on m.branch_id = b.branch_id
      group by b.branch_id
    ) rows
  );
end;
$$;
revoke all on function public.get_branch_comparison(int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_branch_comparison(int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_branch_comparison(int) to authenticated';
  end if;
end
$naclock$;

