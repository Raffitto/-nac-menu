-- Local phase 2 records. Not a production migration.

alter table public.restaurant_guests add column if not exists dietary text;
alter table public.restaurant_guests add column if not exists seating_preference text;
alter table public.restaurant_guests add column if not exists birthday text;
alter table public.restaurant_guests add column if not exists anniversary text;
alter table public.restaurant_guests add column if not exists communication text;
alter table public.restaurant_guests add column if not exists management_notes text;

create table if not exists public.restaurant_staff_favorites (
  branch_id text not null,
  email text not null,
  item_id text not null,
  created_at timestamptz not null default now(),
  primary key (branch_id, email, item_id)
);

create table if not exists public.restaurant_pairings (
  branch_id text not null,
  from_name text not null,
  to_name text not null,
  evidence text not null check (evidence in ('manager_configured', 'recorded_orders')),
  support_count integer,
  allergen_tags text[] not null default '{}',
  active boolean not null default true,
  primary key (branch_id, from_name, to_name, evidence)
);

create table if not exists public.restaurant_remakes (
  id text primary key,
  branch_id text not null,
  item_id text not null,
  reason text not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  amount_minor integer not null default 0 check (amount_minor = 0)
);

create table if not exists public.restaurant_guest_merges (
  id text primary key,
  branch_id text not null,
  keeper_id text not null,
  duplicate_id text not null,
  actor_email text not null,
  created_at timestamptz not null default now()
);

alter table public.restaurant_staff_favorites enable row level security;
alter table public.restaurant_pairings enable row level security;
alter table public.restaurant_remakes enable row level security;
alter table public.restaurant_guest_merges enable row level security;

drop policy if exists restaurant_staff_favorites_branch on public.restaurant_staff_favorites;
create policy restaurant_staff_favorites_branch on public.restaurant_staff_favorites
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_pairings_branch on public.restaurant_pairings;
create policy restaurant_pairings_branch on public.restaurant_pairings
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_remakes_branch on public.restaurant_remakes;
create policy restaurant_remakes_branch on public.restaurant_remakes
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_guest_merges_branch on public.restaurant_guest_merges;
create policy restaurant_guest_merges_branch on public.restaurant_guest_merges
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant select, insert, delete on public.restaurant_staff_favorites to nac_restaurant_api;
grant select, insert, update on public.restaurant_pairings to nac_restaurant_api;
grant select, insert on public.restaurant_remakes to nac_restaurant_api;
grant select, insert on public.restaurant_guest_merges to nac_restaurant_api;
grant update (
  dietary, seating_preference, birthday, anniversary, communication, management_notes,
  allergies, preferences, notes, vip
) on public.restaurant_guests to nac_restaurant_api;
