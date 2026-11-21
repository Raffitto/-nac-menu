# NAC OS 5.0 final integration

This is not a production release. The owner is still the only release approver.

## Integrated commits

The five workstreams were already combined on `feature/nac-os-5-phase5` at `b533566995c8f5c1058de9563c75673764ac051d`, which descends from `addecbb39dc3974a0da835b0de04d54ca80002b9`. Their original tips were compared file by file and were not ancestors of that commit because the integration replayed them. The shared API loader in `scripts/local-restaurant/phase5.mjs` was kept.

| Workstream | Original tip |
| --- | --- |
| Security controls | `19901a0c82b64aaeea5412a6603e445cd42e05b2` |
| Vite migration | `ee58940b26bffa64a5d49a3ad87272cb32665cd3` |
| Reservations and CRM | `fe42f9b60d104ddf95c95ec4177378c2f2fce223` |
| POS, kitchen, expediter | `a67868c5727b587f9af550dcc59642e496d5d94e` |
| Commercial intelligence | `98391a5e0bf9824d553591de44e30c9fcfdf88ec` |
| Configuration and sandbox | `1666d3eabadaed5a82e50110339676df6f9c5eaf` |

Stabilization after that comparison:

- A new service period is stored inactive even if the request asks for active.
- An expedite or item transfer that would change the stored price is rolled back.
- Vite's JSX loader includes `.jsx` files, so the production build parses the public menu.

## Database

Backup before the phase 5 SQL, dump sha256 `7066fdf9c587b89951d4afaf975ee8d8f151597caaec625c3b779c1caed61952`. Restore check matched 42 sessions, 45 payments, 392100 halalas, 86 alerts, 84 escalations, then the restore database was dropped. The working database was not overwritten.

`phase5-config.sql`, `phase5-reservations.sql`, and `phase5-service.sql` were applied twice. Guest, reservation, payment, item, and table counts did not change. Settings, service periods, and sandbox tasks stayed at zero. No Khobar settings were seeded.

Counts after SQL: 50 guests, 50 reservations, 45 payments, 392100 halalas, 129 order items, 49 tables. Phase 4 had recorded 49 guests. The extra guest was already present before this SQL and was not deleted.

## Verification

Jest: 372 suites, 2873 passed, 1 todo. Vite production build: `local-1795277340847`, 4198 modules, output directory `build`, which is the Netlify publish directory.

Local API health returns no request counters. Twenty concurrent `/state` reads after a fresh manager login: 0 failures, median 144 ms, maximum 169 ms. A wrong password returned 401. A Khobar manager asking for Riyadh returned 403 `branch_forbidden`. Revoking that fresh session made the next `/state` return 401.

The public menu at `http://127.0.0.1:4196/` rendered Dinner, opened Mains, and showed Truffle Burger at 79 SAR. Screenshot: `review/nac-os-5.0/final/public-menu.png`.

The staff home rendered commercial intelligence and locked restaurant settings. The commercial query from the stored browser token returned `sign_in_required`. A newly issued session was accepted. Screenshot: `review/nac-os-5.0/final/staff-commercial.png`.

## Dependency audit

`npm audit --omit=dev` after the Vite migration: 1 critical, 6 high, 2 moderate. Before this generation the same command reported 4 critical and 35 high.

`npm ls tar --all` shows no installed `tar` package, and `node_modules/tar` is absent. The remaining critical advisory is `tar` through the lockfile edge `@mapbox/node-pre-gyp`, which is not installed and is not an application import. It is not in the production bundle.

Direct high advisories that remain:

- `pdfjs-dist` 3.11.174. The Vite build still compiles `node_modules/pdfjs-dist/build/pdf.js` and warns that it uses `eval`. Moving to a 4.x ESM worker was not completed. Exposure is an uploaded PDF opened in Company Knowledge, not the public menu.
- `xlsx` 0.18.5. No license-compatible replacement was adopted. Exposure is an uploaded or exported workbook.

Other high findings (`@mapbox/node-pre-gyp`, `@xmldom/xmldom`, `brace-expansion`, `underscore`) are transitive and not direct application dependencies. They were not force-upgraded.

## Not accepted as a commercial release

Drag-and-drop seating, a full synthetic party journey, split payments, and a live analytics total were not re-run in the browser during this integration. Those behaviors are covered by the workstream tests, not by a new end-to-end party on the demo floor. The stored staff screen did not load live totals until a fresh sign-in. Grand Unification and the multi-tenant migration were not started.
