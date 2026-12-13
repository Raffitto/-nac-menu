-- Step 45: Strict server-side status-transition, open-session, finalized-bill,
-- and collected/delivered guards across order, station, item, and staged-prep RPCs.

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
  bill public.restaurant_bills;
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
  if item.bill_id is not null then
    select * into bill from public.restaurant_bills where id = item.bill_id for update;
    if found and bill.finalized_at is not null then
      raise exception 'bill_finalized';
    end if;
  end if;
  if item.collected_at is not null or item.delivered_at is not null or item.status in ('ready', 'served') then
    raise exception 'transition_not_allowed';
  end if;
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

create or replace function public.restaurant_set_item_status(p_item_id uuid, p_status text)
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
  current_rank integer;
  target_rank integer;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'status_invalid';
  end if;
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found or item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(item.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  select * into ord from public.restaurant_orders where id = item.order_id;
  if not found or ord.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from item.branch_id then raise exception 'item_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;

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
    if item.bill_id is not null then
      select * into bill from public.restaurant_bills where id = item.bill_id for update;
      if found and bill.finalized_at is not null then
        raise exception 'bill_finalized';
      end if;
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
    if item.bill_id is not null then
      select * into bill from public.restaurant_bills where id = item.bill_id for update;
      if found and bill.finalized_at is not null then
        raise exception 'bill_finalized';
      end if;
    end if;
    if exists (
      select 1 from public.restaurant_preparation_stages stage
      where stage.order_item_id = item.id
        and stage.status in ('waiting', 'preparing')
    ) then
      raise exception 'preparation_incomplete';
    end if;
    if item.line_minor is not null and item.station_code is null then
      raise exception 'station_not_configured';
    end if;
    if p_status in ('accepted', 'preparing', 'ready') and (item.collected_at is not null or item.delivered_at is not null) then
      raise exception 'transition_not_allowed';
    end if;
    if p_status = 'served' then
      if item.delivered_at is not null then
        raise exception 'transition_not_allowed';
      end if;
      if item.collected_at is not null and item.status <> 'ready' then
        raise exception 'transition_not_allowed';
      end if;
    end if;
    current_rank := case item.status
      when 'queued' then 1
      when 'accepted' then 2
      when 'preparing' then 3
      when 'ready' then 4
      when 'served' then 5
      else 0
    end;
    target_rank := case p_status
      when 'accepted' then 2
      when 'preparing' then 3
      when 'ready' then 4
      when 'served' then 5
      else 0
    end;
    if current_rank = 0 or target_rank = 0 or current_rank >= target_rank then
      raise exception 'transition_not_allowed';
    end if;
  end if;

  update public.restaurant_order_items
    set status = p_status, status_at = now()
    where id = item.id;
  perform public.restaurant_audit(item.branch_id, 'item_status', item.id::text, jsonb_build_object('status', p_status));
  return p_status;
end;
$function$;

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
  item_row record;
  target_rank integer;
  current_rank integer;
  eligible_ids uuid[] := '{}';
  blocked_finalized integer := 0;
  blocked_transition integer := 0;
  blocked_open_stage integer := 0;
  already_at_target integer := 0;
  updated integer := 0;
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

  target_rank := case p_status
    when 'accepted' then 2
    when 'preparing' then 3
    when 'ready' then 4
    when 'served' then 5
    else 0
  end;

  perform 1
  from public.restaurant_bills b
  where b.id in (
    select distinct i.bill_id
    from public.restaurant_order_items i
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.station_code = p_station_code
      and i.status <> 'cancelled'
      and i.bill_id is not null
  )
  order by b.id
  for update;

  for item_row in
    select i.id,
           i.status,
           i.collected_at,
           i.delivered_at,
           b.finalized_at as bill_finalized_at,
           exists (
             select 1 from public.restaurant_preparation_stages stage
             where stage.order_item_id = i.id
               and stage.status in ('waiting', 'preparing')
           ) as has_open_stage
    from public.restaurant_order_items i
    left join public.restaurant_bills b on b.id = i.bill_id
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.station_code = p_station_code
      and i.status <> 'cancelled'
    order by i.id
    for update of i
  loop
    if item_row.has_open_stage then
      blocked_open_stage := blocked_open_stage + 1;
      continue;
    end if;
    if item_row.bill_finalized_at is not null then
      blocked_finalized := blocked_finalized + 1;
      continue;
    end if;
    if p_status in ('accepted', 'preparing', 'ready') and (item_row.collected_at is not null or item_row.delivered_at is not null) then
      blocked_transition := blocked_transition + 1;
      continue;
    end if;
    if p_status = 'served' then
      if item_row.delivered_at is not null then
        blocked_transition := blocked_transition + 1;
        continue;
      end if;
      if item_row.collected_at is not null and item_row.status <> 'ready' then
        blocked_transition := blocked_transition + 1;
        continue;
      end if;
    end if;
    current_rank := case item_row.status
      when 'queued' then 1
      when 'accepted' then 2
      when 'preparing' then 3
      when 'ready' then 4
      when 'served' then 5
      else 0
    end;
    if current_rank = 0 or current_rank > target_rank then
      blocked_transition := blocked_transition + 1;
      continue;
    end if;
    if current_rank = target_rank then
      already_at_target := already_at_target + 1;
      continue;
    end if;
    eligible_ids := array_append(eligible_ids, item_row.id);
  end loop;

  if coalesce(array_length(eligible_ids, 1), 0) > 0 then
    update public.restaurant_order_items
      set status = p_status, status_at = now()
      where id = any(eligible_ids);
    get diagnostics updated = row_count;
    perform public.restaurant_audit(ord.branch_id, 'station_status', ord.id, jsonb_build_object('station_code', p_station_code, 'status', p_status));
    return updated;
  end if;

  if blocked_finalized > 0 then
    raise exception 'bill_finalized';
  end if;
  if blocked_transition > 0 or already_at_target > 0 then
    raise exception 'transition_not_allowed';
  end if;
  if blocked_open_stage > 0 then
    raise exception 'preparation_incomplete';
  end if;
  return 0;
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
  sess public.restaurant_sessions;
  actor text;
  item_row record;
  target_rank integer;
  current_rank integer;
  ord_rank integer;
  eligible_ids uuid[] := '{}';
  blocked_finalized integer := 0;
  blocked_transition integer := 0;
  blocked_open_stage integer := 0;
  already_at_target integer := 0;
  updated integer := 0;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'status_invalid';
  end if;
  select * into ord from public.restaurant_orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  select * into sess from public.restaurant_sessions where id = ord.session_id;
  if not found or sess.branch_id is distinct from ord.branch_id then raise exception 'order_not_found'; end if;
  if sess.status <> 'open' then raise exception 'session_not_open'; end if;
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
    perform 1
    from public.restaurant_bills b
    where b.id in (
      select distinct i.bill_id
      from public.restaurant_order_items i
      where i.order_id = ord.id
        and i.branch_id = ord.branch_id
        and i.status <> 'cancelled'
        and i.bill_id is not null
    )
    order by b.id
    for update;

    for item_row in
      select i.id, b.finalized_at as bill_finalized_at
      from public.restaurant_order_items i
      left join public.restaurant_bills b on b.id = i.bill_id
      where i.order_id = ord.id
        and i.branch_id = ord.branch_id
        and i.status <> 'cancelled'
      order by i.id
      for update of i
    loop
      if item_row.bill_finalized_at is not null then
        blocked_finalized := blocked_finalized + 1;
      else
        eligible_ids := array_append(eligible_ids, item_row.id);
      end if;
    end loop;

    if blocked_finalized > 0 then
      raise exception 'bill_finalized';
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
    if coalesce(array_length(eligible_ids, 1), 0) > 0 then
      update public.restaurant_order_items
        set status = p_status, status_at = now()
        where id = any(eligible_ids);
      get diagnostics updated = row_count;
    end if;
    update public.restaurant_orders set status = p_status where id = ord.id;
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

  target_rank := case p_status
    when 'accepted' then 2
    when 'preparing' then 3
    when 'ready' then 4
    when 'served' then 5
    else 0
  end;

  perform 1
  from public.restaurant_bills b
  where b.id in (
    select distinct i.bill_id
    from public.restaurant_order_items i
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.status <> 'cancelled'
      and i.bill_id is not null
  )
  order by b.id
  for update;

  for item_row in
    select i.id,
           i.status,
           i.collected_at,
           i.delivered_at,
           i.station_code,
           i.line_minor,
           b.finalized_at as bill_finalized_at,
           exists (
             select 1 from public.restaurant_preparation_stages stage
             where stage.order_item_id = i.id
               and stage.status in ('waiting', 'preparing')
           ) as has_open_stage
    from public.restaurant_order_items i
    left join public.restaurant_bills b on b.id = i.bill_id
    where i.order_id = ord.id
      and i.branch_id = ord.branch_id
      and i.status <> 'cancelled'
      and not (i.line_minor is not null and i.station_code is null)
      and (actor not in ('bar', 'barista') or i.station_code = 'bar')
      and (actor not in ('kitchen', 'chef') or i.station_code is distinct from 'bar')
    order by i.id
    for update of i
  loop
    if item_row.has_open_stage then
      blocked_open_stage := blocked_open_stage + 1;
      continue;
    end if;
    if item_row.bill_finalized_at is not null then
      blocked_finalized := blocked_finalized + 1;
      continue;
    end if;
    if p_status in ('accepted', 'preparing', 'ready') and (item_row.collected_at is not null or item_row.delivered_at is not null) then
      blocked_transition := blocked_transition + 1;
      continue;
    end if;
    if p_status = 'served' then
      if item_row.delivered_at is not null then
        blocked_transition := blocked_transition + 1;
        continue;
      end if;
      if item_row.collected_at is not null and item_row.status <> 'ready' then
        blocked_transition := blocked_transition + 1;
        continue;
      end if;
    end if;
    current_rank := case item_row.status
      when 'queued' then 1
      when 'accepted' then 2
      when 'preparing' then 3
      when 'ready' then 4
      when 'served' then 5
      else 0
    end;
    if current_rank = 0 or current_rank > target_rank then
      blocked_transition := blocked_transition + 1;
      continue;
    end if;
    if current_rank = target_rank then
      already_at_target := already_at_target + 1;
      continue;
    end if;
    eligible_ids := array_append(eligible_ids, item_row.id);
  end loop;

  if coalesce(array_length(eligible_ids, 1), 0) > 0 then
    update public.restaurant_order_items
      set status = p_status, status_at = now()
      where id = any(eligible_ids);
    get diagnostics updated = row_count;
    ord_rank := case ord.status
      when 'open' then 0
      when 'queued' then 1
      when 'accepted' then 2
      when 'preparing' then 3
      when 'ready' then 4
      when 'served' then 5
      else 0
    end;
    if ord_rank < target_rank then
      update public.restaurant_orders set status = p_status where id = ord.id;
    end if;
    perform public.restaurant_audit(ord.branch_id, 'order_status', ord.id, jsonb_build_object('status', p_status));
    return updated;
  end if;

  if blocked_finalized > 0 then
    raise exception 'bill_finalized';
  end if;
  if blocked_transition > 0 then
    raise exception 'transition_not_allowed';
  end if;
  if already_at_target > 0 and blocked_open_stage > 0 then
    return 0;
  end if;
  if already_at_target > 0 then
    raise exception 'transition_not_allowed';
  end if;
  if blocked_open_stage > 0 then
    raise exception 'preparation_incomplete';
  end if;
  return 0;
end;
$function$;

revoke all on function public.restaurant_advance_preparation(uuid, text) from public;
revoke all on function public.restaurant_set_item_status(uuid, text) from public;
revoke all on function public.restaurant_set_station_status(text, text, text) from public;
revoke all on function public.restaurant_set_order_status(text, text) from public;

do $phase626_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.restaurant_advance_preparation(uuid, text) from anon;
    revoke all on function public.restaurant_set_item_status(uuid, text) from anon;
    revoke all on function public.restaurant_set_station_status(text, text, text) from anon;
    revoke all on function public.restaurant_set_order_status(text, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.restaurant_advance_preparation(uuid, text) from authenticated;
    revoke all on function public.restaurant_set_item_status(uuid, text) from authenticated;
    revoke all on function public.restaurant_set_station_status(text, text, text) from authenticated;
    revoke all on function public.restaurant_set_order_status(text, text) from authenticated;
  end if;
end
$phase626_grants$;

grant execute on function public.restaurant_advance_preparation(uuid, text) to nac_restaurant_api;
grant execute on function public.restaurant_set_item_status(uuid, text) to nac_restaurant_api;
grant execute on function public.restaurant_set_station_status(text, text, text) to nac_restaurant_api;
grant execute on function public.restaurant_set_order_status(text, text) to nac_restaurant_api;
