# NAC OS 7.0 integration contract

Restaurant OS checkpoint `4ff384bf` on `feature/nac-os-4-guest`.

Work’s named commit `2306350b5babd330b2c39673ea32e262ae9fb696` on `phase7/integration-intelligence` is not in this git object database. No Work tree was found in the checkout. This document does not merge that commit.

The machine-readable schema is `src/restaurant/unification/integrationContract.json`. Classification is `src/restaurant/unification/integrationContract.js`.

## Operational records

Kitchen tickets are not a separate table. A ticket is the station fields on `restaurant_order_items` plus `restaurant_kitchen_events`. Catalogue products live in the published catalogue file and `catalogue_item_id` on the order line. There is no second menu table.

| Record | Stable id | Owner fields | Time | Source marker | Who may write |
| --- | --- | --- | --- | --- | --- |
| Tenant | `restaurant_tenants.id` | name | — | local map | Local migration only |
| Branch | `restaurant_branch_tenants.branch_id` | `tenant_id` | — | one tenant per branch | Local migration only |
| Staff grant | email + branch + role | `revoked_at` | `granted_at` | grant row | Manager enrollment or local SQL |
| PIN | `employee_id` + `branch_id` | `tenant_id`, hash, salt | `locked_until` | audience is not stored on the pin | Service enrollment |
| Service session | `token_hash` | employee, branch, role, `tenant_id` | `expires_at`, `revoked_at` | `audience = service`, `mfa_verified` | PIN login |
| Dining session | `restaurant_sessions.id` | branch, table, reservation | `created_at` | `status` | Authorized service action |
| Order | `restaurant_orders.id` | `session_id`, branch | `created_at` | `status` | Authorized service action |
| Order line | `restaurant_order_items.id` | order, branch, `catalogue_item_id` | `priced_at`, `created_at` | `client_key`, `line_minor` | `addItem`, idempotent on `client_key` |
| Bill | `restaurant_bills.id` | session, branch, `tenant_id` | `created_at`, `finalized_at` | `gross_minor`, `vat_minor`, `taxable_minor` | Billing functions |
| Payment | `restaurant_payments.id` | bill, branch, `tenant_id` | `created_at` | `test_mode`, `idempotency_key` | `restaurant_record_simulated_payment` |
| Refund or reversal | `restaurant_drawer_entries.id` | `payment_id` or `reverses_entry_id` | `created_at` | `kind` | Drawer function. Original row is not updated |
| Inventory evidence | order line id | catalogue item, optional recipe id | `priced_at` | `stockDeducted: false` | Read only |
| Audit | `restaurant_audit_events.id` | branch, `tenant_id`, `entity_id` | `created_at` | `action`, `detail` | Insert through audit function |

Amounts are integer halalas. A missing amount stays null. VAT on a bill is the stored `vat_minor` and `taxable_minor`. A service day is not a column. Callers must pass `serviceDate` or receive `not_configured`.

## Financial sources

`classifyFinancialEvent` returns one of `restaurant_simulated`, `restaurant_operational`, `foodics_historical`, `refund`, or `reversal`.

`recognizedRevenue` is false for every one of those. A simulated payment is not Foodics history and is not recognized revenue. A Foodics import is not a restaurant `test_mode` payment. A reversal keeps `reverses_entry_id` and does not replace the original amount. Duplicate identity is `source + sourceId + kind`. The same identity is kept once. A reversal of a payment is a second event.

## Local migration sequence

`staging/restaurant-migrations/order.json` has 27 steps. `appliedToProduction` is false. Steps 25–27 are the Phase 6.5 tenant backfill, drawer reversal, and branch-tenant lookup. They are not in `supabase/migrations`.

Work’s inventory, checklist, identity, and Ask NAC objects were not available to diff. The production files already in this checkout that must not be overwritten by a restaurant merge are:

- Inventory: `supabase/migrations/20260714*` through `20261001181500_inventory_branch_restaurant_location.sql`, and `src/inventory/`.
- Ask NAC: `supabase/migrations/202606*` files named `ask_nac_*`, and `src/intelligence/askNac/`.
- Identity: `ask_nac_staff` and `ask_nac_user_branch_access` are not `restaurant_staff_grants`.
- Checklists: local `restaurant_checklist_*` and `restaurant_handovers` are demo-engine tables. They do not replace production HACCP.

`restaurant_record_drawer_entry` still chooses `branch_id <> '*' limit 1` when the caller has more than one grant. That is unsafe for a person granted on two branches. It was not changed in this checkpoint.

Security-definer functions used for payments, refunds, `restaurant_can`, and the tenant lookup are owned by `postgres` and set `search_path` to `public`. The API role is not superuser and cannot update `restaurant_payments`. PIN sessions stay `audience = service`. Management actions require `mfaVerified`. Development login stays off when `NODE_ENV`, `CONTEXT`, or `NETLIFY` says production.

The Phase 6.5 backfill assumed each mapped branch has one tenant and wrote `nac-local` only where `tenant_id` was null. Ambiguous rows abort. That assumption is local. It is not a production backfill.

## Ownership until Work’s tree is present

Work did not leave the four overlapping filenames in this checkout, so those filenames are not guessed.

| Surface | Restaurant OS keeps | Work may read | Work must not |
| --- | --- | --- | --- |
| Service evidence | `src/restaurant/unification/` | The JSON contract and read-only evidence | Insert payments, stock movements, or Ask NAC writes |
| Ask NAC | No new Ask NAC route | `src/intelligence/askNac/` | Treat simulated payments as recognized revenue |
| Inventory | `inventoryEvidence` only | `src/inventory/` and the inventory migrations | Deduct stock from a restaurant order |
| Local SQL | `scripts/local-restaurant/`, `staging/restaurant-migrations/order.json` | The step list | Copy these files into `supabase/migrations` |

## Prerequisites before a cross-track merge

1. The Work commit must be fetchable and reviewed as a tree, not as a message.
2. A file-level overlap list must come from that tree.
3. No restaurant migration is applied to hosted Supabase.
4. Simulated `test_mode` payments stay out of recognized revenue and out of Foodics totals.
5. The owner remains the only production release approver.
