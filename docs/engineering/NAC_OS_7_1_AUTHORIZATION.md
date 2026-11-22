# NAC OS 7.1 authorization

Local only. Continues from `2ee479e0`. Work’s checkout was not modified.

## Drawer branch

`restaurant_record_drawer_entry` no longer selects a grant with `limit 1`. The branch is `nac.branch`, set by the server session. A missing branch raises `branch_required`. The session tenant must match `restaurant_branch_tenant`. A refund whose payment belongs to another branch or tenant is rejected. Host, waiter, kitchen, and cleaner grants cannot write the drawer. Cashier, manager, and administrator can. A second branch grant is not consulted.

More than one open shift on that branch raises `shift_ambiguous` instead of choosing an unordered row.

## Privileged functions

These remain `security definer`, owned by `postgres`, with `search_path` set to `public`. Execute is granted to `nac_restaurant_api` and revoked from `public`. Ownership was not changed. A definer function has to read grants and write financial rows that the API role cannot update directly. The authorization is the explicit branch, tenant, and role checks inside the function, not the owner name.

| Function | Why it stays definer |
| --- | --- |
| `restaurant_record_simulated_payment` | Locks the bill and inserts a `test_mode` payment after branch and tenant checks |
| `restaurant_record_drawer_entry` | Inserts refunds and drawer events after the session branch check |
| `restaurant_reverse_drawer_entry` | Inserts a reversal without updating the original row |
| `restaurant_can` | Reads grants for the signed-in email |
| `restaurant_branch_tenant` | Reads the branch map without granting the API role table access |

## Production readiness

`PRODUCTION_ENFORCED_POLICY` is still the report-only policy. It has no `unsafe-inline` and no `unsafe-eval`. `netlify.toml` was not changed. It has no deploy-preview context. The ignore script builds runtime changes on whatever branch the site is configured to publish. That branch setting stays with the owner.

Moderate advisories remain through ExcelJS: DOMPurify, fflate, and uuid. Forcing those upgrades was not done.

## Work integration

Work must send financial actions only through the restaurant API session. It must not choose a branch from the grant table. Simulated drawer rows stay `test_mode` and are not recognized revenue.
