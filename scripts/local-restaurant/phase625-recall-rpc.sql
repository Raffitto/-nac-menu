-- Narrowly authorized order-item recall RPC.
-- Replaces direct UPDATE (status, status_at) on public.restaurant_order_items for nac_restaurant_api.
-- Not applied to production.

create or replace function public.restaurant_recall_order_item(p_item_id uuid)
returns text
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  ord public.restaurant_orders;
  sess public.restaurant_sessions;
  bill public.restaurant_bills;
  actor text;
begin
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found then
    raise exception 'item_not_found';
  end if;

  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;

  actor := public.restaurant_station_actor_role(item.branch_id);
  if actor is null or actor not in ('kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager', 'administrator') then
    raise exception 'role_forbidden';
  end if;
  if actor in ('bar', 'barista') and item.station_code is distinct from 'bar' then
    raise exception 'role_forbidden';
  end if;
  if actor in ('kitchen', 'chef') and item.station_code = 'bar' then
    raise exception 'role_forbidden';
  end if;

  select * into ord from public.restaurant_orders where id = item.order_id;
  if not found or ord.branch_id is distinct from item.branch_id then
    raise exception 'session_not_open';
  end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from item.branch_id or sess.status <> 'open' then
    raise exception 'session_not_open';
  end if;

  if item.bill_id is not null then
    select * into bill from public.restaurant_bills where id = item.bill_id;
    if found and bill.finalized_at is not null then
      raise exception 'bill_finalized';
    end if;
  end if;

  if item.collected_at is not null
     or item.delivered_at is not null
     or item.status not in ('accepted', 'preparing', 'ready') then
    raise exception 'recall_not_allowed';
  end if;

  update public.restaurant_order_items
    set status = 'queued',
        status_at = now()
    where id = item.id;

  perform public.restaurant_audit(
    item.branch_id,
    'item_recalled',
    item.id::text,
    jsonb_build_object(
      'previous_state', item.status,
      'resulting_state', 'queued'
    )
  );

  return 'queued';
end;
$function$;

revoke all on function public.restaurant_recall_order_item(uuid) from public;
do $recall_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.restaurant_recall_order_item(uuid) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.restaurant_recall_order_item(uuid) from authenticated;
  end if;
end
$recall_grants$;
grant execute on function public.restaurant_recall_order_item(uuid) to nac_restaurant_api;

revoke update (status, status_at) on public.restaurant_order_items from nac_restaurant_api;
