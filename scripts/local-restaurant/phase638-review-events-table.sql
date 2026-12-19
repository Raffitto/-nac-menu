-- Creates review_events and the keyed-pseudonym trigger together.
-- Does not rewrite phase637. Does not update existing rows.
-- Hosted rows stay as stored. The local treatment below refuses every database
-- whose name is not a disposable nac_accept_* database.

create table if not exists public.review_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in (
      'qr_scan',
      'review_page_open',
      'review_open',
      'review_generate',
      'review_regenerate',
      'review_copy',
      'copy_review',
      'review_google_click',
      'google_redirect',
      'review_language_change'
    )
  ),
  branch_id text not null default 'khobar',
  employee_name text,
  employee_role text,
  store_name text,
  review_session_id text not null,
  session_id text,
  language text,
  generated_text_length int,
  device_type text,
  user_agent text,
  source_url text,
  business_day_key date not null default current_date,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.review_events add column if not exists store_name text;

create or replace function public.review_events_guest_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch text;
begin
  if session_user = 'anon' then
    new.branch_id := 'khobar';
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  new.branch_id := v_branch;
  if new.metadata is not null and jsonb_typeof(new.metadata) = 'object' then
    new.metadata := new.metadata
      - 'session_id'
      - 'menu_session_id'
      - 'sessionId'
      - 'guest_session_id'
      - 'raw_session_id'
      - 'linked_session_id';
  end if;
  new.session_id := public.menu_session_pseudonym(v_branch, new.session_id);
  return new;
end;
$$;

revoke all on function public.review_events_guest_row() from public;
drop trigger if exists review_events_guest_row on public.review_events;
create trigger review_events_guest_row
  before insert on public.review_events
  for each row
  execute function public.review_events_guest_row();

alter table public.review_events enable row level security;

drop policy if exists review_events_anon_insert on public.review_events;
drop policy if exists review_events_insert_anon on public.review_events;
drop policy if exists review_events_insert_authenticated on public.review_events;
create policy review_events_insert_anon on public.review_events
  for insert to anon
  with check (public.nac_normalize_branch_id(branch_id) = 'khobar');
create policy review_events_insert_authenticated on public.review_events
  for insert to authenticated
  with check (public.nac_menu_can_edit_branch(branch_id));

drop policy if exists review_events_auth_select on public.review_events;
create policy review_events_auth_select on public.review_events
  for select to authenticated
  using (public.nac_menu_can_edit_branch(branch_id));

revoke all on table public.review_events from public;
grant insert on table public.review_events to anon, authenticated;
grant select on table public.review_events to authenticated;

do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.review_events_guest_row() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.review_events_guest_row() to authenticated';
  end if;
end $$;

-- Owner-approved treatment for rows that already exist. This file does not call it.
-- A hosted database is refused. A disposable database still requires the confirm string.
create or replace function public.review_events_pseudonymize_local_copy(p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows int := 0;
begin
  if current_database() !~ '^nac_accept_' then
    raise exception 'hosted_rewrite_forbidden' using errcode = '42501';
  end if;
  if p_confirm is distinct from 'local-disposable-only' then
    raise exception 'confirm_required' using errcode = '42501';
  end if;
  update public.review_events
  set
    session_id = public.menu_session_pseudonym(branch_id, session_id),
    metadata = case
      when metadata is not null and jsonb_typeof(metadata) = 'object' then metadata
        - 'session_id' - 'menu_session_id' - 'sessionId'
        - 'guest_session_id' - 'raw_session_id' - 'linked_session_id'
      else metadata
    end
  where coalesce(trim(session_id), '') <> ''
     or coalesce(metadata::text, '') ~ 'session';
  get diagnostics v_rows = row_count;
  return jsonb_build_object('review_events', v_rows);
end;
$$;

revoke all on function public.review_events_pseudonymize_local_copy(text) from public;
