-- Branch identity and branch settings are not readable across branches.
-- Does not rewrite phase641–phase643. Add-ons and allergens stay shared.
-- The function is also called at the end of supabase/menu_schema.sql when
-- that file is applied again, so the grant in that file cannot reopen a
-- true policy on a table that has branch_id.

create or replace function public.nac_menu_scope_branch_policies()
returns void
language plpgsql
as $$
declare
  r record;
  v_roles text;
  v_clause text;
begin
  for r in
    select
      n.nspname as schemaname,
      c.relname as tablename,
      pol.polname as policyname,
      pol.polpermissive,
      case pol.polcmd
        when 'r' then 'select'
        when 'a' then 'insert'
        when 'w' then 'update'
        when 'd' then 'delete'
        else 'all'
      end as cmd,
      pg_get_expr(pol.polqual, pol.polrelid) as qual,
      pg_get_expr(pol.polwithcheck, pol.polrelid) as with_check,
      coalesce(array_agg(rol.rolname order by rol.rolname) filter (where rol.rolname is not null), array['public']) as roles
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_roles rol on rol.oid = any(pol.polroles)
    where n.nspname = 'public'
      and exists (
        select 1
        from information_schema.columns col
        where col.table_schema = 'public'
          and col.table_name = c.relname
          and col.column_name = 'branch_id'
      )
    group by n.nspname, c.relname, pol.polname, pol.polpermissive, pol.polcmd, pol.polqual, pol.polwithcheck, pol.polrelid
  loop
    if not (
      'anon' = any(r.roles)
      or 'authenticated' = any(r.roles)
      or 'public' = any(r.roles)
    ) then
      continue;
    end if;
    if not (
      coalesce(r.qual, '') ~* '^[\s()]*true[\s()]*$'
      or coalesce(r.with_check, '') ~* '^[\s()]*true[\s()]*$'
    ) then
      continue;
    end if;
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    v_roles := array_to_string(r.roles, ', ');
    if r.cmd = 'insert' then
      v_clause := 'with check (public.nac_menu_can_edit_branch(branch_id))';
    elsif r.cmd in ('select', 'delete') then
      v_clause := 'using (public.nac_menu_can_edit_branch(branch_id))';
    else
      v_clause := 'using (public.nac_menu_can_edit_branch(branch_id)) with check (public.nac_menu_can_edit_branch(branch_id))';
    end if;
    execute format(
      'create policy %I on %I.%I as %s for %s to %s %s',
      r.policyname,
      r.schemaname,
      r.tablename,
      case when r.polpermissive then 'permissive' else 'restrictive' end,
      r.cmd,
      v_roles,
      v_clause
    );
  end loop;
end;
$$;

revoke all on function public.nac_menu_scope_branch_policies() from public;

select public.nac_menu_scope_branch_policies();

do $$
begin
  if to_regclass('public.menu_branch_settings') is not null
     and to_regrole('authenticated') is not null then
    execute 'grant select, insert, update, delete on public.menu_branch_settings to authenticated';
  end if;
  if to_regclass('public.menu_staff_scope') is not null
     and to_regrole('authenticated') is not null then
    execute 'grant select on public.menu_staff_scope to authenticated';
  end if;
end $$;
