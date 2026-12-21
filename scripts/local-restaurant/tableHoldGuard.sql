-- Repo-only guard for restaurant_set_table_hold.
-- Not applied to staging or production by this change.
-- The original function lives outside this repository. This file records the
-- intended check: a hold may not be set on a table with its own open session,
-- a joined open session, or a booked, arrived, or seated reservation.
-- Clearing a hold stays allowed.

create or replace function public.restaurant_assert_table_hold_allowed(p_table_id text, p_hold text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  seat public.restaurant_tables;
begin
  if p_hold is null or p_hold = '' then
    return;
  end if;
  select * into seat from public.restaurant_tables where id = p_table_id;
  if not found then
    raise exception 'table_not_found';
  end if;
  if exists (
    select 1 from public.restaurant_sessions s
    where s.table_id = seat.id and s.status = 'open'
  ) or exists (
    select 1 from public.restaurant_session_tables st
    join public.restaurant_sessions s on s.id = st.session_id
    where st.table_id = seat.id and s.branch_id = seat.branch_id and s.status = 'open'
  ) or exists (
    select 1 from public.restaurant_reservations r
    where r.table_id = seat.id and r.status in ('booked', 'arrived', 'seated')
  ) then
    raise exception 'active_service_protected';
  end if;
end;
$function$;
