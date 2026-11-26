# NAC OS 17.5 integration verification

Local branch `feature/nac-os-17-repair`, continued from `3546c168`. Nothing was pushed, deployed, or applied to hosted Supabase. Work’s checkout was not modified. Payments stay simulated.

## Work M14

Commit `6454bb7b5e3169de29d8d38ede1caf9b881aec6a` is not in this Git database and not on GitHub. `NAC_OS_M14_LOCAL_CHECKPOINT_EXCHANGE.md` was not in the accessible workspace. `Documents/Proposal` cannot be read from this environment.

The only verified exchange bundle on this machine is `/tmp/nac-m14-exchange-20261126`. Its manifest names Work M13 `65b6f1f1d79e6be6612d34b1e9258bbd1b433c06` and Cursor `fe10be521411ae8c391dac94cdbe9c167d21237b`, with prerequisite `5775530a`. That bundle was inspected in a disposable clone. It was not treated as M14 and it was not imported over this branch.

## Migration compatibility

| Order | Result |
| --- | --- |
| Cursor M17.5 sequence, 37 steps, disposable `nac_accept_m175` | `replay-ok`, then the database was dropped |
| Cursor M17.5 → Work M14 | Not run. Work M14 files are not available |
| Work M14 → Cursor M17.5 | Not run |
| Clean combined installation | Not run |

The restaurant functions from M17, including closed-session rejection, refund tender, payment identity, PIN revocation, and the new service-date rules, are installed by that 37-step replay.

## Privilege review

On `nac_journey` after M17, `nac_restaurant_api` can execute five non-restaurant functions. None were revoked.

| Function | Security definer | Why it is reachable | Proposed change |
| --- | --- | --- | --- |
| `nac_auth_email()` | yes | Baseline helper. Restaurant functions call it as the owner. | Keep execute for the API role. |
| `nac_normalize_branch_id(text)` | no | Branch checks in restaurant SQL. | Keep execute for the API role. |
| `nac_menu_staff_all_branches()` | yes | Menu scope helper. Restaurant SQL does not call it. | Later, revoke from the restaurant API role only, after a menu-path test. |
| `nac_menu_staff_branch()` | yes | Same menu helper. | Same proposed revoke. |
| `nac_menu_can_edit_branch(text)` | yes | Same menu helper. | Same proposed revoke. |

A previous combined rehearsal, before this checkpoint, recorded 16 security-definer functions granted through `public` once Ask NAC and inventory migrations were present:

`ask_nac_vault_can_read_file`, `ask_nac_vault_can_read_scope`, `ask_nac_vault_can_read_sensitivity`, `ask_nac_vault_can_upload`, `ask_nac_vault_department_allowed`, `ask_nac_vault_is_admin`, `ask_nac_vault_sensitivity_ceiling`, `inventory_audit_invoice_upload`, `inventory_rebuild_posted_invoice_costs`, `inventory_recalculate_recipe_costs`, `inventory_recipe_cost_component`, `nac_auth_email`, `nac_menu_can_edit_branch`, `nac_menu_staff_all_branches`, `nac_menu_staff_branch`, `nac_validate_foodics_ref_type`.

Those vault and inventory functions are not installed on `nac_journey`. The proposed later change is to revoke `public` execute on the definer functions and grant only the role that owns each caller. That change is not applied here.

## Restaurant defects

| Defect | Result | Fix | Test |
| --- | --- | --- | --- |
| Cross-date reservation reuse | Pass | An open booking is reused only when the service date matches. Two dates insert two reservations. | `serviceReliability.test.js` |
| Concurrent cover overbooking | Pass | Creates for one branch and date take a transaction lock. When every live table has verified seats, the party total cannot exceed that cap. Khobar currently has no verified seats, so the cap stays off until seats are published. | 53 concurrent creates against a temporary full-floor cap |
| Table capacity | Pass | A party larger than `verified_seats` raises `table_capacity`. A null seat count is not treated as zero. | Party of 8 on 4 verified seats |
| Future reservation blocking the current table | Pass | A booked or arrived reservation blocks a table only on the same service date. A seated party still occupies the table. The floor snapshot uses the branch business date. | A 2099-01-02 booking does not stop a 2099-01-01 assignment |
| Kitchen allergy visibility | Pass | A guest allergy is copied onto a new order item when the line does not already name it. | Item insert returns `sesame` |
| Unauthorized transfer and reservation edit | Pass | Table moves and reservation edits require a live host, supervisor, manager, or administrator grant. A waiter PIN cannot call them. Waiter ordering, kitchen status, and cashier payment paths are unchanged. | Waiter update raises `role_forbidden` |

