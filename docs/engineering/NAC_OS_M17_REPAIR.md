# NAC OS 17 repair

Local branch `feature/nac-os-17-repair`, taken from M16 `354f87ef`. Work commits `e751b54f` and `65b6f1f1` are not in this Git database. Their checkouts were not modified. Nothing was pushed, deployed, or applied to hosted Supabase.

## Repaired findings

### NAC-35 — order after the guest has left

Reproduction: close a dining session while priced-item inserts are in flight. Before the fix, `restaurant_submit_priced_item` did not lock the session, so an insert could commit after `restaurant_close_unpaid`.

Root cause: the insert path checked the order row and not the session row. Close locks the session; the item insert did not.

Fix: `scripts/local-restaurant/phase616-closed-session-order.sql` adds a before-insert trigger that locks the session and raises `session_not_open` unless it is open. An existing client key still returns the original row.

Test: `src/restaurant/security/operationalReliability.test.js` runs 50 concurrent submits against one close. The closed session’s item count equals the submits that committed, and a later submit is rejected.

Remaining risk: status changes other than insert, such as a kitchen update on an already accepted line, are not blocked by this trigger.

### Card refund tender and a second partial refund

Reproduction: the cashier refund control always sent cash and reused one idempotency key, so a card payment was refunded as cash and a later 100-halala refund was treated as a replay.

Root cause: the button ignored the payment tender and used `refund:{paymentId}:100` for every click. The database accepted that tender.

Fix: the control stays disabled until a payment id exists, sends the payment’s tender, and numbers each new refund. A before-insert trigger rejects a refund whose tender does not match the payment. Two different card keys of 100 halalas against a 1600 card payment both persist. A cash refund of that card payment raises `tender_mismatch`.

Remaining risk: the rest of NAC-24 through NAC-33, NAC-37, and NAC-39 were not changed. King’s numbered report is not in this workspace, so those IDs were not re-run one by one.

## Not repaired in this checkpoint

NAC-01 through NAC-12, NAC-15, NAC-22, NAC-34, and the reservation, capacity, allergy, and transfer defects listed in the milestone were not changed. Identity, PIN revocation, MFA, and function-privilege work from earlier milestones remains in place and was not re-audited here.

Migration order: local step 35 is the closed-session guard. A Cursor-to-Work or Work-to-Cursor rehearsal was not run because Work’s commits are not in this database. No hosted migration history was edited.

## Tests

Full Jest: 403 suites, 2938 passed, 1 todo. Optimized build `local-1795715435784`.

## Verdict

Isolated staging is not ready. A staff pilot is not ready. Production is not approved.

Next milestone: repair PIN revocation and management MFA against the numbered reproductions once King’s report is available in this workspace, then rehearse both migration orders on a disposable database.
