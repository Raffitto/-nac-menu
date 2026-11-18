# NAC OS 4.0 research and integration register

Local decision record. No production dependency was added.

## Decision

NAC keeps the canonical menu, floor, sessions, bills, staff permissions, and the NAC Live event tables. The guest surface is the existing menu in `src/App.js`, with a table-code sheet added only when `nac-table` is present.

Public guest ordering stays disabled. The new routes answer only while `LOCAL_RESTAURANT_DEMO=1` and the process is not the hosted Supabase API. Owner switches `guest_ordering_enabled` and `guest_payments_enabled` are not turned on.

## Reuse

| Source | License | Decision |
| --- | --- | --- |
| Existing NAC menu, catalogue prices, VAT helper `inclusiveVat`, and guest basket gate | Project-owned | Extended. No second menu. |
| NAC OS 3.0 events, tasks, sections, and staff inbox | Project-owned | Guest seating and assistance publish the same events. |
| Medusa, Saleor | MIT, BSD-3 | Not imported. Each would become a second commerce system. |
| Novu, ntfy | MIT, Apache-2.0 / GPLv2 for some ntfy components | Not imported. NAC Live already stores notifications. No push server was added. |
| Cal.com, ERPNext, Tandoor, Twenty | AGPL-3.0 or GPL-3.0 | Not imported. No owner approval for those obligations. |
| shadcn/ui, Motion | MIT | Not added. The menu already uses its own layout and Motion. |
| OWASP Juice Shop | MIT | Not reused. It is an intentionally vulnerable application. |
| QRMeal, MenuScanOrder, Digital Menu Ordering System, Big Boy, QRMENU_SITE | MIT, small or single-maintainer projects on Firebase, PHP, Laravel, or Next.js | Patterns only: opaque table code, server-priced lines, idempotency key, short-lived token. No source was copied. |
| `qrcode` 1.5.4, https://github.com/soldair/node-qrcode | MIT. Runtime helpers `pngjs` and `dijkstrajs` are also MIT. | Used only to draw table QR SVG and PNG. NAC still owns the table code, branch, and session. The printed mark says it is a local demonstration code. |
| Odoo, Apache Fineract, ERPNext POS, and other full ledgers | LGPL, Apache-2.0, or GPL | Not imported for NAC OS 4.2. A second ledger would compete with the NAC bill. The local functions keep integer halalas, inclusive VAT, and immutable finalized snapshots. |
| Idempotency-Key practice used by payment APIs, and the transactional outbox pattern | Published practice, no package imported | NAC OS 4.3 keeps the existing idempotency keys and writes a rejected-payment incident only after rollback. No message bus, offline ledger, or AI API was added. |
| node-cron, Bree, Graphile Worker, BullMQ | MIT | Not imported for NAC OS 4.4. The local API is one process. A 15-second timer plus a Postgres advisory lock covers the branch checks. Alert rows stay in the existing service-alert table. |
| web-push | MIT | Not imported. The staff service worker can show a push payload and open the staff page. Subscriptions are stored for the signed-in employee. Sending needs a VAPID key this demo does not keep, and no physical device was checked. |

No third-party ordering source was copied. The QR package is attributed here. Its command-line dependency tree includes an old `tar` package that this server does not execute.

## Security choices

- The printed code resolves to a table. It does not authorize ordering by itself.
- Welcome creates a 30-minute random token. The mobile number is stored only as a hash and is not used to look up a profile.
- A hold lasts 180 seconds and is released when the session is confirmed.
- Two checkouts serialize on a transaction lock for the table. One session is created.
- Repeated confirmation with the same idempotency key returns the existing session.
- An interrupted confirmation keeps a `captured_unconfirmed` checkout and the same key can finish the session once.
- A second phone joins only with the invitation code returned to the seated guest, not with the table number.
- Client prices that differ from the server line are rejected.
- The guest receipt says it is simulated and is not a Saudi tax invoice.
- Physical presence is not claimed. `physicalPresenceVerified` is false.

## Payment decision

NAC OS 4.0 kept one open bill for the session. A finalized bill then returned `bill_not_open`, so a later round could not be paid.

NAC OS 4.2 keeps every finalized bill immutable and opens the next round only when no collector is open. `restaurant_open_billing_round` returns that open bill, or inserts `bill:{session}` and then `bill:{session}:round:{n}`. Items stay unassigned until the round is finalized. Finalizing stamps those items onto that bill and stores the VAT snapshot. A later order does not reopen the snapshot.

A payment that exactly covers a non-split bill finalizes that round. A partial payment leaves the round open. Guest payment and guest departure are separate. The session closes only when every round is finalized.

Inclusive VAT stays half-up on each snapshot: `((due * 15) + 57) / 115`. The session formula on the sum of gross can differ by one halala from the sum of snapshots. That difference is a `rounding` adjustment. The snapshots are not rewritten. For 350 + 120 + 65 + 80 the snapshots sum to 80.21 SAR and the session formula is 80.22 SAR. The recorded difference is +1 halala.

A round's payment key is a hash of its unsettled line ids. Repeating that round returns the existing payment. A new round has new line ids and a new payment. Two confirms for one empty table still produce one session.

## Phone demonstration

The API listens on `127.0.0.1` unless `LOCAL_RESTAURANT_LAN=1`. That flag allows a private Wi-Fi address and makes the API listen on `0.0.0.0`. The database stays on `127.0.0.1`. A public IP is still rejected. The menu must be started with `HOST=0.0.0.0`. A QR printed from the staff page uses the page origin only when that origin is `http://localhost:4196` or, with the LAN flag, `http://{private-ip}:4196`.

## Not done

- Apple Pay, mada, Visa, and Mastercard gateways. Refunds, drawer movements, and shift counts are simulated.
- SMS OTP.
- Background Web Push on a physical iPhone or Android device.
- Production QR ordering. It remains off.
- A rejected simulated payment is audited after the financial transaction rolls back. The audit row stores the reason and the bill id. It does not store a card or account number. The original payment row is not created.
- Sent items now keep a course only when the order records one. A kitchen note is not backfilled into that column.
- Checklist templates are inactive until a manager activates one. No opening, closing, or RO-water checklist is mandatory.
- Web Push delivery is not sent. The registry can store, revoke, and dedupe a subscription. Physical background delivery was not verified.
- ChatGPT Work artifacts are not in this checkout. See `NAC_GRAND_UNIFICATION_PLAN.md`.
