-- Anonymous guest menu inserts. Does not rewrite phase635.
-- SET ROLE does not change session_user, so the actor is current_setting('role').
-- Guest metadata is removed before the Khobar insert policy runs.
-- The session id remains a keyed pseudonym. Existing rows are not rewritten.

create or replace function public.menu_events_guest_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch text;
  v_actor text := nullif(current_setting('role', true), '');
begin
  if v_actor is null or v_actor = 'none' then
    v_actor := session_user;
  end if;
  if v_actor = 'anon' then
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
  new.branch_id := v_branch;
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

do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to authenticated';
  end if;
end $$;
