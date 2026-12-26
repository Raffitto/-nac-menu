-- Local service grants for the employee who owns the PIN.
-- Not a production migration. Does not copy demo mailboxes.

create or replace function public.restaurant_ensure_service_grant(p_employee text, p_branch text, p_role text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if nullif(trim(coalesce(p_employee, '')), '') is null then
    raise exception 'role_forbidden';
  end if;
  if p_role not in ('host', 'waiter', 'kitchen', 'cashier', 'manager', 'supervisor', 'food_runner', 'barista') then
    raise exception 'role_forbidden';
  end if;
  if not exists (
    select 1
    from public.restaurant_staff_grants g
    where lower(g.email) = public.nac_auth_email()
      and g.branch_id = p_branch
      and g.role in ('manager', 'administrator')
      and g.revoked_at is null
  ) then
    raise exception 'role_forbidden';
  end if;
  if exists (
    select 1
    from public.restaurant_staff_grants g
    where lower(g.email) = lower(p_employee)
      and g.branch_id = p_branch
      and g.role = p_role
      and g.revoked_at is null
  ) then
    return;
  end if;
  insert into public.restaurant_staff_grants (email, branch_id, role)
  values (lower(trim(p_employee)), p_branch, p_role);
end;
$function$;

revoke all on function public.restaurant_ensure_service_grant(text, text, text) from public;
grant execute on function public.restaurant_ensure_service_grant(text, text, text) to nac_restaurant_api;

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
        or (p_capability = 'service_write' and g.role in ('host', 'waiter', 'food_runner', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'kitchen_read' and g.role in ('kitchen', 'barista', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'bill_read' and g.role in ('cashier', 'supervisor', 'manager', 'administrator'))
        or (p_capability = 'layout_write' and g.role in ('manager', 'administrator'))
      )
  );
end;
$function$;
