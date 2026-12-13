# NAC OS 6.4 security triage

Local verification from checkpoint `d7b1c2f3`. The external review did not read this source. A finding is not treated as a defect until the code or a failing test shows it. Nothing here was applied to production.

## C1 — PIN authentication

Classification: **Partially implemented.**

Implemented and tested in `src/restaurant/security/servicePin.js`, `scripts/local-restaurant/servicePinAuth.mjs`, and `src/restaurant/security/servicePin.test.js`:

- Six-digit PIN, scrypt hash, five failures, then a 15-minute lock.
- Device secret must match the requested branch or the login returns `device_forbidden`.
- Session audience is `service`. Revocation sets `revoked_at`. A second revoke does not revive the session.
- Management login requires a matching TOTP step. A wrong code returns `mfa_failed`.
- Tenant on the PIN row comes from `restaurant_branch_tenants`, not from the client.

Not a production authentication system. The development password login and `/demo-session` still exist when the dev fixture is allowed. There is no proof here of production MFA enrollment for real employees.

## C2 — Database-enforced session permissions

Classification: **Partially implemented.**

`restaurant_can` is `security definer`, checks the caller email and branch grant, and rejects Hettin. Lookup and revoke functions revoke `public` and grant execute only to `nac_restaurant_api` (`phase60-security.sql`, `phase601-identity.sql`, `phase603-service-grant.sql`).

The API role is not superuser. Direct `UPDATE` on `restaurant_payments` returns permission denied. That is asserted by `src/restaurant/security/operationalReliability.test.js`.

Service PIN actions are also checked in `serviceActionAllowed` before the handler runs. A hidden button is not the control.

Gap: several money functions are `security definer` and therefore run with the owner’s rights after `restaurant_can` succeeds. A mistake inside one of those functions is not stopped by table grants.

## C3 — Tenant isolation

Classification: **Partially implemented.**

`phase604-financial-tenant.sql` stamps a new financial row from the branch map and rejects a supplied tenant that disagrees. API policies allow a row when `tenant_id` is null or equals `nac.tenant`. `financialTenant.test.js` shows two tenants on an unmapped branch are not both visible.

Historical bills and payments were not backfilled. On this local database the count at triage was 50 bills and 49 payments with null `tenant_id`, 0 tagged bills, and 0 financial rows whose branch is missing from `restaurant_branch_tenants`.

`phase605-financial-integrity.sql` rejects a payment whose non-null tenant differs from its bill. Null historical rows are unchanged. The synthetic Khobar payment stamped `tenant-beta` raised `tenant_forbidden`.

## C4 — Payment and refund concurrency

Classification: **Verified implemented** for same-bill payments and same-payment refunds after the local refund lock. Split-check duplication with two different idempotency keys remains **partially implemented**.

`restaurant_record_simulated_payment` locks the bill with `for update`, rejects `overpayment`, and the unique index `restaurant_payments_idempotency` is `(bill_id, idempotency_key)` where the key is not null. Amounts are integers. The function refuses a non-positive amount.

Refunds previously read the refund total without locking the payment. Two transactions could both observe zero and both insert. `phase605` locks that payment row. `operationalReliability.test.js` sent two 1000-halala refunds against one 1000-halala simulated payment. One committed. The other raised `refund_exceeds_payment`. The stored refund sum stayed 1000. The payment count after cleanup matched the count before the test.

These payments are `test_mode` and are not card captures. `server.mjs` returns `payment_not_authorized` for a real capture attempt.

## C5 — Financial ledger integrity

Classification: **Partially implemented.**

`nac_restaurant_api` privileges on this database:

| Table | Privileges |
| --- | --- |
| bills, payments, adjustments, audit events | `SELECT` |
| drawer entries | `SELECT`, `INSERT` |

The API role cannot update or delete a payment. Corrections for a refund are new drawer rows. The original payment row stays. `restaurant_record_drawer_entry` says the original payment rows were kept.

Bills are not append-only. Definer functions update bill status, finalization, and session closure. That is a controlled status change, not a general ledger rewrite.

