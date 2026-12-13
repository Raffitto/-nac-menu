-- Local demo only. Do not apply this file to production.
alter table public.restaurant_staff_grants drop constraint if exists restaurant_staff_grants_role_check;
alter table public.restaurant_staff_grants add constraint restaurant_staff_grants_role_check
  check (role = any (array[
    'host'::text, 'waiter'::text, 'kitchen'::text, 'cashier'::text, 'manager'::text, 'administrator'::text,
    'supervisor'::text, 'food_runner'::text, 'beverage_runner'::text, 'barista'::text, 'cleaner'::text, 'maintenance'::text
  ]));

create table if not exists public.restaurant_staff_duties (
  email text not null,
  branch_id text not null,
  duty text not null,
  primary key (email, branch_id, duty)
);

create table if not exists public.restaurant_sections (
  id text primary key,
  branch_id text not null,
  name text not null,
  shift_date date not null default current_date,
  active boolean not null default true,
  created_by text not null
);

create table if not exists public.restaurant_section_tables (
  section_id text not null references public.restaurant_sections(id) on delete cascade,
  table_id text not null,
  primary key (section_id, table_id)
);

create table if not exists public.restaurant_section_staff (
  section_id text not null references public.restaurant_sections(id) on delete cascade,
  email text not null,
  kind text not null check (kind in ('primary', 'backup')),
  primary key (section_id, email, kind)
);

create table if not exists public.restaurant_events (
  id text primary key,
  branch_id text not null,
  kind text not null,
  dedupe_key text not null,
  table_id text,
  session_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (branch_id, dedupe_key)
);

create table if not exists public.restaurant_notifications (
  id text primary key,
  event_id text not null references public.restaurant_events(id) on delete cascade,
  branch_id text not null,
  email text not null,
  duty text not null,
  read_at timestamptz,
  acked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, email, duty)
);

create table if not exists public.restaurant_tasks (
  id text primary key,
  branch_id text not null,
  kind text not null,
  status text not null,
  priority text not null default 'normal',
  requester_email text not null,
  assignee_email text,
  location text,
  table_id text,
  notes text,
  requested_at timestamptz not null default now(),
  assigned_at timestamptz,
  accepted_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  escalated_at timestamptz
);

grant select, insert, update, delete on
  public.restaurant_staff_duties,
  public.restaurant_sections,
  public.restaurant_section_tables,
  public.restaurant_section_staff,
  public.restaurant_events,
  public.restaurant_notifications,
  public.restaurant_tasks
to nac_restaurant_api;

alter table public.restaurant_staff_duties enable row level security;
alter table public.restaurant_sections enable row level security;
alter table public.restaurant_section_tables enable row level security;
alter table public.restaurant_section_staff enable row level security;
alter table public.restaurant_events enable row level security;
alter table public.restaurant_notifications enable row level security;
alter table public.restaurant_tasks enable row level security;

drop policy if exists restaurant_connected_branch on public.restaurant_staff_duties;
create policy restaurant_connected_branch on public.restaurant_staff_duties
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_connected_branch on public.restaurant_sections;
create policy restaurant_connected_branch on public.restaurant_sections
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_connected_branch on public.restaurant_section_tables;
create policy restaurant_connected_branch on public.restaurant_section_tables
  for all to nac_restaurant_api
  using (exists (
    select 1 from public.restaurant_sections s
    where s.id = section_id and s.branch_id = current_setting('nac.branch', true)
  ))
  with check (exists (
    select 1 from public.restaurant_sections s
    where s.id = section_id and s.branch_id = current_setting('nac.branch', true)
  ));

drop policy if exists restaurant_connected_branch on public.restaurant_section_staff;
create policy restaurant_connected_branch on public.restaurant_section_staff
  for all to nac_restaurant_api
  using (exists (
    select 1 from public.restaurant_sections s
    where s.id = section_id and s.branch_id = current_setting('nac.branch', true)
  ))
  with check (exists (
    select 1 from public.restaurant_sections s
    where s.id = section_id and s.branch_id = current_setting('nac.branch', true)
  ));

