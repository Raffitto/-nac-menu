-- Local / non-production Affogato runner handoff ledger.
-- One order item, one charge. Bar becomes actionable only after confirmation.
-- Database-enforced: restaurant_advance_preparation requires a confirmed handoff before Bar.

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
revoke insert, update, delete on public.restaurant_affogato_handoffs from nac_restaurant_api;
grant select on public.restaurant_affogato_handoffs to nac_restaurant_api;

create or replace function public.restaurant_confirm_affogato_handoff(p_item_id uuid, p_role text default null)
returns jsonb
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  ord public.restaurant_orders;
  sess public.restaurant_sessions;
  actor text;
  kitchen_status text;
  bar_status text;
  existing public.restaurant_affogato_handoffs;
begin
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found or item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  select * into ord from public.restaurant_orders where id = item.order_id;
  if not found or ord.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  actor := public.restaurant_station_actor_role(item.branch_id);
  if actor is null then
    raise exception 'role_forbidden';
  end if;
  if actor not in ('runner', 'food_runner', 'manager', 'administrator', 'supervisor') then
    raise exception 'runner_required';
  end if;
  if p_role is not null and p_role not in ('runner', 'food_runner', 'manager', 'administrator', 'supervisor') then
    raise exception 'runner_required';
  end if;
  select status into kitchen_status
  from public.restaurant_preparation_stages
  where order_item_id = item.id and branch_id = item.branch_id and station_code = 'kitchen'
  order by position limit 1
  for update;
  select status into bar_status
  from public.restaurant_preparation_stages
  where order_item_id = item.id and branch_id = item.branch_id and station_code = 'bar'
  order by position limit 1
  for update;
  if kitchen_status is null or bar_status is null then
    raise exception 'affogato_stages_required';
  end if;
  if kitchen_status = 'cancelled' or bar_status = 'cancelled' then
    raise exception 'item_not_found';
  end if;
  if kitchen_status <> 'complete' then
    raise exception 'kitchen_incomplete';
  end if;
  select * into existing from public.restaurant_affogato_handoffs where order_item_id = item.id for update;
  if found and existing.confirmed then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'orderItemId', item.id,
      'confirmed', true,
      'confirmedByRole', existing.confirmed_by_role,
      'confirmedAt', existing.confirmed_at,
      'event', existing.event
    );
  end if;
  insert into public.restaurant_affogato_handoffs (order_item_id, branch_id, confirmed, confirmed_by_role, confirmed_at, event)
  values (item.id, item.branch_id, true, actor, now(), 'kitchen_to_bar_runner_handoff')
  on conflict (order_item_id) do update
    set confirmed = true,
        confirmed_by_role = excluded.confirmed_by_role,
        confirmed_at = excluded.confirmed_at,
        event = excluded.event
  returning * into existing;
  perform public.restaurant_audit(
    item.branch_id,
    'affogato_handoff',
    item.id::text,
    jsonb_build_object('confirmed_by_role', actor, 'event', existing.event)
  );
  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'orderItemId', item.id,
    'confirmed', true,
    'confirmedByRole', existing.confirmed_by_role,
    'confirmedAt', existing.confirmed_at,
    'event', existing.event
  );
end;
$function$;

revoke all on function public.restaurant_confirm_affogato_handoff(uuid, text) from public;
grant execute on function public.restaurant_confirm_affogato_handoff(uuid, text) to nac_restaurant_api;

-- Re-assert advance gate with DB handoff before Bar preparation.
create or replace function public.restaurant_advance_preparation(p_item_id uuid, p_status text)
returns text
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  ord public.restaurant_orders;
  sess public.restaurant_sessions;
  actor text;
  current public.restaurant_preparation_stages;
  nxt public.restaurant_preparation_stages;
  station public.restaurant_stations;
  handoff_ok boolean;
  needs_handoff boolean;
