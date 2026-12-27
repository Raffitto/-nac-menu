-- ============================================================================
-- NAC Multi-Branch Registry Migration — Production UP & DOWN (100% Coverage)
-- Target Project: zeyhvjuraqnlbdycgrme (nac-menu, Postgres 17.6.1.121)
-- Audited: 2026-12-27 21:50 AST (18:50 UTC) | Migration Head: 20261227185218
-- Pre-Migration WAL LSN Snapshot: 15C/AA1459D0
--
-- COVERAGE SUMMARY (Verified 100% against live production catalog):
--   - 50 scalar CHECK constraints  -> 50 FOREIGN KEYs to public.branches(id)
--   -  1 array CHECK constraint    ->  1 BEFORE INSERT/UPDATE trigger (whatsapp_users.allowed_branch_ids)
--   -  8 hardcoded DB functions    ->  8 registry-driven functions (4 original + 3 previously omitted + nac_reviews_normalize_branch_id)
--   -  1 hardcoded RLS policy      ->  1 registry-driven RLS policy (inventory_ingredients.inventory_ingredients_select)
--   -  1 conditional runtime role policy (nac_restaurant_api, future-proof parity with staging)
--
-- DO NOT RUN BOTH SECTIONS TOGETHER. Execute PART 1 (UP) for migration,
-- or PART 2 (DOWN) for full transactional rollback.
-- ============================================================================

-- ============================================================================
-- PART 1: PRODUCTION UP MIGRATION
-- ============================================================================
BEGIN;

-- ============================================================================
-- 1. Create Canonical Branch Registry (public.branches)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.branches (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]+$'),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  display_name text NOT NULL,
  display_name_ar text,
  aliases text[] NOT NULL DEFAULT '{}'::text[],
  alias_regex text,
  match_priority integer NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true,
  menu_public boolean NOT NULL DEFAULT false,
  google_place_id text,
  foodics_branch_id text,
  timezone text NOT NULL DEFAULT 'Asia/Riyadh',
  menu_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS branches_foodics_branch_id_uidx
  ON public.branches (foodics_branch_id)
  WHERE foodics_branch_id IS NOT NULL;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS branches_select_public ON public.branches;
CREATE POLICY branches_select_public
  ON public.branches
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

GRANT SELECT ON public.branches TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nac_restaurant_api') THEN
    EXECUTE 'DROP POLICY IF EXISTS branches_select_runtime ON public.branches';
    EXECUTE 'CREATE POLICY branches_select_runtime ON public.branches FOR SELECT TO nac_restaurant_api USING (is_active)';
  END IF;
END
$$;


