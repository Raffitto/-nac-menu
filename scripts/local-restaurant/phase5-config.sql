-- Local phase 5 configuration. Not a production migration.
-- No Khobar brand, currency, tax, station, service period, or template rows are inserted.
-- Multi-tenant migration is not done. Tax proposals are not copied onto restaurant_bills.

grant insert, update on public.restaurant_branch_settings to nac_restaurant_api;

create table if not exists public.restaurant_sandbox_tasks (
  id text primary key,
  branch_id text not null,
  automation_id text not null,
  title text not null,
  duplicate_key text not null,
  created_at timestamptz not null default now(),
  unique (duplicate_key)
);

create table if not exists public.restaurant_tax_proposals (
  id text primary key,
  branch_id text not null,
  effective_on date not null,
  created_at timestamptz not null default now()
);

alter table public.restaurant_sandbox_tasks enable row level security;
alter table public.restaurant_tax_proposals enable row level security;

drop policy if exists restaurant_sandbox_tasks_branch on public.restaurant_sandbox_tasks;
create policy restaurant_sandbox_tasks_branch on public.restaurant_sandbox_tasks
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_tax_proposals_branch on public.restaurant_tax_proposals;
create policy restaurant_tax_proposals_branch on public.restaurant_tax_proposals
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant select, insert on public.restaurant_sandbox_tasks to nac_restaurant_api;
grant select, insert on public.restaurant_tax_proposals to nac_restaurant_api;
