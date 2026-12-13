# NAC OS 16 — Grand unification

Local checkpoint only. Nothing was pushed, merged, or deployed. Foodics stays read-only. No hosted migration was applied.

## Starting checkpoints

Cursor: `feature/nac-os-4-guest` at `e6c6d342` in `Raffitto/-nac-menu`, working tree `/Users/raffiazarian/Desktop/nac-restaurant-integration`.

Work: `milestone12/unified-acceptance` at `e751b54fbd11f7ee02efb4ca1dc3b02304649a7a`. That object is not in this Git database. The report path `/Users/raffiazarian/Documents/Proposal/milestone12-unified/docs/engineering/NAC_OS_M12_UNIFIED_ACCEPTANCE.md` could not be read (`Operation not permitted`). No Work file was copied, and Work’s checkout was not modified.

## What was integrated

The destination remains the existing admin shell and the existing guest menu.

Security fixes from the prior identity-bridge review:

- The legacy “Restaurant test” link is removed. It no longer opens `/?restaurant-db=1` ahead of `view:restaurant`.
- A production hostname stays on the existing website for `restaurant-db=1` even when a pilot flag is reported. Loopback can still open that route when the pilot flag is on.
- A management JWT without `kid` is rejected with `key_id_required`. Verification uses only the key whose id matches the header. A previous key is accepted only when the token names that id.

The M15 partial-refund click failed because the refund control could fire before a payment id existed. The control now stays disabled until a recorded payment is in the cashier state, and it sends that payment id with a stable replay key.

## What was not imported

Work’s controlled Waste, Transfer, and Staff Food entry, its restaurant evidence reader, and its Ask NAC adapter were not present in an accessible checkout. They were not reimplemented from memory. Existing Inventory, Food Bible, and Ask NAC modules were left as they are. Existing inventory movement types for wastage, transfer, and staff meals were not replaced.

## Database

No schema-only dump of the hosted Supabase project is available in this workspace. `supabase/migrations` in this repository does not create the restaurant tables. A combined hosted-plus-restaurant-plus-Work rehearsal was therefore not run. `nac_accept_m15` remains the earlier disposable restaurant rehearsal (`replay-ok`, no customer rows). It was not altered in this milestone, and it was not applied to hosted Supabase.

## Browser

The public guest menu at `http://127.0.0.1:4196/` was checked on a desktop viewport and at a 390px-wide phone viewport. Search and menu sections were present. This was browser emulation, not a physical phone or iPad. A new end-to-end restaurant, inventory, and Ask NAC journey was not claimed. The previous unified desktop journey is recorded under Milestone 15. Journeys B and C cannot pass until Work’s modules are readable. This was not a physical-device test.

## Authentication

Management identity is still the signed JWT plus a staff grant. The local issuer is not production Supabase. Service PINs still cannot open management actions. No live employee PIN was enrolled.

## Tests

Full Jest after these fixes: 403 suites, 2936 passed, 1 todo. Focused gate tests covered the missing key id, the production restaurant route, and the removed sidebar link. Optimized build `local-1795641396225`.

## Verdicts

Staging is not ready: Work’s milestone and a hosted schema-only copy are missing. Production is not ready. The staff pilot must not start.

## Next milestone

Obtain a readable copy of Work `e751b54f` and a schema-only hosted dump, then import those reviewed files into this branch without posting inventory or enabling guest payments.