begin
  if p_status not in ('preparing', 'ready') then raise exception 'status_invalid'; end if;
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found or item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  select * into ord from public.restaurant_orders where id = item.order_id;
  if not found or ord.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  actor := public.restaurant_station_actor_role(item.branch_id);
  if actor is null then raise exception 'role_forbidden'; end if;
  select * into current
  from public.restaurant_preparation_stages
  where order_item_id = item.id and branch_id = item.branch_id and status in ('waiting', 'preparing')
  order by position
  limit 1
  for update;
  if not found then raise exception 'preparation_complete'; end if;
  if actor not in ('manager', 'administrator', 'supervisor')
     and not (current.station_code = 'kitchen' and actor in ('kitchen', 'chef'))
     and not (current.station_code = 'bar' and actor in ('bar', 'barista')) then
    raise exception 'role_forbidden';
  end if;
  select exists (
    select 1 from public.restaurant_preparation_stages k
    join public.restaurant_preparation_stages b
      on b.order_item_id = k.order_item_id and b.branch_id = k.branch_id and b.station_code = 'bar'
    where k.order_item_id = item.id and k.branch_id = item.branch_id and k.station_code = 'kitchen'
  ) into needs_handoff;
  if needs_handoff and current.station_code = 'bar' then
    select exists (
      select 1 from public.restaurant_affogato_handoffs h
      where h.order_item_id = item.id and h.confirmed = true and h.branch_id = item.branch_id
    ) into handoff_ok;
    if not handoff_ok then
      raise exception 'runner_handoff_required';
    end if;
  end if;
  if p_status = 'preparing' then
    update public.restaurant_preparation_stages set status = 'preparing' where id = current.id and status = 'waiting';
    update public.restaurant_order_items
      set status = 'preparing', status_at = now()
      where id = item.id and status in ('queued', 'accepted');
    perform public.restaurant_audit(item.branch_id, 'preparation_stage', item.id::text, jsonb_build_object('station_code', current.station_code, 'status', 'preparing'));
    return case when current.station_code = 'bar' then 'Bar preparing' else 'Kitchen preparing' end;
  end if;
  update public.restaurant_preparation_stages set status = 'complete' where id = current.id;
  select * into nxt
  from public.restaurant_preparation_stages
  where order_item_id = item.id and branch_id = item.branch_id and position > current.position and status <> 'cancelled'
  order by position
  limit 1;
  if found then
    select * into station from public.restaurant_stations
    where branch_id = item.branch_id and code = nxt.station_code and active is not false;
    if not found then raise exception 'station_not_configured'; end if;
    update public.restaurant_order_items
      set station_id = station.id, station_code = station.code, station_name = station.name,
          status = 'queued', status_at = now()
      where id = item.id;
    perform public.restaurant_audit(item.branch_id, 'preparation_stage', item.id::text, jsonb_build_object('station_code', current.station_code, 'status', 'complete', 'next_station', nxt.station_code));
    return 'Ready for Bar';
  end if;
  update public.restaurant_order_items
    set status = 'ready', status_at = now()
    where id = item.id and status <> 'served';
  perform public.restaurant_audit(item.branch_id, 'preparation_stage', item.id::text, jsonb_build_object('station_code', current.station_code, 'status', 'complete'));
  return 'Completed';
end;
$function$;

revoke all on function public.restaurant_advance_preparation(uuid, text) from public;
grant execute on function public.restaurant_advance_preparation(uuid, text) to nac_restaurant_api;

create or replace function public.restaurant_cancel_preparation(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
begin
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  if not exists (
    select 1 from public.restaurant_staff_grants g
    where lower(g.email) = public.nac_auth_email()
      and g.revoked_at is null
      and (g.branch_id = item.branch_id or (g.branch_id = '*' and g.role = 'administrator'))
      and g.role in ('manager', 'administrator')
  ) then
    raise exception 'role_forbidden';
  end if;
  update public.restaurant_preparation_stages
    set status = 'cancelled'
    where order_item_id = item.id and branch_id = item.branch_id and status in ('waiting', 'preparing');
  delete from public.restaurant_affogato_handoffs where order_item_id = item.id and branch_id = item.branch_id;
  perform public.restaurant_audit(item.branch_id, 'preparation_cancelled', item.id::text, '{}'::jsonb);
end;
$function$;

revoke all on function public.restaurant_cancel_preparation(uuid) from public;
grant execute on function public.restaurant_cancel_preparation(uuid) to nac_restaurant_api;

create or replace function public.restaurant_set_item_status(p_item_id uuid, p_status text)
returns text
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  actor text;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'status_invalid';
  end if;
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  if item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  if exists (
    select 1 from public.restaurant_preparation_stages stage
    where stage.order_item_id = item.id
      and stage.status in ('waiting', 'preparing')
  ) and p_status <> 'cancelled' then
    raise exception 'preparation_incomplete';
  end if;
  if item.line_minor is not null and item.station_code is null and p_status <> 'cancelled' then
    raise exception 'station_not_configured';
  end if;
  if p_status = 'cancelled' then
    if not exists (
      select 1 from public.restaurant_staff_grants g
      where lower(g.email) = public.nac_auth_email()
        and g.revoked_at is null
        and (g.branch_id = item.branch_id or (g.branch_id = '*' and g.role = 'administrator'))
        and g.role in ('manager', 'administrator')
    ) then
      raise exception 'role_forbidden';
    end if;
    update public.restaurant_preparation_stages
      set status = 'cancelled'
      where order_item_id = item.id and branch_id = item.branch_id and status in ('waiting', 'preparing');
    delete from public.restaurant_affogato_handoffs where order_item_id = item.id and branch_id = item.branch_id;
  else
    actor := public.restaurant_station_actor_role(item.branch_id);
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
    if actor in ('bar', 'barista') and item.station_code is distinct from 'bar' then
      raise exception 'role_forbidden';
    end if;
    if actor in ('kitchen', 'chef') and item.station_code = 'bar' then
      raise exception 'role_forbidden';
    end if;
  end if;
  update public.restaurant_order_items
    set status = p_status, status_at = now()
    where id = item.id;
  perform public.restaurant_audit(item.branch_id, 'item_status', item.id::text, jsonb_build_object('status', p_status));
  return p_status;
end;
$function$;

revoke all on function public.restaurant_set_item_status(uuid, text) from public;
grant execute on function public.restaurant_set_item_status(uuid, text) to nac_restaurant_api;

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
  if p_status not in ('queued', 'accepted', 'preparing', 'ready', 'served', 'cancelled') then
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

revoke all on function public.restaurant_set_order_status(text, text) from public;
grant execute on function public.restaurant_set_order_status(text, text) to nac_restaurant_api;
