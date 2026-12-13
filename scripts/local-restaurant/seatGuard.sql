-- Local demo only. Replaces the seating functions so a joined table is occupied
-- inside the same row lock the API role is already allowed to call.
-- Do not apply this file to production.

CREATE OR REPLACE FUNCTION public.restaurant_assign_table(p_reservation_id uuid, p_table_id text, p_expected_revision integer)
 RETURNS restaurant_reservations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    set table_id = seat.id, status = 'seated', revision = revision + 1
    where id = res.id
    returning * into res;
  perform public.restaurant_audit(res.branch_id, 'table_assigned', res.id::text, jsonb_build_object('table_id', seat.id));
  return res;
end;
$function$;

CREATE OR REPLACE FUNCTION public.restaurant_join_tables(p_session_id text, p_table_id text, p_expected_revision integer)
 RETURNS restaurant_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  session public.restaurant_sessions;
  extra public.restaurant_tables;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_branch_allowed(session.branch_id) then raise exception 'branch_forbidden'; end if;
  if session.revision <> p_expected_revision then raise exception 'service_conflict'; end if;
  select * into extra from public.restaurant_tables where id = p_table_id for update;
  if not found or extra.branch_id <> session.branch_id or extra.id = session.table_id
     or extra.active = false or extra.removed_at is not null or extra.hold is not null then
    raise exception 'table_unavailable';
  end if;
  if exists (select 1 from public.restaurant_sessions s where s.table_id = extra.id and s.status = 'open')
     or exists (
       select 1 from public.restaurant_reservations r
       where r.table_id = extra.id and r.status in ('booked', 'arrived', 'seated')
     )
     or exists (
       select 1 from public.restaurant_session_tables st
       join public.restaurant_sessions open_join on open_join.id = st.session_id
       where st.table_id = extra.id and open_join.status = 'open'
     ) then
    raise exception 'table_unavailable';
  end if;
  insert into public.restaurant_session_tables (session_id, table_id, relationship)
  values (session.id, extra.id, 'joined');
  update public.restaurant_sessions set revision = revision + 1 where id = session.id returning * into session;
  perform public.restaurant_audit(session.branch_id, 'tables_joined', session.id, jsonb_build_object('table_id', extra.id));
  return session;
end;
$function$;
