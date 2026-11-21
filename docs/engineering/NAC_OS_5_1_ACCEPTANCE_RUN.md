# NAC OS 5.1 acceptance run

## Acceptance decision

**ACCEPTED WITH DEFERRED WORK.**

The restaurant journey from reservation through payment, departure, cleaning, guest history, and commercial intelligence is verified on Browser Fiftyfive. The platform is not commercially ready. NAC OS 6.0 has not started.

Deferred items:

| Item | Severity | Evidence |
| --- | --- | --- |
| `pdfjs-dist` 3.11.174 | High | Ask NAC vault loads it when a PDF is opened. The advisory is arbitrary JavaScript in a malicious PDF. The installed 3.11.174 line has no newer patch. The production build still warns that `pdf.js` uses eval. A 4.x or 5.x upgrade changes the worker API and was not applied. |
| `xlsx` 0.18.5 | High | Used by Foodics workbook import and report export. Advisories are prototype pollution and regular-expression denial of service. The community package has no fixed release. A newer SheetJS build would be a different license and was not adopted. |
| `mammoth` DOCX parsing | High, indirect | Vault DOCX extraction imports `mammoth`, which brings `@xmldom/xmldom` and `underscore`. Those advisories apply only when a DOCX is parsed. No restaurant bill path uses them. |
| `tar` critical advisory | Not installed | `npm ls` does not show `tar` or `@mapbox/node-pre-gyp`. The audit count is a lockfile edge. |
| `brace-expansion` | Dev only | Present through Jest's `babel-jest`, not the restaurant runtime. |
| Seat number | Low | The waiter can choose a seat. It is stored on the unsent draft and written into the kitchen note as `Seat N` when the line is sent. There is no separate seat column on the order line. |
| Spend per guest | Unavailable | Requires item lines to store the covers they were sold against. Reservation party size is not that figure. Status remains `covers_not_joined_to_item_sales`. |
| Table turnover | Unavailable | Requires stored completed turn durations in minutes. Open and close timestamps are not converted into a duration. Status remains `completed_turn_times_not_recorded`. |
| Recognized revenue | Unavailable | Collected simulated payments and item sales are recorded separately. Neither is recognized revenue. |

## Final persistence and security checks

Successful restaurant writes that were rechecked against the database:

- Reservation duration, guest allergy, and guest note persist. A zero-row update returns a failure.
- Order lines persist the price, station, course, and note. Local-draft milk and doneness become notes and are not priced.
- Collection, delivery, and remake leave `line_minor` unchanged. The eggs remake is 0 halalas.
- Split checks sum to the parent due. A parent payment after the split raises `overpayment` and rolls back.
- Repeating a payment key returns the same payment id.
- A finalized bill rejects another simulated payment with `bill_not_open`. After that rejected attempt, gross stayed 15,900 and the payment total stayed 423,900.
- A refund of 8,000 against the 7,950 cash payment raises `refund_exceeds_payment`. No drawer row was written.
- Adjustments on a finalized bill are rejected by `bill_not_open`. Discount and void adjustments require a manager grant.
- `nac_restaurant_api` has no update privilege on `restaurant_bills`. A direct update is permission denied. Row security stays enabled.
- The API was restarted. Browser Fiftyfive remained completed, the session remained closed, table 102 remained available, and gross, payments, and item lines each remained 15,900 halalas.

## Analytics contracts

Spend per guest is the sum of non-cancelled `line_minor` divided by covers stored on those same lines. It is not reservation party size and it is not simulated payments. The lines do not store that cover count, so the figure stays unavailable.

Table turnover is the mean of completed turn durations already stored in minutes. Deriving a duration from open and close timestamps is not part of this contract.

Recognized revenue is not collected payments and not item sales. It needs an accounting policy that has not been configured. The commercial screen states that collected payments are not recognized revenue.

## Waiter controls

