# NAC OS 9 local hardening

Local only. Continues from `d09eedf2`. Work’s checkout was not modified.

## Evidence contract 9.0

`GET /evidence` adds `contractVersion: "9.0"`. An unfiltered response still returns the full `events` array and omits `page`.

Snapshot rows keep `sourceId`, `eventType`, `identity`, `financial`, `testMode`, `provenance`, and `inventory`. `recordKind: "snapshot"` is the current row. `recordKind: "audit"` is a historical transition. Khobar business dates use `06:00` Asia/Riyadh. A missing boundary stays `not_configured`.

Optional query keys: `recordKind`, `eventType`, `businessDate`, `from`, `to`, `cursor`, `limit`. An unknown cursor returns `cursor_not_found`.

## Audit

`restaurant_audit` now requires the signed-in actor, a matching `nac.branch`, and the mapped tenant when the branch has one. A guessed or short token hash does not revoke a session. Logout still revokes the hash of the presented token.

New session closes record `table_hold` with the previous hold and resulting `cleaning`. New reservation time and source edits, and kitchen recalls, also append an audit row. Older rows were not backfilled.

## Floor

A table with a booked or arrived reservation is `reserved`. It is not offered as available. Occupied, joined, cleaning, and blocked states stay unavailable. The server seating function remains the authority.
