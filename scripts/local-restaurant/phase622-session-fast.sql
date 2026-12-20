create or replace function public.restaurant_service_session_fast(p_hash text)
returns table(employee_id text, role text, branch_id text, audience text, tenant_id text, locked_until timestamptz)
language sql
stable
security definer
set search_path to public
as $$
  select s.employee_id, s.role, s.branch_id, s.audience, s.tenant_id, p.locked_until
  from public.restaurant_service_sessions s
  join public.restaurant_service_pins p
    on p.employee_id = s.employee_id
   and p.branch_id = s.branch_id
   and p.revoked_at is null
   and p.role = s.role
  where s.token_hash = p_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and s.audience = 'service'
    and not exists (
      select 1
      from public.restaurant_staff_grants g
      where lower(g.email) = lower(s.employee_id)
        and g.branch_id = s.branch_id
        and g.revoked_at is not null
        and not exists (
          select 1
          from public.restaurant_staff_grants live
          where lower(live.email) = lower(s.employee_id)
            and live.branch_id = s.branch_id
            and live.revoked_at is null
        )
    );
$$;

revoke all on function public.restaurant_service_session_fast(text) from public;
revoke all on function public.restaurant_service_session_fast(text) from anon;
revoke all on function public.restaurant_service_session_fast(text) from authenticated;
grant execute on function public.restaurant_service_session_fast(text) to nac_restaurant_api;
