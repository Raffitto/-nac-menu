# Poz management recovery — January 2, 2027

Draft branch only. Do not merge/deploy or apply the new SQL to production as part of this sprint. The guest/public menu, QR routing, ingestion and stock/order write paths are untouched.

## Reporting and display
- Current and historical commercial windows are calendar/business-date explicit; today uses the 03:00 Riyadh business-day boundary. Missing dates are visibly incomplete, not zero. The current week/MTD can paint before slower archives settle, while report generation waits for the complete snapshot.
- Finance and Weekly Reports show verified net sales first and collapse unmapped ledger/setup details. John's workbooks require the selected branch's mapped V3 entries and exact range; no inventory-movement substitution. Stale branch exports and local uploads are suppressed.
- Cash-up archive net evidence uses only the source-reported metric, deduplicates equal rounded daily records, and excludes conflicting dates. It never augments or replaces canonical completed-order totals.
- Stored Google reputation is date-labeled and scoped; historical review counts remain distinct from QR redirects and public total-review counts.

## Calendar-date menu analytics
Production schema inspection (read-only) confirmed that the daily rollup has dated records, but the authenticated role has **no direct SELECT** access and no SELECT policy on that table. Do not grant direct access or pass raw session identifiers to the browser. The new optional management RPC is date bounded and returns aggregate rows only. Its private definer checks authenticated user and the same permitted branch list used by commerce orders; the public wrapper is security invoker, anonymous execution revoked. Before the migration is activated, an existing rolling RPC is accepted only when its own date keys exactly match the requested calendar dates; historical data otherwise remains explicitly unavailable. Calendar-date rollups are approximate session slices and not 03:00 operational business days.

The migration is **not applied** to any remote database. The connected staging project is inactive and the legacy staging reference is not currently listed among active projects. Re-enable or provision a verified isolated staging project and run real-session RLS checks before release. Do not use production data to test mutations.

## Reproduce local authorization fixture
The optional PGlite package is not a runtime dependency:
```sh
npm install --prefix /tmp/nac-pglite-qa @electric-sql/pglite@0.6.4
PGLITE_TEST_MODULE=file:///tmp/nac-pglite-qa/node_modules/@electric-sql/pglite/dist/index.js node scripts/qa/verify-management-calendar-rollup.mjs
```
Fixture checks anonymous/unauthenticated denial, permitted aggregate rows, unauthorized sibling denial through both wrapper and private function, invalid range denial, and direct rollup denial. No connection credentials, production data or hosted API used.

## Handoff
Management PR #111 and King's independent staff/POS PR #112 are separated. A QA-only combined candidate may be tested once both heads are held; no live merge, production deploy, or QR changes. Verify exact combined tree, full CI, role/date switching, and authenticated staging separately.
