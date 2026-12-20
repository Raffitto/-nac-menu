-- Khobar Bar station and Affogato preparation stages. Not applied to production.
-- Coffee is prepared at Bar. There is no separate coffee station.

insert into public.restaurant_stations (branch_id, code, name, active)
values ('khobar', 'bar', 'Bar', true)
on conflict (branch_id, code) do update set name = excluded.name, active = true;

create table if not exists public.restaurant_preparation_stages (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  order_item_id uuid not null,
  position integer not null,
  station_code text not null,
  task text not null,
  status text not null default 'waiting' check (status in ('waiting', 'preparing', 'complete', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (order_item_id, position)
);

alter table public.restaurant_preparation_stages enable row level security;
alter table public.restaurant_preparation_stages force row level security;
drop policy if exists restaurant_preparation_branch on public.restaurant_preparation_stages;
create policy restaurant_preparation_branch on public.restaurant_preparation_stages
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
revoke insert, update, delete on public.restaurant_preparation_stages from nac_restaurant_api;
grant select on public.restaurant_preparation_stages to nac_restaurant_api;

create or replace function public.restaurant_station_actor_role(p_branch text)
returns text
language plpgsql
stable
security definer
set search_path to public
as $function$
declare
  branch text;
  active_branch text;
  actor_id text;
  grant_role text;
  pin_role text;
begin
  if lower(trim(coalesce(p_branch, ''))) ~ '(hettin|hittin|حطين)' then
    return null;
  end if;
  branch := public.nac_normalize_branch_id(p_branch);
  active_branch := public.nac_normalize_branch_id(current_setting('nac.branch', true));
  if branch is null or branch = 'hettin' or active_branch is distinct from branch then
    return null;
  end if;
  actor_id := public.nac_auth_email();
  if actor_id is null or actor_id = '' then
    return null;
  end if;
  select g.role into grant_role
  from public.restaurant_staff_grants g
  where lower(g.email) = actor_id
    and g.revoked_at is null
    and (g.branch_id = branch or (g.branch_id = '*' and g.role = 'administrator'))
  order by case g.role
    when 'administrator' then 0
    when 'manager' then 1
    when 'supervisor' then 2
    when 'kitchen' then 3
    when 'barista' then 4
    when 'food_runner' then 5
    when 'waiter' then 6
    when 'host' then 7
    when 'cashier' then 8
    else 9
  end
  limit 1;
  if grant_role is not null then
    return grant_role;
  end if;
  if exists (
    select 1 from public.restaurant_staff_grants g
    where lower(g.email) = actor_id
      and g.branch_id = branch
      and g.revoked_at is not null
  ) then
    return null;
  end if;
  select case p.role
    when 'runner' then 'food_runner'
    when 'bar' then 'barista'
    when 'chef' then 'kitchen'
    when 'reception' then 'host'
    else p.role
  end into pin_role
  from public.restaurant_service_pins p
  where lower(p.employee_id) = actor_id
    and p.branch_id = branch
    and p.revoked_at is null
    and (p.locked_until is null or p.locked_until <= now())
  limit 1;
  return pin_role;
end;
$function$;

revoke all on function public.restaurant_station_actor_role(text) from public;
grant execute on function public.restaurant_station_actor_role(text) to nac_restaurant_api;

create or replace function public.restaurant_init_preparation_stages(p_item_id uuid, p_stages jsonb)
returns integer
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
  ord public.restaurant_orders;
  sess public.restaurant_sessions;
  actor text;
  is_manager_grant boolean := false;
  is_canonical_affogato boolean := false;
  is_affogato_item boolean := false;
  inserted integer := 0;
  stage jsonb;
  pos integer;
  st_code text;
  st_task text;
begin
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found or item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  if item.branch_id <> 'khobar' then raise exception 'branch_forbidden'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from item.branch_id then
    raise exception 'branch_forbidden';
  end if;
  select * into ord from public.restaurant_orders where id = item.order_id;
  if not found or ord.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;
  actor := public.restaurant_station_actor_role(item.branch_id);
  if actor is null then raise exception 'role_forbidden'; end if;
  if exists (select 1 from public.restaurant_preparation_stages where order_item_id = item.id) then
    return 0;
  end if;
  if jsonb_typeof(p_stages) <> 'array' then raise exception 'stages_invalid'; end if;

  select exists (
    select 1 from public.restaurant_staff_grants g
    where lower(g.email) = public.nac_auth_email()
      and g.revoked_at is null
      and (g.branch_id = item.branch_id or (g.branch_id = '*' and g.role = 'administrator'))
      and g.role in ('supervisor', 'manager', 'administrator')
  ) into is_manager_grant;

  is_affogato_item := lower(coalesce(item.catalogue_item_id, '')) in (
    'f70639bb-93bf-4097-aec5-6dbf60c136d4',
    '976fbef8-f531-409c-99ce-4f6522383894',
    'a2c89e95-c087-422f-b360-22cf94f15f77'
  ) or (
    nullif(trim(coalesce(item.catalogue_item_id, '')), '') is null
    and lower(trim(coalesce(item.item_name, ''))) = 'affogato'
  );

  is_canonical_affogato := jsonb_array_length(p_stages) = 2
    and (p_stages -> 0 ->> 'position') ~ '^[0-9]+$'
    and (p_stages -> 0 ->> 'position')::integer = 1
    and (p_stages -> 0 ->> 'station') = 'kitchen'
    and trim(coalesce(p_stages -> 0 ->> 'task', '')) = 'Ice cream and cookie pieces'
    and (p_stages -> 1 ->> 'position') ~ '^[0-9]+$'
    and (p_stages -> 1 ->> 'position')::integer = 2
    and (p_stages -> 1 ->> 'station') = 'bar'
    and trim(coalesce(p_stages -> 1 ->> 'task', '')) = 'Coffee';

  if not is_manager_grant and (not is_affogato_item or not is_canonical_affogato) then
    raise exception 'role_forbidden';
  end if;

  for stage in select * from jsonb_array_elements(p_stages) loop
    pos := (stage ->> 'position')::integer;
    st_code := stage ->> 'station';
    st_task := nullif(trim(coalesce(stage ->> 'task', '')), '');
    if pos is null or pos < 1 or st_code not in ('kitchen', 'bar') or st_task is null then
      raise exception 'stages_invalid';
    end if;
    insert into public.restaurant_preparation_stages (branch_id, order_item_id, position, station_code, task, status)
    values (item.branch_id, item.id, pos, st_code, st_task, 'waiting')
    on conflict (order_item_id, position) do nothing;
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$function$;

revoke all on function public.restaurant_init_preparation_stages(uuid, jsonb) from public;
grant execute on function public.restaurant_init_preparation_stages(uuid, jsonb) to nac_restaurant_api;

create or replace function public.restaurant_set_station_status(p_order_id text, p_station_code text, p_status text)
returns integer
language plpgsql
security definer
set search_path to public
as $function$
declare
  ord public.restaurant_orders;
  sess public.restaurant_sessions;
  actor text;
  updated integer;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served') then raise exception 'status_invalid'; end if;
  select * into ord from public.restaurant_orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from ord.branch_id then raise exception 'order_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(ord.branch_id) then
    raise exception 'branch_forbidden';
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
  if actor in ('bar', 'barista') and p_station_code <> 'bar' then
    raise exception 'role_forbidden';
  end if;
  if actor in ('kitchen', 'chef') and p_station_code = 'bar' then
    raise exception 'role_forbidden';
  end if;
  update public.restaurant_order_items
    set status = p_status, status_at = now()
    where order_id = ord.id
      and branch_id = ord.branch_id
      and station_code = p_station_code
      and status <> 'cancelled'
      and not exists (
        select 1 from public.restaurant_preparation_stages stage
        where stage.order_item_id = restaurant_order_items.id
          and stage.status in ('waiting', 'preparing')
      );
  get diagnostics updated = row_count;
  if updated = 0 and exists (
    select 1
    from public.restaurant_order_items i
    join public.restaurant_preparation_stages stage on stage.order_item_id = i.id
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.station_code = p_station_code
      and i.status <> 'cancelled'
      and stage.status in ('waiting', 'preparing')
  ) then
    raise exception 'preparation_incomplete';
  end if;
  perform public.restaurant_audit(ord.branch_id, 'station_status', ord.id, jsonb_build_object('station_code', p_station_code, 'status', p_status));
  return updated;
end;
$function$;

revoke all on function public.restaurant_set_station_status(text, text, text) from public;
grant execute on function public.restaurant_set_station_status(text, text, text) to nac_restaurant_api;

insert into public.restaurant_item_stations (branch_id, catalogue_item_id, station_id)
select 'khobar', v.id, s.id
from (values
  ('01d98fc0-c58f-48b8-9add-e40106346a27'),
  ('0597acf8-cfa5-41c8-aad5-b4bc7198109c'),
  ('06c4ec95-fa60-4836-8ec5-0d0b24143f38'),
  ('0a9946e9-1e32-4090-8eb3-945446c29062'),
  ('0df642de-9962-43ca-95ab-e494444abdfe'),
  ('11ae1f19-6fc5-4997-a090-079a23f47b42'),
  ('13f8c10b-f8f4-4edb-9f83-63a3c5e76e0f'),
  ('c20ffa5e-a00c-4f35-8178-11dac1dd472c'),
  ('17bf8000-2487-424c-ab19-676f30257e2a'),
  ('2531503a-c456-42cf-817e-0a3e7e1e9826'),
  ('2687ca13-4fc5-4d13-935f-0efd7fb9c099'),
  ('2759deb5-f306-489f-8668-a2d1bea4cb58'),
  ('2fa6a037-5b2e-4841-a2c4-e5df28a40136'),
  ('36041397-06dc-48e9-89eb-2696dfd7b50a'),
  ('3dbb2189-763e-4e28-9e7e-e9633e81869b'),
  ('3dcaf9f6-e6b4-45fa-9787-c3c6927fd341'),
  ('44c15367-8a38-46d8-b8ed-33f8af1ddb63'),
  ('45ef1cb1-5aa2-4164-b957-adc63d63219f'),
  ('4c9a6dcd-7014-4935-8fe8-632daa8ec186'),
  ('5ba274f9-0197-486c-ac03-6e584c17978f'),
  ('5e234291-72cc-4cdd-8c94-f159911f1462'),
  ('645257f0-d51e-45ea-bdb4-5fc21e77a6d1'),
  ('7ed0ad3a-5804-4095-b41d-b17a45e0528e'),
  ('8251f486-75b2-400a-b177-54dbc91524e2'),
  ('89ae6f3f-d68c-443e-829b-6b19ab56475f'),
  ('c34d338c-1636-4ddb-9623-7137b64c7015'),
  ('90eca810-04f3-4f28-98b6-5d943bd0bceb'),
  ('93592480-3ed2-4223-a4ef-e0e35cb5b95c'),
  ('93fce2c8-5fb3-4938-8c0b-705d9fc30e4e'),
  ('996f36bb-cb84-43c2-b749-05da1d8a4c09'),
  ('a438029a-4f95-40a5-9571-ec1f6c3bdfa9'),
  ('a8379c9f-ed19-448a-88a4-ee67c5092e29'),
  ('b85fea42-d178-4900-affe-cecb3a31e413'),
  ('bfd20bf6-213d-424b-be51-e56dcbcd1605'),
  ('c0902f37-a450-4db0-bf59-4b42d1f4c9fe'),
  ('c58bc371-1702-44f0-9c39-fd3de4ca902c'),
  ('c89fdf44-65c9-42e6-8e8a-bfe1720d3d50'),
  ('d29d2139-1894-4156-be0c-9df8cc59e897'),
  ('d5eae414-6b38-4ffb-8002-6f130fca3bf5'),
  ('d7e46ec2-c5da-4f7c-a745-68948a3e44cb'),
  ('e73c123f-26c1-42d4-aa94-911f75f9571c'),
  ('ebd72056-e4a0-4d41-b5ab-fd145140844a'),
  ('ef548ae7-f944-4497-9c36-e4cb336d914f'),
  ('f02d7833-8cb9-4f97-9a50-6e20525cebf9'),
  ('f163dcaa-b51f-4a32-bfc4-79b58bc9bbbd'),
  ('f1f802c8-5d27-40ca-8bca-b506a8b28784'),
  ('f3bc3f08-44e1-497e-8d19-a059f4445475'),
  ('fb28270d-c92e-4a1e-a403-dee20f753f33'),
  ('fb9e84fc-8b4e-40d8-9e8d-8ed14552e0de')
) as v(id)
join public.restaurant_stations s on s.branch_id = 'khobar' and s.code = 'bar'
on conflict (branch_id, catalogue_item_id) do update set station_id = excluded.station_id;

-- Stage changes run as the table owner so the API role does not update order lines directly.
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
  perform public.restaurant_audit(item.branch_id, 'preparation_cancelled', item.id::text, '{}'::jsonb);
end;
$function$;

revoke all on function public.restaurant_cancel_preparation(uuid) from public;
grant execute on function public.restaurant_cancel_preparation(uuid) to nac_restaurant_api;

-- Direct item-status updates cannot skip an open Affogato stage.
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