The desk waiter now has a seat choice from 1 through the party size, Repeat on a sent line, Repeat check, and Previous visit. A repeat is staged at the current catalogue price and is not sent until Send now. If the current price differs from the earlier line, the repeat is refused. Modifiers without a current price are left off. A guest with no earlier order gets “No prior order is recorded for this guest.”

## Verification

Full suite: 373 suites passed, 2,876 tests passed, 1 todo. Production build `local-1795284385729` succeeded. The build still warns that `pdf.js` uses eval.

## Browser Fiftyfive completed

The same guest, reservation `6f5ecb94-67f5-4f4d-8a4c-0515a4cd1951`, session `session-6f5ecb94-67f5-4f4d-8a4c-0515a4cd1951`, and table 102 were continued. No second guest was created. Lina stayed seated on table 14.

| Step | Result | Evidence |
| --- | --- | --- |
| Dessert accept, prepare, ready | PASS | Brownie stayed 6,200 halalas. |
| Bar accept, prepare, ready | PASS | First latte stayed 2,400 halalas. The ticket-level station button was not used, because it would rewrite every bar line on the order, including a line already served. |
| Eggs were already ready | PASS | Price stayed 4,900 halalas. |
| Collect all three | PASS | `collected_at` set. No other table was collected in that minute. |
| Zero-charge remake | PASS | Eggs remake reason `Dropped on the pass`, `amount_minor` 0. The line stayed 4,900. |
| Deliver all three | PASS | Status `served`. Expediter said no new charge was added. |
| Second round | PASS | One new Latte, 2,400 halalas, course Drinks, station bar. Sent once. The earlier three lines were not duplicated. |
| Seat number | LIMIT | The waiter screen has no seat control. `seat_number` stayed null. |
| Repeat control | LIMIT | The desk waiter has no separate Repeat button. The second round was a new line at the current 24.00 SAR price. |
| Open bill | PASS | Bill total 159.00 SAR. |
| Equal split | PASS | Two checks of 7,950 halalas. |
| Pay the parent bill 159 SAR | FAIL, rolled back | Cashier saw `Not confirmed. Overpayment. No payment was recorded.` Payments stayed unchanged. |
| Pay the checks | PASS | Cash 7,950 on check 1. Card 7,950 on check 2. Both `test_mode` true. `paymentCaptured` false. |
| Idempotent cash retry | PASS | The same key returned payment `f4974490-4d56-48ee-8bc5-118b2f9e46d4`. The row count did not increase. |
| Finalize | PASS | Parent gross 15,900. VAT 2,074. Taxable 13,826. Tax treatment inclusive. 15,900 × 15 / 115 rounds half-up to 2,074. |
| Departure | PASS | Reservation `completed`. Session `closed`. Table hold `cleaning`. |
| Cleaning done | PASS | Hold cleared. Floor label `Table 102. Available`. |
| Guest history | PASS | Visits 1. Spend 159.00 SAR simulated. Allergies `sesame`. Notes `window`. 2026-11-25 19:30 completed. |
| Commercial intelligence | PASS | Collected 4,239.00 SAR. Item sales 6,527.00 SAR. 2026-11-21 collections 318.00 SAR and 4 payments. Recognized revenue is not calculated. Spend per guest is `covers_not_joined_to_item_sales`. Turnover is `completed_turn_times_not_recorded`. |
| Occupied table 14 | PASS | The floor says `Table 14. Occupied. Lina`. Clicking it now says `Table 14 is occupied. It is not available for a new party.` Lina's reservation and revision were not changed. |
| Missing token | PASS | 401 `sign_in_required`. |
| Khobar manager to Riyadh | PASS | 403 `branch_forbidden`. |
| Revoked manager session | PASS | The next read was 401 `sign_in_required`. |

### Reconciliation in halalas

