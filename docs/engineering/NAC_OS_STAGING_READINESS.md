# NAC OS staging readiness

Local candidate only. Nothing was deployed, pushed, or applied to hosted Supabase. Production data, Foodics, and live notifications were not touched.

## 1. Checkpoint

The current local candidate is `155e3f7ec5d3b9550c55839b0c4488bf6f04abd5`, the successor of `5fe03e05f9bc09cc2afe2c2ca25579f025a6d705`. It adds steps 64 and 65, `scripts/local-restaurant/phase645-menu-grant-lock.sql` and `scripts/local-restaurant/phase646-review-event-types.sql`. Older checkpoints are not this candidate.

Full Jest: 409 suites, 2953 passed, 1 todo. Build `local-1795724314078`.

## 2. What already runs locally

| Surface | Local state | Staging configuration |
| --- | --- | --- |
| Guest menu | Production site `nacmenu.netlify.app` | Leave that site unchanged. Staging uses a separate site. |
| Admin dashboard, Ask NAC, Inventory | Production site `nac-os.netlify.app` | Same build, staging environment variables only. |
| Restaurant reservations, floor, waiter, kitchen, cashier | Local API on loopback, simulated payments | Opens in the admin shell only when `REACT_APP_NAC_STAGING=1` and the hostname is not a production site. |
| Supabase auth | Production project `zeyhvjuraqnlbdycgrme` | A separate project is required. Do not reuse the production URL. |
| Restaurant database | Local PostgreSQL, role `nac_restaurant_api` | Disposable PostgreSQL 17. Not a schema inside the production database. |
| Foodics | Import only | No write credentials on staging. |
| Notifications | Not sent by the restaurant pilot | Leave guest ordering, guest payments, and pilot flags off. |

`netlify.toml` does not set `REACT_APP_NAC_STAGING`. Production deploys of `main` stay closed to the restaurant section. The banner `STAGING / TEST MODE` appears only when the staging flag is set and the host is not `nac-os.netlify.app`, `nacos.netlify.app`, `nacmenu.netlify.app`, or `nac-khobar-reviews.netlify.app`.

## 3. Proposed architecture and cost

Use the existing repository. Add one private Netlify site and one empty Supabase project. Do not add a schema on the production database.

| Resource | Estimate | Approval |
| --- | --- | --- |
| Netlify site on the current Pro team | $0 plan change. A production deploy of that site costs 15 credits. Branch deploys cost 0. Auto recharge is on, so crossing 3,000 credits buys 1,500 more for $10. | Owner must create the site and set its env. |
| Supabase project | Not verified for this organization. If the org is Pro, a second Micro project is about $10 per month. If the org is Free and has a free slot, it can be $0 until paused. | Owner must confirm the plan before any project is created. |
| Foodics, payments, SMS, email | $0 if those credentials are absent | Do not add them. |

No new infrastructure was purchased.

## 4. Database procedure

`scripts/local-restaurant/staging-database.mjs` refuses `nac_journey`, `postgres`, `nac_reservations_dev`, and any Supabase, Neon, or RDS URL. It requires PostgreSQL 17.

On an empty disposable database:

