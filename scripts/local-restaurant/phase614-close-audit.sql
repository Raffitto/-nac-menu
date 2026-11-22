-- Local close audit. Not a hosted migration.
-- Closing a session records the cleaning hold with the previous hold when it was read.
-- Historical closes are not backfilled.

create or replace function public.restaurant_close_paid(p_session_id text)
returns restaurant_sessions language plpgsql security definer set search_path to 'public' as $function$
declare
  session public.restaurant_sessions;
  seat record;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_can(session.branch_id, 'bill_read')
     and not public.restaurant_can(session.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
  end if;
  if exists (
    select 1 from public.restaurant_bills
    where session_id = session.id and status = 'open' and finalized_at is null
  ) then raise exception 'bill_not_finalized'; end if;
  if not exists (
    select 1 from public.restaurant_bills
    where session_id = session.id and finalized_at is not null
  ) then raise exception 'bill_not_finalized'; end if;
  update public.restaurant_bills set status = 'closed_paid'
  where session_id = session.id and finalized_at is not null and status = 'open';
  update public.restaurant_sessions set status = 'closed', revision = revision + 1 where id = session.id returning * into session;
  update public.restaurant_reservations
    set status = 'completed', revision = revision + 1
    where id = session.reservation_id;
  for seat in
    select t.id, t.hold
    from public.restaurant_tables t
    where t.id in (select table_id from public.restaurant_session_tables where session_id = session.id)
    for update
  loop
    update public.restaurant_tables set hold = 'cleaning' where id = seat.id;
    perform public.restaurant_audit(session.branch_id, 'table_hold', seat.id, jsonb_build_object(
      'table_id', seat.id,
      'previous_state', seat.hold,
      'resulting_state', 'cleaning'
    ));
  end loop;
  perform public.restaurant_audit(session.branch_id, 'session_closed_paid', session.id, jsonb_build_object('payment', 'simulated_settled'));
  return session;
end;
$function$;

create or replace function public.restaurant_close_unpaid(p_session_id text)
returns public.restaurant_sessions
language plpgsql
security definer
set search_path = public
as $function$
declare
  session public.restaurant_sessions;
  bill public.restaurant_bills;
  seat record;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_can(session.branch_id, 'bill_read')
     and not public.restaurant_can(session.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
  end if;
  select * into bill from public.restaurant_bills where session_id = session.id and status = 'open' for update;
  if not found then raise exception 'bill_not_open'; end if;
  update public.restaurant_bills set status = 'closed_unpaid' where id = bill.id;
  update public.restaurant_sessions set status = 'closed', revision = revision + 1 where id = session.id returning * into session;
  update public.restaurant_reservations
    set status = 'completed', revision = revision + 1
    where id = session.reservation_id;
  for seat in
    select t.id, t.hold
    from public.restaurant_tables t
    where t.id in (select table_id from public.restaurant_session_tables where session_id = session.id)
    for update
  loop
    update public.restaurant_tables set hold = 'cleaning' where id = seat.id;
    perform public.restaurant_audit(session.branch_id, 'table_hold', seat.id, jsonb_build_object(
      'table_id', seat.id,
      'previous_state', seat.hold,
      'resulting_state', 'cleaning'
    ));
  end loop;
  perform public.restaurant_audit(session.branch_id, 'session_closed_unpaid', session.id, jsonb_build_object('payment', 'not_captured'));
  return session;
end;
$function$;
