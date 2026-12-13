-- Final menu-analytics guard. Apply after every file that creates
-- get_bi_dashboard, get_bi_dashboard_from_rollup, get_session_analytics_from_rollup,
-- get_session_analytics_feed, or get_branch_comparison. Does not edit phase631.
--
-- An omitted branch is the caller's own branch. It is never every branch.
-- A company-wide developer or CEO may still call get_branch_comparison.
-- Session counts that this step publishes are distinct stored session identifiers
-- in that one branch. New writes store a branch-scoped SHA-256, not the raw id.
-- bounce_sessions, deep_sessions, returning_sessions, and today_unique_sessions
-- are omitted: the daily rollup cannot count them without a session-grain design.

create extension if not exists pgcrypto;

create or replace function public.menu_analytics_caller_branch(p_branch text)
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

create or replace function public.menu_events_scope_branch(p_branch text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.menu_analytics_caller_branch(p_branch);
$$;

revoke all on function public.menu_analytics_caller_branch(text) from public;
revoke all on function public.menu_events_scope_branch(text) from public;

create or replace function public.menu_events_guest_row()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch text;
begin
  if current_user = 'anon' then
    new.branch_id := 'khobar';
    new.metadata := null;
    new.employee_role := null;
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  if coalesce(trim(new.session_id), '') = '' then
    new.session_id := null;
  elsif new.session_id !~ '^[0-9a-f]{64}$' then
    new.session_id := encode(digest(v_branch || ':' || trim(new.session_id), 'sha256'), 'hex');
  end if;
  return new;
end;
$$;

revoke all on function public.menu_events_guest_row() from public;
drop trigger if exists menu_events_guest_row on public.menu_events;
create trigger menu_events_guest_row
  before insert or update on public.menu_events
  for each row
  execute function public.menu_events_guest_row();

drop policy if exists "authenticated_select_menu_events" on public.menu_events;
drop policy if exists "menu_events_insert_anon_authenticated" on public.menu_events;
drop policy if exists menu_events_insert_anon on public.menu_events;
drop policy if exists menu_events_insert_authenticated on public.menu_events;

do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
    execute 'grant insert on table public.menu_events to anon';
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
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to authenticated';
    execute 'grant select, insert on table public.menu_events to authenticated';
    execute $pol$
      create policy menu_events_insert_authenticated
        on public.menu_events
        for insert
        to authenticated
        with check (
          public.nac_menu_can_edit_branch(branch_id)
          and (session_id is null or session_id ~ '^[0-9a-f]{64}$')
        )
    $pol$;
  end if;
end $$;

create or replace function public.review_session_links_guard()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch text;
begin
  if to_regclass('public.review_session_links') is null then
    return new;
  end if;
  if current_user = 'anon' then
    new.branch_id := 'khobar';
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  new.branch_id := v_branch;
  if coalesce(trim(new.menu_session_id), '') <> '' and new.menu_session_id !~ '^[0-9a-f]{64}$' then
    new.menu_session_id := encode(digest(v_branch || ':' || trim(new.menu_session_id), 'sha256'), 'hex');
  end if;
  return new;
end;
$$;

revoke all on function public.review_session_links_guard() from public;

do $$
begin
  if to_regclass('public.review_session_links') is null then
    return;
  end if;
  drop trigger if exists review_session_links_guard on public.review_session_links;
  create trigger review_session_links_guard
    before insert or update on public.review_session_links
    for each row
    execute function public.review_session_links_guard();
  drop policy if exists review_links_anon_insert on public.review_session_links;
  drop policy if exists review_links_auth_select on public.review_session_links;
  drop policy if exists review_links_insert on public.review_session_links;
  drop policy if exists review_links_select on public.review_session_links;
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.review_session_links_guard() to anon';
    execute 'grant insert on table public.review_session_links to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.review_session_links_guard() to authenticated';
    execute 'grant select, insert on table public.review_session_links to authenticated';
  end if;
  execute $pol$
    create policy review_links_insert
      on public.review_session_links
      for insert
      to anon, authenticated
      with check (
        menu_session_id ~ '^[0-9a-f]{64}$'
        and (
          (current_user = 'anon' and public.nac_normalize_branch_id(branch_id) = 'khobar')
          or (current_user = 'authenticated' and public.nac_menu_can_edit_branch(branch_id))
        )
      )
  $pol$;
  execute $pol$
    create policy review_links_select
      on public.review_session_links
      for select
      to authenticated
      using (public.nac_menu_can_edit_branch(branch_id))
  $pol$;
end $$;

do $keep$
declare
  def text;
begin
  if to_regprocedure('public.get_bi_dashboard(text, integer)') is not null then
    def := pg_get_functiondef('public.get_bi_dashboard(text, integer)'::regprocedure);
    if position('menu_analytics_caller_branch' in def) = 0
       and position('get_bi_dashboard_unscoped' in def) = 0 then
      drop function if exists public.get_bi_dashboard_unscoped(text, integer);
      alter function public.get_bi_dashboard(text, integer) rename to get_bi_dashboard_unscoped;
    end if;
  end if;
  if to_regprocedure('public.get_session_analytics_feed(text, integer, integer)') is not null then
    def := pg_get_functiondef('public.get_session_analytics_feed(text, integer, integer)'::regprocedure);
    if position('menu_analytics_caller_branch' in def) = 0
       and position('get_session_analytics_feed_unscoped' in def) = 0 then
      drop function if exists public.get_session_analytics_feed_unscoped(text, integer, integer);
      alter function public.get_session_analytics_feed(text, integer, integer) rename to get_session_analytics_feed_unscoped;
    end if;
  end if;
  if to_regprocedure('public.get_branch_comparison(integer)') is not null then
    def := pg_get_functiondef('public.get_branch_comparison(integer)'::regprocedure);
    if position('nac_menu_staff_all_branches' in def) = 0
       and position('get_branch_comparison_unscoped' in def) = 0 then
      drop function if exists public.get_branch_comparison_unscoped(integer);
      alter function public.get_branch_comparison(integer) rename to get_branch_comparison_unscoped;
    end if;
  end if;
end
$keep$;

create or replace function public.get_bi_dashboard(
  p_branch text default null,
  p_hours int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
  v_body jsonb;
  v_today bigint;
  v_start timestamptz;
  v_end timestamptz;
begin
  if to_regprocedure('public.get_bi_dashboard_unscoped(text, integer)') is null then
    raise exception 'analytics_body_missing' using errcode = 'P0001';
  end if;
  v_body := public.get_bi_dashboard_unscoped(v_branch, p_hours);
  if to_regprocedure('public.nac_business_day_start()') is not null then
    v_start := public.nac_business_day_start();
  else
    v_start := date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  end if;
  v_end := v_start + interval '1 day';
  select count(distinct session_id)::bigint into v_today
  from public.menu_events
  where branch_id = v_branch
    and event_type = 'qr_session_start'
    and created_at >= v_start
    and created_at < v_end
    and coalesce(trim(session_id), '') <> '';
  return jsonb_set(coalesce(v_body, '{}'::jsonb), '{today_qr_sessions}', to_jsonb(coalesce(v_today, 0)), true)
    || jsonb_build_object(
      'session_count_note',
      'today_qr_sessions is the distinct session-hash count for qr_session_start on the current business day in the authorized branch.'
    );
end;
$$;

create or replace function public.menu_analytics_branch_counts(
  p_branch text,
  p_hours int,
  p_language text default 'all',
  p_event_type text default 'all',
  p_shift text default 'all',
  p_day_type text default 'all',
  p_role text default 'all'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_language text := lower(trim(coalesce(p_language, 'all')));
  v_event text := coalesce(p_event_type, 'all');
  v_shift text := lower(trim(coalesce(p_shift, 'all')));
  v_day text := lower(trim(coalesce(p_day_type, 'all')));
  v_role text := lower(trim(coalesce(p_role, 'all')));
  v_row record;
begin
  if v_shift <> 'all' and to_regprocedure('public.nac_shift_bucket(timestamptz)') is null then
    raise exception 'session_filter_unavailable' using errcode = 'P0001';
  end if;
  if v_day <> 'all' and to_regprocedure('public.nac_is_weekend_riyadh(timestamptz)') is null then
    raise exception 'session_filter_unavailable' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.nac_filter_since(integer, timestamptz)') is not null then
    v_since := public.nac_filter_since(p_hours);
  elsif coalesce(p_hours, 0) = 0 then
    v_since := null;
  else
    v_since := now() - make_interval(hours => greatest(p_hours, 1));
  end if;
  if to_regprocedure('public.nac_business_day_start()') is not null then
    v_start := public.nac_business_day_start();
  else
    v_start := date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  end if;
  v_end := v_start + interval '1 day';

  if v_shift = 'all' and v_day = 'all' then
    select
      count(*)::bigint as total_events,
      count(distinct session_id) filter (where coalesce(trim(session_id), '') <> '')::bigint as total_sessions,
      count(distinct session_id) filter (
        where event_type = 'qr_session_start'
          and coalesce(trim(session_id), '') <> ''
          and created_at >= v_start
          and created_at < v_end
          and (v_since is null or created_at >= v_since)
      )::bigint as today_qr_sessions,
      count(distinct session_id) filter (
        where event_type = 'qr_session_start' and coalesce(trim(session_id), '') <> ''
      )::bigint as qr_scans,
      count(distinct session_id) filter (
        where event_type in ('category_open', 'menu_tab_open', 'section_open')
          and coalesce(trim(session_id), '') <> ''
      )::bigint as category_opens,
      count(distinct session_id) filter (
        where event_type = 'item_open' and coalesce(trim(session_id), '') <> ''
      )::bigint as item_opens,
      count(distinct session_id) filter (
        where event_type = 'item_impression' and coalesce(trim(session_id), '') <> ''
      )::bigint as item_impressions,
      count(distinct session_id) filter (
        where event_type = 'add_on_click' and coalesce(trim(session_id), '') <> ''
      )::bigint as addon_clicks,
      count(distinct session_id) filter (
        where event_type = 'time_spent' and coalesce(trim(session_id), '') <> ''
      )::bigint as time_spent,
      count(distinct session_id) filter (
        where event_type = 'menu_exit' and coalesce(trim(session_id), '') <> ''
      )::bigint as exits,
      coalesce((
        select jsonb_object_agg(event_type, cnt)
        from (
          select event_type, count(*)::bigint as cnt
          from public.menu_events
          where branch_id = p_branch
            and (v_since is null or created_at >= v_since)
            and created_at <= now()
            and (v_language = 'all' or lower(trim(coalesce(language, ''))) = v_language)
            and (v_event = 'all' or event_type = v_event)
            and (v_role = 'all' or lower(trim(coalesce(employee_role, ''))) = v_role)
          group by event_type
        ) typed
      ), '{}'::jsonb) as by_event_type
    into v_row
    from public.menu_events
    where branch_id = p_branch
      and (v_since is null or created_at >= v_since)
      and created_at <= now()
      and (v_language = 'all' or lower(trim(coalesce(language, ''))) = v_language)
      and (v_event = 'all' or event_type = v_event)
      and (v_role = 'all' or lower(trim(coalesce(employee_role, ''))) = v_role);
  else
    select
      count(*)::bigint as total_events,
      count(distinct session_id) filter (where coalesce(trim(session_id), '') <> '')::bigint as total_sessions,
      count(distinct session_id) filter (
        where event_type = 'qr_session_start'
          and coalesce(trim(session_id), '') <> ''
          and created_at >= v_start
          and created_at < v_end
          and (v_since is null or created_at >= v_since)
      )::bigint as today_qr_sessions,
      count(distinct session_id) filter (
        where event_type = 'qr_session_start' and coalesce(trim(session_id), '') <> ''
      )::bigint as qr_scans,
      count(distinct session_id) filter (
        where event_type in ('category_open', 'menu_tab_open', 'section_open')
          and coalesce(trim(session_id), '') <> ''
      )::bigint as category_opens,
      count(distinct session_id) filter (
        where event_type = 'item_open' and coalesce(trim(session_id), '') <> ''
      )::bigint as item_opens,
      count(distinct session_id) filter (
        where event_type = 'item_impression' and coalesce(trim(session_id), '') <> ''
      )::bigint as item_impressions,
      count(distinct session_id) filter (
        where event_type = 'add_on_click' and coalesce(trim(session_id), '') <> ''
      )::bigint as addon_clicks,
      count(distinct session_id) filter (
        where event_type = 'time_spent' and coalesce(trim(session_id), '') <> ''
      )::bigint as time_spent,
      count(distinct session_id) filter (
        where event_type = 'menu_exit' and coalesce(trim(session_id), '') <> ''
      )::bigint as exits,
      coalesce((
        select jsonb_object_agg(event_type, cnt)
        from (
          select event_type, count(*)::bigint as cnt
          from public.menu_events
          where branch_id = p_branch
            and (v_since is null or created_at >= v_since)
            and created_at <= now()
            and (v_language = 'all' or lower(trim(coalesce(language, ''))) = v_language)
            and (v_event = 'all' or event_type = v_event)
            and (v_role = 'all' or lower(trim(coalesce(employee_role, ''))) = v_role)
            and (v_shift = 'all' or public.nac_shift_bucket(created_at) = v_shift)
            and (
              v_day = 'all'
              or (v_day = 'weekend' and public.nac_is_weekend_riyadh(created_at))
              or (v_day = 'weekday' and not public.nac_is_weekend_riyadh(created_at))
            )
          group by event_type
        ) typed
      ), '{}'::jsonb) as by_event_type
    into v_row
    from public.menu_events
    where branch_id = p_branch
      and (v_since is null or created_at >= v_since)
      and created_at <= now()
      and (v_language = 'all' or lower(trim(coalesce(language, ''))) = v_language)
      and (v_event = 'all' or event_type = v_event)
      and (v_role = 'all' or lower(trim(coalesce(employee_role, ''))) = v_role)
      and (v_shift = 'all' or public.nac_shift_bucket(created_at) = v_shift)
      and (
        v_day = 'all'
        or (v_day = 'weekend' and public.nac_is_weekend_riyadh(created_at))
        or (v_day = 'weekday' and not public.nac_is_weekend_riyadh(created_at))
      );
  end if;

  return jsonb_build_object(
    'partial_mode', false,
    'aggregation_note',
      'Session counts are distinct session hashes in the authorized branch. bounce_sessions, deep_sessions, returning_sessions, and today_unique_sessions are not published.',
    'session_count_note',
      'total_sessions and today_qr_sessions count distinct stored session identifiers. The funnel is not clamped.',
    'total_events', coalesce(v_row.total_events, 0),
    'total_sessions', coalesce(v_row.total_sessions, 0),
    'today_qr_sessions', coalesce(v_row.today_qr_sessions, 0),
    'by_event_type', coalesce(v_row.by_event_type, '{}'::jsonb),
    'by_branch', jsonb_build_object(p_branch, coalesce(v_row.total_events, 0)),
    'funnel', jsonb_build_object(
      'distinct_session_hashes', true,
      'qr_scans', coalesce(v_row.qr_scans, 0),
      'category_opens', coalesce(v_row.category_opens, 0),
      'item_opens', coalesce(v_row.item_opens, 0),
      'item_impressions', coalesce(v_row.item_impressions, 0),
      'addon_clicks', coalesce(v_row.addon_clicks, 0),
      'time_spent', coalesce(v_row.time_spent, 0),
      'exits', coalesce(v_row.exits, 0)
    )
  );
end;
$$;

revoke all on function public.menu_analytics_branch_counts(text, integer, text, text, text, text, text) from public;

create or replace function public.get_bi_dashboard_from_rollup(
  p_branch text default null,
  p_hours int default 999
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
  return public.menu_analytics_branch_counts(v_branch, p_hours, 'all', 'all', 'all', 'all', 'all');
end;
$$;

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
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
begin
  return public.menu_analytics_branch_counts(
    v_branch, p_hours, p_language, p_event_type, p_shift, p_day_type, p_role
  );
end;
$$;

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
  if to_regprocedure('public.get_session_analytics_feed_unscoped(text, integer, integer)') is not null then
    return public.get_session_analytics_feed_unscoped(v_branch, p_hours, p_limit);
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(f)::jsonb order by f.created_at desc)
    from (
      select id, created_at, event_type, language, category_id, item_name_en, item_name_ar,
        search_query, add_on_name, branch_id, metadata, employee_role
      from public.menu_events
      where branch_id = v_branch
      order by created_at desc
      limit least(greatest(coalesce(p_limit, 45), 1), 50)
    ) f
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_branch_comparison(p_hours int default 24)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.nac_auth_email(), '') = '' or not public.nac_menu_staff_all_branches() then
    raise exception 'branch_forbidden' using errcode = '42501';
  end if;
  if to_regprocedure('public.get_branch_comparison_unscoped(integer)') is null then
    raise exception 'analytics_body_missing' using errcode = 'P0001';
  end if;
  return public.get_branch_comparison_unscoped(p_hours);
end;
$$;

do $lock$
declare
  sig text;
  readers text[] := array[
    'public.get_bi_dashboard(text, integer)',
    'public.get_bi_dashboard_from_rollup(text, integer)',
    'public.get_session_analytics_from_rollup(text, integer, text, text, text, text, text)',
    'public.get_session_analytics_feed(text, integer, integer)',
    'public.get_branch_comparison(integer)',
    'public.get_bi_dashboard_unscoped(text, integer)',
    'public.get_session_analytics_feed_unscoped(text, integer, integer)',
    'public.get_branch_comparison_unscoped(integer)',
    'public.get_dashboard_aggregates()',
    'public.get_live_activity()',
    'public.get_session_analytics(text, integer, text, text, text, text, text, integer, boolean)',
    'public.get_branch_comparison_from_rollup(integer)',
    'public.refresh_menu_events_daily_rollup(integer)',
    'public.menu_analytics_caller_branch(text)',
    'public.menu_events_scope_branch(text)',
    'public.menu_analytics_branch_counts(text, integer, text, text, text, text, text)'
  ];
  published text[] := array[
    'public.get_bi_dashboard(text, integer)',
    'public.get_bi_dashboard_from_rollup(text, integer)',
    'public.get_session_analytics_from_rollup(text, integer, text, text, text, text, text)',
    'public.get_session_analytics_feed(text, integer, integer)',
    'public.get_branch_comparison(integer)'
  ];
begin
  foreach sig in array readers loop
    if to_regprocedure(sig) is null then
      continue;
    end if;
    execute format('revoke all on function %s from public', sig);
    if to_regrole('anon') is not null then
      execute format('revoke execute on function %s from anon', sig);
    end if;
    if to_regrole('authenticated') is not null then
      execute format('revoke execute on function %s from authenticated', sig);
    end if;
  end loop;
  if to_regrole('authenticated') is not null then
    foreach sig in array published loop
      if to_regprocedure(sig) is not null then
        execute format('grant execute on function %s to authenticated', sig);
      end if;
    end loop;
  end if;
end
$lock$;