1. Apply `scripts/local-restaurant/baseline-helpers.sql`.
2. Apply the restaurant baseline migrations, then `staging/restaurant-migrations/order.json`, skipping step 1.
3. Apply the 13 reviewed Work SQL files from the verified M14/M15 handoff. Synthetic rows only.
4. Apply `staging/restaurant-migrations/order.json` through step 65, `scripts/local-restaurant/phase646-review-event-types.sql`. That file is the last step. `phase619-api-allowlist.sql` is step 39. The sequence has 65 steps. The application pooler port is 5432 with `rejectUnauthorized` true and the Supabase Root 2021 CA. A staging backup is a logical dump of `tilzbcxvaehcgygqdzkx` only. Restore verification is `pg_restore --list` on that dump. `scripts/local-restaurant/backup.mjs` restores a local database on loopback and is not hosted recovery. Do not apply `supabase/analytics_dashboard_setup.sql`, `supabase/analytics_visibility_business_day_upgrade.sql`, `supabase/session_analytics_optimization.sql`, `supabase/session_analytics_rollup.sql`, `supabase/intelligence_query_optimization.sql`, `supabase/unified_restaurant_intelligence.sql`, or `supabase/security_hardening_2026_05_23.sql` after this sequence. Stop if a Khobar identity can read Jeddah through `menu_item_visibility_stats`, `review_portal_staff`, or a dashboard RPC, if `authenticated` or `anon` can execute `refresh_menu_events_daily_rollup`, or if a review insert stores a raw menu session id. Activation is owner-only. Existing hosted `review_events` rows are not rewritten. The only rewrite function, `review_events_pseudonymize_local_copy`, refuses a hosted database and is not part of activation.
5. Confirm `nac_restaurant_api` has no select on non-restaurant tables and no execute on unrelated security-definer functions.
6. Leave `restaurant_owner_settings` empty.

The 19 hosted-only and 19 Work-folder-only migration versions recorded by Work M15 are not rewritten. The hosted schema-only DDL, including function bodies, is still unavailable, so this procedure is the local candidate, not a certified copy of production. Hosted `menu_items.price` is text. The synthetic prerequisite that uses numeric is not a production change. The 34 hosted PUBLIC security-definer functions stay unchanged until a reviewed staging database exists and the owner approves a grant change.

The API role must finish with no select on non-restaurant tables and no execute on unrelated security-definer functions. `authenticated` keeps Inventory select and Ask NAC execute. A local order is not a hosted install.

## 5. Integration test

`src/restaurant/security/stagingJourney.test.js` runs one rolled-back visit on the local database: reservation, table assignment, seating, waiter item with guest allergy `sesame`, kitchen route through served, simulated card payment, cash-refund rejection, card refund, finalize, close, and rejection of a later item. PIN lockout, revoked staff, MFA, split tender, and cross-branch checks remain in the existing security suites, which passed with the full Jest run.

## 6. Remaining blockers

- No sanitized hosted schema-only dump, so staging cannot yet be proven identical to production.
- The 19/19 migration-history divergence is recorded and unresolved. Hosted history must not be rewritten.
- Guest-menu grants are not in the 13-file Work package. Hosted `menu_items` already has RLS. Do not replace it with the synthetic table.
- The 34 PUBLIC security-definer functions are flagged, not modified.
- Supabase organization plan and free-project slots are not verified.
- Staging Supabase Auth users do not exist. Do not copy production users.

## 7. Actions that need owner approval

1. Confirm whether the Supabase organization can hold another project at $0 or at about $10 per month.
2. Create the empty Supabase project and the private Netlify site.
3. Set only the variables in `staging/env.staging.example` on that site. Never set them on `nac-os` or `nacmenu`.
4. Approve the first staging deploy. That is a separate release from this commit.

## 8. Recipe consumption

Kitchen acceptance can post ingredient movements only when the server has both `NAC_STAGING=1` and `RESTAURANT_CONSUMPTION=staging`. Production does not set those. The recipe must be an approved snapshot for that catalogue item. A missing or unapproved recipe is reported as `recipe_not_approved` and posts nothing. A repeated accept uses the same idempotency key and does not change `restaurant_staging_stock` again. A cancellation writes a reversal against an existing opening balance. A missing opening balance records the movement and does not invent a zero. A financial refund does not restore stock. Nested preparations that are not approved stop the post. The local proof is `src/restaurant/inventory/kitchenConsumption.test.js`: two portions of the synthetic olives recipe deduct 0.2 kg olives and 0.04 kg cheese, food cost 280 halalas, and a 1.000 kg opening balance becomes 0.800 kg once. Full Jest after this change: 410 suites, 2958 passed, 1 todo. Build `local-1795808954832`.

## 9. Next step

Review this candidate. Do not create a paid Supabase project and do not deploy `nac-os-staging` until the owner approves the cost and the first staging deploy. Do not start a staff pilot from that deploy.