| Amount | Halalas |
| --- | --- |
| First Latte, oat milk as a note | 2,400 |
| Scrambled Eggs, doneness as a note | 4,900 |
| Brownie | 6,200 |
| Second Latte, no modifier | 2,400 |
| Remake | 0 |
| Due | 15,900 |
| Check 1 cash | 7,950 |
| Check 2 card | 7,950 |
| Parent-bill attempt | 0, rolled back |
| Outstanding | 0 |
| Finalized gross | 15,900 |
| VAT included | 2,074 |
| Taxable | 13,826 |

Counts before this continuation: 52 guests, 52 reservations, 44 sessions, 47 payments, 408,000 halalas, 136 items, 650,300 item halalas.

Counts after: 52 guests, 52 reservations, 44 sessions, 49 payments, 423,900 halalas, 137 items, 652,700 item halalas. The differences are one latte and two simulated payments. No historical guest was added or removed.

### Repairs in this pass

The cashier screen can record a simulated cash or card payment on each unpaid check. The parent bill remains the document that rejects a payment after the split. Clicking an occupied or cleaning table states that it is not available for a new party. That click does not assign the table.

### Still not a commercial release

`pdfjs-dist` and `xlsx` remain the same high advisories. Seat numbers are not captured on the waiter screen. Spend per guest and table turnover stay explicitly unavailable. NAC OS 5.1 is not declared a commercial release.

## Browser acceptance — Browser Fiftyfive

Staff screens on `http://127.0.0.1:4196/?demo=1&restaurant-db=1`. Guest `Browser Fiftyfive`. Reservation `6f5ecb94-67f5-4f4d-8a4c-0515a4cd1951`. Session `session-6f5ecb94-67f5-4f4d-8a4c-0515a4cd1951`. Table 102. Date 2026-11-25 19:30. Party 2.

| Step | Result | Evidence |
| --- | --- | --- |
| Host sign-in and floor | PASS | Signed in as Host. Occupied tables stayed occupied. Table 102 was available. |
| Create reservation | PASS | Stored booked, 2026-11-25 19:30, party 2, no table, no session. |
| Reservation-card notes | LIMIT | The form says notes stay on the card. Allergies and notes were not written by Create reservation. |
| Duration 90 | PASS | Saved duration 90 minutes. Column `duration_minutes` 90. |
| Guest allergy and note | PASS | Save guest profile stored allergies `sesame` and notes `window`. Host spend stays hidden. VIP stays manager-only. |
| Propose table 102 | PASS | Confirm table 102 appeared. Status stayed booked, `table_id` null, no session. |
| Occupied table 14 | NOT PROVEN | Selecting Lina's table did not replace the 102 proposal and did not show a refusal. A second booking of an occupied table was not submitted. |
| Arrive | PASS | Status `arrived`. No session. |
| Seat | PASS | Status `seated`, table `khobar:102`, session open. Floor shows table 102 occupied by Browser Fiftyfive. |
| Move table | NOT RUN | |
| Waiter opens table 102 | PASS | Dining session is open. Ticket started empty. The waiter first landed on table 20 and was moved off it before any item was added. |
| Modifiers, allergy, prices | PASS | Latte 24.00 SAR with Oat and `Allergy: sesame`. Scrambled Eggs 49.00 SAR with Medium. Brownie 62.00 SAR. Ticket total 135.00 SAR. |
| First send | FAIL | `Latte could not be sent.` Oat is a local draft (`local-draft:milk:1`) with no catalogue price. The API treated that id as a priced modifier and returned `modifier_not_available`. Nothing was inserted. |
| Send after the repair | PASS | Latte 2400 halalas, station `bar`, note `Course: Drinks. Allergy: sesame. Milk: Oat`. Eggs 4900, station `kitchen`, note `Doneness: Medium`. Brownie 6200, station `dessert`. No extra charge for milk or doneness. |
| Seat number | NOT RUN | The item dialog has no seat field. `seat_number` stayed null. |
| Repeat item and second round | NOT RUN | |
| Kitchen | PASS | Scrambled Eggs accepted, then preparing, then ready. `line_minor` stayed 4900. |
| Bar | PASS | Bar view shows table 102, Latte, allergy note. Status stayed queued. |
| Dessert | PASS | Dessert view shows table 102 and the brownie. Status stayed queued. Screenshot `review/nac-os-5.1/browser-55-dessert.png`. |
| Collect, deliver, remake | NOT RUN | |
| Cashier, split, simulated payment, finalize | NOT RUN | Payments stayed 47 and 408000 halalas. |
| Departure, cleaning, table release | NOT RUN | Table 102 is still occupied. |
| Guest spending after payment | NOT RUN | No payment is linked to this visit. |
| Commercial intelligence for this visit | NOT RUN | Item sales now include the 13500 halalas. Recognized revenue is still not calculated. |

