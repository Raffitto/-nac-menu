# Selected menu reorder: isolated source candidate only

No hosted SQL, menu content, QR destination or deployment is changed by this source candidate.

**Existing production semantics:** the locked public guest deployment reads the canonical menu tables. Legacy menu publications are full-branch audit snapshots, not a private draft buffer. Pending snapshot differences may already be guest-visible. Do not advertise legacy differences as unpublished, and do not register a full-branch publish or restore to acknowledge selected differences.

**First supported operation:** stage one full item-order permutation of a single section (including hidden placements). Section-level closure makes order stable and explicit. No other item/category/section fields, placement moves, visibility, prices, images, or allergens are supported by these RPCs.

- stage_menu_reorder: branch, section UUID, desired UUID array, expected canonical UUID order, optional expected private draft UUID; returns new draft UUID, base/desired order and timestamps.
- list_menu_reorder_drafts: branch-authorized JSON array.
- publish_menu_reorder_drafts: branch, selected draft UUIDs and idempotency key; validates every selected canonical section's exact base sort/membership before any change, writes only selected sections' sort_order, verifies order, creates private selected receipt and clears selected drafts. New receipt does not falsely certify the unrelated legacy snapshot.
- discard_menu_reorder_drafts: deletes only selected private drafts; no canonical rollback.

Existing clients may write canonical menu rows directly; short bounded transaction locks the two relevant tables before validating and writing selected orders. Existing branch publication advisory lock is also reused. Transactions reject stale identifiers, stale section membership/sort values, duplicates, incomplete closure and unauthorized branches. Private tables are not directly granted. The exposed functions are invokers; private definers enforce UID + existing branch helper. Selected batch limited to 50; each section limited to 500 rows; lock waits capped at 3s.

## Local acceptance
Install PGlite in an isolated temp location:
```sh
npm install --prefix /tmp/nac-reorder-fixture @electric-sql/pglite@0.6.4
PGLITE_TEST_MODULE=file:///tmp/nac-reorder-fixture/node_modules/@electric-sql/pglite/dist/index.js node scripts/qa/verify-selective-menu-reorder.mjs
```
Fixture is synthetic and opens no hosted connection. Production schema inspection confirmed section/item IDs and section_id are UUID, branch_id text, sort_order integer; no menu_items user trigger or sort uniqueness constraint. Production migration still requires independently verified staging DB (real sessions, concurrency, guest anon read and dashboard integration; no production writes for QA).

## Future legacy review
Legacy differences should be individually identified using guest-facing field allowlists, stable item/section identity, prior/current values, base snapshot/revision and dependency closure. "Acknowledge current" is private review evidence only, not a canonical publication. "Restore selected prior value" requires explicit guest-impact warning and per-field CAS, validated selected inverse operations in one transaction, idempotency and private receipts. Do not reconstruct full snapshots, temporarily roll back unrelated rows or apply generic destructive inverses. Separate explicit designs needed for additions/deletions and linked/junction changes.

## Mounted independent admin integration (optional local QA)
The combined source includes `src/dashboard/MenuManager.privateSqlAudit.test.jsx` and `scripts/qa/menu-reorder-rpc-fixture.mjs`. The latter runs the exact SQL in an isolated subprocess with synthetic fixture auth and two candidate sections plus 219 actual independent canonical rows representing old tracked differences. Actual MenuManager and private RPC client are mounted; only its auth and fixture reads are mocked. The subprocess has no network or credentials.
```sh
npm ci
PGLITE_TEST_MODULE=file:///tmp/nac-reorder-fixture/node_modules/@electric-sql/pglite/dist/index.js CI=true npx jest --runInBand --watchAll=false src/dashboard/MenuManager.privateSqlAudit.test.jsx
```
The optional integration is explicitly skipped unless PGLITE_TEST_MODULE is set: the default CI does not acquire an undeclared runtime dependency. Standard frontend contract/component tests still run normally. The local embedded SQL acceptance above is a required manual release gate; this fixture supplements rather than substitutes for live isolated staging sessions.
