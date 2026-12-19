# NAC OS 6.0 phase 0.2 — security integration

Local checkpoint on `feature/nac-os-4-guest`, continuing from `4c91bce7`.

Production was not deployed or migrated. Functional Grand Unification was not started.

## 1. Changes

`xlsx` 0.18.5 is no longer a dependency. Workbook generation uses ExcelJS. Drive ingestion reads workbooks through ExcelJS and does not execute macros. Sheet names, column order, numeric values, and explicit trusted formulas are preserved. Untrusted text that begins with `=`, `+`, `-`, or `@` is stored as text.

A service PIN can open the restaurant service API. The session audience is `service`. `loadSession` accepts that token for `/state` and `/act`. Management actions return `management_session_required`. A waiter PIN cannot take a payment or a kitchen action. The service screen has a PIN form for employee, PIN, and device secret. A service session cannot switch role from the desk.

Password-only `/login` and `/demo-session` run only when `LOCAL_RESTAURANT_DEMO=1` and the process is not a production build, not Netlify, and not Supabase auth mode. `/management/login` still requires a second factor. A code from two minutes earlier is rejected.

Service identity rows can carry a tenant id. Row security hides a Khobar pin that belongs to another tenant. Existing bills were not rewritten. Khobar, Riyadh, and Jeddah are mapped to the local tenant `nac-local` only in the new map table.

The content security policy is enforced by the Vite development server only. `netlify.toml` stays report-only. Neither policy allows `unsafe-eval` or `unsafe-inline`.

## 2. Dependency audit

`npm ls --omit=dev` no longer lists `xlsx`. Production audit: 0 critical, 1 high. The remaining high advisory is `brace-expansion` 1.1.14 through ExcelJS `archiver`. Upload names are not passed to `glob`.

## 3. Staff PIN demonstration

A synthetic waiter was enrolled on the loopback API, signed in with a device bound to Khobar, and received audience `service`, role `waiter`, MFA false. `/state` succeeded for that token. `setOwnerControls` returned `management_session_required`. The synthetic pin, session, device, and audit row were deleted afterward.

## 4. Management MFA

| Case | Result |
| --- | --- |
| Production `NODE_ENV`, Netlify, or Supabase mode with the demo flag set | Demo fixture stays off. `/login` returns `mfa_required`. |
| Local development with the demo flag | Password login still works. This is the gated fixture. |
| Missing MFA secret | `mfa_not_enrolled` |
| Wrong code | `mfa_failed` |
| Code from 120 seconds earlier | `mfa_failed` |
| Matching code | Management audience, MFA verified |
| Service manager calling owner controls | `management_session_required` |
| Revoked service token | `session_not_active` |

## 5. Tenant isolation

With `nac.branch=khobar` and `nac.tenant=tenant-alpha`, a pin stored for `tenant-beta` on the same branch is not returned. The test rolls back. Historical bill rows were not given a tenant column.

## 6. CSP

The enforcing policy is installed only by the Vite `serve` middleware. It adds the development websocket to `connect-src`. Production headers remain `Content-Security-Policy-Report-Only`. The already running dev server does not pick up the middleware until the next start.

## 7. Regression

Full Jest before the Drive macro comment: 2895 passed, 1 failed. That failure expected the old `bookVBA: false` parser option. The source now states that ExcelJS does not execute macros, and the Drive suite passed on rerun: 48 tests. Build `local-1795290661485` succeeded. The client bundle no longer contains an `xlsx` chunk.

## 8. Remaining blockers

1. `brace-expansion` 1.1.14 remains installed through ExcelJS. It is not on the upload path.
2. Financial tables are still isolated by branch, not by tenant id.
3. A Khobar service PIN uses the existing local demo grant email so current SQL permission checks keep working. Another branch has no such grant, so a PIN there cannot act until a grant exists.
4. Production Supabase login was not replaced. The local password route is the only bypass, and it is off in a production process.
5. CSP enforcement is local-dev only until a report-only pass is reviewed on the admin shell, service screen, guest menu, and PDF text path.

## 9. Closure after b9470e53

PIN enrollment and login now take the tenant from `restaurant_branch_tenants`. The client cannot supply a tenant id.

A service PIN no longer borrows a demo mailbox. Enrollment creates a staff grant for that employee, branch, and grant role. `restaurant_can` allows food runner, barista, and supervisor only for the service capabilities those roles need. Layout changes stay with manager and administrator. The desk demo login still uses the separate development accounts.

Full Jest after that change: 386 suites passed, 2898 tests passed, 1 todo.

Navigation uses ripgrep plus `docs/engineering/REPOSITORY_MAP.md`. Aider, ast-grep, Serena, and GitNexus were not installed. None of those extra tools were required, and they were not cleared to send source off the machine. Cursor does not expose token counts for this session, so no token-saving figure is stated. A local timing sample listed 1050 JS files in 0.010 seconds and found `seatParty` in 11 files in 0.047 seconds.

## 10. Checkpoint

Later local commits record the tenant correction and this closure. They were not pushed.
