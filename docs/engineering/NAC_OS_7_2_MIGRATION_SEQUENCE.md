# NAC OS 7.2 migration sequence

Local only. The restaurant steps in `staging/restaurant-migrations/order.json` remain in order. `appliedToProduction` stays false. Step 29 revokes a development session without a branch setting.

## Corrections

Step 4, `scripts/local-restaurant/discountRequest.sql`, now ends both functions with `$function$;`.

Step 6, `scripts/local-restaurant/guestArrival.sql`, adds `join_code_expires_at` before `restaurant_lookup_guest_join` reads it. Step 12, `scripts/local-restaurant/phase3.sql`, still adds that column with `if not exists` and replaces the same function. The expiry check is unchanged.

## Baseline for a fresh database

Step 1 is `scripts/local-restaurant/migrate.sh`. A cold database also needs the restaurant foundation that those files alter. The disposable replay uses `nac-journey-db` and never connects to `nac_journey`.

Cold-start prerequisite, because the foundation calls helpers that already exist on the menu database: `scripts/local-restaurant/baseline-helpers.sql`. It creates `nac_normalize_branch_id`, `nac_auth_email`, and `nac_menu_can_edit_branch`. It inserts no staff.

Foundation, from `LOCAL_RESTAURANT_MIGRATIONS` or `/Users/raffiazarian/Desktop/nac-reservations-persistence/supabase/migrations`:

1. `20261109183000_restaurant_service_foundation.sql`
2. `20261109193000_restaurant_service_permissions.sql`
3. `20261109201000_restaurant_service_turnover.sql`

Then the eleven files named in `migrate.sh`, from `20261109210000_restaurant_order_modifiers.sql` through `20261110150000_restaurant_reservation_changes.sql`.

Step 3 reads `finalized_at`, `gross_minor`, and `restaurant_payments`. Those are created after the migrate.sh list, still before step 2, by:

- `20261110180000_restaurant_price_snapshots.sql`
- `20261110190000_restaurant_route_unassigned.sql`
- `20261110200000_restaurant_cashier_controls.sql`
- `20261110210000_restaurant_settlement_payments.sql`

They are baseline prerequisites, not new order.json steps.

Then order.json steps 2 through 28. The replay script is `scripts/local-restaurant/replay-migration-sequence.mjs`. It creates `nac_migration_72`, applies that sequence, repeats steps 4, 6, and 12, checks the API role, guest-checkout RLS, and the drawer branch guard, then drops the database.

These files are forward-only. Dropping `join_code_expires_at` while the lookup function still references it is not a rollback. The tenant backfill rollback remains the logged update in `phase606-tenant-backfill.sql`.

## Files Work needs

Work should use this branch’s `staging/restaurant-migrations/order.json` and the SQL paths it names, plus the foundation and migrate.sh list above. Do not copy the local SQL into `supabase/migrations`.
