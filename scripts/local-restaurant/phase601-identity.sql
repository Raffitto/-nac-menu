-- Local service PIN and management audience. Not a production migration.
-- No PIN values are stored. No default PIN is inserted.

create table if not exists public.restaurant_service_devices (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  label text not null,
  secret_hash text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.restaurant_service_pins (
  employee_id text primary key,
  branch_id text not null,
  role text not null,
  pin_hash text not null,
  pin_salt text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  revoked_at timestamptz
);

create table if not exists public.restaurant_service_sessions (
  token_hash text primary key,
  employee_id text not null,
  branch_id text not null,
  role text not null,
  audience text not null check (audience in ('service', 'management')),
  mfa_verified boolean not null default false,
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table if not exists public.restaurant_auth_audit (
  id uuid primary key default gen_random_uuid(),
  branch_id text,
  employee_id text,
  event text not null,
  created_at timestamptz not null default now()
);

alter table public.restaurant_service_devices enable row level security;
alter table public.restaurant_service_devices force row level security;
alter table public.restaurant_service_pins enable row level security;
alter table public.restaurant_service_pins force row level security;
alter table public.restaurant_service_sessions enable row level security;
alter table public.restaurant_service_sessions force row level security;
alter table public.restaurant_auth_audit enable row level security;
alter table public.restaurant_auth_audit force row level security;

drop policy if exists restaurant_service_devices_branch on public.restaurant_service_devices;
create policy restaurant_service_devices_branch on public.restaurant_service_devices
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_service_pins_branch on public.restaurant_service_pins;
create policy restaurant_service_pins_branch on public.restaurant_service_pins
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_service_sessions_branch on public.restaurant_service_sessions;
create policy restaurant_service_sessions_branch on public.restaurant_service_sessions
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_auth_audit_branch on public.restaurant_auth_audit;
create policy restaurant_auth_audit_branch on public.restaurant_auth_audit
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

create or replace function public.restaurant_lookup_service_device(p_secret_hash text)
returns table(branch_id text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select d.branch_id
  from public.restaurant_service_devices d
  where d.secret_hash = p_secret_hash
    and d.revoked_at is null
  limit 1;
$function$;

revoke all on function public.restaurant_lookup_service_device(text) from public;
grant execute on function public.restaurant_lookup_service_device(text) to nac_restaurant_api;

create or replace function public.restaurant_revoke_service_session(p_hash text)
returns table(employee_id text, branch_id text)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  return query
  update public.restaurant_service_sessions s
    set revoked_at = now()
    where s.token_hash = p_hash and s.revoked_at is null
    returning s.employee_id, s.branch_id;
end;
$function$;

revoke all on function public.restaurant_revoke_service_session(text) from public;
grant execute on function public.restaurant_revoke_service_session(text) to nac_restaurant_api;

grant select, insert, update on public.restaurant_service_devices to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_pins to nac_restaurant_api;
grant select, insert, update on public.restaurant_service_sessions to nac_restaurant_api;
grant select, insert on public.restaurant_auth_audit to nac_restaurant_api;
