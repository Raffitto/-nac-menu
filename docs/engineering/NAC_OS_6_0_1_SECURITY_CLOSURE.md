# NAC OS 6.0 phase 0.1 — security closure

Local checkpoint on `feature/nac-os-4-guest`, continuing from `69b728ec`.

Production deployment stays blocked. Functional Grand Unification was not started. Production Supabase was not modified, deployed, or migrated. No real employee PINs were created. Guest ordering stays off.

## Decision

Preventable document and authentication weaknesses that had a license-compatible fix were closed locally.

`xlsx` 0.18.5 is still a blocker. It is not fixed. Input limits and formula quoting do not close the prototype-pollution and ReDoS advisories.

## 1. Dependency and licensing

| Package | Decision | License | Reach |
| --- | --- | --- | --- |
| `pdfjs-dist` 3.11.174 | Replaced with 4.10.38 | Apache-2.0 | Staff vault PDF text, Food Bible repair scripts, Drive ingestion source. Worker is disabled. `isEvalSupported` stays false. The production build no longer warns that `pdf.js` uses `eval`. |
| `mammoth` 1.12.0 | Removed | BSD-2-Clause | Was the only importer of `@xmldom/xmldom` and `underscore`. |
| `@xmldom/xmldom` 0.8.13 | Removed with mammoth | MIT | No remaining production import. |
| `underscore` 1.13.6 | Removed with mammoth | MIT | No remaining production import. |
| `jszip` 3.10.1 | Added for DOCX zip reading | MIT | Vault uploads and the Drive ingestion source. |
| `exceljs` 4.4.0 | Added for untrusted workbook reads | MIT | Vault, Foodics upload, and review-tracking reads. |
| `xlsx` 0.18.5 | Kept for synchronous workbook generation | Apache-2.0 | Cash-up, review, and executive exports. npm has no newer release. SheetJS Pro was not adopted. |
| `brace-expansion` 1.1.14 | Not replaced | MIT | Pulled in by ExcelJS `archiver`. Our read path does not pass file names to `glob`. |

`npm audit --omit=dev` after this change: 0 critical, 2 high (`xlsx`, `brace-expansion`), 4 moderate. `tar` is not in the production install tree.

## 2. What changed

Untrusted spreadsheet reads go through ExcelJS with a 20 MB cap, 5,000 rows, and 200 columns. Formula results that are numbers stay numbers. Formula text that has no result is stored as text and cannot start with `=`.

Workbook generation still uses `xlsx`, after a writer patch. A string such as `=HYPERLINK(...)` is written as text with a leading apostrophe. A real number, including a negative number, stays numeric. An explicit `trustedFormula("SUM(A1:A1)")` is the only way to write a formula.

CSV export uses the same rule, which is the case Excel actually executes on open.

DOCX text is read from `word/document.xml` inside the zip. A file that declares a DOCTYPE or entity is refused. Mammoth is not loaded.

The admin shell, restaurant service screen, and guest menu share one document. The inline boot script moved to `/shell-boot.js`. The content security policy is report-only, has no `unsafe-eval` and no `unsafe-inline`, and allows the local API, Supabase, and Google Places. It is not enforced yet, so a missed source cannot take the app down. The same policy is in `index.html` and `netlify.toml`.

Service PIN login is a separate loopback route, `/service/pin/login`. It checks a device secret, a scrypt hash, five failures, and a 15-minute lock. The session audience is `service`. A manager PIN does not satisfy `managementGate`. Management login is `/management/login` and refuses a password that has no enrolled second factor. No PIN is written to the audit row. No default PIN is inserted. Revocation uses `restaurant_revoke_service_session`.

Tenant checks treat branch id as not sufficient. `tenant-alpha` / `khobar` cannot read `tenant-beta` / `khobar`. Storage keys, jobs, retrieval filters, and audit events require a tenant id. No production rows were migrated.

## 3. Negative tests