Counts before this guest, after Acceptance 54: 51 guests, 51 reservations, 43 sessions, 47 payments, 408000 halalas, 133 items, 636800 item halalas.

Counts after the sent ticket: 52 guests, 52 reservations, 44 sessions, 47 payments, 408000 halalas, 136 items, 650300 item halalas. The differences are this party only. Lina, Nora, Hana, Sam, and Future Guest were not changed.

### Persistence repair

`splitDraftInstructions` now turns owner-approved local drafts into notes:

- `local-draft:doneness:N` becomes `Doneness: …`
- `local-draft:milk:N` becomes `Milk: …` and only on a coffee item
- `local-draft:decaf:0` becomes `Decaf` and only on a coffee item

Those notes are not priced. A local-draft id that does not match is `modifier_not_available`. A failed send now includes that reason. Course changes and automation status changes return `course_not_recorded` or `automation_not_recorded` when zero rows change.

Tables that still have row security and no update policy are written by security-definer functions, not by a direct update from `nac_restaurant_api`: adjustments, bills, orders, payments, sessions, stations, and the other names recorded in the audit. Those were not given a blanket update policy.

### Not accepted

NAC OS 5.1 is not accepted. The browser proved reception through seating, the waiter ticket, station routing, and kitchen progress for the eggs. Cashier, payment, departure, cleaning, guest spend after payment, and the commercial card for this visit were not clicked. Collect, deliver, and remake were not clicked. `pdfjs-dist` and `xlsx` remain the same high advisories. No PDF or spreadsheet replacement was made.

## Acceptance 54 journey

After the reservation update policy was added, Acceptance 54 Journey was run on table 101 and kept.

| Step | Result | Evidence |
| --- | --- | --- |
| Create reservation | PASS | 2026-11-25 19:15, party 2 |
| Assign table | PASS | Status stayed `booked`. No session. |
| Duration | PASS | Stored `duration_minutes` 90. The earlier success response had not been stored because reservations had no update policy. |
| Arrive | PASS | Status `arrived`, table kept |
| Seat | PASS | Session `session-cc6dcf12-47f5-4b3a-87d2-842bdbb6a5fb` |
| Orders | PASS | Scrambled Eggs 4900 kitchen, Latte 2400 bar, Brownie 6200 dessert. Kitchen note `Allergy: sesame`. |
| Prepare, ready, collect, deliver | PASS | All three lines reached `served` |
| Remake | PASS | Amount 0. Eggs line stayed 4900. |
| Second round | PASS | Another Latte, 2400, same price |
| Prices | PASS | Due 15900 halalas |
| Split | PASS | Two checks of 7950 |
| Paying the parent bill | FAIL, then corrected | `overpayment`, rolled back. The payable documents are the split checks. |
| Simulated payments | PASS | One cash and one card, 7950 each. Repeating the idempotency key did not add a third or fourth payment. `paymentCaptured` false. |
| Finalize | PASS | Parent gross 15900 |
| Departure | PASS | `markLeft` returned cleaning |
| Cleaning done | PASS | Hold cleared. Table status `open`. Session `closed`. |
| Guest history | PASS | Visits 1, status `completed`, spend 15900, `simulated_payments` |
| Commercial intelligence | PASS | Collected 408000. Item sales 636800. 21 November shows 159.00 SAR and 2 payments. Recognized revenue stays uncalculated. |
| Missing token | PASS | 401 |
| Khobar manager to Riyadh | PASS | 403 |
| Revoked cashier session | PASS | Next read 401 |

