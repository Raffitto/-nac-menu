-- Revoke table privileges that a schema-wide menu grant leaves behind.
-- Does not rewrite phase627–phase644. RLS is not the control for these
-- tables: anon and authenticated lose the privilege itself.
-- Re-applying supabase/menu_schema.sql calls this function again.

create or replace function public.nac_menu_lock_sensitive_tables()
returns void
language plpgsql
as $$
begin
  if to_regclass('public.menu_session_hash_key') is not null then
    execute 'revoke all on table public.menu_session_hash_key from public';
    if to_regrole('anon') is not null then
      execute 'revoke all on table public.menu_session_hash_key from anon';
    end if;
    if to_regrole('authenticated') is not null then
      execute 'revoke all on table public.menu_session_hash_key from authenticated';
    end if;
  end if;
  if to_regclass('public.menu_events_daily_rollup') is not null then
    execute 'revoke all on table public.menu_events_daily_rollup from public';
    if to_regrole('anon') is not null then
      execute 'revoke all on table public.menu_events_daily_rollup from anon';
    end if;
    if to_regrole('authenticated') is not null then
      execute 'revoke all on table public.menu_events_daily_rollup from authenticated';
    end if;
  end if;
end;
$$;

revoke all on function public.nac_menu_lock_sensitive_tables() from public;

select public.nac_menu_lock_sensitive_tables();
