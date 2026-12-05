-- Restores the explicit shared-module execute grants that phase627 removed.
-- phase627 is unchanged. This file grants no restaurant_% function.
-- authenticated receives only the functions the shared menu, inventory,
-- dashboard, and Ask NAC migrations already granted to that role, plus the
-- menu RLS helpers those policies call. anon receives nothing.
-- ask_nac_vault_storage_upload_debug(text, text) is intentionally omitted.
-- It is security definer, takes another person's email, and does not check
-- the caller. Execute stays with the owner.
-- A missing function is skipped, so a restaurant-only database stays valid.
-- Not applied to production.

do $shared$
declare
  sig text;
  authenticated_signatures text[] := array[
    'public.nac_auth_email()',
    'public.nac_menu_staff_all_branches()',
    'public.nac_menu_staff_branch()',
    'public.nac_menu_can_edit_branch(text)',
    'public.nac_menu_item_branch(uuid)',
    'public.nac_has_capability(text, text)',
    'public.nac_reviews_branch_allowed(text)',
    'public.nac_reviews_allowed_branches()',
    'public.nac_os_auth_email()',
    'public.get_bi_dashboard(text, int)',
    'public.get_bi_dashboard_from_rollup(text, int)',
    'public.get_session_analytics_from_rollup(text, int, text, text, text, text, text)',
    'public.clone_branch_menu(text, text)',
    'public.ask_nac_vault_auth_email()',
    'public.ask_nac_vault_role()',
    'public.ask_nac_vault_sensitivity_rank(text)',
    'public.ask_nac_vault_sensitivity_ceiling()',
    'public.ask_nac_vault_can_read_sensitivity(text)',
    'public.ask_nac_vault_has_all_branches()',
    'public.ask_nac_vault_branch_allowed(text)',
    'public.ask_nac_vault_department_allowed(text)',
    'public.ask_nac_vault_can_read_scope(text, boolean, text, text)',
    'public.ask_nac_vault_can_upload()',
    'public.ask_nac_vault_is_admin()',
    'public.ask_nac_vault_can_read_file(uuid)',
    'public.ask_nac_drive_connection_owned(uuid)',
    'public.ask_nac_vault_storage_path_upload_allowed(text)',
    'public.ask_nac_vault_storage_object_write_allowed(text, text)',
    'public.ask_nac_has_any_branch_access()',
    'public.ask_nac_external_context_branch_allowed(text, boolean)',
    'public.ask_nac_external_context_can_write(text, boolean)',
    'public.ask_nac_competitors_can_read(text)',
    'public.ask_nac_competitor_observation_sensitivity_level(text)',
    'public.ask_nac_competitor_observation_can_read(text, text)',
    'public.ask_nac_competitor_observation_can_write(text, text)',
    'public.get_vault_cash_up_range_aggregate(date, date, text, boolean)',
    'public.get_vault_logbook_month_summary_facts(text, date, date, text[])',
    'public.ask_nac_vault_branch_admin_scope_allowed(text, boolean)',
    'public.get_review_events_summary(text, int)',
    'public.get_review_intelligence(text, int)',
    'public.publish_menu_branch(text, jsonb, text)',
    'public.verify_menu_publication(uuid)',
    'public.get_menu_publish_status(text)',
    'public.restore_menu_publication(uuid, text)',
    'public.inventory_branch_allowed(text)',
    'public.inventory_can_approve(text)',
    'public.inventory_stock_as_of(text, timestamptz, uuid, uuid)',
    'public.inventory_generate_match_candidates(uuid)',
    'public.inventory_verify_supplier_alias(uuid, uuid, text, text, text)',
    'public.inventory_confirm_line_mapping(uuid, uuid, uuid, numeric, numeric, text, boolean, text)',
    'public.inventory_update_invoice_line(uuid, uuid, jsonb, text)',
    'public.inventory_update_invoice_review(uuid, jsonb, text)',
    'public.inventory_reject_invoice(uuid, text)',
    'public.inventory_acknowledge_price_variance(uuid, text)',
    'public.inventory_recipe_cost_as_of(uuid, timestamptz)',
    'public.inventory_menu_margin_as_of(uuid, text, timestamptz)',
    'public.inventory_approve_and_post_invoice(uuid, text)',
    'public.inventory_create_operational_movement(text, jsonb, text)',
    'public.inventory_create_transfer(jsonb, text)',
    'public.inventory_reverse_movement(uuid, numeric, text, text)',
    'public.inventory_approve_stock_count(uuid, text)',
    'public.inventory_resolve_invoice_exception(uuid, text)',
    'public.inventory_receiving_location_allowed(uuid)',
    'public.allocate_inventory_human_code(text)',
    'public.inventory_confirm_supplier_profile(uuid, text, boolean, text)',
    'public.inventory_supplier_candidates(uuid)',
    'public.inventory_attach_supplier_to_invoice(uuid, uuid, text, boolean)',
    'public.inventory_correct_supplier_knowledge(uuid, text, text, jsonb, text)',
    'public.inventory_confirm_document_treatment(uuid, text, text)',
    'public.inventory_reconcile_invoice_exceptions(uuid)',
    'public.inventory_location_is_operational(text)',
    'public.inventory_resolve_receiving_location(text, uuid)',
    'public.inventory_derive_receipt_pack(numeric, text, numeric, numeric, text, numeric, numeric, text)',
    'public.get_google_review_tracking_coverage(text, date, date)'
  ];
begin
  if to_regrole('authenticated') is null then
    return;
  end if;
  foreach sig in array authenticated_signatures loop
    if to_regprocedure(sig) is not null and sig not like 'public.restaurant_%' then
      execute format('revoke all on function %s from public', to_regprocedure(sig));
      if to_regrole('anon') is not null then
        execute format('revoke execute on function %s from anon', to_regprocedure(sig));
      end if;
      execute format('grant execute on function %s to authenticated', to_regprocedure(sig));
    end if;
  end loop;
end
$shared$;
