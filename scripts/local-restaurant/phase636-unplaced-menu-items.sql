-- Unplaced catalogue items may have a null section. Does not rewrite
-- phase627–phase633 and does not publish seasonal production rows.
-- Guest reads require a section, so an unplaced item stays off the guest menu.

do $$
begin
  if to_regclass('public.menu_items') is null then
    return;
  end if;
  execute 'alter table public.menu_items alter column section_id drop not null';
  execute 'comment on column public.menu_items.section_id is ''Null while the item is unplaced. Guest reads require a section.''';
  execute 'drop policy if exists "Public can read visible menu items" on public.menu_items';
  if to_regrole('anon') is not null then
    execute $pol$
      create policy "Public can read visible menu items"
        on public.menu_items
        for select
        to anon
        using (
          active = true
          and section_id is not null
          and (hidden_until is null or hidden_until <= now())
        )
    $pol$;
  end if;
end $$;
