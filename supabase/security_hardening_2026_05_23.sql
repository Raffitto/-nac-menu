-- Do not apply this file after the restaurant migration sequence. It can replace a branch-scoped analytics function.
-- =============================================================================
-- NAC Hospitality OS — Security hardening (2026-05-23)
-- Safe to re-run. Apply in Supabase SQL Editor after analytics / rollup migrations.
--
-- Goals:
--   • Guest menu + review QR keep anon INSERT on event tables.
--   • Anon cannot read or mutate operational analytics rows.
--   • Dashboard staff use authenticated JWT + SECURITY DEFINER RPCs only.
--   • Rollup table is not directly readable; refresh is service_role only.
--
-- Does NOT change: public menu CMS SELECT, review_portal_staff anon read, Foodics RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) menu_events — RLS on, anon INSERT-only, authenticated read for dashboard
-- -----------------------------------------------------------------------------
alter table if exists public.menu_events enable row level security;

-- Drop legacy policy names so re-run is idempotent.
-- Branch select and insert policies live in phase630 and phase632.
-- Do not recreate USING (true) or WITH CHECK (true).
drop policy if exists "anon_insert_menu_events" on public.menu_events;
drop policy if exists "authenticated_select_menu_events" on public.menu_events;
drop policy if exists "menu_events_insert_anon_authenticated" on public.menu_events;

-- Defense in depth: strip table privileges from anon, then grant only INSERT
revoke all on table public.menu_events from anon;
grant insert on table public.menu_events to anon;

revoke select, update, delete on table public.menu_events from anon;

grant select, insert on table public.menu_events to authenticated;

comment on table public.menu_events is
  'Guest menu analytics. RLS: anon INSERT only; SELECT authenticated; aggregates via SECURITY DEFINER RPCs.';

-- -----------------------------------------------------------------------------
-- 2) review_events — RLS on, anon INSERT-only (review QR), authenticated SELECT
-- -----------------------------------------------------------------------------
alter table if exists public.review_events enable row level security;

drop policy if exists "anon_insert_review_events" on public.review_events;
drop policy if exists review_events_anon_insert on public.review_events;
drop policy if exists review_events_insert_anon on public.review_events;
drop policy if exists review_events_insert_authenticated on public.review_events;
drop policy if exists "authenticated_select_review_events" on public.review_events;
drop policy if exists review_events_auth_select on public.review_events;

create policy review_events_insert_anon
  on public.review_events
  for insert
  to anon
  with check (public.nac_normalize_branch_id(branch_id) = 'khobar');

create policy review_events_insert_authenticated
  on public.review_events
  for insert
  to authenticated
  with check (public.nac_menu_can_edit_branch(branch_id));

create policy "authenticated_select_review_events"
  on public.review_events
  for select
  to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

revoke all on table public.review_events from anon;
grant insert on table public.review_events to anon;

revoke select, update, delete on table public.review_events from anon;

grant select, insert on table public.review_events to authenticated;

comment on table public.review_events is
  'Review QR funnel events. RLS: anon INSERT only; SELECT authenticated; intel via RPCs.';

-- -----------------------------------------------------------------------------
-- 3) menu_events_daily_rollup — no direct anon/authenticated access
--     SECURITY DEFINER RPCs (owner bypasses RLS) read aggregates internally.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.menu_events_daily_rollup') is null then
    return;
  end if;
  execute 'alter table public.menu_events_daily_rollup enable row level security';
  execute 'revoke all on table public.menu_events_daily_rollup from anon';
  execute 'revoke all on table public.menu_events_daily_rollup from authenticated';
  execute $c$
    comment on table public.menu_events_daily_rollup is
      'Pre-aggregated menu metrics. No direct API access; use get_*_from_rollup RPCs or service_role refresh.'
  $c$;
end $$;

-- -----------------------------------------------------------------------------
-- 4) Dashboard / reporting RPCs — authenticated only, not PUBLIC/anon
-- -----------------------------------------------------------------------------
do $$
declare
  sig text;
  readers text[] := array[
    'public.get_dashboard_aggregates()',
    'public.get_bi_dashboard(text, integer)',
    'public.get_bi_dashboard_from_rollup(text, integer)',
    'public.get_live_activity()',
    'public.get_session_analytics(text, integer, text, text, text, text, text, integer, boolean)',
    'public.get_session_analytics_feed(text, integer, integer)',
    'public.get_session_analytics_from_rollup(text, integer, text, text, text, text, text)',
    'public.get_review_events_summary(text, integer)',
    'public.get_review_intelligence(text, integer)',
    'public.get_unified_business_day_summary(text, date)',
    'public.generate_daily_branch_snapshot(text, date)',
    'public.get_branch_comparison(integer)',
    'public.get_branch_comparison_from_rollup(integer)'
  ];
begin
  foreach sig in array readers loop
    if to_regprocedure(sig) is null then
      continue;
    end if;
    execute format('revoke all on function %s from public', sig);
    if to_regrole('anon') is not null then
      execute format('revoke all on function %s from anon', sig);
    end if;
    if to_regrole('authenticated') is not null then
      execute format('grant execute on function %s to authenticated', sig);
    end if;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 5) Rollup refresh — service_role only (cron / Edge Function), not staff JWT
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.refresh_menu_events_daily_rollup(integer)') is null then
    return;
  end if;
  execute 'revoke all on function public.refresh_menu_events_daily_rollup(int) from public';
  execute 'revoke all on function public.refresh_menu_events_daily_rollup(int) from anon';
  execute 'revoke all on function public.refresh_menu_events_daily_rollup(int) from authenticated';
  if to_regrole('service_role') is not null then
    execute 'grant execute on function public.refresh_menu_events_daily_rollup(int) to service_role';
  end if;
  execute $c$
    comment on function public.refresh_menu_events_daily_rollup(int) is
      'Rebuild menu_events_daily_rollup. Execute with service_role only. Schedule via rollup_refresh_cron.sql (see docs/ROLLUP_REFRESH.md).'
  $c$;
end $$;

-- =============================================================================
-- Post-apply verification checklist (run in SQL Editor)
-- =============================================================================
-- [ ] SET ROLE anon; SELECT count(*) FROM menu_events;        -- expect permission denied
-- [ ] SET ROLE anon; SELECT count(*) FROM review_events;      -- expect permission denied
-- [ ] SET ROLE anon; INSERT INTO menu_events (event_type, branch_id, session_id)
--       VALUES ('page_view', 'khobar', gen_random_uuid()::text);  -- expect OK (then rollback)
-- [ ] SET ROLE anon; INSERT INTO review_events (event_type, branch_id)
--       VALUES ('qr_scan', 'khobar');                           -- expect OK (then rollback)
-- [ ] RESET ROLE;  -- sign in as staff → RPC get_bi_dashboard(null, 24) returns jsonb
-- [ ] service_role: SELECT refresh_menu_events_daily_rollup(7);  -- expect bigint row count
-- [ ] authenticated: SELECT refresh_menu_events_daily_rollup(7); -- expect permission denied
