-- Local tenant ownership for service identity. Not a production migration.
-- Existing branch rows are not rewritten. Historical bills stay as they are.

create table if not exists public.restaurant_tenants (
  id text primary key,
  name text not null
);

create table if not exists public.restaurant_branch_tenants (
  branch_id text primary key,
  tenant_id text not null references public.restaurant_tenants(id)
);

insert into public.restaurant_tenants (id, name)
values ('nac-local', 'NAC local development')
on conflict (id) do nothing;

insert into public.restaurant_branch_tenants (branch_id, tenant_id)
values ('khobar', 'nac-local'), ('riyadh', 'nac-local'), ('jeddah', 'nac-local')
on conflict (branch_id) do nothing;

alter table public.restaurant_service_devices add column if not exists tenant_id text;
alter table public.restaurant_service_pins add column if not exists tenant_id text;
alter table public.restaurant_service_sessions add column if not exists tenant_id text;

drop policy if exists restaurant_service_devices_branch on public.restaurant_service_devices;
create policy restaurant_service_devices_branch on public.restaurant_service_devices
  for all to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  )
  with check (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_service_pins_branch on public.restaurant_service_pins;
create policy restaurant_service_pins_branch on public.restaurant_service_pins
  for all to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  )
  with check (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_service_sessions_branch on public.restaurant_service_sessions;
create policy restaurant_service_sessions_branch on public.restaurant_service_sessions
  for all to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  )
  with check (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

create or replace function public.restaurant_lookup_service_session(p_hash text)
returns table(employee_id text, role text, branch_id text, audience text, tenant_id text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select s.employee_id, s.role, s.branch_id, s.audience, s.tenant_id
  from public.restaurant_service_sessions s
  where s.token_hash = p_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and s.audience = 'service';
$function$;

revoke all on function public.restaurant_lookup_service_session(text) from public;
grant execute on function public.restaurant_lookup_service_session(text) to nac_restaurant_api;