| Test | Result |
| --- | --- |
| Five bad PINs then the correct PIN | `pin_locked`. The response JSON does not contain the PIN. |
| Device registered to Riyadh used against Khobar | `device_forbidden`. |
| Service manager session | `management_session_required`. |
| Revoked service token | `session_not_active`. |
| Management password without MFA | `mfa_not_enrolled`. Wrong code | `mfa_failed`. Matching code | `audience: management`. |
| Same branch name, other tenant | `tenant_forbidden`. |
| DOCX entity declaration | `docx_entities_refused`. |
| Workbook cell `=1+1` | Sheet cell type `s`, no formula record. Number `-5` stays numeric. |
| ExcelJS formula `1+1` with result 2 | Read back as `2`. A formula string is not returned with a leading `=`. |
| API role cross-branch bill read | Still 0 rows. Direct bill update still `42501`. |
| Full Jest | 384 suites passed, 2892 tests passed, 1 todo, before the Drive source assertion was updated. That updated assertion passed on rerun. |
| Build | `local-1795289309572`. No `pdf.js` eval warning. |

Independent review of the security surface, separate from the implementation, confirmed the PIN tests, the device-to-branch check, and the browser DOCX and spreadsheet boundaries. It also recorded gaps that this checkpoint leaves open:

- The existing local `/login` still issues a staff session without the new MFA step. That path is the loopback demo. It is not the management MFA route, and it was not removed.
- A service PIN token is stored and can be revoked, and `loadSession` does not accept it. The token therefore cannot call `/act`. That blocks privilege escalation. It also means a PIN does not yet operate the service API.
- A manager-floor PIN carries `role: "manager"` and `audience: "service"`. Any future caller must check the audience, not the role name.
- `xlsx` remains reachable in workbook writers and in the Drive ingestion source. The review's note that Drive ingestion still loads mammoth was overtaken by the zip extractor in this same checkpoint.

## 4. Updated vulnerability register

| ID | Severity | Status |
| --- | --- | --- |
| SF-3 PDF.js arbitrary JavaScript | High | Closed in the app by upgrading to 4.10.38 and disabling the worker. Drive ingestion source now points at the same version. It has not been deployed. |
| SF-4 `xlsx` prototype pollution and ReDoS | High | Open. Reads in the app moved to ExcelJS. Writes still ship `xlsx` 0.18.5. Drive ingestion source still imports `npm:xlsx@0.18.5`. No Apache-licensed fixed release exists on npm. |
| SF-5 mammoth, xmldom, underscore | High | Closed in the dependency tree. DOCX uses zip text extraction and refuses entity declarations. |
| SF-7 formula injection | Medium | Closed for the shared writer and CSV export. |
| SF-8 content security policy | Medium | Report-only policy is in the shell. Enforcement is not turned on. |
| SF-12 ExcelJS `brace-expansion` 1.1.14 | High advisory, low reach | Open. The vulnerable module is installed through `archiver`. Upload names are not passed to `glob`. |
| PIN and tenant gaps from phase 0 | Medium | Local contracts and loopback routes exist. They are not production authentication. |

## 5. Remaining blockers

1. Remove `xlsx` from workbook generation and from `supabase/functions/_shared/vaultDriveIngestion.ts`, or get owner approval for a licensed replacement. Until then the advisory stays open.
2. Enforce the content security policy only after a report-only pass on the admin shell, service screen, guest menu, and PDF text path.
3. Do not point PIN login at a public host. The route is loopback and demo-gated. Production needs enrolled devices, per-employee pins, and MFA secrets outside this repository.
4. Tenant id is a contract only. There is no production column and no data migration.

## 6. Authentication and tenant shape

Service staff, including a manager on the floor, authenticate with an individual six-digit PIN on a registered device. That session cannot open management OS.

Management OS stays on email authentication plus a second factor. The local route refuses to complete without a matching time-based code. The factor secret is an environment value for synthetic use. It is not a production enrollment.

Identity order for the later commercial model is tenant, then restaurant group, then branch, then employee, guest, or session. NAC branch ids remain. They do not by themselves isolate one customer from another.
