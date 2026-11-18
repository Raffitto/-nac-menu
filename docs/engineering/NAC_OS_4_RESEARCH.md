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

`restaurant_bill_gross` is the whole dining session. `restaurant_finalize_simulated_bill` accepts a bill only when the payments on that bill equal that gross. A second bill for a later round therefore cannot be finalized for the later round alone.

Each dining session keeps one open bill, `bill:{session}`. Every guest round and the cashier's remaining collection are payments on that bill. The bill is finalized only when the paid amount equals the session gross. Finalizing does not close the session or release the table. A payment against an already finalized bill returns `bill_not_open`. The financial functions are unchanged.

A round's payment key is a hash of its unsettled line ids. Repeating that round returns the existing payment. A new round has new line ids and a new payment. Two confirms for one empty table still produce one session.

## Phone demonstration

The API listens on `127.0.0.1` unless `LOCAL_RESTAURANT_LAN=1`. That flag allows a private Wi-Fi address and makes the API listen on `0.0.0.0`. The database stays on `127.0.0.1`. A public IP is still rejected. The menu must be started with `HOST=0.0.0.0`. A QR printed from the staff page uses the page origin only when that origin is `http://localhost:4196` or, with the LAN flag, `http://{private-ip}:4196`.

## Not done

- Apple Pay, mada, Visa, and Mastercard gateways.
- SMS OTP.
- Background Web Push on a physical iPhone or Android device.
- Production QR ordering. It remains off.
- Another guest payment after the session bill has been finalized. The session can stay open, and the waiter can still add items, but the finalized bill cannot take another payment.
