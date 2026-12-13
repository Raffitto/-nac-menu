-- Anonymous guest catalogue is Khobar-only. Does not rewrite phase641.
-- Re-applying menu_schema.sql after branch_id exists recreates these
-- same predicates, so the unscoped active = true policies do not remain.

do $$
begin
  if to_regclass('public.categories') is not null then
    execute 'drop policy if exists "Public can read active categories" on public.categories';
    execute 'drop policy if exists anon_select_active_categories on public.categories';
    execute $pol$
      create policy "Public can read active categories"
        on public.categories
        for select to anon
        using (
          active = true
          and public.nac_normalize_branch_id(branch_id) = 'khobar'
        )
    $pol$;
  end if;

  if to_regclass('public.sections') is not null then
    execute 'drop policy if exists "Public can read active sections" on public.sections';
    execute 'drop policy if exists anon_select_active_sections on public.sections';
    execute $pol$
      create policy "Public can read active sections"
        on public.sections
        for select to anon
        using (
          active = true
          and public.nac_normalize_branch_id(branch_id) = 'khobar'
        )
    $pol$;
  end if;

  if to_regclass('public.item_addons') is not null
     and to_regclass('public.menu_items') is not null then
    execute 'drop policy if exists "Public can read item addons" on public.item_addons';
    execute 'drop policy if exists anon_select_item_addons on public.item_addons';
    execute $pol$
      create policy "Public can read item addons"
        on public.item_addons
        for select to anon
        using (
          exists (
            select 1
            from public.menu_items mi
            where mi.id = item_addons.item_id
              and mi.active = true
              and mi.section_id is not null
              and (mi.hidden_until is null or mi.hidden_until <= now())
              and public.nac_normalize_branch_id(mi.branch_id) = 'khobar'
          )
        )
    $pol$;
  end if;

  if to_regclass('public.item_allergens') is not null
     and to_regclass('public.menu_items') is not null then
    execute 'drop policy if exists "Public can read item allergens" on public.item_allergens';
    execute 'drop policy if exists anon_select_item_allergens on public.item_allergens';
    execute $pol$
      create policy "Public can read item allergens"
        on public.item_allergens
        for select to anon
        using (
          exists (
            select 1
            from public.menu_items mi
            where mi.id = item_allergens.item_id
              and mi.active = true
              and mi.section_id is not null
              and (mi.hidden_until is null or mi.hidden_until <= now())
              and public.nac_normalize_branch_id(mi.branch_id) = 'khobar'
          )
        )
    $pol$;
  end if;
end $$;
