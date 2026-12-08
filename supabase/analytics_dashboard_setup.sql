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
-- 3) Dashboard aggregate and live-activity functions are not installed here.
-- Earlier bodies were SECURITY DEFINER and read every branch. Step 53 owns
-- get_dashboard_aggregates and get_live_activity. Running this file after
-- the restaurant sequence must not recreate those bodies or their grants.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 4) BI Dashboard function is intentionally not installed by this file.
-- The previous body treated a null branch as every branch. Step 51 owns
-- get_bi_dashboard. Running this file after that step must not replace it.
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 5) Live activity is not installed by this file. Step 53 owns it.
-- ---------------------------------------------------------------------------