## Authentication acceptance

Synthetic Supabase-compatible tokens were verified locally. Production authentication settings were not changed, and the hosted project was not called.

| Case | Result |
| --- | --- |
| Valid management token, `aal2`, issuer `https://synthetic.supabase.co/auth/v1` | Email verified. No role or branch is taken from the token. |
| Missing MFA, `aal1` or no enrolled secret | `mfaVerified` is false. Login reason is `mfa_not_enrolled`. |
| Forged secret | Verification fails. |
| Cross-branch header | `branch_forbidden` |
| Anonymous identity | No grant. `branch_forbidden`. Incident insert still requires a signed-in grant. |
| Valid staff PIN and revoked PIN | Covered by the M17 PIN tests, which still pass. |
| Revoked manager | Covered by the M17 discount test, which still passes. |

## Regression

Full Jest: 406 suites, 2950 passed, 1 todo. Optimized build `local-1795718809173`.

## Verdict

Isolated staging is not ready. A staff pilot is not ready. Production is not approved.

The blocker for a combined migration rehearsal is Work M14 itself: the commit and `NAC_OS_M14_LOCAL_CHECKPOINT_EXCHANGE.md` need to be readable in this environment before either order can be run.

## Security correction — API allowlist

`20261109211000_restaurant_dev_access.sql` granted `nac_restaurant_api` select on every existing public table and execute on every existing public function. That is why a Work-first rehearsal saw more non-restaurant objects than a Cursor-first rehearsal. Those two statements are removed. No default privilege grants future objects to this role.

`scripts/local-restaurant/phase619-api-allowlist.sql` revokes every public table, sequence, and function privilege from `nac_restaurant_api` only, then grants the restaurant allowlist plus `nac_auth_email()` and `nac_normalize_branch_id(text)`. The three `nac_menu_*` helpers stay executable by every existing role other than the restaurant API. Anonymous and authenticated roles do not receive restaurant payment execute. Management grants on unrelated objects are not revoked.

Disposable replay `nac_accept_m175c` printed `replay-ok` and was dropped.

## Combined acceptance

Archive `NAC_OS_WORK_M14_M15_CURSOR_HANDOFF_20261126_R3.zip` matches SHA-256 `5f1f98a51fae90298546f710a7aad024547e5de7c0cc028ab783af3d74da45e3`. All 36 files in `MANIFEST.sha256` match. Work M14 is `6454bb7b5e3169de29d8d38ede1caf9b881aec6a`. Work M15 is `b7bdfe985888fe09a68885483372a87cfbf8803a`. The SQL source inside the archive is `ba32e6b18974ba7659cae6c030d908dce61ac794`.

Both orders were applied on disposable PostgreSQL 17.11. `phase619-api-allowlist.sql` ran last in each order.

| Order | SQL | API non-restaurant tables | API unrelated security-definer functions |
| --- | --- | --- | --- |
| Cursor then Work | 73 files, no error | 0 | 0 |
| Work then Cursor | 73 files, no error | 0 | 0 |

`authenticated` can still select `inventory_movements` and execute `ask_nac_vault_is_admin()`. Anonymous and authenticated roles cannot execute `restaurant_record_simulated_payment`. Replaying the old blanket grant on the Work-first database exposed 60 non-restaurant tables; running the allowlist again returned that count to 0 and left the Inventory and Ask NAC grants in place.

On both databases, one synthetic visit passed reservation, seating, waiter item with guest allergy `sesame`, kitchen route through served, card payment, cash-refund rejection (`tender_mismatch`), two card refunds, paid close, closed-session rejection (`session_not_open`), PIN lock at five failures, revoked-PIN session lookup, and waiter reservation edit (`role_forbidden`).

The handoff’s 13 Work files do not include the full guest-menu grant set, so `authenticated` select on `menu_items` is false in both orders. That is the same result on both sides, not an order-specific failure. A hosted guest-menu schema was not part of this package.

Full Jest: 407 suites, 2951 passed, 1 todo. Build `local-1795723800437`. Staging candidate is this local checkpoint only. It was not deployed.
