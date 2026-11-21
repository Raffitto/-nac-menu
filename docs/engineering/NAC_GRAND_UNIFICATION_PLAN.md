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

## 5.1 readiness, 21 November 2026

Local restaurant work now sits at `c2c64843` on `feature/nac-os-4-guest`. It is still not applied to production. This section is the integration plan. It does not migrate anything.

### Canonical entities

| Entity | System of record now | Future production record |
| --- | --- | --- |
| Menu item, modifier, price | Published catalogue in this repository | Same catalogue. A local order stores a snapshot and does not edit the catalogue. |
| Branch and staff grant | Production Supabase for the live app. Local `restaurant_staff_grants` for the demo. | Production grants. Local grants stay demo-only. |
| Guest profile | Local `restaurant_guests` | A new production table with branch RLS. Do not import the local demo guests. |
| Reservation, table, session | Local restaurant tables | New production tables after a disposable-database rehearsal. |
| Order line and station | Local `restaurant_order_items` | Same, with the price snapshot columns kept immutable after pricing. |
| Bill, VAT, payment, adjustment | Local bill functions | Promote only after the halala and round tests pass on a copy. |
| Ask NAC answer | Production Ask NAC and uploaded evidence | May cite a restaurant fact only after that fact exists in production and names its source, branch, and time. |
| Foodics sale | Existing production import batches | Read-only. No write from this plan. |
| Inventory and recipe | Production Food Bible and inventory | Not calculated from local order lines. |
| HACCP and production checklists | Production modules | Local checklist rows do not replace them. |

### Dependency order

1. Keep local SQL out of `supabase/migrations`.
2. Add production tables only for sessions, orders, and bills, with RLS, after a copy of production is used.
3. Map local roles onto production grants. Do not merge the role names.
4. Turn guest QR and guest payments on only with the existing owner flags. They stay off.
5. Let Ask NAC read a restaurant metric only when the metric function returns a source and a coverage note.
6. Leave Foodics writes, live card capture, and public ordering off.

### Security gates before any production apply

- `pdfjs-dist` 3.11.174 and `xlsx` 0.18.5 are still high. They block a production release of the admin app.
- The `tar` advisory is not an installed package in this worktree.
- A staff session must match a non-revoked grant. A branch in the request must match that grant.
- Demo password login stays on loopback.
- A migration rehearsal must restore from a backup into a new database name and must not drop the source.

### Rollback

Drop only the new restaurant tables and functions, and only after a count shows they hold no production menu, review, or Ask NAC rows. Do not roll back catalogue or inventory migrations in the same step. The guest-ordering and guest-payment flags remain the runtime off switch.

## NAC OS 5.1 readiness addendum

Checked against local checkpoint `c2c64843` on 21 November 2026. This addendum does not apply a production migration.

### Canonical entities

| Entity | System of record now | Promotion rule |
| --- | --- | --- |
| Guest catalogue item, price, modifier, allergen | Production menu tables | Local `restaurant_order_items` keep the price snapshot. They never update the catalogue. |
| Branch and staff grant | Production Supabase RLS and grants | Local `restaurant_staff_grants` stays demo data. |
| Floor table and verified seats | Local `restaurant_tables` until promoted | Operational Khobar covers are not verified capacity. |
| Reservation, waitlist, guest profile | Local restaurant tables | Do not copy synthetic guests into production. |
| Order, course, station route, kitchen status | Local restaurant tables | A remake row has amount 0 and is not revenue. |
| Bill, VAT snapshot, payment, adjustment | Local bill functions | Payments are simulated. They are not recognized revenue. |
| Ask NAC answer | Production vault and coverage contracts | Restaurant incidents are not Ask NAC facts until a reviewed table and RLS exist. |
| Recipe and stock | Production inventory | The cashier does not post stock. |
| Foodics sale | Production import batches | No live write. Local lines may keep `foodicsSku` null. |
| Guest QR and join code | Local demonstration | Public ordering and payments stay off. |

### Migration dependency order

1. Branch and grant mapping. No restaurant table is readable until the grant matches one branch.
2. Catalogue identity used by snapshots. Do not create a second menu.
3. Floor and verified seats. Leave operational estimates unverified.
4. Guests and reservations. Retired profiles stay retired.
5. Sessions, orders, item snapshots, station routes.
6. Bills, VAT snapshots, adjustments, simulated-payment flag.
7. Kitchen events and remakes. Remakes cannot insert a charged line.
8. Staff tasks and alerts. Do not replace production HACCP.
9. Feature flags. Missing flag means off.
10. Ask NAC read of promoted incidents, after coverage labels exist.

Each step needs its own migration file under `supabase/migrations` only after owner approval. Until then the SQL stays in `scripts/local-restaurant/` and `staging/restaurant-migrations/order.json`.

### Authentication and rollout

Production sign-in remains Supabase. The local password, `/demo-session`, and shared demo password are loopback-only and must not ship as a tenant login. Owner actions stay behind the owner list until a reviewed owner grant exists. Guest ordering and guest payments remain default off.

Rollout order: staff read-only floor, then waiter drafts, then kitchen status, then cashier simulated bills, then reservations. Each stage has a flag. Turning a flag off stops new actions and does not rewrite history.

### Financial reconciliation

A report must show item snapshots, finalized bill gross, collected payments, discounts, refunds, complimentary items, and outstanding as separate numbers. A remake adds no charge. A transfer moves a line and does not copy it. Drawer cash is not added to card collections. If covers, category, channel, or turn time is null, the metric stays unavailable.

### Rollback and recovery

Restore from a dump taken before the migration, into a new database name. Do not drop production menu, Ask NAC, inventory, or review tables as part of a restaurant rollback. Guest switches remain the runtime off switch.

### Security gates before any production deploy

- `pdfjs-dist` 3.11.174 and `xlsx` 0.18.5 are still high. They block a production release that parses uploaded PDFs or workbooks.
- The `tar` advisory is a lockfile edge. The package is not installed in this worktree and is not an application import.
- New guest join codes expire. Legacy null expiries still match until rotated one checkout at a time.
- Cross-branch login is rejected. A revoked staff session is rejected.
- No production deploy is authorized by this plan.
