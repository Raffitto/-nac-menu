-- Local security boundary for NAC OS 6.0 phase 0.
-- Not a production migration. Do not copy this file into supabase/migrations.
-- The API role is not a superuser and must not bypass row security.

create or replace function public.restaurant_actor_is_administrator()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
    from public.restaurant_staff_grants
    where lower(email) = public.nac_auth_email()
      and role = 'administrator'
      and revoked_at is null
  );
$function$;

revoke all on function public.restaurant_actor_is_administrator() from public;
grant execute on function public.restaurant_actor_is_administrator() to nac_restaurant_api;

-- Login runs before a branch or actor is known. It may read only the requested email.
create or replace function public.restaurant_lookup_staff_grants(p_email text)
returns table(role text, branch_id text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select g.role, g.branch_id
  from public.restaurant_staff_grants g
  where lower(g.email) = lower(p_email)
    and g.branch_id <> '*'
    and g.revoked_at is null;
$function$;

revoke all on function public.restaurant_lookup_staff_grants(text) from public;
grant execute on function public.restaurant_lookup_staff_grants(text) to nac_restaurant_api;

drop policy if exists restaurant_api_read on public.restaurant_staff_grants;
drop policy if exists restaurant_staff_grants_api_self on public.restaurant_staff_grants;
create policy restaurant_staff_grants_api_self on public.restaurant_staff_grants
  for select to nac_restaurant_api
  using (
    lower(email) = public.nac_auth_email()
    or public.restaurant_actor_is_administrator()
  );

-- Session lookup is by token hash. A table scan must not list other branches.
create or replace function public.restaurant_lookup_dev_session(p_hash text)
returns table(email text, role text, branch_id text, token_hash text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select s.email, s.role, s.branch_id, s.token_hash
  from public.restaurant_dev_sessions s
  join public.restaurant_staff_grants g
    on lower(g.email) = lower(s.email)
   and g.role = s.role
   and g.branch_id = s.branch_id
   and g.revoked_at is null
  where s.token_hash = p_hash
    and s.revoked_at is null
    and s.expires_at > now();
$function$;

revoke all on function public.restaurant_lookup_dev_session(text) from public;
grant execute on function public.restaurant_lookup_dev_session(text) to nac_restaurant_api;

alter table public.restaurant_dev_sessions enable row level security;
alter table public.restaurant_dev_sessions force row level security;
drop policy if exists restaurant_dev_sessions_branch on public.restaurant_dev_sessions;
create policy restaurant_dev_sessions_branch on public.restaurant_dev_sessions
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

create or replace function public.restaurant_lookup_guest_access(p_hash text)
returns setof public.restaurant_guest_access
language sql
stable
security definer
set search_path to 'public'
as $function$
  select *
  from public.restaurant_guest_access
  where token_hash = p_hash
  limit 1;
$function$;

revoke all on function public.restaurant_lookup_guest_access(text) from public;
grant execute on function public.restaurant_lookup_guest_access(text) to nac_restaurant_api;

alter table public.restaurant_guest_access enable row level security;
alter table public.restaurant_guest_access force row level security;
drop policy if exists restaurant_guest_access_branch on public.restaurant_guest_access;
create policy restaurant_guest_access_branch on public.restaurant_guest_access
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

alter table public.restaurant_guest_baskets enable row level security;
alter table public.restaurant_guest_baskets force row level security;
drop policy if exists restaurant_guest_baskets_branch on public.restaurant_guest_baskets;
create policy restaurant_guest_baskets_branch on public.restaurant_guest_baskets
  for all to nac_restaurant_api
  using (
    exists (
      select 1 from public.restaurant_guest_access a
      where a.id = access_id
        and a.branch_id = current_setting('nac.branch', true)
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_guest_access a
      where a.id = access_id
        and a.branch_id = current_setting('nac.branch', true)
    )
  );

alter table public.restaurant_guest_submissions enable row level security;
alter table public.restaurant_guest_submissions force row level security;
drop policy if exists restaurant_guest_submissions_branch on public.restaurant_guest_submissions;
create policy restaurant_guest_submissions_branch on public.restaurant_guest_submissions
  for all to nac_restaurant_api
  using (
    exists (
      select 1 from public.restaurant_guest_access a
      where a.id = access_id
        and a.branch_id = current_setting('nac.branch', true)
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_guest_access a
      where a.id = access_id
        and a.branch_id = current_setting('nac.branch', true)
    )
  );

alter table public.restaurant_waiter_drafts enable row level security;
alter table public.restaurant_waiter_drafts force row level security;
drop policy if exists restaurant_waiter_drafts_branch on public.restaurant_waiter_drafts;
create policy restaurant_waiter_drafts_branch on public.restaurant_waiter_drafts
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
