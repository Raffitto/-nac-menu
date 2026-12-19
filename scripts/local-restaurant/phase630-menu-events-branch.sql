-- Branch isolation for menu_events. Does not rewrite phase629.
-- Staff read only the branches their menu identity allows.
-- Guest inserts stay on the public Khobar catalogue and drop session and private fields.

drop policy if exists menu_events_select_authenticated on public.menu_events;
drop policy if exists menu_events_insert_anon on public.menu_events;

create or replace function public.menu_events_guest_row()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user = 'anon' then
    new.branch_id := 'khobar';
    new.session_id := null;
    new.metadata := null;
    new.employee_role := null;
  end if;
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
    execute $pol$
      create policy menu_events_insert_anon
        on public.menu_events
        for insert
        to anon
        with check (
          public.nac_normalize_branch_id(branch_id) = 'khobar'
          and session_id is null
          and metadata is null
          and employee_role is null
        )
    $pol$;
  end if;
  if to_regrole('authenticated') is not null then
    execute $pol$
      create policy menu_events_select_authenticated
        on public.menu_events
        for select
        to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
  end if;
end $$;
