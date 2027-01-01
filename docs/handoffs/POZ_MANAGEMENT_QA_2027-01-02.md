# Poz management recovery — January 2, 2027

Protected main source release authorized by Raffi for 01:30 Riyadh, after exact CI and QR-preservation checks. Do not deploy guest sites or apply hosted SQL/Edge changes. The guest/public menu, QR routing, ingestion and real stock/order write paths are untouched.

## Reporting and display
- Current and historical commercial windows are calendar/business-date explicit; today uses the 03:00 Riyadh business-day boundary. Missing dates are visibly incomplete, not zero. The current week/MTD can paint before slower archives settle, while report generation waits for the complete snapshot.
- Finance and Weekly Reports show verified net sales first and collapse unmapped ledger/setup details. John's workbooks require the selected branch's mapped V3 entries and exact range; no inventory-movement substitution. Stale branch exports and local uploads are suppressed.
- Cash-up archive net evidence uses only the source-reported metric, deduplicates equal rounded daily records, and excludes conflicting dates. It never augments or replaces canonical completed-order totals.
- Stored Google reputation is date-labeled and scoped; historical review counts remain distinct from QR redirects and public total-review counts.

## Calendar-date menu analytics
Production schema inspection (read-only) confirmed that the daily rollup has dated records, but the authenticated role has **no direct SELECT** access and no SELECT policy on that table. Do not grant direct access or pass raw session identifiers to the browser. The new optional management RPC is date bounded and returns aggregate rows only. Its private definer checks authenticated user and the same permitted branch list used by commerce orders; the public wrapper is security invoker, anonymous execution revoked. Before the migration is activated, an existing rolling RPC is accepted only when its own date keys exactly match the requested calendar dates; historical data otherwise remains explicitly unavailable. Calendar-date rollups are approximate session slices and not 03:00 operational business days.

The migration is **not applied** to any remote database. The connected staging project is inactive and the legacy staging reference is not currently listed among active projects. Re-enable or provision a verified isolated staging project and run real-session RLS checks before the live application/database release. Do not use production data to test mutations.

## Reproduce local authorization fixture
The optional PGlite package is not a runtime dependency:
```sh
npm install --prefix /tmp/nac-pglite-qa @electric-sql/pglite@0.6.4
PGLITE_TEST_MODULE=file:///tmp/nac-pglite-qa/node_modules/@electric-sql/pglite/dist/index.js node scripts/qa/verify-management-calendar-rollup.mjs
```
Fixture checks anonymous/unauthenticated denial, permitted aggregate rows, unauthorized sibling denial through both wrapper and private function, invalid range denial, and direct rollup denial. No connection credentials, production data or hosted API used.

## Handoff
Management PR #111 is the independent protected release candidate; King owns staff/POS PR #112. Combined QA #110 initially passed all five CI checks (543 suites, 3,574 tests), but independent staff review subsequently reproduced four high-risk waiter-draft issues. Keep #112 out until unique draft IDs, open-table restoration, cross-tab per-table retention and storage write failure are verified fixed. Do not conflate simulated tests with actual hosted POS validation.

## Parallel review improvements
- Dashboard comparisons require exact consecutive calendar dates: missing Jan 1 and interior gaps cannot shift a seven-day window to the last available dates. Four-week norms require all 28 dates.
- John's partial-week Excel reports accept only 1–7 consecutive dates with stable seven-day template columns. Dec 27–30 fixtures exclude Dec 31, preserve units, reason and transfer columns, spare days remain blank and sums retain exact coordinates.
- Branch comparison layout is net-sales/checks-first, responsive and theme aware; partial periods are excluded from complete-period rankings. Finance and Weekly visual QA used synthetic desktop/mobile data only.
- Food Bible separates documentation/mapping/review state and cost evidence, preserves same-branch evidence on transient failures, resets stale branch editing state, and collapses optional metadata. Cost context is not a valid zero: production aggregate audit found no positive current matched cost for active non-fixture recipes or approved cost baseline; legacy Foodics engineering history is comparison-only/unmapped. Do not silently substitute estimates.
- Account-scoped cache invalidation clears dashboard, branch, intelligence and inventory data before publishing a new identity, guards late old-account responses, and remounts admin state on identity change.

## Release gates
Use `[skip netlify]` in protected PR title and main squash commit. Re-check published site IDs and guest menu lock before and after. Canonical guest site deploy `6b26d36986a9df9e5e1af6a3` is locked; sibling review/menu sites have stopped builds. Never unlock, manually deploy or change a guest QR route/site, and never treat a new Git commit as evidence of a new live deploy. Retain current production app until a separate controlled admin-only deployment passes the required staging or approved hotfix evidence. Staging is inactive, so no authenticated live POS or new hosted SQL/Edge behavior is claimed. Exact final GitHub run and tree are recorded on the release PR.
