-- Narrowly authorized order-item recall, monotonic collection/delivery, and order-status RPCs.
-- Replaces direct UPDATE (status, status_at, collected_at, collected_by, delivered_at, delivered_by)
-- on public.restaurant_order_items for nac_restaurant_api.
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
    select * into bill from public.restaurant_bills where id = item.bill_id for update;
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

create or replace function public.restaurant_collect_order_item(p_item_id uuid)
returns boolean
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
  if actor is null or actor not in ('waiter', 'food_runner', 'runner', 'kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager', 'administrator') then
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
    select * into bill from public.restaurant_bills where id = item.bill_id for update;
    if found and bill.finalized_at is not null then
      raise exception 'bill_finalized';
    end if;
  end if;

  if item.status <> 'ready' or item.collected_at is not null then
    return false;
  end if;

  update public.restaurant_order_items
    set collected_at = now(),
        collected_by = coalesce(nullif(public.nac_auth_email(), ''), collected_by)
    where id = item.id
      and collected_at is null;

  if not found then
    return false;
  end if;

  perform public.restaurant_audit(
    item.branch_id,
    'item_collected',
    item.id::text,
    jsonb_build_object('collected_by', public.nac_auth_email())
  );

  return true;
end;
$function$;

create or replace function public.restaurant_deliver_order_item(p_item_id uuid)
returns boolean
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
  if actor is null or actor not in ('waiter', 'food_runner', 'runner', 'kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager', 'administrator') then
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
    select * into bill from public.restaurant_bills where id = item.bill_id for update;
    if found and bill.finalized_at is not null then
      raise exception 'bill_finalized';
    end if;
  end if;

  if item.status not in ('ready', 'served') then
    raise exception 'deliver_not_allowed';
  end if;

  if item.delivered_at is not null then
    return false;
  end if;

  update public.restaurant_order_items
    set delivered_at = now(),
        delivered_by = coalesce(nullif(public.nac_auth_email(), ''), delivered_by)
    where id = item.id
      and delivered_at is null;

  if not found then
    return false;
  end if;

  perform public.restaurant_audit(
    item.branch_id,
    'item_delivered',
    item.id::text,
    jsonb_build_object('delivered_by', public.nac_auth_email())
  );

  return true;
end;
$function$;

