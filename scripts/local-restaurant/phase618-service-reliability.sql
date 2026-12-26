-- Local reservation reliability. Not a hosted migration.
-- Future bookings do not occupy a table on another service date.
-- A verified seat count is enforced only when the floor publishes one.

create or replace function public.restaurant_business_date(p_branch text)
returns date
language plpgsql
stable
security definer
set search_path to public
as $function$
declare
  start_text text;
  start_time time;
  local_ts timestamp;
begin
  select value->>'start' into start_text
  from public.restaurant_branch_settings
  where branch_id = p_branch and key = 'service_day_boundary';
  begin
    start_time := coalesce(start_text::time, time '00:00');
  exception when others then
    start_time := time '00:00';
  end;
  local_ts := timezone('Asia/Riyadh', now());
  if local_ts::time < start_time then
    return (local_ts::date - 1);
  end if;
  return local_ts::date;
end;
$function$;

revoke all on function public.restaurant_business_date(text) from public;
grant execute on function public.restaurant_business_date(text) to nac_restaurant_api;

create or replace function public.restaurant_floor_cover_cap(p_branch text)
returns integer
language sql
stable
security definer
set search_path to public
as $function$
  select case
    when count(*) filter (where active is not false and removed_at is null and verified_seats is null) > 0 then null
    else nullif(coalesce(sum(verified_seats) filter (where active is not false and removed_at is null), 0), 0)
  end
  from public.restaurant_tables
  where branch_id = p_branch;
$function$;

revoke all on function public.restaurant_floor_cover_cap(text) from public;
grant execute on function public.restaurant_floor_cover_cap(text) to nac_restaurant_api;

create or replace function public.restaurant_reservation_role_ok(p_branch text)
returns boolean
language sql
stable
security definer
set search_path to public
as $function$
  select exists (
    select 1
    from public.restaurant_staff_grants g
    where lower(g.email) = public.nac_auth_email()
      and g.branch_id = p_branch
      and g.revoked_at is null
      and g.role in ('host', 'supervisor', 'manager', 'administrator')
  );
$function$;

revoke all on function public.restaurant_reservation_role_ok(text) from public;
grant execute on function public.restaurant_reservation_role_ok(text) to nac_restaurant_api;

create or replace function public.restaurant_create_reservation(
  p_guest_id uuid,
  p_party_size integer,
  p_service_date date,
  p_service_time text
) returns public.restaurant_reservations
language plpgsql
security definer
set search_path to public
as $function$
declare
  guest public.restaurant_guests;
  row public.restaurant_reservations;
  cap integer;
  used integer;
begin
  select * into guest from public.restaurant_guests where id = p_guest_id;
  if not found then raise exception 'guest_not_found'; end if;
  if not public.restaurant_branch_allowed(guest.branch_id) then raise exception 'branch_forbidden'; end if;
  if p_party_size is null or p_party_size < 1 then raise exception 'party_size_required'; end if;
  perform pg_advisory_xact_lock(hashtext('restaurant-covers:' || guest.branch_id || ':' || coalesce(p_service_date::text, 'undated')));
  cap := public.restaurant_floor_cover_cap(guest.branch_id);
  if cap is not null then
    select coalesce(sum(party_size), 0) into used
    from public.restaurant_reservations
    where branch_id = guest.branch_id
      and status in ('booked', 'arrived', 'seated')
      and service_date is not distinct from p_service_date;
    if used + p_party_size > cap then raise exception 'slot_full'; end if;
  end if;
  insert into public.restaurant_reservations (branch_id, guest_id, party_size, service_date, service_time)
  values (guest.branch_id, guest.id, p_party_size, p_service_date, p_service_time)
  returning * into row;
  perform public.restaurant_audit(guest.branch_id, 'reservation_created', row.id::text, '{}'::jsonb);
  return row;
