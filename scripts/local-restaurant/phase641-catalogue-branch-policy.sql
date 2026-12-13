-- Drops catalogue policies that allow every authenticated user to read and
-- write every branch. Does not rewrite earlier phase files.
-- Branch rows stay on the caller's branch. A developer or CEO with a null
-- branch may edit every branch. Shared add-ons and allergens stay editable
-- by a known menu identity. Guest reads stay on visible Khobar rows.

do $$
declare
  pol text;
  rel text;
begin
  foreach rel in array array[
    'categories', 'sections', 'menu_items', 'add_ons',
    'item_addons', 'allergens', 'item_allergens'
  ]
  loop
    if to_regclass('public.' || rel) is null then
      continue;
    end if;
    for pol in
      select policyname
      from pg_policies
      where schemaname = 'public'
        and tablename = rel
        and (
          policyname ilike 'Authenticated full access%'
          or policyname ~ '^auth_(select|insert|update|delete)_'
        )
        and (
          coalesce(qual, '') = 'true'
          or coalesce(with_check, '') = 'true'
          or policyname ilike 'Authenticated full access%'
        )
    loop
      execute format('drop policy if exists %I on public.%I', pol, rel);
    end loop;
  end loop;
end $$;

do $$
begin
  if to_regclass('public.categories') is not null then
    execute 'drop policy if exists auth_select_categories on public.categories';
    execute 'drop policy if exists auth_insert_categories on public.categories';
    execute 'drop policy if exists auth_update_categories on public.categories';
    execute 'drop policy if exists auth_delete_categories on public.categories';
    execute $pol$
      create policy auth_select_categories on public.categories
        for select to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_insert_categories on public.categories
        for insert to authenticated
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_update_categories on public.categories
        for update to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_delete_categories on public.categories
        for delete to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
  end if;

  if to_regclass('public.sections') is not null then
    execute 'drop policy if exists auth_select_sections on public.sections';
    execute 'drop policy if exists auth_insert_sections on public.sections';
    execute 'drop policy if exists auth_update_sections on public.sections';
    execute 'drop policy if exists auth_delete_sections on public.sections';
    execute $pol$
      create policy auth_select_sections on public.sections
        for select to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_insert_sections on public.sections
        for insert to authenticated
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_update_sections on public.sections
        for update to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_delete_sections on public.sections
        for delete to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
  end if;

  if to_regclass('public.menu_items') is not null then
    execute 'drop policy if exists auth_select_menu_items on public.menu_items';
    execute 'drop policy if exists auth_insert_menu_items on public.menu_items';
    execute 'drop policy if exists auth_update_menu_items on public.menu_items';
    execute 'drop policy if exists auth_delete_menu_items on public.menu_items';
    execute 'drop policy if exists "Public can read visible menu items" on public.menu_items';
    execute $pol$
      create policy "Public can read visible menu items" on public.menu_items
        for select to anon
        using (
          active = true
          and section_id is not null
          and (hidden_until is null or hidden_until <= now())
          and (
            branch_id is null
            or public.nac_normalize_branch_id(branch_id) = 'khobar'
          )
        )
    $pol$;
    execute $pol$
      create policy auth_select_menu_items on public.menu_items
        for select to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_insert_menu_items on public.menu_items
        for insert to authenticated
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_update_menu_items on public.menu_items
        for update to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
        with check (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
    execute $pol$
      create policy auth_delete_menu_items on public.menu_items
        for delete to authenticated
        using (public.nac_menu_can_edit_branch(branch_id))
    $pol$;
  end if;

  if to_regclass('public.add_ons') is not null then
    execute 'drop policy if exists auth_select_add_ons on public.add_ons';
    execute 'drop policy if exists auth_insert_add_ons on public.add_ons';
    execute 'drop policy if exists auth_update_add_ons on public.add_ons';
    execute 'drop policy if exists auth_delete_add_ons on public.add_ons';
    execute $pol$
      create policy auth_select_add_ons on public.add_ons
        for select to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_insert_add_ons on public.add_ons
        for insert to authenticated
        with check (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_update_add_ons on public.add_ons
        for update to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
        with check (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_delete_add_ons on public.add_ons
        for delete to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
  end if;

  if to_regclass('public.allergens') is not null then
    execute 'drop policy if exists auth_select_allergens on public.allergens';
    execute 'drop policy if exists auth_insert_allergens on public.allergens';
    execute 'drop policy if exists auth_update_allergens on public.allergens';
    execute 'drop policy if exists auth_delete_allergens on public.allergens';
    execute $pol$
      create policy auth_select_allergens on public.allergens
        for select to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_insert_allergens on public.allergens
        for insert to authenticated
        with check (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_update_allergens on public.allergens
        for update to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
        with check (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
    execute $pol$
      create policy auth_delete_allergens on public.allergens
        for delete to authenticated
        using (public.nac_menu_staff_all_branches() or public.nac_menu_staff_branch() is not null)
    $pol$;
  end if;

  if to_regclass('public.item_addons') is not null then
    execute 'drop policy if exists auth_select_item_addons on public.item_addons';
    execute 'drop policy if exists auth_insert_item_addons on public.item_addons';
    execute 'drop policy if exists auth_update_item_addons on public.item_addons';
    execute 'drop policy if exists auth_delete_item_addons on public.item_addons';
    execute $pol$
      create policy auth_select_item_addons on public.item_addons
        for select to authenticated
        using (
          public.nac_menu_staff_all_branches()
          or public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))
        )
    $pol$;
    execute $pol$
      create policy auth_insert_item_addons on public.item_addons
        for insert to authenticated
        with check (
          public.nac_menu_staff_all_branches()
          or public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))
        )
    $pol$;
    execute $pol$
      create policy auth_update_item_addons on public.item_addons
        for update to authenticated
        using (
          public.nac_menu_staff_all_branches()
          or public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))
        )
        with check (
          public.nac_menu_staff_all_branches()
          or public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))
        )
    $pol$;
    execute $pol$
      create policy auth_delete_item_addons on public.item_addons
        for delete to authenticated
        using (
          public.nac_menu_staff_all_branches()
          or public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))
        )
    $pol$;
  end if;
end $$;
