-- Local phase 4 records. Not a production migration.
-- No capacities, service periods, settings, or guest merges are inserted.

alter table public.restaurant_tables add column if not exists verified_seats integer;
alter table public.restaurant_tables add column if not exists min_party_size integer;
alter table public.restaurant_reservations add column if not exists duration_minutes integer;
alter table public.restaurant_order_items add column if not exists category_name text;
alter table public.restaurant_order_items add column if not exists channel_name text;
alter table public.restaurant_order_items add column if not exists collected_at timestamptz;
alter table public.restaurant_order_items add column if not exists collected_by text;
alter table public.restaurant_order_items add column if not exists delivered_at timestamptz;
alter table public.restaurant_order_items add column if not exists delivered_by text;
alter table public.restaurant_guests add column if not exists merged_into uuid;
alter table public.restaurant_guests add column if not exists retired_at timestamptz;

create table if not exists public.restaurant_reservation_changes (
  id text primary key,
  branch_id text not null,
  reservation_id uuid not null,
  field_name text not null,
  previous_value text,
  next_value text,
  actor_email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurant_automation_sandbox (
  id text primary key,
  branch_id text not null,
  automation_id text not null,
  duplicate_key text not null,
  result text not null,
  created_at timestamptz not null default now(),
  unique (branch_id, automation_id, duplicate_key)
);

alter table public.restaurant_reservation_changes enable row level security;
alter table public.restaurant_automation_sandbox enable row level security;

drop policy if exists restaurant_reservation_changes_branch on public.restaurant_reservation_changes;
create policy restaurant_reservation_changes_branch on public.restaurant_reservation_changes
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_automation_sandbox_branch on public.restaurant_automation_sandbox;
create policy restaurant_automation_sandbox_branch on public.restaurant_automation_sandbox
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant select, insert on public.restaurant_reservation_changes to nac_restaurant_api;
grant select, insert on public.restaurant_automation_sandbox to nac_restaurant_api;
grant update (verified_seats) on public.restaurant_tables to nac_restaurant_api;
grant update (duration_minutes, source, service_time, guest_id) on public.restaurant_reservations to nac_restaurant_api;
grant update (category_name, channel_name, collected_at, collected_by, delivered_at, delivered_by, status, status_at)
  on public.restaurant_order_items to nac_restaurant_api;
grant update (merged_into, retired_at) on public.restaurant_guests to nac_restaurant_api;
