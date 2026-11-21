# NAC OS 6.5 local closure

Checkpoint continues from `e499af89`. Production was not changed.

## Tenant backfill

`scripts/local-restaurant/phase606-tenant-backfill.sql` ran on the local database only.

Before: 50 Khobar bills, 49 Khobar payments, 7 adjustments, and 919 audit events had a null tenant. Every branch was on `restaurant_branch_tenants` exactly once, mapped to `nac-local`. No payment disagreed with its bill.

After: null financial tenants are 0. Parent and child tenants match. The log has 1,025 rows. A second call does not add log rows. An unmapped synthetic bill aborts with `tenant_bill_ambiguous` and rolls back. The API role reads the map through `restaurant_branch_tenant`, not by selecting the table.

Rollback instructions are in the SQL file. They were not executed.

## Financial events

Refund row locks remain from phase 605. Phase 607 adds `reversal` drawer rows that point at the original entry. The original amount stays. A second reversal of the same entry raises `reversal_exceeds_entry`. Closed shift detail is not rewritten. A later shift close subtracts cash reversals.

## Offline orders

`src/restaurant/offline/waiterQueue.js` stores an `addItem` when the local API is unreachable. The kitchen is not told until a later authorized flush. A closed session is marked failed and is not sent. Payments are refused with `offline_payment_forbidden`.

## Still open

- Security-definer functions are owned by `postgres`.
- Production CSP stays report-only. The enforcement candidate is the existing policy without `unsafe-inline` or `unsafe-eval`.
- Development authentication remains off when `NODE_ENV`, `CONTEXT`, or `NETLIFY` says production.
- No dependency on the separate ChatGPT Work intelligence effort.
