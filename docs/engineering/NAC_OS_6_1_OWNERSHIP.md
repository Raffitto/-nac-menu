# NAC OS 6.1 ownership and shared contracts

Local phase 1 only. The 5.1 service lifecycle stays in the restaurant API. This file names owners. It does not copy records.

## Ownership

| Concern | Owner | Restaurant engine uses |
| --- | --- | --- |
| Menu names, prices, modifiers, calories, allergens, draft and published state | Published catalogue. Local file `src/catalogue/guest-menu-baseline-khobar.json`. Production menu tables stay untouched. | `publishedCatalogue.js` reads that file by id. An order stores `line_minor`. It does not insert a menu row. |
| Branch identity | `branch_id` on NAC rows and restaurant rows. Khobar, Riyadh, and Jeddah stay separate. | Do not invent a second branch key. |
| Staff identity | Management directory in `src/dashboard/config/rbac.js`. Restaurant grants in `restaurant_staff_grants`. | A PIN employee is its own grant. A demo mailbox is only the development login. |
| Authentication | Supabase for management OS. Local PIN and the development fixture for the service API. | `audience: service` cannot pass `managementSessionAllowed`. |
| Reservations, sessions, orders, kitchen, bills | Local restaurant tables and `scripts/local-restaurant/server.mjs`. | Not copied into Ask NAC. |
| Payments | Simulated rows with `test_mode`. | Evidence marks `recognizedRevenue: false`. |
| Guest CRM | `scripts/local-restaurant/phase2.mjs`. | Linked by `guest_id`, not by display name. |
| Inventory and recipes | `src/inventory/`. | The cashier does not post stock. |
| Foodics | Imported rows keep `foodics_record_type` and the native Foodics id. | No Foodics write. |
| SevenRooms | No client. Floor geometry is a reference only. | No SevenRooms write. |
| HACCP | Ask NAC knowledge type `food_safety.haccp`. | The local checklist does not replace it. |
| Ask NAC and analytics | Production facts and vault files. | Restaurant evidence is eligible only when amount, time, and a non-simulated source are all present. |

## Identity chain

Tenant, then restaurant group, then branch. Employee, then role, then permission. Guest, then reservation, then dining session, then order, then bill, then payment. The field names are in `src/restaurant/unification/contracts.js`. Display names and SKUs do not merge records.

## Service chain

Reserved, arrived, seated, ordered, kitchen, paid, departed, cleaning. The implemented transitions remain the 5.1 functions. This list is the shared name, not a second engine.

## Operational evidence

Completed sales become read-only evidence in `src/restaurant/unification/operationalEvidence.js`. That module does not deduct stock, write Foodics, or change Ask NAC production data. Simulated payments stay labeled. Recognized revenue stays uncalculated. Missing item amounts stay null.

## Financial tenant

`scripts/local-restaurant/phase604-financial-tenant.sql` adds a nullable `tenant_id` to local bills, payments, adjustments, drawer entries, and audit events. Existing rows stay null and remain visible to their branch. New rows take the branch map when one exists. A supplied tenant that disagrees with that map is rejected. This file is not a production migration.

## Security still open

`brace-expansion` 1.1.14 remains through ExcelJS and is not on the upload path. Historical financial rows still have a null tenant until an owner-approved backfill. Production CSP is report-only. The development password login exists only outside production, Netlify, and Supabase mode. None of these are commercially accepted.
