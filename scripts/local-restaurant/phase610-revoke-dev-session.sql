-- Revoke a development session without depending on the caller's branch setting.
-- Not a production migration.

create or replace function public.restaurant_revoke_dev_session(p_hash text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  updated integer;
begin
  update public.restaurant_dev_sessions
  set revoked_at = now()
  where token_hash = p_hash and revoked_at is null;
  get diagnostics updated = row_count;
  return updated > 0;
end;
$function$;

revoke all on function public.restaurant_revoke_dev_session(text) from public;
grant execute on function public.restaurant_revoke_dev_session(text) to nac_restaurant_api;
