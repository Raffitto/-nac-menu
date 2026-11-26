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

## Continuation from fe10be52

NAC-35, the card-tender rule, and distinct partial refunds were left in place and still pass. The continuation is local step 36, `scripts/local-restaurant/phase617-integrity.sql`. It was applied to `nac_journey` only. Hosted Supabase was not changed.

| ID | Result | Root cause and fix | Test |
| --- | --- | --- | --- |
| NAC-01 | Pass | A service PIN could register a passkey. Registration now requires a management audience and verified MFA. | Server gate before `/passkey/register` |
| NAC-02 | Pass | Failed PIN attempts wrote a computed count. One update now increments under a row lock and stops at five. | Eight concurrent failures leave `failed_attempts` at 5 |
| NAC-03 | Pass | A service session survived a revoked PIN. Lookup now requires a live PIN and a live grant when any grant exists. | Revoke the PIN, lookup returns no row |
| NAC-04 | Pass | Discount and void trusted a grant row after `revoked_at` was set. The insert trigger and the action check require a live manager grant. | Revoked manager discount raises `grant_revoked` |
| NAC-05 | Pass, local only | A dotted Supabase token stopped at a failed local HMAC check. Verification now falls through to the Supabase user endpoint. | `loadSession` fall-through. Not called against the hosted project |
| NAC-06 | Pass | Management writes did not require `aal2`. Privileged writes fail closed unless the verified session has MFA. | Management audience without `mfaVerified` raises `mfa_required` |
| NAC-07 | Pass | PIN enrollment inserted a staff grant. `restaurant_ensure_service_grant` now raises `service_grant_forbidden` and writes nothing. | Grant call raises, and no grant row appears |
| NAC-09 | Pass | `anon` and `authenticated` could execute restaurant functions. Those executes are revoked. The API role is not a member of either role. | `anon` has no execute on simulated payment |
| NAC-10 | Pass | Blanket grants depended on role order. The repair grants only `nac_restaurant_api`, and only when the other roles exist. | Disposable replay completed |
| NAC-11 | Pass | Privileged functions were executable by `public`. Execute is revoked from `public` and granted to the API role. | Same replay privilege check |
| NAC-12 | Pass | Incident insert trusted an empty actor. An empty email now raises `sign_in_required`. | Anonymous incident call |
| NAC-13 | Pass | Five restaurant tables had no row security. RLS is enabled, including passkeys, owner settings, and tenants. | `restaurant_passkeys.relrowsecurity` is true |
| NAC-15 | Pass | Re-enrollment cleared `revoked_at`. The update is rejected and a trigger keeps the revocation. | Clearing `revoked_at` raises `pin_revoked` |
| NAC-22, NAC-34 | Pass for this repository | The replay installed the files in `order.json`, then checked the live payment, drawer, and grant functions. | `nac_accept_m17` replay printed `replay-ok` and was dropped |
| NAC-24 | Pass | Refund selection used the first payment on any check. Each payment on the open round has its own refund control. | Cashier round filter |
| NAC-25 | Pass | The cashier conflict count included every branch. The revision count is now the current branch only. | Snapshot and `/act` use `branch_id` |
| NAC-26 | Pass | A payment or drawer write could omit its key. Both functions now raise `idempotency_key_required`. | Null payment key |
| NAC-27 | Pass | Equal amounts shared one client key. Each click now has its own key, and the database keeps both rows. | Two 1600 card payments, two ids |
| NAC-28 | Pass | A retry after settlement saw a closed bill and reported failure. The original key is returned before the open-bill check. | Replay of `pay-a` returns the first id |
| NAC-29, NAC-35, NAC-39 | Pass | Unchanged from `fe10be52`. | Existing operational reliability tests |
| NAC-31 | Pass | Every cash reversal was subtracted. A reversal of cash out, refund, or correction out is added back. | Jeddah shift expected cash returns to 0 |
| NAC-32 | Pass | A simulated payment did not require an open shift. A new payment now raises `shift_not_open` unless one shift is open. | Payment test opens a shift before insert |
| NAC-33 | Pass | Two discounts could both pass the balance check. The bill lock and insert trigger keep the total inside the item gross. | Two concurrent 1000 discounts on 1600 leave 1000 |
| NAC-37 | Pass | Split checks alternated cash and card by index. Each check now offers both simulated tenders. | Cashier check buttons |

## Migration order

The local sequence is 36 steps. Replaying it onto disposable database `nac_accept_m17` installed the current payment, drawer, and service-grant functions and then dropped that database. Work commits `e751b54f` and `65b6f1f1` are not in this Git database, so a Cursor-to-Work or Work-to-Cursor order was not run. Hosted migration history was not edited.

## Tests

Full Jest: 404 suites, 2944 passed, 1 todo. Optimized build `local-1795717126883`.

## Verdict

Isolated staging is not ready. A staff pilot is not ready. Production is not approved. The remaining blocker for a combined rehearsal is the absence of Work’s migration set in this workspace. Reservation merges, overbooking, capacity, future-table blocking, kitchen allergy visibility, and unauthorized table transfers were not part of this continuation.