create or replace function public.restaurant_set_order_status(p_order_id text, p_status text)
returns integer
language plpgsql
security definer
set search_path to public
as $function$
declare
  ord public.restaurant_orders;
  actor text;
  updated integer;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'status_invalid';
  end if;
  select * into ord from public.restaurant_orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(ord.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  if p_status = 'cancelled' then
    if not exists (
      select 1 from public.restaurant_staff_grants g
      where lower(g.email) = public.nac_auth_email()
        and g.revoked_at is null
        and (g.branch_id = ord.branch_id or (g.branch_id = '*' and g.role = 'administrator'))
        and g.role in ('manager', 'administrator')
    ) then
      raise exception 'role_forbidden';
    end if;
    update public.restaurant_preparation_stages s
      set status = 'cancelled'
      from public.restaurant_order_items i
      where s.order_item_id = i.id
        and i.order_id = ord.id
        and s.branch_id = ord.branch_id
        and s.status in ('waiting', 'preparing');
    delete from public.restaurant_affogato_handoffs h
      using public.restaurant_order_items i
      where h.order_item_id = i.id
        and i.order_id = ord.id
        and h.branch_id = ord.branch_id;
    update public.restaurant_order_items
      set status = p_status, status_at = now()
      where order_id = ord.id and branch_id = ord.branch_id and status <> 'cancelled';
    get diagnostics updated = row_count;
    perform public.restaurant_audit(ord.branch_id, 'order_status', ord.id, jsonb_build_object('status', p_status));
    return updated;
  end if;

  actor := public.restaurant_station_actor_role(ord.branch_id);
  if actor is null then
    raise exception 'role_forbidden';
  end if;
  if p_status = 'served' then
    if actor not in ('waiter', 'food_runner', 'runner', 'kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager', 'administrator') then
      raise exception 'role_forbidden';
    end if;
  elsif actor not in ('kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager', 'administrator') then
    raise exception 'role_forbidden';
  end if;

  update public.restaurant_order_items
    set status = p_status, status_at = now()
    where order_id = ord.id
      and branch_id = ord.branch_id
      and status <> 'cancelled'
      and not (line_minor is not null and station_code is null)
      and not exists (
        select 1 from public.restaurant_preparation_stages stage
        where stage.order_item_id = restaurant_order_items.id
          and stage.status in ('waiting', 'preparing')
      )
      and (
        actor not in ('bar', 'barista')
        or station_code = 'bar'
      )
      and (
        actor not in ('kitchen', 'chef')
        or station_code is distinct from 'bar'
      );
  get diagnostics updated = row_count;
  if updated = 0 and exists (
    select 1
    from public.restaurant_order_items i
    join public.restaurant_preparation_stages stage on stage.order_item_id = i.id
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.status <> 'cancelled'
      and stage.status in ('waiting', 'preparing')
  ) then
    raise exception 'preparation_incomplete';
  end if;
  perform public.restaurant_audit(ord.branch_id, 'order_status', ord.id, jsonb_build_object('status', p_status));
  return updated;
end;
$function$;

revoke all on function public.restaurant_recall_order_item(uuid) from public;
revoke all on function public.restaurant_collect_order_item(uuid) from public;
revoke all on function public.restaurant_deliver_order_item(uuid) from public;
revoke all on function public.restaurant_set_order_status(text, text) from public;
revoke all on function public.restaurant_set_item_status(uuid, text) from public;
revoke all on function public.restaurant_confirm_affogato_handoff(uuid, text) from public;
revoke all on function public.restaurant_set_station_status(text, text, text) from public;

do $recall_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.restaurant_recall_order_item(uuid) from anon;
    revoke all on function public.restaurant_collect_order_item(uuid) from anon;
    revoke all on function public.restaurant_deliver_order_item(uuid) from anon;
    revoke all on function public.restaurant_set_order_status(text, text) from anon;
    revoke all on function public.restaurant_set_item_status(uuid, text) from anon;
    revoke all on function public.restaurant_confirm_affogato_handoff(uuid, text) from anon;
    revoke all on function public.restaurant_set_station_status(text, text, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.restaurant_recall_order_item(uuid) from authenticated;
    revoke all on function public.restaurant_collect_order_item(uuid) from authenticated;
    revoke all on function public.restaurant_deliver_order_item(uuid) from authenticated;
    revoke all on function public.restaurant_set_order_status(text, text) from authenticated;
    revoke all on function public.restaurant_set_item_status(uuid, text) from authenticated;
    revoke all on function public.restaurant_confirm_affogato_handoff(uuid, text) from authenticated;
    revoke all on function public.restaurant_set_station_status(text, text, text) from authenticated;
  end if;
end
$recall_grants$;

grant execute on function public.restaurant_recall_order_item(uuid) to nac_restaurant_api;
grant execute on function public.restaurant_collect_order_item(uuid) to nac_restaurant_api;
grant execute on function public.restaurant_deliver_order_item(uuid) to nac_restaurant_api;
grant execute on function public.restaurant_set_order_status(text, text) to nac_restaurant_api;
grant execute on function public.restaurant_set_item_status(uuid, text) to nac_restaurant_api;
grant execute on function public.restaurant_confirm_affogato_handoff(uuid, text) to nac_restaurant_api;
grant execute on function public.restaurant_set_station_status(text, text, text) to nac_restaurant_api;

revoke update (status, status_at, collected_at, collected_by, delivered_at, delivered_by) on public.restaurant_order_items from nac_restaurant_api;
