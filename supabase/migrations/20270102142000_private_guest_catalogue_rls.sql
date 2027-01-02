-- Harden the existing anonymous catalogue boundary; no catalogue data updates.
-- Private/inactive branch menus must not be readable by an unauthenticated client.
-- Restrictive policies compose with existing permissive active/visibility policies
-- and do not affect authenticated branch-management policies or service_role.
create policy anon_public_branch_registry_only on public.branches
  as restrictive for select to anon
  using (is_active = true and menu_public = true);

create policy anon_public_branch_categories_only on public.categories
  as restrictive for select to anon
  using (exists (
    select 1 from public.branches b
    where b.id = categories.branch_id
      and b.is_active = true and b.menu_public = true
  ));

create policy anon_public_branch_sections_only on public.sections
  as restrictive for select to anon
  using (exists (
    select 1 from public.branches b
    where b.id = sections.branch_id
      and b.is_active = true and b.menu_public = true
  ));

create policy anon_public_branch_menu_items_only on public.menu_items
  as restrictive for select to anon
  using (exists (
    select 1 from public.branches b
    where b.id = menu_items.branch_id
      and b.is_active = true and b.menu_public = true
  ));

-- A junction is only necessary to an anonymous guest if its item itself is
-- visible to that guest under menu_items RLS. This also prevents UUID-only
-- disclosure of private branch allergen/add-on relationships.
create policy anon_visible_item_addons_only on public.item_addons
  as restrictive for select to anon
  using (exists (
    select 1 from public.menu_items m where m.id = item_addons.item_id
  ));

create policy anon_visible_item_allergens_only on public.item_allergens
  as restrictive for select to anon
  using (exists (
    select 1 from public.menu_items m where m.id = item_allergens.item_id
  ));

-- Existing SECURITY DEFINER lookup is an authenticated junction-write helper,
-- not a guest RPC. Prevent anonymous item UUID existence/branch inference.
-- Its existing authenticated and service_role grants remain explicit.
revoke execute on function public.nac_menu_item_branch(uuid) from public, anon;
grant execute on function public.nac_menu_item_branch(uuid) to authenticated, service_role;
