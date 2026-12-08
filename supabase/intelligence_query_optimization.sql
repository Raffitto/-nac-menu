-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- Intelligence query optimization — run in Supabase SQL Editor
-- Fixes statement timeouts on 7D / This Month (p_hours 168 / 999)

-- ---------------------------------------------------------------------------
-- review_events indexes
-- ---------------------------------------------------------------------------
create index if not exists idx_review_events_created_at_desc
  on public.review_events (created_at desc);

create index if not exists idx_review_events_branch_created
  on public.review_events (branch_id, created_at desc);

create index if not exists idx_review_events_event_created
  on public.review_events (event_type, created_at desc);

create index if not exists idx_review_events_branch_event_created
  on public.review_events (branch_id, event_type, created_at desc);

create index if not exists idx_review_events_employee_created
  on public.review_events (employee_name, created_at desc)
  where coalesce(trim(employee_name), '') <> '';

-- ---------------------------------------------------------------------------
-- Fast BI dashboard from daily rollup (7D / month — no full menu_events scan)
-- ---------------------------------------------------------------------------
create or replace function public.get_bi_dashboard_from_rollup(p_branch text default null, p_hours int default 999)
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
revoke all on function public.get_bi_dashboard_from_rollup(text, int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_bi_dashboard_from_rollup(text, int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_bi_dashboard_from_rollup(text, int) to authenticated';
  end if;
end
$naclock$;

-- Client calls get_bi_dashboard_from_rollup when p_hours >= 168 (keeps existing get_bi_dashboard for Today).

-- ---------------------------------------------------------------------------
-- Branch comparison — rollup for long ranges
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

create or replace function public.get_branch_comparison_from_rollup(p_hours int default 999)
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
revoke all on function public.get_branch_comparison_from_rollup(int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_branch_comparison_from_rollup(int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_branch_comparison_from_rollup(int) to authenticated';
  end if;
end
$naclock$;

-- ---------------------------------------------------------------------------
-- Review events — server-side summary (no 5k row client fetch)
-- ---------------------------------------------------------------------------
create or replace function public.get_review_events_summary(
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
    select jsonb_build_object(
      'branch', v_branch,
      'events', count(*)::bigint
    )
    from public.review_events
    where branch_id = v_branch
  );
end;
$$;
revoke all on function public.get_review_events_summary(text, int) from public;
do $naclock$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_review_events_summary(text, int) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_review_events_summary(text, int) to authenticated';
  end if;
end
$naclock$;

analyze public.menu_events;
analyze public.review_events;
analyze public.menu_events_daily_rollup;
