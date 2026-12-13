-- Branch-scope the legacy dashboard aggregates. Does not rewrite phase627–phase633.
-- A company-wide developer or CEO may read every branch. Every other caller
-- is limited to their own branch. Anonymous execute is revoked.

create or replace function public.get_dashboard_aggregates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_all boolean := false;
  v_branch text;
begin
  if coalesce(public.nac_auth_email(), '') = '' then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  v_all := public.nac_menu_staff_all_branches();
  if not v_all then
    v_branch := public.menu_analytics_caller_branch(null);
  end if;
  return (
    select jsonb_build_object(
      'branch_scope', case when v_all then 'all' else v_branch end,
      'total_events', count(*)::bigint,
      'total_sessions', count(distinct session_id) filter (
        where coalesce(trim(session_id), '') <> ''
      )::bigint,
      'by_event_type', coalesce((
        select jsonb_object_agg(event_type, cnt)
        from (
          select event_type, count(*)::bigint as cnt
          from public.menu_events
          where v_all or branch_id = v_branch
          group by event_type
        ) typed
      ), '{}'::jsonb)
    )
    from public.menu_events
    where v_all or branch_id = v_branch
  );
end;
$$;

create or replace function public.get_live_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_all boolean := false;
  v_branch text;
begin
  if coalesce(public.nac_auth_email(), '') = '' then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  v_all := public.nac_menu_staff_all_branches();
  if not v_all then
    v_branch := public.menu_analytics_caller_branch(null);
  end if;
  return (
    select jsonb_build_object(
      'branch_scope', case when v_all then 'all' else v_branch end,
      'active_sessions', count(distinct session_id) filter (
        where created_at > now() - interval '5 minutes'
          and coalesce(trim(session_id), '') <> ''
      )::bigint,
      'recent_items', coalesce((
        select jsonb_agg(jsonb_build_object('name', item_name_en, 'branch_id', branch_id) order by created_at desc)
        from (
          select item_name_en, branch_id, created_at
          from public.menu_events
          where (v_all or branch_id = v_branch)
            and event_type = 'item_open'
            and created_at > now() - interval '10 minutes'
          order by created_at desc
          limit 8
        ) recent
      ), '[]'::jsonb)
    )
    from public.menu_events
    where v_all or branch_id = v_branch
  );
end;
$$;

revoke all on function public.get_dashboard_aggregates() from public;
revoke all on function public.get_live_activity() from public;
do $$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on function public.get_dashboard_aggregates() from anon';
    execute 'revoke all on function public.get_live_activity() from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.get_dashboard_aggregates() to authenticated';
    execute 'grant execute on function public.get_live_activity() to authenticated';
  end if;
end $$;
