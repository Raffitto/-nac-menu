-- Stop security-definer menu analytics from bypassing menu_events branch RLS.
-- Does not rewrite phase627–phase630. Guest session ids are stored only as a
-- branch-scoped hash so session counts stay meaningful without the raw id.

create extension if not exists pgcrypto;

create or replace function public.menu_events_scope_branch(p_branch text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.nac_normalize_branch_id(p_branch);
begin
  if coalesce(public.nac_auth_email(), '') = '' then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  if v_branch is null then
    if public.nac_menu_staff_all_branches() then
      return null;
    end if;
    v_branch := public.nac_normalize_branch_id(public.nac_menu_staff_branch());
    if v_branch is null then
      raise exception 'branch_forbidden' using errcode = '42501';
    end if;
    return v_branch;
  end if;
  if not public.nac_menu_can_edit_branch(v_branch) then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  return v_branch;
end;
$$;

revoke all on function public.menu_events_scope_branch(text) from public;
do $$
begin
  if to_regrole('anon') is not null then
    execute 'revoke execute on function public.menu_events_scope_branch(text) from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'revoke execute on function public.menu_events_scope_branch(text) from authenticated';
  end if;
end $$;

create or replace function public.menu_events_guest_row()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user = 'anon' then
    if coalesce(trim(new.session_id), '') <> '' then
      new.session_id := encode(digest('khobar:' || trim(new.session_id), 'sha256'), 'hex');
    else
      new.session_id := null;
    end if;
    new.branch_id := 'khobar';
    new.metadata := null;
    new.employee_role := null;
  end if;
  return new;
end;
$$;

revoke all on function public.menu_events_guest_row() from public;
do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
  end if;
end $$;

drop policy if exists menu_events_insert_anon on public.menu_events;
do $$
begin
  if to_regrole('anon') is not null then
    execute $pol$
      create policy menu_events_insert_anon
        on public.menu_events
        for insert
        to anon
        with check (
          public.nac_normalize_branch_id(branch_id) = 'khobar'
          and metadata is null
          and employee_role is null
          and (session_id is null or session_id ~ '^[0-9a-f]{64}$')
        )
    $pol$;
  end if;
end $$;

do $wrap$
declare
  sig text;
  unscoped text;
  readers text[] := array[
    'public.get_dashboard_aggregates()',
    'public.get_live_activity()',
    'public.get_session_analytics(text, int, text, text, text, text, text, int, boolean)',
    'public.get_session_analytics_feed(text, int, int)',
    'public.get_branch_comparison(int)',
    'public.get_branch_comparison_from_rollup(int)',
    'public.refresh_menu_events_daily_rollup(int)'
  ];
begin
  foreach sig in array readers loop
    if to_regprocedure(sig) is null then
      continue;
    end if;
    execute format('revoke all on function %s from public', to_regprocedure(sig));
    if to_regrole('anon') is not null then
      execute format('revoke execute on function %s from anon', to_regprocedure(sig));
    end if;
    if to_regrole('authenticated') is not null then
      execute format('revoke execute on function %s from authenticated', to_regprocedure(sig));
    end if;
  end loop;

  if to_regprocedure('public.get_bi_dashboard(text, int)') is not null
     and to_regprocedure('public.get_bi_dashboard_unscoped(text, int)') is null then
    alter function public.get_bi_dashboard(text, int) rename to get_bi_dashboard_unscoped;
  end if;
  if to_regprocedure('public.get_bi_dashboard_from_rollup(text, int)') is not null
     and to_regprocedure('public.get_bi_dashboard_from_rollup_unscoped(text, int)') is null then
    alter function public.get_bi_dashboard_from_rollup(text, int) rename to get_bi_dashboard_from_rollup_unscoped;
  end if;
  if to_regprocedure('public.get_session_analytics_from_rollup(text, int, text, text, text, text, text)') is not null
     and to_regprocedure('public.get_session_analytics_from_rollup_unscoped(text, int, text, text, text, text, text)') is null then
    alter function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text)
      rename to get_session_analytics_from_rollup_unscoped;
  end if;
end
$wrap$;

do $grant$
begin
  if to_regprocedure('public.get_bi_dashboard_unscoped(text, int)') is not null then
    execute $fn$
      create or replace function public.get_bi_dashboard(p_branch text default null, p_hours int default 0)
      returns jsonb
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select public.get_bi_dashboard_unscoped(public.menu_events_scope_branch(p_branch), p_hours);
      $body$
    $fn$;
    execute 'revoke all on function public.get_bi_dashboard_unscoped(text, int) from public';
    execute 'revoke all on function public.get_bi_dashboard(text, int) from public';
    if to_regrole('anon') is not null then
      execute 'revoke execute on function public.get_bi_dashboard_unscoped(text, int) from anon';
      execute 'revoke execute on function public.get_bi_dashboard(text, int) from anon';
    end if;
    if to_regrole('authenticated') is not null then
      execute 'revoke execute on function public.get_bi_dashboard_unscoped(text, int) from authenticated';
      execute 'grant execute on function public.get_bi_dashboard(text, int) to authenticated';
    end if;
  end if;

  if to_regprocedure('public.get_bi_dashboard_from_rollup_unscoped(text, int)') is not null then
    execute $fn$
      create or replace function public.get_bi_dashboard_from_rollup(p_branch text default null, p_hours int default 999)
      returns jsonb
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select public.get_bi_dashboard_from_rollup_unscoped(public.menu_events_scope_branch(p_branch), p_hours);
      $body$
    $fn$;
    execute 'revoke all on function public.get_bi_dashboard_from_rollup_unscoped(text, int) from public';
    execute 'revoke all on function public.get_bi_dashboard_from_rollup(text, int) from public';
    if to_regrole('anon') is not null then
      execute 'revoke execute on function public.get_bi_dashboard_from_rollup_unscoped(text, int) from anon';
      execute 'revoke execute on function public.get_bi_dashboard_from_rollup(text, int) from anon';
    end if;
    if to_regrole('authenticated') is not null then
      execute 'revoke execute on function public.get_bi_dashboard_from_rollup_unscoped(text, int) from authenticated';
      execute 'grant execute on function public.get_bi_dashboard_from_rollup(text, int) to authenticated';
    end if;
  end if;

  if to_regprocedure('public.get_session_analytics_from_rollup_unscoped(text, int, text, text, text, text, text)') is not null then
    execute $fn$
      create or replace function public.get_session_analytics_from_rollup(
        p_branch text default null,
        p_hours int default 999,
        p_language text default 'all',
        p_event_type text default 'all',
        p_shift text default 'all',
        p_day_type text default 'all',
        p_role text default 'all'
      )
      returns jsonb
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select public.get_session_analytics_from_rollup_unscoped(
          public.menu_events_scope_branch(p_branch),
          p_hours, p_language, p_event_type, p_shift, p_day_type, p_role
        );
      $body$
    $fn$;
    execute 'revoke all on function public.get_session_analytics_from_rollup_unscoped(text, int, text, text, text, text, text) from public';
    execute 'revoke all on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) from public';
    if to_regrole('anon') is not null then
      execute 'revoke execute on function public.get_session_analytics_from_rollup_unscoped(text, int, text, text, text, text, text) from anon';
      execute 'revoke execute on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) from anon';
    end if;
    if to_regrole('authenticated') is not null then
      execute 'revoke execute on function public.get_session_analytics_from_rollup_unscoped(text, int, text, text, text, text, text) from authenticated';
      execute 'grant execute on function public.get_session_analytics_from_rollup(text, int, text, text, text, text, text) to authenticated';
    end if;
  end if;
end
$grant$;
