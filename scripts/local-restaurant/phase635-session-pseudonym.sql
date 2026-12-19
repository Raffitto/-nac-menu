-- Keyed session pseudonyms. Does not rewrite phase633 and does not update
-- existing rows. A raw session id cannot be recovered from the stored value
-- without the server key. Hosted databases are not rewritten by this file.

create extension if not exists pgcrypto;

create table if not exists public.menu_session_hash_key (
  id int primary key check (id = 1),
  secret bytea not null
);

insert into public.menu_session_hash_key (id, secret)
select 1, gen_random_bytes(32)
where not exists (select 1 from public.menu_session_hash_key where id = 1);

revoke all on table public.menu_session_hash_key from public;
do $$
begin
  if to_regrole('anon') is not null then
    execute 'revoke all on table public.menu_session_hash_key from anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'revoke all on table public.menu_session_hash_key from authenticated';
  end if;
end $$;

create or replace function public.menu_session_pseudonym(p_branch text, p_raw text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce(trim(p_raw), '') = '' then null
    else encode(hmac(
      convert_to(
        coalesce(public.nac_normalize_branch_id(p_branch), 'unknown') || ':' || trim(p_raw),
        'utf8'
      ),
      (select secret from public.menu_session_hash_key where id = 1),
      'sha256'
    ), 'hex')
  end;
$$;

revoke all on function public.menu_session_pseudonym(text, text) from public;

create or replace function public.menu_events_guest_row()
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
    new.metadata := null;
    new.employee_role := null;
  elsif new.metadata is not null and jsonb_typeof(new.metadata) = 'object' then
    new.metadata := new.metadata
      - 'session_id'
      - 'menu_session_id'
      - 'sessionId'
      - 'guest_session_id'
      - 'raw_session_id'
      - 'linked_session_id';
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  new.session_id := public.menu_session_pseudonym(v_branch, new.session_id);
  return new;
end;
$$;

revoke all on function public.menu_events_guest_row() from public;
drop trigger if exists menu_events_guest_row on public.menu_events;
create trigger menu_events_guest_row
  before insert on public.menu_events
  for each row
  execute function public.menu_events_guest_row();

create or replace function public.review_session_links_guard()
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
  new.menu_session_id := public.menu_session_pseudonym(v_branch, new.menu_session_id);
  return new;
end;
$$;

revoke all on function public.review_session_links_guard() from public;
do $$
begin
  if to_regclass('public.review_session_links') is null then
    return;
  end if;
  drop trigger if exists review_session_links_guard on public.review_session_links;
  create trigger review_session_links_guard
    before insert on public.review_session_links
    for each row
    execute function public.review_session_links_guard();
end $$;

-- Explicit local treatment. It refuses every database whose name is not a
-- disposable nac_accept_* database, so a hosted apply of this file does not
-- rewrite or delete stored session ids.
create or replace function public.menu_session_pseudonymize_local_copy(p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_events int := 0;
  v_links int := 0;
begin
  if current_database() !~ '^nac_accept_' then
    raise exception 'hosted_rewrite_forbidden' using errcode = '42501';
  end if;
  if p_confirm is distinct from 'local-disposable-only' then
    raise exception 'confirm_required' using errcode = '42501';
  end if;
  update public.menu_events
  set session_id = public.menu_session_pseudonym(branch_id, session_id)
  where coalesce(trim(session_id), '') <> '';
  get diagnostics v_events = row_count;
  if to_regclass('public.review_session_links') is not null then
    update public.review_session_links
    set menu_session_id = public.menu_session_pseudonym(branch_id, menu_session_id)
    where coalesce(trim(menu_session_id), '') <> '';
    get diagnostics v_links = row_count;
  end if;
  return jsonb_build_object('events', v_events, 'links', v_links);
end;
$$;

revoke all on function public.menu_session_pseudonymize_local_copy(text) from public;

do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
    execute 'grant execute on function public.review_session_links_guard() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to authenticated';
    execute 'grant execute on function public.review_session_links_guard() to authenticated';
  end if;
end $$;
