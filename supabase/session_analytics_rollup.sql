-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- Fast Session Analytics for This Month / All branches — daily rollup (safe to re-run)

create table if not exists public.menu_events_daily_rollup (
  day_key date not null,
  branch_id text not null default 'unknown',
  language text not null default 'unknown',
  event_type text not null default 'unknown',
  role_key text not null default 'waiter',
  shift_bucket text not null default 'late',
  is_weekend boolean not null default false,
  event_count bigint not null default 0,
  session_ids bigint not null default 0,
  primary key (day_key, branch_id, language, event_type, role_key, shift_bucket, is_weekend)
);

create index if not exists idx_menu_events_daily_rollup_day
  on public.menu_events_daily_rollup (day_key desc);

create index if not exists idx_menu_events_daily_rollup_branch_day
  on public.menu_events_daily_rollup (branch_id, day_key desc);

-- Refresh last N days from menu_events (run after large imports or nightly)
create or replace function public.refresh_menu_events_daily_rollup(p_days int default 45)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_since date;
  v_rows bigint;
begin
  if session_user in ('anon', 'authenticated') or coalesce(public.nac_auth_email(), '') <> '' then
    raise exception 'refresh_forbidden' using errcode = '42501';
  end if;
  v_since := (current_date at time zone 'Asia/Riyadh')::date - greatest(coalesce(p_days, 45), 1);

  delete from public.menu_events_daily_rollup
  where day_key >= v_since;

  insert into public.menu_events_daily_rollup (
    day_key, branch_id, language, event_type, role_key, shift_bucket, is_weekend,
    event_count, session_ids
  )
  select
    (m.created_at at time zone 'Asia/Riyadh')::date,
    coalesce(nullif(trim(m.branch_id), ''), 'unknown'),
    coalesce(nullif(trim(m.language), ''), 'unknown'),
    coalesce(m.event_type, 'unknown'),
    public.nac_resolved_role(m.employee_role, m.metadata),
    public.nac_shift_bucket(m.created_at),
    public.nac_is_weekend_riyadh(m.created_at),
    count(*)::bigint,
    count(distinct m.session_id) filter (where coalesce(trim(m.session_id), '') <> '')::bigint
  from public.menu_events m
  where (m.created_at at time zone 'Asia/Riyadh')::date >= v_since
  group by 1, 2, 3, 4, 5, 6, 7;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke all on function public.refresh_menu_events_daily_rollup(int) from public;
do $refreshlock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.refresh_menu_events_daily_rollup(int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'revoke all on function public.refresh_menu_events_daily_rollup(int) from authenticated';
  end if;
  if to_regrole('nac_restaurant_api') is not null then
    execute 'grant execute on function public.refresh_menu_events_daily_rollup(int) to nac_restaurant_api';
  end if;
end
$refreshlock$;

-- Lightweight feed — bounded index scan only
create or replace function public.get_session_analytics_feed(
  p_branch text default null,
  p_hours int default 24,
  p_limit int default 45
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
  return coalesce((
    select jsonb_agg(row_to_json(f)::jsonb order by f.created_at desc)
    from (
      select id, created_at, event_type, language, category_id, item_name_en, item_name_ar,
        search_query, add_on_name, branch_id,
        case
          when jsonb_typeof(metadata) = 'object' then metadata
            - 'session_id' - 'menu_session_id' - 'sessionId'
            - 'guest_session_id' - 'raw_session_id' - 'linked_session_id'
          else null
        end as metadata,
        employee_role
      from public.menu_events
      where branch_id = v_branch
      order by created_at desc
      limit least(greatest(coalesce(p_limit, 45), 1), 50)
    ) f
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.get_session_analytics_feed(text, int, int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_session_analytics_feed(text, int, int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_session_analytics_feed(text, int, int) to authenticated';
  end if;
end
$naclock$;

-- Summary from rollup for month / long ranges (no raw menu_events scan)
create or replace function public.get_session_analytics_from_rollup(p_branch text default null, p_hours int default 999, p_language text default 'all', p_event_type text default 'all', p_shift text default 'all', p_day_type text default 'all', p_role text default 'all')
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
    return public.menu_analytics_branch_counts(v_branch, p_hours, 'all', 'all', 'all', 'all', 'all');
  end if;
  return (
    select jsonb_build_object(
      'branch', v_branch,
      'total_events', count(*)::bigint,
      'total_sessions', count(distinct session_id) filter (
        where coalesce(trim(session_id), '') <> ''
      )::bigint
    )
    from public.menu_events
    where branch_id = v_branch
  );
end;
$$;
revoke all on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) to authenticated';
  end if;
end
$naclock$;
