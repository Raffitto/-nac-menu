-- NAC menu analytics dashboard: RLS + RPC
-- Run once in Supabase SQL Editor after your original menu_events table + anon insert policy exist.

-- ---------------------------------------------------------------------------
-- 1) Allow authenticated users to read menu_events (dashboard only)
-- ---------------------------------------------------------------------------
grant select on public.menu_events to authenticated;

-- Permissive menu_events policies are not recreated. phase632 drops them
-- and installs branch checks. USING (true) and WITH CHECK (true) stay removed.
drop policy if exists "authenticated_select_menu_events" on public.menu_events;
drop policy if exists "anon_insert_menu_events" on public.menu_events;
drop policy if exists "menu_events_insert_anon_authenticated" on public.menu_events;

-- ---------------------------------------------------------------------------
-- 3) Server-side aggregates for the dashboard (one round trip; SECURITY DEFINER)
-- ---------------------------------------------------------------------------
create or replace function public.get_dashboard_aggregates()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'total_events', (select count(*)::bigint from public.menu_events),
    'total_sessions', (
      select count(distinct session_id)::bigint
      from public.menu_events
      where coalesce(trim(session_id), '') <> ''
    ),
    'by_language', coalesce(
      (
        select jsonb_object_agg(language_key, cnt)
        from (
          select coalesce(nullif(trim(language), ''), 'unknown') as language_key, count(*)::bigint as cnt
          from public.menu_events
          group by 1
        ) s
      ),
      '{}'::jsonb
    ),
    'by_event_type', coalesce(
      (
        select jsonb_object_agg(event_type, cnt)
        from (
          select event_type, count(*)::bigint as cnt
          from public.menu_events
          group by 1
        ) t
      ),
      '{}'::jsonb
    ),
    'top_items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('name', u.name, 'opens', u.opens)
          ORDER BY u.opens DESC NULLS LAST
        )
        from (
          select item_name_en as name, count(*)::bigint as opens
          from public.menu_events
          where event_type = 'item_open'
            and coalesce(trim(item_name_en), '') <> ''
          group by item_name_en
          order by opens desc
          limit 12
        ) u
      ),
      '[]'::jsonb
    ),
    'top_categories', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('id', v.id, 'opens', v.opens)
          ORDER BY v.opens DESC NULLS LAST
        )
        from (
          select category_id as id, count(*)::bigint as opens
          from public.menu_events
          where event_type = 'category_open'
            and category_id is not null
          group by category_id
          order by opens desc
          limit 10
        ) v
      ),
      '[]'::jsonb
    ),
    'by_hour', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('hour', w.hour_bucket, 'count', w.c)
          ORDER BY w.hour_bucket
        )
        from (
          select date_trunc('hour', created_at) as hour_bucket, count(*)::bigint as c
          from public.menu_events
          where created_at > now() - interval '24 hours'
          group by 1
          order by 1
        ) w
      ),
      '[]'::jsonb
    ),
    'today_unique_sessions', (
      select count(distinct session_id)::bigint
      from public.menu_events
      where created_at >= date_trunc('day', now())
        and coalesce(trim(session_id), '') <> ''
    ),
    'today_qr_sessions', (
      select count(*)::bigint
      from public.menu_events
      where event_type = 'qr_session_start'
        and created_at >= date_trunc('day', now())
    ),
    'avg_time_spent', (
      select round(avg(
        (metadata->>'duration_seconds')::numeric
      ))::bigint
      from public.menu_events
      where event_type = 'time_spent'
        and metadata->>'duration_seconds' is not null
        and (metadata->>'duration_seconds')::numeric > 0
    ),
    'avg_items_per_session', (
      select round(avg(item_cnt)::numeric, 1)
      from (
        select session_id, count(*)::numeric as item_cnt
        from public.menu_events
        where event_type = 'item_open'
          and coalesce(trim(session_id), '') <> ''
        group by session_id
      ) x
    ),
    'bounce_sessions', (
      select count(*)::bigint
      from (
        select session_id
        from public.menu_events
        where coalesce(trim(session_id), '') <> ''
        group by session_id
        having count(*) <= 2
          and count(*) filter (
            where event_type in ('item_open','category_open','search_used','search_submit','add_on_click')
          ) = 0
      ) b
    ),
    'deep_sessions', (
      select count(*)::bigint
      from (
        select session_id
        from public.menu_events
        where coalesce(trim(session_id), '') <> ''
        group by session_id
        having count(*) >= 8
      ) d
    ),
    'top_searches', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('query', sq.q, 'count', sq.cnt)
          ORDER BY sq.cnt DESC NULLS LAST
        )
        from (
          select lower(trim(search_query)) as q, count(*)::bigint as cnt
          from public.menu_events
          where event_type in ('search_used', 'search_submit')
            and coalesce(trim(search_query), '') <> ''
          group by 1
          order by cnt desc
          limit 10
        ) sq
      ),
      '[]'::jsonb
    ),
    'returning_sessions', (
      select count(*)::bigint
      from public.menu_events
      where event_type = 'qr_session_start'
        and metadata->>'returning' = 'true'
    ),
    'modal_engagement_events', (
      select count(*)::bigint
      from public.menu_events
      where event_type in ('modal_drag_close', 'item_navigation')
    ),
    'top_addon_pairs', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('item', ap.item, 'addon', ap.addon, 'clicks', ap.clicks)
          ORDER BY ap.clicks DESC NULLS LAST
        )
        from (
          select
            coalesce(nullif(trim(item_name_en), ''), 'Unknown item') as item,
            coalesce(nullif(trim(add_on_name), ''), 'Unknown add-on') as addon,
            count(*)::bigint as clicks
          from public.menu_events
          where event_type = 'add_on_click'
            and (coalesce(trim(item_name_en), '') <> '' or coalesce(trim(add_on_name), '') <> '')
          group by 1, 2
          order by clicks desc
          limit 12
        ) ap
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.get_dashboard_aggregates() from public;
grant execute on function public.get_dashboard_aggregates() to authenticated;

