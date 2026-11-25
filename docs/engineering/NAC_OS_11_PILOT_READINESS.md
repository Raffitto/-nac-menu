# NAC OS 11 staff-pilot readiness

Local only. This does not start a Khobar pilot. Foodics and SevenRooms stay the operational systems of record.

## Launch

The desk is `http://127.0.0.1:4196/?demo=1&restaurant-db=1`. The API is `http://127.0.0.1:4197`. Demo sign-in is loopback-only and stays off when the process is production, Netlify, or Supabase auth.

Synthetic Khobar accounts: manager, host, waiter, kitchen, and cashier at `*.khobar@nac.test`. They cannot switch the session to Riyadh.

## Kitchen sound

New queued tickets are remembered in `sessionStorage` under `nac-kds-alerted`. A refresh does not chime them again. Sound starts only after Enable ticket sound or Test sound. Mute stops further chimes. The display says `PILOT MODE — NOT A REAL FOOD PRODUCTION ORDER`. Nothing is sent to a kitchen printer.

## Settlement

A visit whose payments cover the charges finalizes the parent bill and closes paid, including when the money is on split checks. A short check blocks Left. A partial refund does not add that amount back to what the guest owes.

## Rollback

Stop the local API. Do not drop `nac_journey`. Disposable databases are only names matching `nac_accept_<suffix>`, removed with `node scripts/local-restaurant/acceptance-database.mjs drop <name>`.

## Milestone 12 acceptance (local, pilot not started)

Disposable database `nac_accept_m12`. `nac_journey` was not written. Simulated payments stay `testMode: true` and are not recognized revenue.

Verified on Journey Twelve, table 27:

- Host browser: reservation, arrival, table 27, seated session.
- Waiter browser: two Olives rounds, 1600 halalas each, distinct client keys.
- Unassigned Prepare returned "Station not configured" and left both lines queued.
- Manager routed both lines to the seeded kitchen station. Kitchen then set preparing, ready, and served.
- Kitchen showed `PILOT MODE — NOT A REAL FOOD PRODUCTION ORDER`, Enable ticket sound, and Acknowledge. After routing, Acknowledge read "1 new". No printer output.
- Cashier requested 5 SAR. The approve control recorded a 500-halala discount. Equal split was 1350 and 1350. Cash and card simulated payments stayed one row each after a second click of the same check button. One 100-halala refund was posted. The original payment rows remained.
- Manager marked Left. Parent bill `closed_paid`, `finalized_at` set, `gross_minor` 2700. Both checks `closed_paid`. Session `closed`. Audit `session_closed_paid`. Table hold `cleaning`, then Cleaning done cleared it.

Verified with two signed-in browser tabs plus the local API, on Concurrent Twelve, table 24:

- A fresh host session seated the visit. A waiter tab showed the occupied table and the three queued Olives. A kitchen tab showed Acknowledge "1 new" and Start preparing moved all three lines to `preparing`.
- Two waiter adds with the same client key left one order row. A third key added a second line.
- Two cashier payments with the same idempotency key returned one payment id, 1600 halalas, `test_mode` true, `paymentCaptured` false. The real `pay` action returned `payment_not_authorized`.
- Two full refunds of that 1600 payment: one drawer row, the other `refund_exceeds_payment`.
- A mismatched `x-nac-branch: riyadh` header on a Khobar waiter token did not create a Riyadh row.
- Cleaner payment was rejected and created no payment. The response reason was `branch_forbidden`.
- Evidence `contractVersion` 9.0, `writable: false`, `writes: 0`, Khobar only. POST `/evidence` returned 405. Logout of that cashier token then returned 401 `sign_in_required`. A guessed token returned 401.

Not retested in this run: mute, volume, test sound, refresh-without-rechime, reconnection, offline send, and a waiter Send click overlapping the kitchen click. Identical Olives buttons still share one accessible name. Refunds that stay under the payment cap are not idempotent; only the cap plus the payment row lock stops an over-refund. Concurrent Twelve remains open and unpaid on `nac_accept_m12`. Do not treat it as a settled visit.

Payment and refund snapshots say `testMode: true`, `recognizedRevenue: false`, and `source: restaurant_simulated`. Simulated payment audits use that same classification and keep the amount in halalas. Refund audits keep `source: refund`, `testMode: true`, the payment id, and the drawer id. A repeated refund request key returns the original drawer row and does not add a second audit. Kitchen lines show a short line token so two identical dishes have different controls.

Devices: the checks above used desktop browser contexts sized as the staff UI, not a physical iPad, phone, or cashier tablet. No staff pilot is authorized.
