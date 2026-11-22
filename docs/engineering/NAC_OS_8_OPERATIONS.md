# NAC OS 8 local operations

Local checkpoint on `feature/nac-os-4-guest`. Work’s checkout was not modified. No production deploy.

## Business date

Khobar `restaurant_branch_settings.service_day_boundary` is `{"start":"06:00"}`. The clock zone is `Asia/Riyadh`. A local time before 06:00 stays on the previous business date. Riyadh, Jeddah, and Hettin are not configured. Stored reservation `service_date` values were not rewritten. Dates on older rows are derived at read time from their timestamps and this rule.

## Evidence

`GET /evidence` without query parameters still returns the full event list and does not add a `page` object. Optional parameters are `recordKind`, `eventType`, `businessDate`, `from`, `to`, `cursor`, and `limit` (1–500). An unknown cursor returns `cursor_not_found` instead of a shorter list. Snapshot identities are unchanged. Audit rows stay `recordKind: "audit"` and `historicalTransition: true`.

New drawer entries append `drawer_entry`. Existing drawer rows were not backfilled. Guest personal fields stay off the feed.

## Journey

Synthetic guest Milestone Eight, reservation `7886d838-9565-4cad-bb36-960a066303f3`, table `khobar:101`. Two Olives at 1600 halalas each were split into two 1600 checks, paid in simulated cash, and one 100 halala refund was recorded. The session closed, the table went to cleaning, and the hold was released. Payments are `testMode: true` and `recognizedRevenue: false`. A same-table race seated one party and returned `table_unavailable` for the other. The race reservations were cancelled or released.

The earlier `table_unavailable` result was occupancy. Khobar has 49 active tables. At inspection, 27 had open sessions and 22 were free. There is no table status column.

## Work

Default snapshot fields are unchanged. A fresh read includes the new journey, so the snapshot count is no longer 282. Work was not executed in this session. Ask NAC was not claimed as a combined acceptance.
