-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- Session Analytics: RPC-first aggregates + indexes (safe to re-run)
-- Run in Supabase SQL Editor after menu_events_employee_role.sql

-- ---------------------------------------------------------------------------
-- Helpers: shift / weekend / role (Asia/Riyadh)
-- ---------------------------------------------------------------------------
create or replace function public.nac_shift_bucket(ts timestamptz)
returns text
language sql
stable
as $$
  select case
    when h >= 5 and h < 12 then 'am'
    when h >= 12 and h < 17 then 'pm'
    else 'late'
  end
  from (
    select extract(hour from ts at time zone 'Asia/Riyadh')::int as h
  ) x;
$$;

create or replace function public.nac_is_weekend_riyadh(ts timestamptz)
returns boolean
language sql
stable
as $$
  select extract(dow from ts at time zone 'Asia/Riyadh')::int in (5, 6);
$$;

create or replace function public.nac_resolved_role(p_role text, p_meta jsonb)
returns text
language sql
immutable
as $$
  select lower(coalesce(
    nullif(trim(p_role), ''),
    nullif(trim(p_meta->>'employee_role'), ''),
    nullif(trim(p_meta->>'role'), ''),
    'waiter'
  ));
$$;

create or replace function public.nac_role_matches(p_filter text, p_role text, p_meta jsonb)
returns boolean
language sql
stable
as $$
  select
    coalesce(p_filter, 'all') = 'all'
    or public.nac_resolved_role(p_role, p_meta) = lower(trim(p_filter))
    or (
      lower(trim(p_filter)) = 'receptionist'
      and public.nac_resolved_role(p_role, p_meta) like '%recept%'
    )
    or (
      lower(trim(p_filter)) = 'waiter'
      and public.nac_resolved_role(p_role, p_meta) like '%wait%'
    )
    or (
      lower(trim(p_filter)) in ('rm', 'manager')
      and (
        public.nac_resolved_role(p_role, p_meta) like '%manager%'
        or public.nac_resolved_role(p_role, p_meta) = 'rm'
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- Indexes (created_at, branch, language, event_type, role, session)
-- ---------------------------------------------------------------------------
create index if not exists idx_menu_events_created_at_desc
  on public.menu_events (created_at desc);

create index if not exists idx_menu_events_branch_created
  on public.menu_events (branch_id, created_at desc);

create index if not exists idx_menu_events_event_created
  on public.menu_events (event_type, created_at desc);

create index if not exists idx_menu_events_branch_event_created
  on public.menu_events (branch_id, event_type, created_at desc)
  where branch_id is not null;

create index if not exists idx_menu_events_session_id
  on public.menu_events (session_id)
  where coalesce(trim(session_id), '') <> '';

create index if not exists idx_menu_events_language_created
  on public.menu_events (language, created_at desc)
  where language is not null;

create index if not exists idx_menu_events_employee_role_created
  on public.menu_events (employee_role, created_at desc)
  where employee_role is not null;

create index if not exists idx_menu_events_branch_lang_created
  on public.menu_events (branch_id, language, created_at desc);

analyze public.menu_events;

-- ---------------------------------------------------------------------------
-- get_session_analytics — filtered aggregates in SQL (no client row scans)
-- ---------------------------------------------------------------------------
create or replace function public.get_session_analytics(
  p_branch text default null,
  p_hours int default 24,
  p_language text default 'all',
  p_event_type text default 'all',
  p_shift text default 'all',
  p_day_type text default 'all',
  p_role text default 'all',
  p_feed_limit int default 45,
  p_light boolean default null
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
  if to_regprocedure('public.menu_analytics_branch_counts(text, integer, text, text, text, text, text)') is not null then
    return public.menu_analytics_branch_counts(v_branch, p_hours, p_language, p_event_type, p_shift, p_day_type, p_role);
  end if;
  return (
    select jsonb_build_object(
      'branch', v_branch,
      'total_events', count(*)::bigint,
      'total_sessions', count(distinct session_id) filter (where coalesce(trim(session_id), '') <> '')::bigint
    )
    from public.menu_events
    where branch_id = v_branch
  );
end;
$$;
revoke all on function public.get_session_analytics(text, int, text, text, text, text, text, int, boolean) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_session_analytics(text, int, text, text, text, text, text, int, boolean) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_session_analytics(text, int, text, text, text, text, text, int, boolean) to authenticated';
  end if;
end
$naclock$;
