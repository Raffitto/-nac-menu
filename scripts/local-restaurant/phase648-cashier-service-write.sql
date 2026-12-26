-- Staging only. A cashier can add an item to an open check.
-- Kitchen reads stay closed to the cashier role.

create or replace function public.restaurant_can(p_branch text, p_capability text)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  branch text;
begin
  if lower(trim(coalesce(p_branch, ''))) ~ '(hettin|hittin|حطين)' then
    return false;
  end if;
  branch := public.nac_normalize_branch_id(p_branch);
  if branch is null or branch = 'hettin' then
    return false;
  end if;
  return exists (
    select 1
    from public.restaurant_staff_grants g
    where lower(g.email) = public.nac_auth_email()
      and g.revoked_at is null
      and (g.branch_id = branch or (g.branch_id = '*' and g.role = 'administrator'))
      and (
        (p_capability = 'guest_contact' and g.role in ('host', 'manager', 'administrator'))
        or (p_capability = 'service_write' and g.role in ('host', 'waiter', 'cashier', 'food_runner', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'kitchen_read' and g.role in ('kitchen', 'barista', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'bill_read' and g.role in ('cashier', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'layout_write' and g.role in ('manager', 'administrator'))
      )
  ) or exists (
    select 1
    from public.restaurant_service_pins p
    where p.employee_id = public.nac_auth_email()
      and p.branch_id = branch
      and p.revoked_at is null
      and (p.locked_until is null or p.locked_until <= now())
      and (
        (p_capability = 'guest_contact' and p.role in ('reception', 'manager'))
        or (p_capability = 'service_write' and p.role in ('waiter', 'cashier', 'reception', 'runner', 'supervisor', 'manager'))
        or (p_capability = 'kitchen_read' and p.role in ('kitchen', 'chef', 'bar', 'barista', 'supervisor', 'manager'))
        or (p_capability = 'bill_read' and p.role in ('cashier', 'supervisor', 'manager'))
        or (p_capability = 'layout_write' and p.role = 'manager')
      )
  );
end;
$function$;
