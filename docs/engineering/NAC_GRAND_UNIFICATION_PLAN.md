# NAC OS Grand Unification plan

Read-only assessment on 18 November 2026. No merge, production deploy, production database change, or cross-project integration was performed.

Starting point: local branch `feature/nac-os-4-guest`. NAC OS 4.3 checkpoint `63c2dbcf`. NAC OS 4.4 adds server-side monitoring, recorded courses, turnover, checklists, and handover on the same local tables. ChatGPT Work artifacts were not in this checkout and were not assumed.

The machine-readable register is `docs/engineering/nac-os-4.4-inventory.json`. It lists local modules, flags, and environment variable names. It does not contain secret values. Production HACCP, checklist, inventory, staff, and Ask NAC modules stay authoritative. The local checklist engine does not replace them.

## Streams

| Stream | What this checkout can see | Authority today |
| --- | --- | --- |
| Online NAC OS | This repository: Netlify app, `supabase/migrations` (84 SQL files at assessment), Ask NAC, inventory, recipes, menu publish, reviews, Drive ingest | Production catalogue, identity, branch RLS, analytics, and Ask NAC |
| Local NAC Restaurant OS, Connected Staff, Connected Guest | `scripts/local-restaurant/`, `src/restaurant/`, guest sheet in `src/components/` | Local simulated sessions, bills, QR, staff inbox, and cashier controls |
| ChatGPT Work | Not present | Unknown until the owner provides the repository, branch, checkpoint, and migration list |

## Authoritative system by domain

| Domain | Authoritative system | Do not create a second source |
| --- | --- | --- |
| Menu names, prices, modifiers | Published production catalogue and the Khobar baseline used by the local menu | Local orders store a price snapshot. They do not become the menu. |
| Branch identity and staff roles | Production Supabase grants and RLS | Local `restaurant_staff_grants` is a demo grant table. |
| Dining session, table hold, kitchen ticket | Local restaurant tables until a reviewed migration promotes them | Do not mirror session state into Ask NAC facts. |
| Bills, payments, VAT, drawer, shifts | Local bill functions until a reviewed accounting migration | Do not import Odoo, Fineract, or ERPNext as the ledger. |
| Ask NAC, vault, cash-up, reviews | Production Ask NAC path | Incidents are prepared as records. They are not wired into Ask NAC in this milestone. |
| Inventory and recipes | Production inventory and Food Bible migrations | The local cashier does not post stock. |
| Foodics | Import batches already in production. No live write. | Local catalogue lines keep `foodicsSku` null. |
| Guest QR | Local demonstration codes only | Public menu QR and employee review QR stay separate. |
| Service alerts, escalation, and staff timing | Local `restaurant_events`, `restaurant_tasks`, and `restaurant_service_alerts` | Do not score staff, and do not copy these rows into Ask NAC until a reviewed migration exists. |
| HACCP, production checklists, and staff tasks | Production modules already in this repository | The local checklist and handover tables are a restaurant-demo engine. Do not replace production HACCP or staff tasks during unification. |

## What already overlaps

- Navigation. The public menu, the restaurant service shell (`?restaurant-db=1`), and NAC Staff (`?staff=1`) are three entry points in one app. The service shell has Host, Waiter, Kitchen, Cashier, and Manager. Staff has duties and an inbox. Unification should pick one staff home and keep the public menu visually unchanged.
- Authentication. Production uses Supabase. The local API uses `LOCAL_RESTAURANT_DEMO=1` and synthetic bearer sessions. Hosted mode must keep refusing `/guest/self/*` unless the owner switches are on. Those switches stay off.
- Roles. Production has branch-scoped admin and Fady Khobar scope. Local roles are host, waiter, kitchen, cashier, manager, and supervisor duties. A mapping table is required before any shared policy. Do not collapse them into one role.
- Database. Production schema lives in `supabase/migrations`. Local restaurant SQL lives in `scripts/local-restaurant/` and is applied only to the local database. `billingRounds.sql` is local. It is not a production migration. Column and function names can collide if that file is copied into `supabase/migrations` without a rename and RLS review.
- API contracts. The local API is `127.0.0.1:4197` with `/state`, `/act`, `/guest/self/*`, and `/connected/*`. Production data uses the Supabase client. These are different contracts.
- Design. The guest sheet and staff cards are separate from the admin dashboard. Reuse the existing menu and staff styles. Do not add a second component kit.
- Canonical menu. `src/lib/canonicalGuestCatalogue.js` and the menu baseline already name the guest catalogue. Local ordering reads that baseline and stores line snapshots.
- Analytics and Ask NAC. Overview, cash-up, and Ask NAC read production facts. Local gross and collected figures are simulated and must stay labeled TEST MODE.
- Feature flags. `LOCAL_RESTAURANT_DEMO`, `LOCAL_RESTAURANT_LAN`, `RESTAURANT_AUTH_MODE`, `guest_ordering_enabled`, and `guest_payments_enabled`. Demo and LAN flags are local. The guest switches are the production gate and stay false.
- Deployment. Netlify builds this repository. Local ports 4196 and 4197 are not a production target.

