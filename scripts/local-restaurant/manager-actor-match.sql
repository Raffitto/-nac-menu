-- A manager PIN's employee id is the local part of the grant email.
-- Discount, void, and the incident written with them must accept that match.

create or replace function public.restaurant_record_incident(
  p_branch text, p_kind text, p_entity_type text, p_entity_id text, p_reason text, p_resolution text
) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  row_id uuid;
  actor text := public.nac_auth_email();
begin
  if actor is null or actor = '' then raise exception 'sign_in_required'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  if not exists (
    select 1
    from public.restaurant_staff_grants g
    where g.branch_id = p_branch
      and g.revoked_at is null
      and (
        lower(g.email) = actor
        or lower(split_part(g.email, '@', 1)) = actor
      )
  ) then
    raise exception 'role_forbidden';
  end if;
  insert into public.restaurant_incidents (branch_id, kind, actor_email, entity_type, entity_id, reason, resolution)
  values (p_branch, p_kind, actor, p_entity_type, p_entity_id, trim(p_reason), nullif(trim(coalesce(p_resolution, '')), ''))
  returning id into row_id;
  return row_id;
end;
$function$;

revoke all on function public.restaurant_record_incident(text, text, text, text, text, text) from public;
grant execute on function public.restaurant_record_incident(text, text, text, text, text, text) to nac_restaurant_api;

create or replace function public.restaurant_reject_revoked_adjustment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.kind in ('discount', 'void', 'complimentary') and not exists (
    select 1
    from public.restaurant_staff_grants g
    where g.branch_id = new.branch_id
      and g.role in ('manager', 'administrator')
      and g.revoked_at is null
      and (
        lower(g.email) = lower(coalesce(new.actor_email, public.nac_auth_email()))
        or lower(split_part(g.email, '@', 1)) = lower(coalesce(new.actor_email, public.nac_auth_email()))
      )
  ) then
    raise exception 'grant_revoked';
  end if;
  return new;
end;
$function$;
