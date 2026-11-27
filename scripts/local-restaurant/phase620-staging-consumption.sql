-- Local staging consumption ledger. Not a hosted migration.
-- Rows are written only when the session explicitly sets nac.consumption = staging.
-- A financial refund does not insert a reversal.

create table if not exists public.restaurant_recipe_snapshots (
  id text primary key,
  branch_id text not null,
  catalogue_item_id text not null,
  version_id text not null,
  approved boolean not null default false,
  document jsonb not null,
  unique (branch_id, catalogue_item_id, version_id)
);

alter table public.restaurant_recipe_snapshots enable row level security;
alter table public.restaurant_recipe_snapshots force row level security;
drop policy if exists restaurant_recipe_snapshot_branch on public.restaurant_recipe_snapshots;
create policy restaurant_recipe_snapshot_branch on public.restaurant_recipe_snapshots
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert on public.restaurant_recipe_snapshots to nac_restaurant_api;

create table if not exists public.restaurant_consumption_movements (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  order_item_id uuid not null,
  recipe_version_id text not null,
  ingredient_id text not null,
  quantity numeric not null,
  unit text not null,
  kind text not null check (kind in ('consume', 'reversal')),
  idempotency_key text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (branch_id, idempotency_key, ingredient_id)
);

alter table public.restaurant_consumption_movements enable row level security;
alter table public.restaurant_consumption_movements force row level security;
drop policy if exists restaurant_consumption_branch on public.restaurant_consumption_movements;
create policy restaurant_consumption_branch on public.restaurant_consumption_movements
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert on public.restaurant_consumption_movements to nac_restaurant_api;

create table if not exists public.restaurant_staging_stock (
  branch_id text not null,
  ingredient_id text not null,
  unit text not null,
  quantity numeric not null,
  primary key (branch_id, ingredient_id, unit)
);

alter table public.restaurant_staging_stock enable row level security;
alter table public.restaurant_staging_stock force row level security;
drop policy if exists restaurant_staging_stock_branch on public.restaurant_staging_stock;
create policy restaurant_staging_stock_branch on public.restaurant_staging_stock
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert, update on public.restaurant_staging_stock to nac_restaurant_api;

create or replace function public.restaurant_post_consumption(
  p_item_id uuid,
  p_version text,
  p_kind text,
  p_reason text,
  p_key text,
  p_lines jsonb
) returns setof public.restaurant_consumption_movements
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  line jsonb;
  inserted_id uuid;
begin
  if current_setting('nac.consumption', true) is distinct from 'staging' then
    raise exception 'consumption_disabled';
  end if;
  if p_kind not in ('consume', 'reversal') then raise exception 'consumption_kind_invalid'; end if;
  if p_reason = 'refund' then raise exception 'refund_does_not_restore_stock'; end if;
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from item.branch_id then
    raise exception 'branch_forbidden';
  end if;
  for line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    inserted_id := null;
    insert into public.restaurant_consumption_movements (
      branch_id, order_item_id, recipe_version_id, ingredient_id, quantity, unit, kind, idempotency_key, reason
    ) values (
      item.branch_id, item.id, p_version, line->>'ingredientId', (line->>'quantity')::numeric, line->>'unit',
      p_kind, p_key, p_reason
    )
    on conflict (branch_id, idempotency_key, ingredient_id) do nothing
    returning id into inserted_id;
    if inserted_id is not null then
      if p_kind = 'consume' then
        update public.restaurant_staging_stock
          set quantity = quantity - (line->>'quantity')::numeric
          where branch_id = item.branch_id
            and ingredient_id = line->>'ingredientId'
            and unit = line->>'unit';
      else
        update public.restaurant_staging_stock
          set quantity = quantity + (line->>'quantity')::numeric
          where branch_id = item.branch_id
            and ingredient_id = line->>'ingredientId'
            and unit = line->>'unit';
      end if;
    end if;
  end loop;
  return query
    select * from public.restaurant_consumption_movements
    where order_item_id = item.id and idempotency_key = p_key
    order by ingredient_id;
end;
$function$;

revoke all on function public.restaurant_post_consumption(uuid, text, text, text, text, jsonb) from public;
grant execute on function public.restaurant_post_consumption(uuid, text, text, text, text, jsonb) to nac_restaurant_api;
