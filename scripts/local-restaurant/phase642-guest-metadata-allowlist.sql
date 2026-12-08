-- Guest impression metadata. Does not rewrite phase640.
-- Anonymous rows keep a bounded duration and a coarse device category.
-- URLs, user agents, session ids, and other keys are dropped.

create or replace function public.menu_event_guest_metadata(p_metadata jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_ms numeric;
  v_device text;
  v_out jsonb := '{}'::jsonb;
begin
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(p_metadata->'visible_duration_ms') = 'number' then
    v_ms := (p_metadata->>'visible_duration_ms')::numeric;
    if v_ms >= 0 and v_ms <= 3600000 and v_ms = trunc(v_ms) then
      v_out := v_out || jsonb_build_object('visible_duration_ms', v_ms);
    end if;
  end if;
  v_device := lower(trim(coalesce(p_metadata->>'device_type', '')));
  if v_device in ('mobile', 'tablet', 'desktop') then
    v_out := v_out || jsonb_build_object('device_type', v_device);
  end if;
  if v_out = '{}'::jsonb then
    return null;
  end if;
  return v_out;
end;
$$;

revoke all on function public.menu_event_guest_metadata(jsonb) from public;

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
    new.employee_role := null;
    new.metadata := public.menu_event_guest_metadata(new.metadata);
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
  if to_regclass('public.menu_events') is null then
    return;
  end if;
  execute 'drop policy if exists menu_events_insert_anon on public.menu_events';
  execute $pol$
    create policy menu_events_insert_anon
      on public.menu_events
      for insert to anon
      with check (
        public.nac_normalize_branch_id(branch_id) = 'khobar'
        and employee_role is null
        and (session_id is null or session_id ~ '^[0-9a-f]{64}$')
        and (
          metadata is null
          or (
            jsonb_typeof(metadata) = 'object'
            and metadata - 'visible_duration_ms' - 'device_type' = '{}'::jsonb
          )
        )
      )
  $pol$;
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
    execute 'grant execute on function public.menu_event_guest_metadata(jsonb) to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to authenticated';
  end if;
end $$;
