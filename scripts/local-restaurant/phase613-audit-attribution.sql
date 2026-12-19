-- Local audit attribution. Not a hosted migration.
-- A restaurant audit row must come from the signed-in branch and actor.
-- Existing rows are not rewritten.

create or replace function public.restaurant_audit(
  p_branch text,
  p_action text,
  p_entity text,
  p_detail jsonb default '{}'::jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  actor text := nullif(public.nac_auth_email(), '');
  session_branch text := public.nac_normalize_branch_id(current_setting('nac.branch', true));
  requested text := public.nac_normalize_branch_id(p_branch);
  session_tenant text := nullif(current_setting('nac.tenant', true), '');
  mapped text;
begin
  if actor is null then raise exception 'sign_in_required'; end if;
  if session_branch is null or requested is null or session_branch is distinct from requested then
    raise exception 'branch_forbidden';
  end if;
  if nullif(trim(coalesce(p_action, '')), '') is null then raise exception 'audit_action_required'; end if;
  mapped := public.restaurant_branch_tenant(requested);
  if mapped is not null and (session_tenant is null or mapped is distinct from session_tenant) then
    raise exception 'tenant_forbidden';
  end if;
  insert into public.restaurant_audit_events (branch_id, action, entity_id, actor_email, detail)
  values (requested, trim(p_action), p_entity, actor, coalesce(p_detail, '{}'::jsonb));
end;
$function$;

revoke all on function public.restaurant_audit(text, text, text, jsonb) from public;
grant execute on function public.restaurant_audit(text, text, text, jsonb) to nac_restaurant_api;

create or replace function public.restaurant_revoke_dev_session(p_hash text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  updated integer;
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  update public.restaurant_dev_sessions
  set revoked_at = now()
  where token_hash = p_hash and revoked_at is null;
  get diagnostics updated = row_count;
  return updated > 0;
end;
$function$;

revoke all on function public.restaurant_revoke_dev_session(text) from public;
grant execute on function public.restaurant_revoke_dev_session(text) to nac_restaurant_api;

create or replace function public.restaurant_revoke_service_session(p_hash text)
returns table(employee_id text, branch_id text)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return; end if;
  return query
  update public.restaurant_service_sessions s
    set revoked_at = now()
    where s.token_hash = p_hash and s.revoked_at is null
    returning s.employee_id, s.branch_id;
end;
$function$;

revoke all on function public.restaurant_revoke_service_session(text) from public;
grant execute on function public.restaurant_revoke_service_session(text) to nac_restaurant_api;
