# Proposed restaurant migration package

This directory is a staging proposal. It is not an active Supabase migration. Nothing here has been applied to production, and the files must not be copied into `supabase/migrations` until the owner reviews them.

Synthetic guests, employees, payments, reservations, and sessions are not part of this package. `scripts/local-restaurant/seed.sql` stays out.

## Order

Apply the local SQL files in this order on an empty, disposable database:

1. The existing local base schema created by `scripts/local-restaurant/migrate.sh`. That schema is not repeated here because it already lives in the local Docker workflow.
2. `scripts/local-restaurant/seatGuard.sql`
3. `scripts/local-restaurant/receptionIntegrity.sql`
4. `scripts/local-restaurant/discountRequest.sql`
5. `scripts/local-restaurant/connected.sql`
6. `scripts/local-restaurant/guestArrival.sql`
7. `scripts/local-restaurant/billingRounds.sql`
8. `scripts/local-restaurant/serviceIntelligence.sql`
9. `scripts/local-restaurant/serviceAutomation.sql`
10. `scripts/local-restaurant/platformFlags.sql` without the Khobar demo inserts. Those inserts are local demo state. Production starts with no flag rows, which means every flag is off.

The ten files above are only the original base. `staging/restaurant-migrations/order.json` is the full sequence: 61 steps, ending at `scripts/local-restaurant/phase642-guest-metadata-allowlist.sql`. Pinned to `096c7a340ff3f9c905eb97dc45a0be6102827101`, the successor of `868889304f75dbb9f6e4c72d732688a895009be4`. Step 1 is local `migrate.sh` and is not run on a hosted database. `phase619-api-allowlist.sql` is step 39, not the last step. The application pooler port is 5432 with `rejectUnauthorized` true and the Supabase Root 2021 CA. A staging backup is a logical dump of `tilzbcxvaehcgygqdzkx` only. Restore verification is `pg_restore --list` on that dump. `scripts/local-restaurant/backup.mjs` restores a local database on loopback and is not hosted recovery. Do not apply `supabase/analytics_dashboard_setup.sql`, `supabase/analytics_visibility_business_day_upgrade.sql`, `supabase/session_analytics_optimization.sql`, `supabase/session_analytics_rollup.sql`, `supabase/intelligence_query_optimization.sql`, `supabase/unified_restaurant_intelligence.sql`, or `supabase/security_hardening_2026_05_23.sql` after this sequence. Stop if a Khobar identity can read Jeddah, if `anon` or `authenticated` can execute `refresh_menu_events_daily_rollup`, or if a review insert stores a raw menu session id. Existing hosted `review_events` rows are not rewritten. Activation is owner-only.

## What must be reviewed before any production apply

- Name collisions with production tables, functions, and policies. `restaurant_can` already exists in the local database and calls `nac_normalize_branch_id` and `nac_auth_email`. Those production helpers must be confirmed before a new copy is created.
- `security definer` functions. Each one must keep `search_path = public` and must check the branch of the row it changes.
- Grants. The application role is `nac_restaurant_api`. It is not superuser and does not bypass row-level security. Do not grant the role to `anon` or `authenticated` directly.
- Row-level security uses `current_setting('nac.branch', true)`. Production requests must set that inside a transaction. A request without it must see no rows.
- Indexes already created for open service alerts and notification identity. Add no duplicate index names.
- Finalized bill snapshots are immutable. A migration must not rewrite `vat_minor`, `gross_minor`, or `finalized_at` on existing rows.
- Guest phone numbers are stored as hashes in the guest checkout flow. Do not add a plaintext phone column.
- Push subscription secrets, dev session token hashes, and local passwords are not production data and must not be copied.

## Retention

- Service alerts, events, notifications, checklist runs, handovers, and incidents stay as history. Resolution sets `resolved_at`. It does not delete the row.
- Finalized bills, payments, adjustments, and drawer entries are financial history. Do not delete them to close a visit.
- Demo sessions are local only. Production starts empty.

## Rollback

- Take a backup with `scripts/local-restaurant/backup.mjs` before applying a reviewed package to a disposable database.
- Roll back by restoring that backup into a new database name. Do not drop the working database to make room.
- A forward fix is preferred for a function change. Dropping a table that already holds bills is not a rollback.
- If a migration has not been applied to production, deleting the unapplied staging file is the rollback.

## Compatibility

- Local SQL uses `create table if not exists` and `add column if not exists` where a later milestone extended an existing table.
- Production data is not backfilled. A sent item without `course_source` stays unrecorded.
- The local API role cannot bypass RLS. A staging test must use that role, not the `postgres` superuser, before the package is called ready.