Counts before the journey: 50 guests, 50 reservations, 42 sessions, 45 payments, 392100 halalas, 129 items, 620900 item halalas.

Counts after: 51 guests, 51 reservations, 43 sessions, 47 payments, 408000 halalas, 133 items, 636800 item halalas. The differences are this party only. Lina, Nora, Hana, Sam, and Future Guest remain.

Spend per guest and table turnover stay unavailable. That is recorded, not a failed calculation. Outstanding for other open bills is not in this payment selection. This party's own balance was settled.

The staff commercial screen, after a fresh manager sign-in, showed collected 4080.00 SAR and the 21 November 159.00 SAR. A previously stored staff token had returned `sign_in_required` and was not used as evidence. The reception floor, waiter, kitchen, and cashier screens were not clicked through for this party.

NAC OS 5.1 is not declared accepted. The API journey and the staff commercial view passed. The interactive service screens were not re-walked.

## Earlier acceptance run

Independent API run against commit `c2c64843` on 21 Nov 2026. API `http://127.0.0.1:4197`. The UI was not used, so no screenshots were saved. Application source was not edited. The demo was not reset. No card `pay` action was called. No historical reservation was moved, and no occupied party was marked Left.

Login was `POST /login` as `manager.khobar@nac.test`, role `manager`, branch `khobar`. Staff calls used that bearer token. The token is not recorded here.

Protected guests Lina, Nora, Hana, Sam, and Future Guest were still present after the run, with the same reservation ids, statuses, tables, dates, and times. The seated historical parties on tables 20, 50, and 14 stayed seated.

Two synthetic guests were created and then left as seated reservations with no open session:

| Guest | Guest id | Reservation | Table | Status | Session | Duration |
| --- | --- | --- | --- | --- | --- | --- |
| Acceptance 51 Journey | `5ad1b451-bf95-41cd-ae59-e2f8c78054d5` | `644dbf40-9b80-46d2-8eab-23b6e21e5a21` | `khobar:101` | seated | none | null |
| Acceptance 51 Duration | `41f6c517-cd5b-476a-9726-53117618c89a` | `cb9332b0-9464-415a-af2d-6ebe480630fa` | `khobar:105` | seated | none | null |

Both tables were status `open` before assignment. In the floor model, status `open` is the Available label. Neither table had a booked, arrived, or seated reservation before it was used. `Acceptance 51 Conflict` was not created.

## Results

