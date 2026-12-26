-- Local phase 3 records. Not a production migration.
-- No Khobar settings, stations, service periods, or guest rows are inserted.

alter table public.restaurant_reservations add column if not exists source text;
alter table public.restaurant_guests add column if not exists service_recovery text;
alter table public.restaurant_guest_checkouts add column if not exists join_code_expires_at timestamptz;

create table if not exists public.restaurant_service_periods (
  id text primary key,
  branch_id text not null,
  name text not null,
  starts_at text not null,
  ends_at text not null,
  active boolean not null default false
);

create table if not exists public.restaurant_automations (
  id text primary key,
  branch_id text not null,
  name text not null,
  trigger_kind text not null,
  action_kind text not null,
  status text not null default 'inactive' check (status in ('inactive', 'active', 'paused')),
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurant_automation_runs (
  id text primary key,
  branch_id text not null,
  automation_id text not null,
  duplicate_key text not null,
  result text not null,
  created_at timestamptz not null default now(),
  unique (branch_id, automation_id, duplicate_key)
);

create table if not exists public.restaurant_kitchen_events (
  id text primary key,
  branch_id text not null,
  item_id text not null,
  kind text not null check (kind in ('recall', 'urgent', 'collect', 'deliver')),
  actor_email text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurant_branch_settings (
  branch_id text not null,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (branch_id, key)
);

alter table public.restaurant_service_periods enable row level security;
alter table public.restaurant_automations enable row level security;
alter table public.restaurant_automation_runs enable row level security;
alter table public.restaurant_kitchen_events enable row level security;
alter table public.restaurant_branch_settings enable row level security;

drop policy if exists restaurant_service_periods_branch on public.restaurant_service_periods;
create policy restaurant_service_periods_branch on public.restaurant_service_periods
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_automations_branch on public.restaurant_automations;
create policy restaurant_automations_branch on public.restaurant_automations
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_automation_runs_branch on public.restaurant_automation_runs;
create policy restaurant_automation_runs_branch on public.restaurant_automation_runs
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_kitchen_events_branch on public.restaurant_kitchen_events;
create policy restaurant_kitchen_events_branch on public.restaurant_kitchen_events
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_branch_settings_branch on public.restaurant_branch_settings;
create policy restaurant_branch_settings_branch on public.restaurant_branch_settings
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant select, insert, update on public.restaurant_service_periods to nac_restaurant_api;
grant select, insert, update on public.restaurant_automations to nac_restaurant_api;
grant select, insert on public.restaurant_automation_runs to nac_restaurant_api;
grant select, insert on public.restaurant_kitchen_events to nac_restaurant_api;
grant select on public.restaurant_branch_settings to nac_restaurant_api;
grant update (source) on public.restaurant_reservations to nac_restaurant_api;
grant update (service_recovery) on public.restaurant_guests to nac_restaurant_api;

create or replace function public.restaurant_lookup_guest_join(p_hash text)
returns public.restaurant_guest_checkouts
language sql
security definer
set search_path = public
as $$
  select * from public.restaurant_guest_checkouts
  where join_code_hash = p_hash
    and session_id is not null
    and (join_code_expires_at is null or join_code_expires_at > now())
$$;