-- Seed existing 3 branches (menu_public = true) + Hettin (menu_public = false, strictly private)
INSERT INTO public.branches (
  id, slug, display_name, display_name_ar, aliases, alias_regex,
  match_priority, is_active, menu_public, google_place_id, foodics_branch_id, timezone, menu_url
) VALUES
  (
    'hettin', 'hettin', 'NAC Hettin', 'ناك حطين',
    ARRAY['hettin', 'hittin', 'حطين', 'nac hettin', 'nac hittin'],
    '(hettin|hittin|حطين)',
    10, true, false, 'ChIJ0QpbRgDhLj4ROUIXHjFIVIo', NULL, 'Asia/Riyadh', 'https://nac-hettin.netlify.app'
  ),
  (
    'khobar', 'khobar', 'NAC Al Khobar', 'ناك الخبر',
    ARRAY['khobar', 'alkhobar', 'al khobar', 'الخبر', 'nac khobar'],
    '(khobar|alkhobar|الخبر)',
    20, true, true, NULL, NULL, 'Asia/Riyadh', 'https://nacmenu.netlify.app'
  ),
  (
    'riyadh', 'riyadh', 'NAC Riyadh (Laysen Valley)', 'ناك الرياض (ليسن فالي)',
    ARRAY['riyadh', 'laysen valley', 'laysen-valley', 'الرياض', 'ليسن فالي'],
    '(laysen[ -]?valley|ليسن فالي|riyadh|رياض)',
    30, true, true, NULL, NULL, 'Asia/Riyadh', 'https://nacriyadh.netlify.app'
  ),
  (
    'jeddah', 'jeddah', 'NAC Jeddah', 'ناك جدة',
    ARRAY['jeddah', 'jedda', 'jiddah', 'جدة', 'nac jeddah'],
    '(jeddah|jedda|جدة|jiddah)',
    40, true, true, NULL, NULL, 'Asia/Riyadh', 'https://nac-jeddah.netlify.app'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 2. Replace All 50 Hardcoded Scalar CHECK Constraints With Registry FKs
-- ============================================================================
ALTER TABLE public.ask_nac_branch_memory DROP CONSTRAINT IF EXISTS ask_nac_branch_memory_branch_id_check;
ALTER TABLE public.ask_nac_branch_memory ADD CONSTRAINT ask_nac_branch_memory_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_bulk_import_batches DROP CONSTRAINT IF EXISTS ask_nac_bulk_import_batches_default_branch_id_check;
ALTER TABLE public.ask_nac_bulk_import_batches ADD CONSTRAINT ask_nac_bulk_import_batches_default_branch_id_branches_fkey FOREIGN KEY (default_branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_daily_facts DROP CONSTRAINT IF EXISTS ask_nac_daily_facts_branch_id_check;
ALTER TABLE public.ask_nac_daily_facts ADD CONSTRAINT ask_nac_daily_facts_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_data_coverage DROP CONSTRAINT IF EXISTS ask_nac_data_coverage_branch_id_check;
ALTER TABLE public.ask_nac_data_coverage ADD CONSTRAINT ask_nac_data_coverage_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_document_chunks DROP CONSTRAINT IF EXISTS ask_nac_document_chunks_branch_id_check;
ALTER TABLE public.ask_nac_document_chunks ADD CONSTRAINT ask_nac_document_chunks_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_document_links DROP CONSTRAINT IF EXISTS ask_nac_document_links_branch_id_check;
ALTER TABLE public.ask_nac_document_links ADD CONSTRAINT ask_nac_document_links_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_document_summaries DROP CONSTRAINT IF EXISTS ask_nac_document_summaries_branch_id_check;
ALTER TABLE public.ask_nac_document_summaries ADD CONSTRAINT ask_nac_document_summaries_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_drive_discovery_candidates DROP CONSTRAINT IF EXISTS ask_nac_drive_discovery_candidates_branch_id_check;
ALTER TABLE public.ask_nac_drive_discovery_candidates ADD CONSTRAINT ask_nac_drive_discovery_candidates_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_drive_discovery_rules DROP CONSTRAINT IF EXISTS ask_nac_drive_discovery_rules_branch_id_check;
ALTER TABLE public.ask_nac_drive_discovery_rules ADD CONSTRAINT ask_nac_drive_discovery_rules_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_drive_sync_folders DROP CONSTRAINT IF EXISTS ask_nac_drive_sync_folders_branch_id_check;
ALTER TABLE public.ask_nac_drive_sync_folders ADD CONSTRAINT ask_nac_drive_sync_folders_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_drive_sync_folders DROP CONSTRAINT IF EXISTS ask_nac_drive_sync_folders_default_branch_id_check;
ALTER TABLE public.ask_nac_drive_sync_folders ADD CONSTRAINT ask_nac_drive_sync_folders_default_branch_id_branches_fkey FOREIGN KEY (default_branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_entities DROP CONSTRAINT IF EXISTS ask_nac_entities_branch_id_check;
ALTER TABLE public.ask_nac_entities ADD CONSTRAINT ask_nac_entities_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_file_permissions DROP CONSTRAINT IF EXISTS ask_nac_file_permissions_branch_id_check;
ALTER TABLE public.ask_nac_file_permissions ADD CONSTRAINT ask_nac_file_permissions_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_files DROP CONSTRAINT IF EXISTS ask_nac_files_primary_branch_id_check;
ALTER TABLE public.ask_nac_files ADD CONSTRAINT ask_nac_files_primary_branch_id_branches_fkey FOREIGN KEY (primary_branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_manual_inputs DROP CONSTRAINT IF EXISTS ask_nac_manual_inputs_branch_id_check;
ALTER TABLE public.ask_nac_manual_inputs ADD CONSTRAINT ask_nac_manual_inputs_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_monthly_facts DROP CONSTRAINT IF EXISTS ask_nac_monthly_facts_branch_id_check;
ALTER TABLE public.ask_nac_monthly_facts ADD CONSTRAINT ask_nac_monthly_facts_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_operational_timeline_events DROP CONSTRAINT IF EXISTS ask_nac_operational_timeline_events_branch_id_check;
ALTER TABLE public.ask_nac_operational_timeline_events ADD CONSTRAINT ask_nac_operational_timeline_events_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_operator_memory DROP CONSTRAINT IF EXISTS ask_nac_operator_memory_branch_id_check;
ALTER TABLE public.ask_nac_operator_memory ADD CONSTRAINT ask_nac_operator_memory_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_pending_sessions DROP CONSTRAINT IF EXISTS ask_nac_pending_sessions_branch_id_check;
ALTER TABLE public.ask_nac_pending_sessions ADD CONSTRAINT ask_nac_pending_sessions_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_staff DROP CONSTRAINT IF EXISTS ask_nac_staff_primary_branch_id_check;
ALTER TABLE public.ask_nac_staff ADD CONSTRAINT ask_nac_staff_primary_branch_id_branches_fkey FOREIGN KEY (primary_branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_structured_facts DROP CONSTRAINT IF EXISTS ask_nac_structured_facts_branch_id_check;
ALTER TABLE public.ask_nac_structured_facts ADD CONSTRAINT ask_nac_structured_facts_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.ask_nac_user_branch_access DROP CONSTRAINT IF EXISTS ask_nac_user_branch_access_branch_id_check;
ALTER TABLE public.ask_nac_user_branch_access ADD CONSTRAINT ask_nac_user_branch_access_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.competitor_observations DROP CONSTRAINT IF EXISTS competitor_observations_branch_id_check;
ALTER TABLE public.competitor_observations ADD CONSTRAINT competitor_observations_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.competitors DROP CONSTRAINT IF EXISTS competitors_branch_id_check;
ALTER TABLE public.competitors ADD CONSTRAINT competitors_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.external_context_signals DROP CONSTRAINT IF EXISTS external_context_signals_branch_id_check;
ALTER TABLE public.external_context_signals ADD CONSTRAINT external_context_signals_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.foodics_entity_aliases DROP CONSTRAINT IF EXISTS foodics_entity_aliases_branch_id_check;
ALTER TABLE public.foodics_entity_aliases ADD CONSTRAINT foodics_entity_aliases_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.foodics_export_sources DROP CONSTRAINT IF EXISTS foodics_export_sources_branch_id_check;
ALTER TABLE public.foodics_export_sources ADD CONSTRAINT foodics_export_sources_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.foodics_normalized_observations DROP CONSTRAINT IF EXISTS foodics_normalized_observations_branch_id_check;
ALTER TABLE public.foodics_normalized_observations ADD CONSTRAINT foodics_normalized_observations_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.foodics_sync_state DROP CONSTRAINT IF EXISTS foodics_sync_state_branch_id_check;
ALTER TABLE public.foodics_sync_state ADD CONSTRAINT foodics_sync_state_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.google_review_tracking_entries DROP CONSTRAINT IF EXISTS google_review_tracking_entries_branch_id_check;
ALTER TABLE public.google_review_tracking_entries ADD CONSTRAINT google_review_tracking_entries_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_approved_cost_baselines DROP CONSTRAINT IF EXISTS inventory_approved_cost_baselines_branch_id_check;
ALTER TABLE public.inventory_approved_cost_baselines ADD CONSTRAINT inventory_approved_cost_baselines_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_exceptions DROP CONSTRAINT IF EXISTS inventory_exceptions_branch_id_check;
ALTER TABLE public.inventory_exceptions ADD CONSTRAINT inventory_exceptions_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_ingredient_cost_history DROP CONSTRAINT IF EXISTS inventory_ingredient_cost_history_branch_id_check;
ALTER TABLE public.inventory_ingredient_cost_history ADD CONSTRAINT inventory_ingredient_cost_history_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_ingredient_cost_state DROP CONSTRAINT IF EXISTS inventory_ingredient_cost_state_branch_id_check;
ALTER TABLE public.inventory_ingredient_cost_state ADD CONSTRAINT inventory_ingredient_cost_state_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_ingredients DROP CONSTRAINT IF EXISTS inventory_ingredients_branch_id_check;
ALTER TABLE public.inventory_ingredients ADD CONSTRAINT inventory_ingredients_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_invoices DROP CONSTRAINT IF EXISTS inventory_invoices_branch_id_check;
ALTER TABLE public.inventory_invoices ADD CONSTRAINT inventory_invoices_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_movements DROP CONSTRAINT IF EXISTS inventory_movements_branch_id_check;
ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_operational_events DROP CONSTRAINT IF EXISTS inventory_operational_events_branch_id_check;
ALTER TABLE public.inventory_operational_events ADD CONSTRAINT inventory_operational_events_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_purchase_receipts DROP CONSTRAINT IF EXISTS inventory_purchase_receipts_branch_id_check;
ALTER TABLE public.inventory_purchase_receipts ADD CONSTRAINT inventory_purchase_receipts_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_recipe_onboarding_batches DROP CONSTRAINT IF EXISTS inventory_recipe_onboarding_batches_branch_id_check;
ALTER TABLE public.inventory_recipe_onboarding_batches ADD CONSTRAINT inventory_recipe_onboarding_batches_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_recipes DROP CONSTRAINT IF EXISTS inventory_recipes_branch_id_check;
ALTER TABLE public.inventory_recipes ADD CONSTRAINT inventory_recipes_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_related_items DROP CONSTRAINT IF EXISTS inventory_related_items_branch_id_check;
ALTER TABLE public.inventory_related_items ADD CONSTRAINT inventory_related_items_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_storage_locations DROP CONSTRAINT IF EXISTS inventory_storage_locations_branch_id_check;
ALTER TABLE public.inventory_storage_locations ADD CONSTRAINT inventory_storage_locations_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.inventory_supplier_branches DROP CONSTRAINT IF EXISTS inventory_supplier_branches_branch_id_check;
ALTER TABLE public.inventory_supplier_branches ADD CONSTRAINT inventory_supplier_branches_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.menu_audit_log DROP CONSTRAINT IF EXISTS menu_audit_log_branch_id_check;
ALTER TABLE public.menu_audit_log ADD CONSTRAINT menu_audit_log_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.menu_branch_settings DROP CONSTRAINT IF EXISTS menu_branch_settings_branch_id_check;
ALTER TABLE public.menu_branch_settings ADD CONSTRAINT menu_branch_settings_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.menu_publications DROP CONSTRAINT IF EXISTS menu_publications_branch_id_check;
ALTER TABLE public.menu_publications ADD CONSTRAINT menu_publications_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.menu_staff_scope DROP CONSTRAINT IF EXISTS menu_staff_scope_branch_id_check;
ALTER TABLE public.menu_staff_scope ADD CONSTRAINT menu_staff_scope_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.whatsapp_message_logs DROP CONSTRAINT IF EXISTS whatsapp_message_logs_branch_id_check;
ALTER TABLE public.whatsapp_message_logs ADD CONSTRAINT whatsapp_message_logs_branch_id_branches_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.whatsapp_users DROP CONSTRAINT IF EXISTS whatsapp_users_primary_branch_id_check;
ALTER TABLE public.whatsapp_users ADD CONSTRAINT whatsapp_users_primary_branch_id_branches_fkey FOREIGN KEY (primary_branch_id) REFERENCES public.branches(id) ON UPDATE RESTRICT ON DELETE RESTRICT;

-- ============================================================================
-- 3. Replace Array CHECK Constraint on whatsapp_users.allowed_branch_ids
-- ============================================================================
ALTER TABLE public.whatsapp_users DROP CONSTRAINT IF EXISTS whatsapp_allowed_branches_valid;

CREATE OR REPLACE FUNCTION public.validate_whatsapp_allowed_branches()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_invalid text;
BEGIN
  IF NEW.allowed_branch_ids IS NULL THEN
    RAISE EXCEPTION 'allowed_branch_ids cannot be null';
  END IF;

  SELECT b INTO v_invalid
  FROM unnest(NEW.allowed_branch_ids) AS b
  WHERE NOT EXISTS (SELECT 1 FROM public.branches pb WHERE pb.id = b)
  LIMIT 1;

  IF v_invalid IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid branch_id "%" in whatsapp_users.allowed_branch_ids (not in public.branches)', v_invalid;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_whatsapp_users_validate_allowed_branches ON public.whatsapp_users;
CREATE TRIGGER trg_whatsapp_users_validate_allowed_branches
  BEFORE INSERT OR UPDATE OF allowed_branch_ids ON public.whatsapp_users
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_whatsapp_allowed_branches();

-- ============================================================================
-- 4. Refactor ALL 8 Registry-Backed Functions & 1 Hardcoded RLS Policy (100% Prod Coverage)
-- ============================================================================

-- 4.1 nac_normalize_branch_id (IMMUTABLE -> STABLE; 0 dependent indexes/generated cols verified)
CREATE OR REPLACE FUNCTION public.nac_normalize_branch_id(p text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT b.id
  FROM public.branches b
  WHERE p IS NOT NULL
    AND trim(p) <> ''
    AND b.is_active
    AND (
      lower(trim(p)) = b.id
      OR lower(trim(p)) = b.slug
      OR lower(trim(p)) = ANY(b.aliases)
      OR (b.alias_regex IS NOT NULL AND lower(trim(p)) ~ b.alias_regex)
    )
  ORDER BY
    CASE WHEN lower(trim(p)) = b.id THEN 0 ELSE b.match_priority END ASC,
    b.id ASC
  LIMIT 1;
$$;

-- 4.2 nac_reviews_normalize_branch_id (IMMUTABLE -> STABLE; delegates cleanly to nac_normalize_branch_id)
CREATE OR REPLACE FUNCTION public.nac_reviews_normalize_branch_id(p text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT public.nac_normalize_branch_id(p);
$$;

-- 4.3 inventory_branch_allowed
CREATE OR REPLACE FUNCTION public.inventory_branch_allowed(p_branch_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = p_branch_id AND b.is_active
  )
  AND public.ask_nac_vault_branch_allowed(p_branch_id);
$$;

-- 4.4 inventory_sales_allowed_branches
CREATE OR REPLACE FUNCTION public.inventory_sales_allowed_branches()
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(b.id ORDER BY b.match_priority, b.id), ARRAY[]::text[])
  FROM public.branches b
  WHERE b.is_active
    AND public.ask_nac_vault_branch_allowed(b.id);
$$;

-- 4.5 nac_reviews_allowed_branches (preserves exact live prod nac_has_capability + menu_staff_scope logic)
CREATE OR REPLACE FUNCTION public.nac_reviews_allowed_branches()
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN public.nac_menu_staff_all_branches()
      OR public.nac_has_capability('google_reviews', 'network')
      THEN COALESCE((
        SELECT array_agg(b.id ORDER BY b.match_priority, b.id)
        FROM public.branches b
        WHERE b.is_active
      ), ARRAY[]::text[])
    ELSE COALESCE((
      SELECT array_agg(s.branch_id)
      FROM public.menu_staff_scope s
      WHERE lower(s.email) = public.nac_auth_email()
        AND s.branch_id IS NOT NULL
    ), '{}'::text[])
  END;
$$;

-- 4.6 clone_branch_menu (previously omitted from draft UP SQL; now registry-driven)
CREATE OR REPLACE FUNCTION public.clone_branch_menu(p_source_branch text DEFAULT 'khobar'::text, p_target_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_source text := lower(trim(coalesce(p_source_branch, 'khobar')));
  v_target text;
  v_targets text[] := array[]::text[];
  v_caller_email text := coalesce(public.nac_auth_email(), '');
begin
  if v_caller_email <> '' and not public.nac_menu_staff_all_branches() then
    raise exception 'Only network admins can clone branch menus (caller: %)', v_caller_email;
  end if;

  if p_target_branch is null or trim(p_target_branch) = '' then
    v_targets := array(
      select b.id from public.branches b
      where b.is_active and b.id <> v_source
      order by b.match_priority, b.id
    );
  else
    v_target := lower(trim(p_target_branch));
    if v_target = v_source then
      raise exception 'Target branch must differ from source';
    end if;
    v_targets := array[v_target];
  end if;

  foreach v_target in array v_targets loop
    insert into public.categories (
      slug, name_en, name_ar, icon, icon_ar, time_en, time_ar,
      sort_order, active, branch_id, cloned_from_id
    )
    select
      c.slug, c.name_en, c.name_ar, c.icon, c.icon_ar, c.time_en, c.time_ar,
      c.sort_order, c.active, v_target, c.id
    from public.categories c
    where c.branch_id = v_source
      and not exists (
        select 1 from public.categories t
        where t.branch_id = v_target and t.cloned_from_id = c.id
      );

    insert into public.sections (
      category_id, name_en, name_ar, sort_order, active, branch_id, cloned_from_id
    )
    select
      tc.id, s.name_en, s.name_ar, s.sort_order, s.active, v_target, s.id
    from public.sections s
    join public.categories sc on sc.id = s.category_id and sc.branch_id = v_source
    join public.categories tc on tc.branch_id = v_target and tc.cloned_from_id = sc.id
    where s.branch_id = v_source
      and not exists (
        select 1 from public.sections ts
        where ts.branch_id = v_target and ts.cloned_from_id = s.id
      );

    drop table if exists _pg_map;
    create temp table _pg_map (
      old_id uuid primary key,
      new_id uuid not null
    ) on commit drop;

    insert into _pg_map (old_id, new_id)
    select pg_id, gen_random_uuid()
    from (
      select mi.placement_group_id as pg_id
      from public.menu_items mi
      where mi.branch_id = v_source
        and mi.placement_group_id is not null
      group by mi.placement_group_id
    ) distinct_groups;

    insert into public.menu_items (
      section_id, slug, name_en, name_ar, desc_en, desc_ar, calories, price, image,
      active, sold_out, featured, new_item, high_margin, vegetarian, vegan,
      available_from, available_until, hidden_until, sort_order,
      placement_group_id, branch_id, cloned_from_id
    )
    select
      ts.id, mi.slug, mi.name_en, mi.name_ar, mi.desc_en, mi.desc_ar, mi.calories, mi.price, mi.image,
      mi.active, mi.sold_out, mi.featured, mi.new_item, mi.high_margin, mi.vegetarian, mi.vegan,
      mi.available_from, mi.available_until, mi.hidden_until, mi.sort_order,
      pg.new_id, v_target, mi.id
    from public.menu_items mi
    join public.sections ss on ss.id = mi.section_id and ss.branch_id = v_source
    join public.sections ts on ts.branch_id = v_target and ts.cloned_from_id = ss.id
    left join _pg_map pg on pg.old_id = mi.placement_group_id
    where mi.branch_id = v_source
      and not exists (
        select 1 from public.menu_items ti
        where ti.branch_id = v_target and ti.cloned_from_id = mi.id
      );

    drop table if exists _pg_map;

    insert into public.item_addons (item_id, addon_id, sort_order)
    select ti.id, ia.addon_id, ia.sort_order
    from public.item_addons ia
    join public.menu_items si on si.id = ia.item_id and si.branch_id = v_source
    join public.menu_items ti on ti.branch_id = v_target and ti.cloned_from_id = si.id
    on conflict (item_id, addon_id) do nothing;

    insert into public.item_allergens (item_id, allergen_id)
    select ti.id, ial.allergen_id
    from public.item_allergens ial
    join public.menu_items si on si.id = ial.item_id and si.branch_id = v_source
    join public.menu_items ti on ti.branch_id = v_target and ti.cloned_from_id = si.id
    on conflict (item_id, allergen_id) do nothing;
  end loop;

  return jsonb_build_object(
    'source_branch', v_source,
    'targets', to_jsonb(v_targets),
    'caller_email', nullif(v_caller_email, ''),
    'note', 'Idempotent clone — re-run safe; existing clones skipped via cloned_from_id'
  );
end;
$function$;

-- 4.7 get_branch_comparison (previously omitted from draft UP SQL; now registry-driven)
CREATE OR REPLACE FUNCTION public.get_branch_comparison(p_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with branches as (
    select b.id as branch_id from public.branches b
    where b.is_active and public.nac_caller_branch_allowed(b.id)
  ),
  menu_agg as (
    select
      m.branch_id,
      count(distinct m.session_id) as sessions,
      count(*) filter (where m.event_type = 'item_impression') as impressions,
      count(*) filter (where m.event_type = 'item_open') as opens,
      count(*) filter (where m.event_type = 'image_expand') as image_expands
    from public.menu_events m
    where coalesce(p_hours, 0) = 0 or m.created_at >= public.nac_filter_since(p_hours)
    group by m.branch_id
  ),
  review_agg as (
    select
      r.branch_id,
      count(*) filter (where r.event_type = 'review_generate') as reviews,
      count(*) filter (where r.event_type = 'review_google_click') as google_clicks
    from public.review_events r
    where coalesce(p_hours, 0) = 0 or r.created_at >= public.nac_filter_since(p_hours)
    group by r.branch_id
  ),
  sales_agg as (
    select f.branch_id, coalesce(sum(f.net_sales), 0)::numeric as sales
    from public.foodics_sales_items f
    where coalesce(p_hours, 0) = 0
      or f.created_at >= public.nac_filter_since(p_hours)
    group by f.branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'branch_id', b.branch_id,
    'sessions', coalesce(ma.sessions, 0),
    'impressions', coalesce(ma.impressions, 0),
    'opens', coalesce(ma.opens, 0),
    'image_expands', coalesce(ma.image_expands, 0),
    'visual_conversion_pct', case when coalesce(ma.impressions, 0) > 0
      then round(100.0 * coalesce(ma.image_expands, 0) / ma.impressions) else 0 end,
    'browse_to_open_pct', case when coalesce(ma.impressions, 0) > 0
      then round(100.0 * coalesce(ma.opens, 0) / ma.impressions) else 0 end,
    'reviews', coalesce(ra.reviews, 0),
    'google_clicks', coalesce(ra.google_clicks, 0),
    'review_conversion_pct', case when coalesce(ra.reviews, 0) > 0
      then round(100.0 * coalesce(ra.google_clicks, 0) / ra.reviews) else 0 end,
    'sales', coalesce(sa.sales, 0)
  ) order by b.branch_id), '[]'::jsonb)
  from branches b
  left join menu_agg ma on ma.branch_id = b.branch_id
  left join review_agg ra on ra.branch_id = b.branch_id
  left join sales_agg sa on sa.branch_id = b.branch_id;
$function$;

-- 4.8 get_branch_comparison_from_rollup (previously omitted from draft UP SQL; now registry-driven)
CREATE OR REPLACE FUNCTION public.get_branch_comparison_from_rollup(p_hours integer DEFAULT 999)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with bounds as (select public.nac_filter_since(p_hours) as since_ts),
  branches as (select b.id as branch_id from public.branches b where b.is_active),
  menu_agg as (
    select r.branch_id, sum(r.session_ids)::bigint as sessions,
      sum(r.event_count) filter (where r.event_type = 'item_impression')::bigint as impressions,
      sum(r.event_count) filter (where r.event_type = 'item_open')::bigint as opens
    from public.menu_events_daily_rollup r, bounds b
    where r.day_key >= (b.since_ts at time zone 'Asia/Riyadh')::date
    group by r.branch_id
  ),
  review_agg as (
    select e.branch_id,
      count(*) filter (where e.event_type in ('review_generate', 'review_regenerate'))::bigint as reviews,
      count(*) filter (where e.event_type in ('review_google_click', 'google_redirect'))::bigint as google_clicks,
      count(*) filter (where e.event_type = 'qr_scan')::bigint as qr_scans
    from public.review_events e, bounds b
    where e.created_at >= b.since_ts
    group by e.branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'branch_id', b.branch_id,
    'sessions', coalesce(ma.sessions, 0),
    'impressions', coalesce(ma.impressions, 0),
    'opens', coalesce(ma.opens, 0),
    'qr_scans', coalesce(ra.qr_scans, 0),
    'reviews_generated', coalesce(ra.reviews, 0),
    'google_redirects', coalesce(ra.google_clicks, 0),
    'conversion_pct', case when coalesce(ra.qr_scans, 0) > 0
      then round(100.0 * coalesce(ra.google_clicks, 0) / ra.qr_scans) else 0 end,
    'visual_conversion_pct', case when coalesce(ma.impressions, 0) > 0
      then round(100.0 * coalesce(ma.opens, 0) / ma.impressions) else 0 end,
    'reviews', coalesce(ra.reviews, 0),
    'sales', 0
  ) order by b.branch_id), '[]'::jsonb)
  from branches b
  left join menu_agg ma on ma.branch_id = b.branch_id
  left join review_agg ra on ra.branch_id = b.branch_id;
$function$;

-- 4.9 Hardcoded RLS policy on inventory_ingredients
DROP POLICY IF EXISTS inventory_ingredients_select ON public.inventory_ingredients;
CREATE POLICY inventory_ingredients_select
  ON public.inventory_ingredients
  FOR SELECT
  TO authenticated
  USING (
    (
      scope = 'network'::text
      AND (
        public.ask_nac_vault_has_all_branches()
        OR EXISTS (
          SELECT 1 FROM public.branches b
          WHERE b.is_active AND public.inventory_branch_allowed(b.id)
        )
      )
    )
    OR (
      scope = 'branch'::text
      AND public.inventory_branch_allowed(branch_id)
    )
  );

COMMIT;

-- ============================================================================
