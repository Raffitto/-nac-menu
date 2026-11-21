-- Local reservation lifecycle. Not a production migration.
-- Assigning a table keeps the reservation booked or arrived.
-- Seating is a separate transition and does not open a dining session.

create or replace function public.restaurant_assign_table(p_reservation_id uuid, p_table_id text, p_expected_revision integer)
returns public.restaurant_reservations
language plpgsql
security definer
set search_path to public
as $function$
declare
  res public.restaurant_reservations;
  seat public.restaurant_tables;
begin
  select * into res from public.restaurant_reservations where id = p_reservation_id for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if not public.restaurant_branch_allowed(res.branch_id) then raise exception 'branch_forbidden'; end if;
  if res.revision <> p_expected_revision then raise exception 'service_conflict'; end if;
  if res.status not in ('booked', 'arrived') then raise exception 'reservation_not_waiting'; end if;
  select * into seat from public.restaurant_tables where id = p_table_id for update;
  if not found or seat.branch_id <> res.branch_id or seat.active = false or seat.removed_at is not null or seat.hold is not null then
    raise exception 'table_unavailable';
  end if;
  if exists (
    select 1 from public.restaurant_reservations other
    where other.table_id = seat.id and other.id <> res.id and other.status in ('booked', 'arrived', 'seated')
  ) or exists (
    select 1 from public.restaurant_sessions s where s.table_id = seat.id and s.status = 'open'
  ) or exists (
    select 1 from public.restaurant_session_tables st
    join public.restaurant_sessions open_join on open_join.id = st.session_id
    where st.table_id = seat.id and open_join.status = 'open'
  ) then
    raise exception 'table_unavailable';
  end if;
  update public.restaurant_reservations
    set table_id = seat.id, revision = revision + 1
    where id = res.id
    returning * into res;
  perform public.restaurant_audit(res.branch_id, 'table_assigned', res.id::text, jsonb_build_object('table_id', seat.id, 'status', res.status));
  return res;
end;
$function$;

create or replace function public.restaurant_mark_seated(p_reservation_id uuid, p_expected_revision integer)
returns public.restaurant_reservations
language plpgsql
security definer
set search_path to public
as $function$
declare
  res public.restaurant_reservations;
begin
  select * into res from public.restaurant_reservations where id = p_reservation_id for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if not public.restaurant_branch_allowed(res.branch_id) then raise exception 'branch_forbidden'; end if;
  if res.revision <> p_expected_revision then raise exception 'service_conflict'; end if;
  if res.status not in ('booked', 'arrived') then raise exception 'reservation_not_waiting'; end if;
  if res.table_id is null then raise exception 'table_not_assigned'; end if;
  update public.restaurant_reservations
    set status = 'seated', revision = revision + 1
    where id = res.id
    returning * into res;
  perform public.restaurant_audit(res.branch_id, 'reservation_seated', res.id::text, jsonb_build_object('table_id', res.table_id));
  return res;
end;
$function$;

grant execute on function public.restaurant_mark_seated(uuid, integer) to nac_restaurant_api;

-- Duration, source, and verified seats are updated directly by the API role.
drop policy if exists restaurant_reservations_branch_update on public.restaurant_reservations;
create policy restaurant_reservations_branch_update on public.restaurant_reservations
  for update to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_tables_branch_update on public.restaurant_tables;
create policy restaurant_tables_branch_update on public.restaurant_tables
  for update to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

-- Direct status changes use security-definer functions.
-- Collection and delivery set columns directly, so the API role needs a branch update policy.
drop policy if exists restaurant_order_items_branch_update on public.restaurant_order_items;
create policy restaurant_order_items_branch_update on public.restaurant_order_items
  for update to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