Future Cash Up already has a local sketch in `restaurant_close_shift`: expected cash is opening float plus cash payments plus cash in, minus cash refunds and cash out. Card and other tenders are recorded in the shift detail and are not added into the cash expected figure. Discounts and voids are counted separately. Unsettled open bills are counted and are not treated as collected. A production Cash Up should keep using those event rows and should not edit payment amounts. A reversal of a mistaken drawer line should be another drawer event, not an update of the first line. That second step is not built.

No broad accounting rewrite was added.

## C6 — Offline service resilience

Classification: **Missing capability**, with a local prototype that does not move money.

The live desk reports the API as unavailable and does not confirm an order (`StaffApp.jsx`). It does not keep a durable queue across a restart. There is no branch hub, no printer failover, and no offline card authorization.

`src/restaurant/offline/outbox.js` is an in-process queue. It keeps the branch, tenant, idempotency key, and original `occurredAt`. A failed send leaves the order `queued`. The same key does not create a second order. A key reused for another branch is `branch_forbidden`. `outbox.test.js` simulates the outage. The queue is not a device database and is not wired to the waiter screen.

Proposal, with nothing purchased: the branch hub can be the existing local API process on a computer already in the branch. Devices would enqueue with the outbox contract and flush when that process answers. A paid queue, a new server, or a payment-provider offline product is not required for this prototype and was not ordered.

## Authentication checks

Direct checks, not navigation:

- PIN lock, device mismatch, and revoke: `servicePin.test.js`.
- API role cannot update a payment: `operationalReliability.test.js`.
- Cross-tenant payment insert rejected: the same test.
- `security definer` execute grants are limited to `nac_restaurant_api` in the phase 6 SQL files.

Session lifetime for a service PIN is set in `servicePinAuth.mjs` from `SERVICE_SESSION_MS`. An expired or revoked token is not a management session. This triage did not expire a live waiter token during a browser service, so that case stays unverified on a running device.

## Tenant backfill plan

Not executed.

```sql
-- Proposed only. Do not run until the owner approves a local backfill.
-- Rows whose branch is absent from restaurant_branch_tenants stay null.
update restaurant_bills b
set tenant_id = m.tenant_id
where b.tenant_id is null
  and exists (
    select 1 from restaurant_branch_tenants m
    where m.branch_id = b.branch_id
  );
```

The same predicate would apply to payments, adjustments, drawer entries, and audit events. Ambiguous rows are those with no branch map, a branch that maps to more than one tenant, or a non-null tenant that disagrees with the map. The local count of unmapped financial bills was 0. That is evidence for a later explicit backfill. It is not a reason to rewrite the rows in this checkpoint.

## Workflow reliability

On the synthetic Khobar session, two order lines committed and were still there on a new read. The open session was still open after the refund transactions. Cleanup deleted only `synthetic-64-*` rows. Historical payment count was unchanged.

Not covered by a new automated test: two live waiter browsers, a kitchen printer failure, or killing the API process mid-request. The outbox covers the lost-order case only inside its own store. Table transfer remains `restaurant_transfer_item`, which moves the item and does not change `line_minor`.

## Saudi compliance requirements

This is not a certification and it does not connect to ZATCA.

| Topic | What the local code does | Needs a specialist |
| --- | --- | --- |
| VAT | Inclusive 15 percent, half-up, integer halalas in `billingRounds.sql` | Confirm the rate, the invoice tax breakdown, and which supplies are out of scope |
| Electronic invoice | No ZATCA XML, cryptographic stamp, or clearance call | Phase-1 and phase-2 obligations for this restaurant |
| Invoice number | Bill ids are internal strings such as `bill:{session}` | Whether that format can be a tax invoice number |
| Credit note | A refund is a drawer event. It does not issue a credit note | Credit-note content, numbering, and timing |
| Guest data | Branch RLS and guest profile policies exist | Retention period, export, and deletion duties |
| Audit retention | Audit rows are insert-only for the API role | How long they must be kept and who may archive them |

## Remaining blockers

- Production deployment, production SQL, Foodics writes, SevenRooms writes, real payments, and public guest ordering stay unauthorized.
- Historical financial `tenant_id` is null until an approved backfill.
- The offline queue is not connected to the waiter or kitchen screen.
- Cash Up cannot yet post a reversal as its own immutable event.
- `brace-expansion` 1.1.14 remains through ExcelJS.
- Production content security policy stays report-only.
- The development authentication fixture remains available outside production.
