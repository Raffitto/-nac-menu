-- EMERGENCY ONLY, owner approval required. Reopens the previously verified
-- private-catalogue exposure. Prefer a reviewed fix-forward instead.
begin;
set local lock_timeout = '2s';
drop policy if exists anon_visible_item_allergens_only on public.item_allergens;
drop policy if exists anon_visible_item_addons_only on public.item_addons;
drop policy if exists anon_public_branch_menu_items_only on public.menu_items;
drop policy if exists anon_public_branch_sections_only on public.sections;
drop policy if exists anon_public_branch_categories_only on public.categories;
drop policy if exists anon_public_branch_registry_only on public.branches;
grant execute on function public.nac_menu_item_branch(uuid) to public, anon;
commit;
