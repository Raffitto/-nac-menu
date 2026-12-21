-- Repo-only replacement for restaurant_set_table_hold.
-- Not applied to staging or production by this change.
-- The original function body is not in this repository. This file replaces that
-- function in source only, so a later reviewed apply would refuse a hold on a
-- table with its own open session, a joined open session, or a booked, arrived,
-- or seated reservation. Clearing a hold stays allowed.
-- Until this SQL is applied, the live database function itself stays unguarded.
-- The local server path in server.mjs checks the same conditions before calling
-- restaurant_set_table_hold.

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

create or replace function public.restaurant_set_table_hold(p_table_id text, p_hold text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  seat public.restaurant_tables;
begin
  perform public.restaurant_assert_table_hold_allowed(p_table_id, p_hold);
  update public.restaurant_tables
    set hold = nullif(p_hold, '')
    where id = p_table_id
    returning * into seat;
  if not found then
    raise exception 'table_not_found';
  end if;
  return seat.id;
end;
$function$;
