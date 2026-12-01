-- Local / non-production Affogato runner handoff ledger.
-- One order item, one charge. Bar becomes actionable only after confirmation.

create table if not exists public.restaurant_affogato_handoffs (
  order_item_id uuid primary key,
  branch_id text not null,
  confirmed boolean not null default false,
  confirmed_by_role text not null,
  confirmed_at timestamptz not null default now(),
  event text not null default 'kitchen_to_bar_runner_handoff'
);

alter table public.restaurant_affogato_handoffs enable row level security;
alter table public.restaurant_affogato_handoffs force row level security;
drop policy if exists restaurant_affogato_handoff_branch on public.restaurant_affogato_handoffs;
create policy restaurant_affogato_handoff_branch on public.restaurant_affogato_handoffs
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert, update on public.restaurant_affogato_handoffs to nac_restaurant_api;