drop policy if exists restaurant_connected_branch on public.restaurant_events;
create policy restaurant_connected_branch on public.restaurant_events
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_connected_branch on public.restaurant_notifications;
create policy restaurant_connected_branch on public.restaurant_notifications
  for all to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (
      lower(email) = lower(current_setting('request.jwt.claim.email', true))
      or exists (
        select 1 from public.restaurant_staff_grants g
        where lower(g.email) = lower(current_setting('request.jwt.claim.email', true))
          and g.branch_id = restaurant_notifications.branch_id
          and g.role in ('manager', 'administrator')
          and g.revoked_at is null
      )
    )
  )
  with check (branch_id = current_setting('nac.branch', true));

drop policy if exists restaurant_connected_branch on public.restaurant_tasks;
create policy restaurant_connected_branch on public.restaurant_tasks
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

create or replace function public.restaurant_add_notification(
  p_id text, p_event_id text, p_branch text, p_email text, p_duty text
) returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if current_setting('nac.branch', true) is distinct from p_branch then
    raise exception 'branch_forbidden';
  end if;
  if not exists (
    select 1 from public.restaurant_staff_grants g
    where lower(g.email) = lower(current_setting('request.jwt.claim.email', true))
      and g.branch_id = p_branch and g.revoked_at is null
  ) then
    raise exception 'branch_forbidden';
  end if;
  insert into public.restaurant_notifications (id, event_id, branch_id, email, duty)
  values (p_id, p_event_id, p_branch, p_email, p_duty)
  on conflict (event_id, email, duty) do nothing;
end;
$function$;

grant execute on function public.restaurant_add_notification(text, text, text, text, text) to nac_restaurant_api;

create or replace function public.restaurant_mark_table_ready(p_table_id text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not exists (
    select 1 from public.restaurant_staff_duties d
    where lower(d.email) = lower(current_setting('request.jwt.claim.email', true))
      and d.branch_id = current_setting('nac.branch', true)
      and d.duty in ('cleaner', 'receptionist', 'manager', 'supervisor')
  ) then
    raise exception 'role_forbidden';
  end if;
  update public.restaurant_tables
    set hold = null
    where id = p_table_id and branch_id = current_setting('nac.branch', true);
end;
$function$;

grant execute on function public.restaurant_mark_table_ready(text) to nac_restaurant_api;

insert into public.restaurant_staff_grants (email, branch_id, role) values
  ('supervisor.khobar@nac.test', 'khobar', 'supervisor'),
  ('runner.khobar@nac.test', 'khobar', 'food_runner'),
  ('beverage.khobar@nac.test', 'khobar', 'beverage_runner'),
  ('barista.khobar@nac.test', 'khobar', 'barista'),
  ('cleaner.khobar@nac.test', 'khobar', 'cleaner'),
  ('maintenance.khobar@nac.test', 'khobar', 'maintenance'),
  ('floor.khobar@nac.test', 'khobar', 'waiter')
on conflict do nothing;

insert into public.restaurant_staff_duties (email, branch_id, duty) values
  ('manager.khobar@nac.test', 'khobar', 'manager'),
  ('manager.khobar@nac.test', 'khobar', 'supervisor'),
  ('supervisor.khobar@nac.test', 'khobar', 'supervisor'),
  ('host.khobar@nac.test', 'khobar', 'receptionist'),
  ('waiter.khobar@nac.test', 'khobar', 'waiter'),
  ('kitchen.khobar@nac.test', 'khobar', 'chef'),
  ('cashier.khobar@nac.test', 'khobar', 'cashier'),
  ('runner.khobar@nac.test', 'khobar', 'food_runner'),
  ('beverage.khobar@nac.test', 'khobar', 'beverage_runner'),
  ('barista.khobar@nac.test', 'khobar', 'barista'),
  ('cleaner.khobar@nac.test', 'khobar', 'cleaner'),
  ('maintenance.khobar@nac.test', 'khobar', 'maintenance'),
  ('floor.khobar@nac.test', 'khobar', 'waiter'),
  ('floor.khobar@nac.test', 'khobar', 'food_runner')
on conflict do nothing;