## Owner inputs still required

- ChatGPT Work repository URL, default branch, commit or checkpoint, and a file tree.
- Any SQL or migration files from that stream, with the database they were applied to.
- A list of screens or routes that stream added, so navigation is not duplicated.
- Confirmation of which production Supabase project is the target. This plan does not connect to it.
- Whether any ChatGPT Work code copied an external POS or ERP. That copy should not be merged until the license and the domain owner are reviewed.

## Proposed integration order

1. Inventory the ChatGPT Work tree against this plan. Stop if the tree is missing.
2. Freeze local restaurant SQL as a reviewed migration set. Do not apply it to production in that step.
3. Map local roles onto production grants. Add no broad policies.
4. Decide the staff home: service shell or NAC Staff. Keep both working until the map is tested.
5. Promote sessions, orders, and bills only after the VAT snapshot and billing-round tests pass on a disposable database.
6. Point Ask NAC at incident rows only after the incident table exists in the production schema and branch RLS is reviewed.
7. Leave Foodics, live payments, and public QR off until a separate owner approval.

## Conflicts and regression risks

- Copying local functions over production functions can change bill identity. Production menu and cash-up must be retested if any shared SQL name is reused.
- One session with several finalized rounds breaks any screen that assumes `bill:{session}` is the only bill.
- Closing a session from the first finalized round would drop later unpaid rounds. `restaurant_close_paid` now waits until every round is finalized. A production port must keep that check.
- Drawer expected cash includes cash payments since the shift opened. It is not restaurant revenue. A dashboard that adds drawer cash to card sales would double count.
- Guest self-ordering on a hosted deploy is a production-facing change. The local demo flag must not be treated as that approval.
- Occupied local parties and historical reservations must not be reset during later tests.

## Migration strategy

- Keep local SQL in `scripts/local-restaurant/` until the owner accepts a production migration.
- The production migration, when written, should add tables and functions with `if not exists` or explicit new names, enable RLS, and grant only the application role.
- Backfill is not required for empty production restaurant tables. Do not copy local demo sessions into production.
- VAT snapshots stay on the bill row. Rounding stays an adjustment. Do not recompute and overwrite a snapshot.

## Rollback

- A local checkpoint can be checked out without touching production.
- A future production migration should be reversible by dropping only the new restaurant tables and functions after confirming they hold no production data.
- Do not roll back menu, Ask NAC, inventory, or review migrations as part of the restaurant rollback.
- Guest switches remain the runtime off switch even after a schema migration.

## Staged testing

1. Disposable database: 615 SAR four-round proof, 279 SAR regression, cashier partial payment, and the 10 SAR drawer shortage.
2. Role and branch: a Khobar cashier cannot read a Riyadh session. A waiter cannot approve a discount.
3. Guest and staff: public menu without `nac-table` has no basket. A table code still does not authorize an occupied session.
4. Production smoke, only after a separate owner deploy: menu, Ask NAC, and one branch report. No guest payment and no Foodics write.

## Not done in this milestone

No merge, no production deploy, no production SQL, no Foodics write, no live payment, no public QR, and no import of the ChatGPT Work tree.
