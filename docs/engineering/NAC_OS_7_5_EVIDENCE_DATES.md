# NAC OS 7.5 business dates and audit evidence

Local only. Continues from `384a5cb4`. Work’s checkout was not modified.

## Business dates

The clock zone is `Asia/Riyadh`. A timestamp’s calendar date is that clock date. It is not a restaurant business date.

A business date is calculated only when `restaurant_branch_settings` has `service_day_boundary` with `{ "start": "HH:MM" }` for the branch. There is no default cutoff. Before that local time, the business date is the previous calendar date. After it, the business date is the calendar date. No Khobar boundary is stored, so existing rows stay `not_configured`.

`reservationServiceDate` is copied only from `restaurant_reservations.service_date`. A null reservation date stays `not_recorded`. Settlement dates use the same boundary and are `not_applicable` for records that are not payments, refunds, or reversals.

## Audit

`restaurant_audit_events` is append-only for `nac_restaurant_api`: the role has `SELECT` and cannot update a row. Inserts go through `restaurant_audit`. The row stores branch, actor email, action, entity id, detail, and `created_at`. Tenant is stamped on insert. Detail is not a before-and-after state. Reversals remain drawer rows with `reverses_entry_id`; the audit action `drawer_reversed` points at the new row.

The evidence feed still returns the same snapshot identities. It adds `recordKind: "snapshot"` and `historicalTransition: false` on those rows. Audit rows are additional events with `recordKind: "audit"`, `historicalTransition: true`, and source id `audit:{id}`. `guest_created` is omitted. Detail keys other than the operational allow-list are dropped.

## Work

Existing fields `sourceId`, `eventType`, `identity`, `financial`, `testMode`, `provenance`, and `inventory` are unchanged for snapshot rows. New fields can be ignored. The feed count is higher because audit rows are included.
