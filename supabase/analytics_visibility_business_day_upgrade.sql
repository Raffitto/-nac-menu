-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- NAC Menu OS: visibility-native get_bi_dashboard + business day (03:00 Asia/Riyadh)
-- Safe to re-run. No table drops. Run in Supabase SQL Editor after analytics_dashboard_setup.sql

-- ---------------------------------------------------------------------------
-- Business day helpers (operational day ≠ calendar midnight)
-- ---------------------------------------------------------------------------
create or replace function public.nac_business_day_key(ts timestamptz default now())
returns date
language sql
stable
as $$
  select case
    when (ts at time zone 'Asia/Riyadh')::time < time '03:00:00'
    then ((ts at time zone 'Asia/Riyadh')::date - interval '1 day')::date
    else (ts at time zone 'Asia/Riyadh')::date
  end;
$$;

create or replace function public.nac_business_day_start(ts timestamptz default now())
returns timestamptz
language sql
stable
as $$
  select (public.nac_business_day_key(ts)::timestamp + time '03:00:00') at time zone 'Asia/Riyadh';
$$;

create or replace function public.nac_business_day_end(ts timestamptz default now())
returns timestamptz
language sql
stable
as $$
  select public.nac_business_day_start(ts) + interval '1 day' - interval '1 second';
$$;

create or replace function public.nac_calendar_month_start(ts timestamptz default now())
returns timestamptz
language sql
stable
as $$
  select (
    date_trunc('month', ts at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh'
  );
$$;

create or replace function public.nac_filter_since(p_hours int, ts timestamptz default now())
returns timestamptz
language sql
stable
as $$
  select case
    when coalesce(p_hours, 0) = 0 then null::timestamptz
    when p_hours = 24 then public.nac_business_day_start(ts)
    when p_hours = 168 then public.nac_business_day_start(ts - interval '6 days')
    when p_hours in (999, 720) then public.nac_calendar_month_start(ts)
    else ts - make_interval(hours => greatest(p_hours, 1))
  end;
$$;

-- ---------------------------------------------------------------------------
-- Visibility stats view
-- ---------------------------------------------------------------------------
drop view if exists public.menu_item_visibility_stats;
create view public.menu_item_visibility_stats
with (security_invoker = true) as
select
  branch_id,
  item_name_en as name,
  count(*) filter (where event_type = 'item_impression') as impressions,
  count(*) filter (where event_type = 'item_open') as modal_opens,
  count(distinct session_id) filter (where event_type = 'item_impression') as impression_sessions,
  coalesce(sum((metadata->>'visible_duration_ms')::numeric) filter (where event_type = 'item_impression_end'), 0)::bigint as visible_duration_ms
from public.menu_events
where coalesce(trim(item_name_en), '') <> ''
group by branch_id, item_name_en;

revoke all on public.menu_item_visibility_stats from public;
do $visgrant$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on public.menu_item_visibility_stats from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant select on public.menu_item_visibility_stats to authenticated';
  end if;
end
$visgrant$;

-- ---------------------------------------------------------------------------
-- get_bi_dashboard — impressions native + business day filtering
-- ---------------------------------------------------------------------------
create or replace function public.get_bi_dashboard(p_branch text default null, p_hours int default 0)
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
revoke all on function public.get_bi_dashboard(text, int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_bi_dashboard(text, int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_bi_dashboard(text, int) to authenticated';
  end if;
end
$naclock$;
