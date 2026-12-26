# NAC OS website integration

Local plan. This does not deploy, change production data, or turn restaurant service on for guests or staff.

Production is one repository, `Raffitto/-nac-menu`, built by `netlify.toml`. `https://nacmenu.netlify.app` is the public guest menu. `https://nac-os.netlify.app` is the admin build (`REACT_APP_PLATFORM_MODE=admin`) with Supabase staff sign-in. Both sites share the same catalogue and branch identities.

## Already on the production website

Overview, Intelligence (Ask NAC, Operations, Commercial, Market, Knowledge), Reviews, Reports, Menu, Food Bible, Inventory, Branches, and Settings. Inventory already has recipe readiness, wastage classification, staff-meal movements, and transfer movement types. Foodics stays an uploaded, read-only sales source. Guest QR stays on the public menu. Branch permissions stay on the Supabase staff profile.

## Restaurant modules, still local

Reception, floor, waiter ordering, kitchen, cashier, guest profiles, and the evidence feed run through `src/restaurant/` and the local API on `127.0.0.1:4197`. They open on a loopback `demo=1` URL, or later only when `/pilot-status` reports `restaurantPilot: true`. Guest ordering and guest payments stay false. The 34 local SQL steps are `appliedToProduction: false`.

Ask NAC does not read the restaurant evidence feed. Work’s checkout is not in this git database. The local evidence contract remains version `9.0`.

## Release sequence, after owner approval

1. Keep the public menu and admin sign-in on `main`.
2. Add a hosted read-only restaurant API behind `REACT_APP_RESTAURANT_HOSTED`, still with the pilot flag off.
3. Apply the restaurant schema to a staging database, never by replaying it onto production from this branch.
4. Let a signed-in manager open restaurant modules only inside the admin shell, scoped by the existing branch grant.
5. Point Ask NAC at authorized evidence snapshots. Simulated payments stay `recognizedRevenue: false`.
6. Connect guest QR ordering to the published menu only after guest ordering is explicitly enabled.
7. Roll back by turning the pilot flag off and leaving the menu build unchanged.

A production hostname that carries `demo=1` or `restaurant-db=1` stays on the existing website unless the pilot flag is on.

## Milestone 14 local shell

The admin sidebar can show Restaurant on a loopback development session. A production build, Netlify context, or `REACT_APP_RESTAURANT_HOSTED=1` omits that item and ignores `?view=restaurant`. The pane reuses `RestaurantSim` and the published Khobar catalogue. It does not enroll staff PINs.

A loopback management sign-in verifies the password and authenticator code, then issues a short-lived JWT. The restaurant API checks the signature, issuer, audience, expiry, and key id, then reads the staff grant. The token does not grant a role or a branch by itself. Service PIN sessions still cannot open management actions. The Restaurant nav requires `view:restaurant`, not merely Overview access.
