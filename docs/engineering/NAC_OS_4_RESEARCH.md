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

No attribution notice is required because no third-party source was copied. No new package was installed.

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

## Not done

- Apple Pay, mada, Visa, and Mastercard gateways.
- SMS OTP.
- Background Web Push on a physical iPhone or Android device.
- Production QR ordering. It remains off.
- A scannable QR image library. Managers receive the stable local URL for each active code.
