-- A priced line with no station still cannot be prepared or served.
-- A manager may cancel it so the visit is not trapped. Not applied to production.

create or replace function public.restaurant_set_item_status(p_item_id uuid, p_status text)
returns text
language plpgsql
security definer
set search_path to public
as $function$
declare
  item public.restaurant_order_items;
begin
  if p_status not in ('accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'status_invalid';
  end if;
  select * into item from public.restaurant_order_items where id = p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  if item.status = 'cancelled' then raise exception 'item_not_found'; end if;
  if item.line_minor is not null and item.station_code is null and p_status <> 'cancelled' then
    raise exception 'station_not_configured';
  end if;
  if p_status = 'cancelled' then
    if not exists (
      select 1 from public.restaurant_staff_grants g
      where lower(g.email) = lower(public.nac_auth_email())
        and g.branch_id = item.branch_id
        and g.role in ('manager', 'administrator')
    ) then
      raise exception 'role_forbidden';
    end if;
  elsif not public.restaurant_can(item.branch_id, 'kitchen_read')
     and not public.restaurant_can(item.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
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
