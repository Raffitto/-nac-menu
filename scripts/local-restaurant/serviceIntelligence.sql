-- Local demo only. Not a production migration.

create table if not exists public.restaurant_service_policy (
  branch_id text not null,
  key text not null,
  seconds integer not null check (seconds >= 0 and seconds <= 86400),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (branch_id, key)
);

create table if not exists public.restaurant_service_alerts (
  id text primary key,
  branch_id text not null,
  kind text not null,
  level text not null,
  entity_type text not null,
  entity_id text not null,
  session_id text,
  table_id text,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  assignee_email text,
  dedupe_key text not null,
  detail text not null
);

create unique index if not exists restaurant_service_alerts_open
  on public.restaurant_service_alerts (branch_id, dedupe_key)
  where resolved_at is null;

create table if not exists public.restaurant_item_transitions (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  item_id uuid not null,
  session_id text,
  status text not null,
  actor_email text,
  recorded_at timestamptz not null default now()
);

alter table public.restaurant_service_policy enable row level security;
alter table public.restaurant_service_alerts enable row level security;
alter table public.restaurant_item_transitions enable row level security;

drop policy if exists restaurant_service_policy_branch on public.restaurant_service_policy;
create policy restaurant_service_policy_branch on public.restaurant_service_policy
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_service_alerts_branch on public.restaurant_service_alerts;
create policy restaurant_service_alerts_branch on public.restaurant_service_alerts
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_item_transitions_branch on public.restaurant_item_transitions;
create policy restaurant_item_transitions_branch on public.restaurant_item_transitions
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant select, insert, update on public.restaurant_service_policy to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_alerts to nac_restaurant_api;
grant select, insert on public.restaurant_item_transitions to nac_restaurant_api;