-- ---------------------------------------------------------------------------
-- 4) BI Dashboard function is intentionally not installed by this file.
-- The previous body treated a null branch as every branch. Step 51 owns
-- get_bi_dashboard. Running this file after that step must not replace it.
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 5) Live activity snapshot (last 5-10 minutes)
-- ---------------------------------------------------------------------------
create or replace function public.get_live_activity()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  SELECT jsonb_build_object(
    'active_sessions', (
      SELECT count(distinct session_id)::bigint
      FROM public.menu_events
      WHERE created_at > now() - interval '5 minutes'
        AND coalesce(trim(session_id), '') <> ''
    ),
    'active_languages', coalesce(
      (
        SELECT jsonb_object_agg(lang, sess_count)
        FROM (
          SELECT
            coalesce(nullif(trim(language), ''), 'unknown') AS lang,
            count(distinct session_id)::bigint AS sess_count
          FROM public.menu_events
          WHERE created_at > now() - interval '5 minutes'
            AND coalesce(trim(session_id), '') <> ''
          GROUP BY 1
        ) al
      ),
      '{}'::jsonb
    ),
    'hot_category', (
      SELECT category_id
      FROM public.menu_events
      WHERE event_type = 'category_open'
        AND category_id IS NOT NULL
        AND created_at > now() - interval '10 minutes'
      GROUP BY category_id
      ORDER BY count(*) DESC
      LIMIT 1
    ),
    'recent_items', coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', ri.item_name_en,
            'category', ri.category_id,
            'language', ri.language,
            'at', ri.created_at
          )
          ORDER BY ri.created_at DESC
        )
        FROM (
          SELECT item_name_en, category_id, language, created_at
          FROM public.menu_events
          WHERE event_type = 'item_open'
            AND created_at > now() - interval '10 minutes'
            AND coalesce(trim(item_name_en), '') <> ''
          ORDER BY created_at DESC
          LIMIT 8
        ) ri
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.get_live_activity() from public;
grant execute on function public.get_live_activity() to authenticated;