| Step | Result | Reason |
| --- | --- | --- |
| Login, Khobar manager | PASS | `POST /login` returned HTTP 200 and branch `khobar`. |
| A. Create guest and reservation | PASS | `reserve` created Acceptance 51 Journey for 2026-11-22 18:00, party 2. `reused` was false. |
| A. Assign available table | PASS | `assignTable` on `khobar:101` returned HTTP 200. The live `restaurant_assign_table` function then set `status = 'seated'` and did not open a session. |
| A. Arrive | FAIL | `markArrived` returned HTTP 400 `reservation_not_booked`. The live function raises that exception unless status is `booked`. Assignment had already set this reservation to `seated`. |
| A. Seat | NOT REACHED | Stopped after arrive. `seatParty` calls `restaurant_assign_table`, which raises `reservation_not_waiting` unless status is `booked` or `arrived`. |
| A. Add catalogue item | NOT REACHED | Stopped after arrive. `addItem` was not called. |
| A. Record allergy | NOT REACHED | Stopped after arrive. |
| A. Hold | NOT REACHED | Stopped after arrive. |
| A. Fire | NOT REACHED | Stopped after arrive. |
| A. Kitchen status | NOT REACHED | Stopped after arrive. |
| A. Remake with amount 0 | NOT REACHED | Stopped after arrive. |
| A. Real card payment not collected | NOT REACHED | Stopped after arrive. `pay` was not called. |
| A. Simulated payment | NOT REACHED | Stopped after arrive. `recordSimulatedPayment` was not called. |
| A. Read guest profile | NOT REACHED | Stopped after arrive. |
| A. Read commercialIntelligence | NOT REACHED | Stopped after arrive. Scenario E read it separately. |
| B. Duration change | FAIL | `saveReservationDuration` on Acceptance 51 Duration returned HTTP 403 `reservation_not_adjustable`. `assignTable` had already seated that reservation. Duration edits are allowed only for `booked` and `arrived`. Stored duration stayed null. |
| B. Conflicting move | NOT REACHED | Stopped after the duration failure. No historical reservation was moved. |
| C. Edit synthetic profile | FAIL | `saveGuestFacts` returned HTTP 200 and `ok: true`, but `recorded` stayed empty. A rolled-back update as `nac_restaurant_api` changed 0 rows. `restaurant_guests` has row security enabled and only SELECT policies: `restaurant_api_read` and `restaurant_guests_contact_select`. |
| C. Merge two Acceptance guests | NOT REACHED | Stopped after the profile edit. No merge was attempted. |
| C. Payments were not rewritten | NOT REACHED | Stopped after the profile edit. No payment row was written by this run. |
| D. repeatOpenCheck | NOT REACHED | Acceptance 51 Journey has no session. |
| E. commercialIntelligence | PASS | HTTP 200, `source` `branch_recorded_rows`, branch `khobar`, `periodLabel` `all_recorded_rows`. Counts are below. No status text contains `missing`. |
| F. Missing token | PASS | `GET /state` without Authorization returned HTTP 401 `sign_in_required`. |
| F. Riyadh branchId | PASS | Login for this Khobar manager with `branchId` `riyadh` returned HTTP 403 `branch_forbidden`. No token was issued. |
| F. Revoke own new session | PASS | `revokeSession` on a new Khobar session returned `revoked: true`. The next `GET /state` with that token returned HTTP 401 `sign_in_required`. No other session was revoked. |

## E. Totals

The report is the whole Khobar branch, not the synthetic party. The synthetic party has no order and no payment.

These totals are numbers:

| Field | Value |
| --- | --- |
| `collectedMinor` | 392100 |
| `itemSalesMinor` | 620900 |
| `itemCount` | 129 |
| `unnamedLines` | 0 |
| `categories.linesWithoutSnapshot` | 129 |
| `channels.linesWithoutSnapshot` | 129 |
| `adjustments.discountMinor` | 500 |
| `adjustments.refundMinor` | 0, status `verified_zero` |
| `adjustments.complimentaryMinor` | 0, status `verified_zero` |
| `adjustments.voidCount` | 0, status `verified_zero` |
| `averageCheck.checkCount` | 27 |
| `averageCheck.totalMinor` | 326300 |
| `averageCheck.averageCheckMinor` | 12085 |
| `hours.missingAmounts` | 0 |
| `hours.missingTimestamps` | 0 |
| `drillDown.omitted` | 0 |

No status string contains `missing`. These totals are null, with the status the API returned:

| Field | Status |
| --- | --- |
| `recognizedRevenueMinor` | `collections_are_not_recognized_revenue` |
| `spendPerGuest.spendPerGuestMinor` and `covers` | `covers_not_joined_to_item_sales` |
| `turnover.averageMinutes` and `samples` | `completed_turn_times_not_recorded` |
| `outstanding.amountMinor` | `outstanding_not_in_this_selection` |
| Service period | `service_period_not_configured` |
| `drillDown` | `day_not_selected` |

