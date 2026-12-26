-- Local demo only. Not a production migration.
-- Table QR codes and pre-seat guest checkouts. The table stays unoccupied until payment confirms a dining session.

create table if not exists public.restaurant_guest_branch_policy (
  branch_id text primary key,
  ordering_suspended boolean not null default false,
  self_seating boolean not null default true,
  hold_seconds integer not null default 180 check (hold_seconds between 30 and 900)
);

create table if not exists public.restaurant_table_codes (
  branch_id text not null,
  table_id text not null,
  public_code text not null unique,
  status text not null default 'active' check (status in ('active', 'revoked')),
  primary key (branch_id, table_id)
);

create table if not exists public.restaurant_guest_checkouts (
  id text primary key,
  branch_id text not null,
  table_id text not null,
  token_hash text not null unique,
  guest_name text not null,
  phone_hash text,
  party_size integer not null check (party_size between 1 and 20),
  language text not null default 'en',
  marketing_consent boolean not null default false,
  status text not null,
  hold_until timestamptz,
  idempotency_key text,
  session_id text,
  payment_status text,
  amount_minor integer,
  join_code_hash text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (branch_id, idempotency_key)
);

create table if not exists public.restaurant_guest_checkout_lines (
  id text primary key,
  checkout_id text not null references public.restaurant_guest_checkouts(id),
  item_id text not null,
  item_name text not null,
  quantity integer not null check (quantity between 1 and 99),
  modifier_ids jsonb not null default '[]'::jsonb,
  note text,
  line_minor integer not null,
  settled_at timestamptz,
  client_key text,
  unique (checkout_id, client_key)
);

create table if not exists public.restaurant_guest_assists (
  id text primary key,
  checkout_id text not null references public.restaurant_guest_checkouts(id),
  kind text not null,
  task_id text,
  status text not null default 'submitted',
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on
  public.restaurant_guest_branch_policy,
  public.restaurant_table_codes,
  public.restaurant_guest_checkouts,
  public.restaurant_guest_checkout_lines,
  public.restaurant_guest_assists
to nac_restaurant_api;

alter table public.restaurant_guest_branch_policy enable row level security;
alter table public.restaurant_table_codes enable row level security;
alter table public.restaurant_guest_checkouts enable row level security;
alter table public.restaurant_guest_checkout_lines enable row level security;
alter table public.restaurant_guest_assists enable row level security;

drop policy if exists guest_policy_branch on public.restaurant_guest_branch_policy;
create policy guest_policy_branch on public.restaurant_guest_branch_policy
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists guest_codes_branch on public.restaurant_table_codes;
create policy guest_codes_branch on public.restaurant_table_codes
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists guest_checkout_branch on public.restaurant_guest_checkouts;
create policy guest_checkout_branch on public.restaurant_guest_checkouts
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists guest_lines_branch on public.restaurant_guest_checkout_lines;
create policy guest_lines_branch on public.restaurant_guest_checkout_lines
  using (exists (
    select 1 from public.restaurant_guest_checkouts c
    where c.id = checkout_id and c.branch_id = current_setting('nac.branch', true)
  ))
  with check (exists (
    select 1 from public.restaurant_guest_checkouts c
    where c.id = checkout_id and c.branch_id = current_setting('nac.branch', true)
  ));

create or replace function public.restaurant_lookup_table_code(p_code text)
returns table (branch_id text, table_id text, status text)
language sql
security definer
set search_path = public
as $$
  select c.branch_id, c.table_id, c.status
  from public.restaurant_table_codes c
  where c.public_code = p_code
$$;

create or replace function public.restaurant_lookup_guest_checkout(p_hash text)
returns public.restaurant_guest_checkouts
language sql
security definer
set search_path = public
as $$
  select * from public.restaurant_guest_checkouts where token_hash = p_hash
$$;

alter table public.restaurant_guest_checkouts add column if not exists join_code_expires_at timestamptz;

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

grant execute on function public.restaurant_lookup_table_code(text) to nac_restaurant_api;
grant execute on function public.restaurant_lookup_guest_checkout(text) to nac_restaurant_api;
grant execute on function public.restaurant_lookup_guest_join(text) to nac_restaurant_api;

alter table public.restaurant_guest_checkout_lines add column if not exists settled_at timestamptz;
alter table public.restaurant_guest_checkout_lines add column if not exists claim_key text;

drop policy if exists guest_assists_branch on public.restaurant_guest_assists;
create policy guest_assists_branch on public.restaurant_guest_assists
  using (exists (
    select 1 from public.restaurant_guest_checkouts c
    where c.id = checkout_id and c.branch_id = current_setting('nac.branch', true)
  ))
  with check (exists (
    select 1 from public.restaurant_guest_checkouts c
    where c.id = checkout_id and c.branch_id = current_setting('nac.branch', true)
  ));
