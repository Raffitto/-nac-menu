-- Local demo only. Not a production migration.
-- Missing rows mean the production default, which is off.

create table if not exists public.restaurant_feature_flags (
  branch_id text not null,
  key text not null,
  enabled boolean not null,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (branch_id, key)
);

alter table public.restaurant_feature_flags enable row level security;
drop policy if exists restaurant_feature_flags_branch on public.restaurant_feature_flags;
create policy restaurant_feature_flags_branch on public.restaurant_feature_flags
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert, update on public.restaurant_feature_flags to nac_restaurant_api;

insert into public.restaurant_feature_flags (branch_id, key, enabled, updated_by)
values
  ('khobar', 'reservations', true, 'local-demo'),
  ('khobar', 'staff_pos', true, 'local-demo'),
  ('khobar', 'kitchen_display', true, 'local-demo'),
  ('khobar', 'cashier', true, 'local-demo'),
  ('khobar', 'staff_app', true, 'local-demo'),
  ('khobar', 'internal_tasks', true, 'local-demo'),
  ('khobar', 'guest_qr_ordering', false, 'local-demo'),
  ('khobar', 'guest_self_seating', false, 'local-demo'),
  ('khobar', 'guest_payments', false, 'local-demo'),
  ('khobar', 'background_notifications', false, 'local-demo'),
  ('khobar', 'service_monitoring', true, 'local-demo'),
  ('khobar', 'automatic_cleaning', false, 'local-demo'),
  ('khobar', 'operational_checklists', false, 'local-demo'),
  ('khobar', 'manager_command', true, 'local-demo')
on conflict (branch_id, key) do nothing;
