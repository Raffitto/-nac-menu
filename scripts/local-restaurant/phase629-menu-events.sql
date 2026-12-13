-- Guest menu inserts and dashboard reads for public.menu_events.
-- Columns follow the current app insert and select lists.
-- No seed rows. Not applied to hosted staging by running this file here.

create table if not exists public.menu_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event_type text not null,
  branch_id text,
  session_id text,
  language text,
  category_id text,
  section_id text,
  item_id text,
  item_name_en text,
  item_name_ar text,
  search_query text,
  selected_allergens jsonb,
  add_on_name text,
  metadata jsonb,
  employee_role text
);

create index if not exists idx_menu_events_created_at
  on public.menu_events (created_at desc);

alter table public.menu_events enable row level security;

revoke all on table public.menu_events from public;

do $$
begin
  if to_regrole('anon') is not null then
    execute 'drop policy if exists menu_events_insert_anon on public.menu_events';
    execute 'create policy menu_events_insert_anon on public.menu_events for insert to anon with check (true)';
    execute 'revoke all on table public.menu_events from anon';
    execute 'grant insert on table public.menu_events to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'drop policy if exists menu_events_select_authenticated on public.menu_events';
    execute 'create policy menu_events_select_authenticated on public.menu_events for select to authenticated using (true)';
    execute 'revoke all on table public.menu_events from authenticated';
    execute 'grant select on table public.menu_events to authenticated';
  end if;
end $$;