`collectedStatus` is `recorded_payment_timestamps`. `itemSalesStatus` is `recorded_item_lines`. `averageCheck.status` is `recorded_checks`. `profitability` is `recipe_cost_not_connected`. Category and channel snapshot counts are 129, the same as `itemCount`, so those 129 lines did not store a category or channel name.

## Defects worth a code fix

1. `restaurant_assign_table` assigns the table and sets the reservation to `seated` without opening a session. `restaurant_mark_arrived` then refuses anything except `booked` with `reservation_not_booked`. `seatParty` cannot continue, because it calls the same assign function and that function raises `reservation_not_waiting` once the row is seated. `saveReservationDuration` and `changeReservation` allow only `booked` and `arrived`, so a duration change and an overlap move are unreachable after assignment. A second assignment to the same table raises `table_unavailable`, so the `table_conflict` overlap refusal is also unreachable through these actions.

2. `saveGuestFacts` updates `restaurant_guests` directly and returns `ok: true` without checking that a row changed. Under the API role the update changes 0 rows, because the table has no UPDATE policy. The profile comes back with `recorded` empty. `mergeGuests` uses the same direct update for `retired_at` and `merged_into`. That merge was not run. The same 0-row update means a merge can report `retired: true` without retiring the duplicate.

3. `guestProfile` for Acceptance 51 Duration returned `spendMinor` 0 and `spendStatus` `simulated_payments` even though that guest has no payment rows. The profile query uses `coalesce(sum(amount_minor), 0)`, and the presenter treats every integer as `simulated_payments`, so `not_recorded` cannot be returned after a successful query.

## Lifecycle repair

`restaurant_assign_table` now stores the table and leaves the reservation `booked` or `arrived`. `restaurant_mark_seated` is the only transition to `seated`, and it does not open a session. `seatParty` assigns if needed, marks the reservation seated, then opens the session.

Revalidation on Acceptance 52, then removed because it had no payments:

- Assign kept status `booked` and opened no session.
- Duration 90 was saved while booked.
- Arrive kept the table. A second arrive returned `reservation_not_booked`.
- Seat opened `session-d381df76-6660-4d4f-a383-3313a73c6dae`.
- Duration after seating returned `reservation_not_adjustable`.
- A second reservation could not take the same table: `table_unavailable`.
- Profile save stored allergy `sesame` and note `window`. Spend status was `no_linked_payments`, not a simulated zero.
- One scrambled-eggs line was 4900 halalas on the kitchen station. A remake row stayed amount 0 and the line stayed 4900. Accept, prepare, ready, collect, and deliver then reached `served`. Collection had been a silent no-op because order items had no update policy. The branch update policy is what made collect and deliver persist.

The synthetic guest, reservation, session, item, and remake were deleted. Protected guests remain. Payments stayed 45 rows and 392100 halalas. Order items stayed 129. Sessions stayed 42.

The spend figure was not a missing bill. The profile query used `coalesce(sum(...), 0)` and the presenter treated that integer as simulated payments. A guest with no linked payment rows is now `no_linked_payments`. Historical payments were not rewritten.

## Repair after the run

`assignTable` is the seating step. It is not a table hold that stays `booked`. The supported order is `markArrived` while the reservation is booked, then `seatParty`, which assigns the table and opens the session. That behavior was not changed.

Guest updates were blocked by row security. `phase51-guests.sql` adds an update policy for the API role on the current branch. A save that changes no row now returns `guest_not_recorded`. A merge that cannot retire the duplicate throws, so the reservation move is not committed. A guest with no linked payments is `no_linked_payments`, not a simulated zero.

Recheck on Acceptance 51 Journey: the allergy `sesame` and the note were stored, and spend status was `no_linked_payments`. The two seated reservations now have sessions `session-644dbf40-9b80-46d2-8eab-23b6e21e5a21` and `session-cb9332b0-9464-415a-af2d-6ebe480630fa`. Payments stayed 45 rows and 392100 halalas.
