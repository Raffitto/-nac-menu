-- Restaurant API allowlist. Not a hosted migration.
-- Removes grants that nac_restaurant_api received on objects which already
-- existed. Other roles keep their privileges. No default privilege is added.

do $revoke$
declare
  obj record;
begin
  for obj in
    select c.oid::regclass as name, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S', 'p')
  loop
    execute format(
      'revoke all privileges on %s %s from nac_restaurant_api',
      case when obj.relkind = 'S' then 'sequence' else 'table' end,
      obj.name
    );
  end loop;
  for obj in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke all privileges on function %s from nac_restaurant_api', obj.signature);
  end loop;
end
$revoke$;

alter default privileges in schema public revoke all on tables from nac_restaurant_api;
alter default privileges in schema public revoke all on sequences from nac_restaurant_api;
alter default privileges in schema public revoke all on functions from nac_restaurant_api;

-- Menu helpers stay executable by every existing role except the restaurant API.
do $menu$
declare
  fn regprocedure;
  role_name text;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'nac_menu_can_edit_branch', 'nac_menu_staff_all_branches', 'nac_menu_staff_branch'
    )
  loop
    execute format('revoke all on function %s from public', fn);
    for role_name in
      select rolname from pg_roles
      where rolname <> 'nac_restaurant_api' and rolname not like 'pg_%'
    loop
      execute format('grant execute on function %s to %I', fn, role_name);
    end loop;
  end loop;
end
$menu$;

grant usage on schema public to nac_restaurant_api;

-- Dependencies the restaurant functions call directly.
grant execute on function public.nac_auth_email() to nac_restaurant_api;
grant execute on function public.nac_normalize_branch_id(text) to nac_restaurant_api;

do $functions$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'restaurant_%'
  loop
    execute format('grant execute on function %s to nac_restaurant_api', fn);
  end loop;
end
$functions$;

