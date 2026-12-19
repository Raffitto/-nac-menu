-- Local lookup so the API role can read a branch tenant without table access.
-- Not a production migration.

create or replace function public.restaurant_branch_tenant(p_branch text)
returns text
language sql
stable
security definer
set search_path to 'public'
as $function$
  select tenant_id
  from public.restaurant_branch_tenants
  where branch_id = p_branch
  limit 1;
$function$;

revoke all on function public.restaurant_branch_tenant(text) from public;
grant execute on function public.restaurant_branch_tenant(text) to nac_restaurant_api;
