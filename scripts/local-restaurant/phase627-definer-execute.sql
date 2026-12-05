-- Removes the blanket security-definer execute privileges added by phase619.
-- phase619 is unchanged. This file names no new role and replaces no function.
-- restaurant_% execute for nac_restaurant_api stays as later steps set it.
-- The owner keeps execute through ownership.
-- The only execute this file allows is nac_auth_email and
-- nac_normalize_branch_id for nac_restaurant_api.
-- Every other role loses execute on the remaining public security-definer
-- functions, including the three menu helpers.
-- Anonymous and authenticated also lose execute on restaurant_% functions.
-- Not applied to production.

do $narrow$
declare
  fn record;
  role_name text;
begin
  for fn in
    select p.oid::regprocedure as signature, p.proowner, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname not like 'restaurant_%'
  loop
    execute format('revoke all on function %s from public', fn.signature);
    for role_name in
      select r.rolname
      from pg_roles r
      where r.oid <> fn.proowner
        and r.rolname not like 'pg_%'
        and not (fn.proname = 'nac_auth_email' and r.rolname = 'nac_restaurant_api')
    loop
      execute format('revoke execute on function %s from %I', fn.signature, role_name);
    end loop;
  end loop;

  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname like 'restaurant_%'
  loop
    execute format('revoke all on function %s from public', fn.signature);
    for role_name in
      select r.rolname
      from pg_roles r
      where r.rolname in ('anon', 'authenticated')
    loop
      execute format('revoke execute on function %s from %I', fn.signature, role_name);
    end loop;
  end loop;
end
$narrow$;

grant execute on function public.nac_auth_email() to nac_restaurant_api;
grant execute on function public.nac_normalize_branch_id(text) to nac_restaurant_api;
