# NAC OS 6.0 phase 0 — Security Fortress

Local security-hardening checkpoint on `feature/nac-os-4-guest`. Started from `9ba46bc7`.

This is not a production release, not commercial readiness, and not functional Grand Unification. Production Supabase, Foodics, SevenRooms, live payments, and public guest ordering were not changed. Guest ordering and guest payments remain off. Browser Fiftyfive and the earlier demonstration parties were not rewritten: 52 guests, 52 reservations, 49 payments, 423900 halalas, and reservation `6f5ecb94-67f5-4f4d-8a4c-0515a4cd1951` are still present.

## Decision

Local phase 0 is complete as a development foundation, with deferred high risks.

Production deployment stays blocked by the release gate below.

Functional Grand Unification was not started. `docs/engineering/NAC_GRAND_UNIFICATION_PLAN.md` is unchanged.

## 1. Security inventory

| Boundary | What it protects | Privileged component |
| --- | --- | --- |
| Browser | Public menu and admin UI. Receives only `REACT_APP_*` values. | No database password and no service-role key. |
| Local restaurant API `127.0.0.1:4197` | Staff sessions, guest tokens, simulated bills. | `nac_restaurant_api`, not superuser, RLS not bypassed. |
| Local database `nac_journey` | Branch-scoped restaurant rows. | Postgres superuser is used only by local admin scripts. |
| Production Supabase | NAC OS identity, menu, Ask NAC, reviews. | Not connected by this milestone. |
| Ask NAC vault | Staff-uploaded PDF, DOCX, and spreadsheets. | Parsers run in the staff application. They do not receive a database password. |
| Netlify | Hosts the built admin and menu. | Secrets stay in site environment variables. This milestone did not deploy. |

Sensitive assets: staff session token hashes, guest access token hashes, passkey public keys, simulated payment rows, guest profile notes, and owner switches. Card numbers are not stored. Simulated payments stay `test_mode`.

There is no tenant id. Branch id is the current isolation key. A client-supplied branch or role is ignored unless a matching staff grant exists.

## 2. Secret exposure

Scans ran on this machine only. `scripts/check-no-secrets.sh` covers 1824 tracked files and prints rule names, not values. It passed after the hosted example URL was marked as a placeholder. `scripts/security/redactedSecretScan.mjs` found no private keys, GitHub tokens, live payment keys, provider API keys, or service-role JWTs in tracked files. The three database-URL hits are the secret-scanner fixture, a local env interpolation, and `REPLACE` in `hosted.env.example`. History search for token and private-key shapes touched only `scripts/check-no-secrets.sh` and its test. History was not rewritten.

Untracked `.env` files were not uploaded and were not printed. Production credentials were not rotated.

The production build (`local-1795286827391`) has no `sourceMappingURL` and no `service_role` string. Vite does not emit source maps. The client bundle is allowed to contain the public Supabase anon key when that build variable is set. That key identifies the project. It is not a database password.

## 3. Vulnerability register

