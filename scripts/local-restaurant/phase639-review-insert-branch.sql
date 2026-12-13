-- Drops always-true review_events insert policies and forces the branch
-- for every non-server role. Does not rewrite phase638. Does not update existing rows.
-- SET ROLE does not change session_user, so the actor is current_setting('role').

create or replace function public.review_events_guest_row()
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
  if v_actor not in ('postgres', 'nac_restaurant_api') then
    if v_actor = 'anon' or coalesce(public.nac_auth_email(), '') = '' then
      new.branch_id := 'khobar';
    else
      new.branch_id := public.menu_analytics_caller_branch(null);
    end if;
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

  execute 'drop policy if exists review_events_anon_insert on public.review_events';
  execute 'drop policy if exists "anon_insert_review_events" on public.review_events';
  execute 'drop policy if exists review_events_insert_anon on public.review_events';
  execute 'drop policy if exists review_events_insert_authenticated on public.review_events';

  execute $pol$
    create policy review_events_insert_anon
      on public.review_events
      for insert to anon
      with check (public.nac_normalize_branch_id(branch_id) = 'khobar')
  $pol$;
  execute $pol$
    create policy review_events_insert_authenticated
      on public.review_events
      for insert to authenticated
      with check (public.nac_menu_can_edit_branch(branch_id))
  $pol$;

  if to_regrole('anon') is not null then
    execute 'grant execute on function public.review_events_guest_row() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.review_events_guest_row() to authenticated';
  end if;
end $$;
