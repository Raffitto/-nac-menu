-- ROLLBACK-ONLY LIVE PREFLIGHT. Do not run without separate explicit owner
-- authorization: this temporarily changes production policy catalog entries
-- within a transaction and obtains table locks, then ALWAYS rolls back.
-- Run as privileged database role. No permanent DDL or catalogue data writes.
-- This file embeds the exact candidate migration body below for atomic review.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
select set_config('nac_qa.private_item_ids',((select coalesce(jsonb_agg(id),'[]'::jsonb) from public.menu_items where branch_id='hettin'))::text,true);
select set_config('nac_qa.canonical_before',(jsonb_build_object('branches',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.branches x),
'categories',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.categories x),
'sections',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.sections x),
'menu_items',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.menu_items x),
'item_addons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_addons x),
'item_allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_allergens x),
'add_ons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.add_ons x),
'allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.allergens x)))::text,true);
set local role anon;
select set_config('nac_qa.anon_before',(jsonb_build_object('role',current_user,'public_projection',jsonb_build_object('branches',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.branches x where is_active and menu_public),
'categories',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.categories x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'sections',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.sections x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'menu_items',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.menu_items x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'item_addons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_addons x join public.menu_items m on m.id=x.item_id join public.branches b on b.id=m.branch_id where b.is_active and b.menu_public),
'item_allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_allergens x join public.menu_items m on m.id=x.item_id join public.branches b on b.id=m.branch_id where b.is_active and b.menu_public),
'add_ons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.add_ons x),
'allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.allergens x)),'private',jsonb_build_object('registry',(select count(*) from public.branches where id='hettin'),
'categories',(select count(*) from public.categories where branch_id='hettin'),
'sections',(select count(*) from public.sections where branch_id='hettin'),
'menu_items',(select count(*) from public.menu_items where branch_id='hettin'),
'item_addons',(select count(*) from public.item_addons where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_allergens',(select count(*) from public.item_allergens where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_branch_execute',has_function_privilege(current_user,'public.nac_menu_item_branch(uuid)','EXECUTE'))))::text,true);
reset role;
set local role authenticated;
select set_config('nac_qa.auth_before',(jsonb_build_object('role',current_user,'private',jsonb_build_object('registry',(select count(*) from public.branches where id='hettin'),
'categories',(select count(*) from public.categories where branch_id='hettin'),
'sections',(select count(*) from public.sections where branch_id='hettin'),
'menu_items',(select count(*) from public.menu_items where branch_id='hettin'),
'item_addons',(select count(*) from public.item_addons where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_allergens',(select count(*) from public.item_allergens where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_branch_execute',has_function_privilege(current_user,'public.nac_menu_item_branch(uuid)','EXECUTE'))))::text,true);
reset role;

-- EXACT CANDIDATE MIGRATION START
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

-- EXACT CANDIDATE MIGRATION END
select set_config('nac_qa.canonical_after',(jsonb_build_object('branches',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.branches x),
'categories',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.categories x),
'sections',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.sections x),
'menu_items',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.menu_items x),
'item_addons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_addons x),
'item_allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_allergens x),
'add_ons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.add_ons x),
'allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.allergens x)))::text,true);
set local role anon;
select set_config('nac_qa.anon_after',(jsonb_build_object('role',current_user,'public_projection',jsonb_build_object('branches',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.branches x where is_active and menu_public),
'categories',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.categories x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'sections',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.sections x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'menu_items',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.menu_items x join public.branches b on b.id=x.branch_id where b.is_active and b.menu_public),
'item_addons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_addons x join public.menu_items m on m.id=x.item_id join public.branches b on b.id=m.branch_id where b.is_active and b.menu_public),
'item_allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.item_allergens x join public.menu_items m on m.id=x.item_id join public.branches b on b.id=m.branch_id where b.is_active and b.menu_public),
'add_ons',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.add_ons x),
'allergens',(select jsonb_build_object('count',count(*),'digest',md5(coalesce(string_agg(to_jsonb(x)::text,'' order by to_jsonb(x)::text),''))) from public.allergens x)),'private',jsonb_build_object('registry',(select count(*) from public.branches where id='hettin'),
'categories',(select count(*) from public.categories where branch_id='hettin'),
'sections',(select count(*) from public.sections where branch_id='hettin'),
'menu_items',(select count(*) from public.menu_items where branch_id='hettin'),
'item_addons',(select count(*) from public.item_addons where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_allergens',(select count(*) from public.item_allergens where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_branch_execute',has_function_privilege(current_user,'public.nac_menu_item_branch(uuid)','EXECUTE'))))::text,true);
reset role;
set local role authenticated;
select set_config('nac_qa.auth_after',(jsonb_build_object('role',current_user,'private',jsonb_build_object('registry',(select count(*) from public.branches where id='hettin'),
'categories',(select count(*) from public.categories where branch_id='hettin'),
'sections',(select count(*) from public.sections where branch_id='hettin'),
'menu_items',(select count(*) from public.menu_items where branch_id='hettin'),
'item_addons',(select count(*) from public.item_addons where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_allergens',(select count(*) from public.item_allergens where item_id in (select jsonb_array_elements_text(current_setting('nac_qa.private_item_ids')::jsonb)::uuid)),
'item_branch_execute',has_function_privilege(current_user,'public.nac_menu_item_branch(uuid)','EXECUTE'))))::text,true);
reset role;

-- The guest projection here represents all intended visible rows (not the
-- old unpaged REST limit). Actual hosted browser audit separately measures
-- previously omitted allergen links and validates the expected correction.
with evidence as (
 select current_setting('nac_qa.canonical_before')::jsonb canonical_before,
        current_setting('nac_qa.canonical_after')::jsonb canonical_after,
        current_setting('nac_qa.anon_before')::jsonb anon_before,
        current_setting('nac_qa.anon_after')::jsonb anon_after,
        current_setting('nac_qa.auth_before')::jsonb auth_before,
        current_setting('nac_qa.auth_after')::jsonb auth_after
)
select jsonb_build_object(
 'canonical_unchanged',canonical_before=canonical_after,
 'visible_public_projection_unchanged',anon_before->'public_projection'=anon_after->'public_projection',
 'authenticated_projection_unchanged',auth_before=auth_after,
 'anon_private_before',anon_before->'private',
 'anon_private_after',anon_after->'private',
 'public_projection_after',anon_after->'public_projection',
 'authenticated_private_after',auth_after->'private',
 'service_helper_execute',has_function_privilege('service_role','public.nac_menu_item_branch(uuid)','EXECUTE'),
 'roles_verified',(anon_before->>'role'='anon' and anon_after->>'role'='anon' and auth_before->>'role'='authenticated' and auth_after->>'role'='authenticated'),
 'go',canonical_before=canonical_after
   and anon_before->'public_projection'=anon_after->'public_projection'
   and auth_before=auth_after
   and anon_after->'private'=jsonb_build_object('registry',0,'categories',0,'sections',0,'menu_items',0,'item_addons',0,'item_allergens',0,'item_branch_execute',false)
   and has_function_privilege('service_role','public.nac_menu_item_branch(uuid)','EXECUTE')
   and anon_before->>'role'='anon' and anon_after->>'role'='anon'
   and auth_before->>'role'='authenticated' and auth_after->>'role'='authenticated'
) as rollback_only_preflight from evidence;
rollback;