end;
$function$;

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
  if seat.verified_seats is not null and res.party_size > seat.verified_seats then
    raise exception 'table_capacity';
  end if;
  if exists (
    select 1 from public.restaurant_reservations other
    where other.table_id = seat.id and other.id <> res.id and other.status in ('booked', 'arrived', 'seated')
      and (other.status = 'seated' or other.service_date is not distinct from res.service_date)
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

create or replace function public.restaurant_update_reservation(
  p_reservation_id uuid,
  p_expected_revision integer,
  p_party_size integer,
  p_date date,
  p_time text
) returns public.restaurant_reservations
language plpgsql
security definer
set search_path to public
as $function$
declare
  res public.restaurant_reservations;
  next_date date;
  seats integer;
  cap integer;
  used integer;
begin
  select * into res from public.restaurant_reservations where id = p_reservation_id for update;
  if not found then raise exception 'reservation_not_found'; end if;
  if not public.restaurant_branch_allowed(res.branch_id) then raise exception 'branch_forbidden'; end if;
  if not public.restaurant_reservation_role_ok(res.branch_id) then raise exception 'role_forbidden'; end if;
  if res.revision <> p_expected_revision then raise exception 'service_conflict'; end if;
  if res.status not in ('booked', 'arrived') then raise exception 'reservation_closed'; end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > 99 then raise exception 'party_size_invalid'; end if;
  next_date := coalesce(p_date, res.service_date);
  if next_date is distinct from res.service_date or p_party_size > res.party_size then
    perform pg_advisory_xact_lock(hashtext('restaurant-covers:' || res.branch_id || ':' || coalesce(next_date::text, 'undated')));
    cap := public.restaurant_floor_cover_cap(res.branch_id);
    if cap is not null then
      select coalesce(sum(party_size), 0) into used
      from public.restaurant_reservations
      where branch_id = res.branch_id
        and id <> res.id
        and status in ('booked', 'arrived', 'seated')
        and service_date is not distinct from next_date;
      if used + p_party_size > cap then raise exception 'slot_full'; end if;
    end if;
  end if;
  if res.table_id is not null then
    select verified_seats into seats from public.restaurant_tables where id = res.table_id for update;
    if seats is not null and p_party_size > seats then raise exception 'table_capacity'; end if;
    if exists (
      select 1 from public.restaurant_reservations other
      where other.table_id = res.table_id and other.id <> res.id and other.status in ('booked', 'arrived', 'seated')
        and (other.status = 'seated' or other.service_date is not distinct from next_date)
    ) then
      raise exception 'table_unavailable';
    end if;
  end if;
  update public.restaurant_reservations
    set party_size = p_party_size,
        service_date = next_date,
        service_time = coalesce(nullif(trim(p_time), ''), service_time),
        revision = revision + 1
    where id = res.id
    returning * into res;
  perform public.restaurant_audit(res.branch_id, 'reservation_updated', res.id::text, jsonb_build_object(
    'party_size', res.party_size,
    'service_date', res.service_date,
    'service_time', res.service_time
  ));
  return res;
end;
$function$;

create or replace function public.restaurant_move_table(
  p_session_id text,
  p_to_table text,
  p_expected_revision integer
) returns public.restaurant_sessions
language plpgsql
security definer
set search_path to public
as $function$
declare
  session public.restaurant_sessions;
  destination public.restaurant_tables;
  -- Not named service_date: that clashes with restaurant_reservations.service_date.
  booked_on date;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_branch_allowed(session.branch_id) then raise exception 'branch_forbidden'; end if;
  if not public.restaurant_reservation_role_ok(session.branch_id) then raise exception 'role_forbidden'; end if;
  if session.revision <> p_expected_revision then raise exception 'service_conflict'; end if;
  if exists (
    select 1 from public.restaurant_session_tables link
    where link.session_id = session.id and link.relationship = 'joined'
  ) then
    raise exception 'release_combination_first';
  end if;
  select r.service_date into booked_on
  from public.restaurant_reservations r
  where r.id = session.reservation_id;
  select * into destination from public.restaurant_tables where id = p_to_table for update;
  if not found or destination.branch_id <> session.branch_id or destination.id = session.table_id
     or destination.active = false or destination.removed_at is not null or destination.hold is not null then
    raise exception 'table_unavailable';
  end if;
  if exists (select 1 from public.restaurant_sessions s where s.table_id = destination.id and s.status = 'open')
     or exists (
       select 1 from public.restaurant_reservations r
       where r.table_id = destination.id and r.status in ('booked', 'arrived', 'seated')
         and r.id is distinct from session.reservation_id
         and (r.status = 'seated' or r.service_date is not distinct from booked_on)
     ) then
    raise exception 'table_unavailable';
  end if;
  update public.restaurant_session_tables
    set table_id = destination.id
    where session_id = session.id and relationship = 'primary';
  update public.restaurant_sessions
    set table_id = destination.id, revision = revision + 1
    where id = session.id
    returning * into session;
  update public.restaurant_reservations
    set table_id = destination.id, revision = revision + 1
    where id = session.reservation_id;
  perform public.restaurant_audit(session.branch_id, 'table_moved', session.id, jsonb_build_object('table_id', destination.id));
  return session;
end;
$function$;

create or replace function public.restaurant_copy_guest_allergy()
returns trigger
language plpgsql
security definer
set search_path to public
as $function$
declare
  guest_allergy text;
begin
  select nullif(trim(g.allergies), '') into guest_allergy
  from public.restaurant_orders o
  join public.restaurant_sessions s on s.id = o.session_id
  join public.restaurant_reservations r on r.id = s.reservation_id
  join public.restaurant_guests g on g.id = r.guest_id
  where o.id = new.order_id;
  if guest_allergy is not null and position(lower(guest_allergy) in lower(coalesce(new.allergy_alert, ''))) = 0 then
    new.allergy_alert := nullif(trim(concat_ws(', ', nullif(trim(new.allergy_alert), ''), guest_allergy)), '');
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_order_items_guest_allergy on public.restaurant_order_items;
create trigger restaurant_order_items_guest_allergy
  before insert on public.restaurant_order_items
  for each row execute function public.restaurant_copy_guest_allergy();