grant select on public.restaurant_adjustments to nac_restaurant_api;
grant select on public.restaurant_audit_events to nac_restaurant_api;
grant select, insert on public.restaurant_auth_audit to nac_restaurant_api;
grant select, insert on public.restaurant_automation_runs to nac_restaurant_api;
grant select, insert on public.restaurant_automation_sandbox to nac_restaurant_api;
grant select, insert, update on public.restaurant_automations to nac_restaurant_api;
grant select on public.restaurant_bills to nac_restaurant_api;
grant select on public.restaurant_branch_tenants to nac_restaurant_api;
grant select, insert, update on public.restaurant_branch_settings to nac_restaurant_api;
grant select, insert, update on public.restaurant_checklist_responses to nac_restaurant_api;
grant select, insert, update on public.restaurant_checklist_runs to nac_restaurant_api;
grant select, insert, update on public.restaurant_checklist_template_items to nac_restaurant_api;
grant select, insert, update on public.restaurant_checklist_templates to nac_restaurant_api;
grant select, insert, update on public.restaurant_dev_sessions to nac_restaurant_api;
grant select, insert on public.restaurant_drawer_entries to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_events to nac_restaurant_api;
grant select, insert, update on public.restaurant_feature_flags to nac_restaurant_api;
grant select on public.restaurant_floor_layouts to nac_restaurant_api;
grant select, insert, update on public.restaurant_guest_access to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_guest_assists to nac_restaurant_api;
grant select, insert, update on public.restaurant_guest_baskets to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_guest_branch_policy to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_guest_checkout_lines to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_guest_checkouts to nac_restaurant_api;
grant select, insert on public.restaurant_guest_merges to nac_restaurant_api;
grant select, insert on public.restaurant_guest_submissions to nac_restaurant_api;
grant select on public.restaurant_guests to nac_restaurant_api;
grant select, insert, update on public.restaurant_handovers to nac_restaurant_api;
grant select, insert, update on public.restaurant_incidents to nac_restaurant_api;
grant select on public.restaurant_item_stations to nac_restaurant_api;
grant select, insert on public.restaurant_item_transitions to nac_restaurant_api;
grant select, insert on public.restaurant_kitchen_events to nac_restaurant_api;
grant select on public.restaurant_layout_versions to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_notifications to nac_restaurant_api;
grant select on public.restaurant_order_items to nac_restaurant_api;
grant select on public.restaurant_orders to nac_restaurant_api;
grant select on public.restaurant_owner_settings to nac_restaurant_api;
grant select, insert, update on public.restaurant_pairings to nac_restaurant_api;
grant select, insert, update on public.restaurant_passkeys to nac_restaurant_api;
grant select on public.restaurant_payments to nac_restaurant_api;
grant select, insert, update on public.restaurant_push_attempts to nac_restaurant_api;
grant select, insert, update on public.restaurant_push_subscriptions to nac_restaurant_api;
grant select, insert on public.restaurant_remakes to nac_restaurant_api;
grant select, insert on public.restaurant_reservation_changes to nac_restaurant_api;
grant select on public.restaurant_reservations to nac_restaurant_api;
grant select, insert on public.restaurant_sandbox_tasks to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_section_staff to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_section_tables to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_sections to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_alerts to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_devices to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_monitor to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_periods to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_pins to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_policy to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_sessions to nac_restaurant_api;
grant select on public.restaurant_session_tables to nac_restaurant_api;
grant select on public.restaurant_sessions to nac_restaurant_api;
grant select on public.restaurant_shifts to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_staff_duties to nac_restaurant_api;
grant select, insert, delete on public.restaurant_staff_favorites to nac_restaurant_api;
grant select on public.restaurant_staff_grants to nac_restaurant_api;
grant select on public.restaurant_stations to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_table_codes to nac_restaurant_api;
grant select on public.restaurant_tables to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_tasks to nac_restaurant_api;
grant select, insert on public.restaurant_tax_proposals to nac_restaurant_api;
grant select on public.restaurant_tax_settings to nac_restaurant_api;
grant select, insert, update on public.restaurant_turnover to nac_restaurant_api;
grant select, insert, update on public.restaurant_turnover_settings to nac_restaurant_api;
grant select, insert, update, delete on public.restaurant_waiter_drafts to nac_restaurant_api;
grant select on public.restaurant_waitlist to nac_restaurant_api;
grant select, insert on public.restaurant_consumption_movements to nac_restaurant_api;
grant select, insert on public.restaurant_recipe_snapshots to nac_restaurant_api;
grant select, insert, update on public.restaurant_staging_stock to nac_restaurant_api;

do $affogato$
begin
  if to_regclass('public.restaurant_preparation_stages') is not null then
    grant select on public.restaurant_preparation_stages to nac_restaurant_api;
  end if;
  if to_regclass('public.restaurant_affogato_handoffs') is not null then
    grant select on public.restaurant_affogato_handoffs to nac_restaurant_api;
  end if;
end
$affogato$;

grant update (
  allergies, anniversary, birthday, communication, dietary, management_notes,
  merged_into, notes, preferences, retired_at, seating_preference, service_recovery, vip
) on public.restaurant_guests to nac_restaurant_api;
grant update (
  category_name, channel_name, collected_at, collected_by, course, course_source,
  delivered_at, delivered_by, status, status_at
) on public.restaurant_order_items to nac_restaurant_api;
grant update (duration_minutes, guest_id, service_time, source) on public.restaurant_reservations to nac_restaurant_api;
grant update (verified_seats) on public.restaurant_tables to nac_restaurant_api;
grant update (priority) on public.restaurant_waitlist to nac_restaurant_api;

-- Public execute would otherwise include the restaurant API role.
-- Re-grant every existing role except that one, so Inventory, Ask NAC,
-- management and guest-menu callers keep the functions.
do $definers$
declare
  fn regprocedure;
  role_name text;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname not like 'restaurant_%'
      and p.proname not in ('nac_auth_email', 'nac_normalize_branch_id')
      and has_function_privilege('nac_restaurant_api', p.oid, 'execute')
  loop
    execute format('revoke all on function %s from public', fn);
    for role_name in
      select rolname from pg_roles
      where rolname <> 'nac_restaurant_api' and rolname not like 'pg_%'
    loop
      execute format('grant execute on function %s to %I', fn, role_name);
    end loop;
  end loop;
end
$definers$;