| ID | Severity | Component | Exploitability | Impact | Evidence | Remediation | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SF-1 | High | `restaurant_staff_grants` policy `restaurant_api_read` | API role could `select` every grant with no actor set. | Staff directory disclosure across branches. | Policy expression was `true` for `nac_restaurant_api` only. | Replaced with self-or-administrator read. Login uses `restaurant_lookup_staff_grants`. | Repaired locally. Negative test sees 0 rows with no actor and 0 other-staff rows as the Khobar waiter. |
| SF-2 | High | `restaurant_dev_sessions`, guest access, baskets, submissions, waiter drafts | Tables had RLS off, so a missed `branch_id` filter could scan them. | Session hashes and guest baskets readable across branches. | `relrowsecurity` was false before `phase60-security.sql`. | RLS forced on. Lookup functions return one token hash. | Repaired locally. API count of sessions is 0 until `nac.branch` is set. |
| SF-3 | High | `pdfjs-dist` 3.11.174 | Reachable when a staff member opens a PDF in Ask NAC vault. | Malicious PDF JavaScript. Audit severity high. | `npm ls --omit=dev` shows the package. Vite still warns that the library contains `eval`. | `getDocument` is called with `isEvalSupported: false`. Page cap 40. File cap 20 MB. | Mitigated at the call site. Upgrade not applied. Worker API changes in 4.x/5.x. |
| SF-4 | High | `xlsx` 0.18.5 | Reachable on vault spreadsheet upload and on export. | Prototype pollution and regular-expression denial of service. | Direct dependency. | Parse is wrapped in a prototype guard. Formula-like cells are stored as text. 20 MB cap. | Partial. No license-compatible maintained replacement was applied. |
| SF-5 | High | `@xmldom/xmldom` 0.8.13 and `underscore` 1.13.6 via `mammoth` | Reachable on DOCX upload. | XML name injection and deep-equality denial of service. | `mammoth@1.12.0` depends on both. | 20 MB cap. DOCX text extraction was not removed. | Deferred. No safe upgrade was proven against the current DOCX tests. |
| SF-6 | Medium | `restaurant_owner_settings`, `restaurant_passkeys` | API role can still read these tables. RLS is off. | Owner switches are booleans. Passkey rows hold public keys and credential ids, not passwords. | Catalog query after phase 60. | Not changed. Login and `/pilot-status` read them before a branch is set. | Deferred. A security-definer lookup is the next safe step. |
| SF-7 | Medium | Spreadsheet export writers | A staff member opens an export that contains text beginning with `=`. | Formula execution in Excel. | `exportEngine.js` and the cash-up writers still call `aoa_to_sheet` directly. | Ingestion path neutralizes formula text. Export writers were not all wrapped. | Deferred. Needs a workbook regression pass. |
| SF-8 | Medium | SPA content security policy | A script injection in the admin UI would run. | Session token in `sessionStorage` could be read. | `netlify.toml` now sends `nosniff` and a referrer policy. It does not send a CSP. | Not added. A strict policy would break the current inline boot and PDF worker until it is tested. | Deferred. |
| SF-9 | Low | Local demo password | Shared password on loopback only. Eight attempts per minute per email. | Not a production credential. | `passwordLoginLimited` covers `/login` only. | Unchanged. | Accepted for local demo. |
| SF-10 | Low | `tar` advisory | Not installed in the production tree. | No restaurant request reaches it. | `npm ls --omit=dev tar` returns nothing. `npm audit` still reports it from the lockfile. | Not force-fixed. | Not runtime reachable. |
| SF-11 | Low | `brace-expansion` and `@mapbox/node-pre-gyp` | Not in `npm ls --omit=dev`. | Audit noise. | Same audit. | Not force-fixed. | Not runtime reachable. |

`npm audit --omit=dev` at this checkpoint: 1 critical, 6 high, 2 moderate. The critical item is `tar`, and it is not in the production install tree.

## 4. Repairs in this checkpoint

- `scripts/local-restaurant/phase60-security.sql` applied to the local database only. It is step 19 in `staging/restaurant-migrations/order.json` with `appliedToProduction: false`.
- Login, passkey login, demo session issue, and Supabase session mapping read grants through `restaurant_lookup_staff_grants`.
- Session load uses `restaurant_lookup_dev_session`. Guest token load uses `restaurant_lookup_guest_access`. Basket writes set `nac.branch` from the token, not from the request body.
- API responses send `nosniff`, `no-store`, `DENY` framing, and `no-referrer`. The allow-listed browser origin remains `http://127.0.0.1:4196`.
- Staff QR markup is rendered only when it is an SVG without script, event handlers, or entities.
- Vault PDF parsing disables eval. Spreadsheet parsing guards `Object.prototype` and neutralizes formula text.

Verified after the API restart: health is local, production false, demo true. A Khobar manager demo session can read Khobar state. The same manager logging in with branch `riyadh` returns 403 `branch_forbidden`. A missing token returns 401 `sign_in_required`. `/pilot-status` still reports guest ordering and guest payments false.

## 5. Automated tests

| Test | What it proves |
| --- | --- |
| `src/restaurant/security/isolation.test.js` | API role is not superuser and does not bypass RLS. No staff directory without an actor. Waiter cannot see another person's grants. A Khobar bill id is invisible with branch `riyadh` and with branch `other-customer`. Direct `update` of `restaurant_bills` is permission denied (`42501`). Waiter refund raises `branch_forbidden` or `role_forbidden` and is rolled back. |
| `src/restaurant/security/financialControls.test.js` | Overpayment, idempotency, manager-only adjustments, refund cap, and finalized-bill rejection remain in `billingRounds.sql`. Real payment capture stays unauthorized. |
| `src/restaurant/security/documentBoundary.test.js` | 20 MB cap, PDF eval disabled, formula text quoting, prototype cleanup. |
| `src/restaurant/security/qrMarkup.test.js` | Script and `onload` SVG dropped. |
| `src/restaurant/security/apiHeaders.test.js` | Unknown origin is not reflected. |
| `src/restaurant/platform/permissions.test.js` | Waiter grant does not include `bill_read`. |
| `scripts/local-restaurant/staffGrant.test.mjs` | Client branch without a grant is `branch_forbidden`. |

