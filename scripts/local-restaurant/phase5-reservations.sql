-- Local phase 5 reservation records. Not a production migration.
-- No Khobar service periods, verified seats, reservation sources, waitlist priorities, or guests are inserted.
-- Existing waitlist rows keep a null priority and are not reordered.

alter table public.restaurant_waitlist add column if not exists priority integer;

drop policy if exists restaurant_waitlist_priority_branch on public.restaurant_waitlist;
create policy restaurant_waitlist_priority_branch on public.restaurant_waitlist
  for update to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));

grant update (priority) on public.restaurant_waitlist to nac_restaurant_api;
