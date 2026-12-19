-- Keyed pseudonym for review_events. Does not rewrite phase635 or existing rows.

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

do $$
begin
  if to_regclass('public.review_events') is null then
    return;
  end if;
  drop trigger if exists review_events_guest_row on public.review_events;
  create trigger review_events_guest_row
    before insert on public.review_events
    for each row
    execute function public.review_events_guest_row();
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.review_events_guest_row() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.review_events_guest_row() to authenticated';
  end if;
end $$;