Full Jest: 378 suites passed, 2884 tests passed, 1 todo. Build `local-1795286827391` succeeded. Vite still warns that `pdfjs-dist` contains `eval`.

## 6. Multi-tenant model

Do not provision tenants from this document.

| Identity | Rule |
| --- | --- |
| Tenant | Future customer account. No column exists yet. One tenant must not be selectable by another tenant's staff. |
| Restaurant group | Future owner of several branches. Not a substitute for the tenant. |
| Branch | Current enforced scope: `branch_id` plus `nac.branch`. Khobar, Riyadh, and Jeddah stay separate. |
| Staff | Email plus a grant row. The client role name is not authority. |
| Guest | HMAC token bound to one access row, table, and branch. 2 hour lifetime. |
| Storage, jobs, AI retrieval, audit, keys | Must carry the tenant id when it exists. Until then they carry `branch_id`. |
| Provisioning and deletion | Owner-approved later. Deletion must export first and must not run from an agent deploy. |

`restaurant_can` remains the local capability map: guest contact for host/manager/administrator, service write adds waiter, kitchen read for kitchen/manager/administrator, bill read for cashier/manager/administrator, layout write for manager/administrator. Discounts, voids, and complimentary items also require manager or administrator. Refunds require cashier, manager, or administrator and cannot exceed the original simulated payment.

## 7. AI controls

Ask NAC does not have a tool that posts a payment, refund, void, or grant. Vault text is untrusted data, not an instruction to change a bill. Financially consequential actions stay on the staff API and require an authorized human session. The model must not receive service-role credentials, database URLs, or another tenant's rows. Those rules are not yet a separate policy engine. They are the current code boundary plus this requirement.

## 8. Release security gate

A production deploy is blocked until every item below is true. An agent cannot approve its own deploy.

1. Owner approval for that specific deploy.
2. `scripts/check-no-secrets.sh` passes on the commit being built.
3. No service-role key, database URL, or provider token in the client bundle.
4. Production Supabase migration reviewed separately. `phase60-security.sql` is not that migration.
5. RLS enabled on every new restaurant table, with a negative test for a known other-branch id.
6. `nac_restaurant_api` equivalent is not superuser and does not bypass RLS.
7. PDF and spreadsheet upgrade, or a written owner acceptance of SF-3, SF-4, and SF-5.
8. CSP tested against the admin shell and the PDF worker, or a written owner acceptance of SF-8.
9. Guest ordering and guest payments still default off.
10. Backup restore rehearsed on a disposable database. Backups encrypted. Restore does not include local demo guests unless the owner asks.
11. Rollback is the previous Netlify deploy plus a forward migration. History is not rewritten to hide a secret. A leaked credential is rotated by the owner.
12. Dependency updates are reviewed. `npm audit fix --force` is not a release step.

Environments stay separate: this checkout and `nac_journey` are development. A future staging project must use its own Supabase project and its own Netlify site. Production remains the owner's existing sites. Demo `LOCAL_RESTAURANT_DEMO=1` must not be set there.

## 9. Recommendation

Proceed only to owner review of this gate. Do not start functional Grand Unification, production migration, or NAC OS 6.0 product work until the owner explicitly approves that transition.

The local restaurant and NAC OS codebases are still separate trust zones. Connecting them before SF-3, SF-4, SF-6, and the tenant id exist would mix staff documents and branch data under a weaker boundary than this checkpoint just closed.

## Outstanding items

| Item | Severity | Evidence |
| --- | --- | --- |
| PDF.js upgrade and worker retest | High | Audit high. Call site disables eval. Library still contains eval. |
| Spreadsheet library replacement or owner license decision | High | `xlsx@0.18.5`. No compatible maintained upgrade was applied. |
| DOCX parser upgrade | High | `xmldom` and `underscore` via mammoth. Size cap only. |
| RLS on owner settings and passkeys | Medium | Tables still have RLS off. |
| Export formula neutralization across every workbook writer | Medium | Ingestion path only. |
| Tested content security policy | Medium | `netlify.toml` has nosniff and referrer policy, not CSP. |
| Tenant id, tenant storage, and tenant AI retrieval | Medium | Architecture only. No schema. |
| Process-local login limit and shared local demo password | Low | Loopback demo only. |
| Lockfile `tar` advisory | Low | Not in the production dependency tree. |
