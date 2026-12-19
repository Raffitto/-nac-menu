-- Local guest profile writes. Not a production migration.
-- Grants already exist. Row security was blocking updates, so a save changed no rows.

drop policy if exists restaurant_guests_branch_update on public.restaurant_guests;
create policy restaurant_guests_branch_update on public.restaurant_guests
  for update to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
