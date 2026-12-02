-- Local / non-production proposal ledger for typed Foodics → NAC ingredient links.
-- Not a hosted production migration. Verified mappings stay inactive until a manager decides.

create table if not exists public.inventory_ingredient_mapping_proposals (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  native_foodics_id text not null,
  nac_ingredient_id uuid,
  human_code text,
  status text not null check (status in ('proposed', 'verified', 'rejected')),
  confidence text not null check (confidence in ('high', 'medium', 'low', 'none')),
  sku text,
  name text,
  branch_id text check (branch_id is null or branch_id in ('khobar', 'riyadh', 'jeddah')),
  provenance jsonb not null default '{}'::jsonb,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (record_type, native_foodics_id)
);

do $fk$
begin
  if to_regclass('public.inventory_ingredients') is not null
     and not exists (
       select 1 from pg_constraint
       where conname = 'inventory_ingredient_mapping_proposals_nac_ingredient_id_fkey'
         and conrelid = 'public.inventory_ingredient_mapping_proposals'::regclass
     ) then
    alter table public.inventory_ingredient_mapping_proposals
      add constraint inventory_ingredient_mapping_proposals_nac_ingredient_id_fkey
      foreign key (nac_ingredient_id) references public.inventory_ingredients(id);
  end if;
end
$fk$;

create table if not exists public.inventory_ingredient_mapping_audit (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid references public.inventory_ingredient_mapping_proposals(id) on delete cascade,
  action text not null,
  actor_email text,
  actor_role text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.inventory_ingredient_mapping_proposals enable row level security;
alter table public.inventory_ingredient_mapping_audit enable row level security;
