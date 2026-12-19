# Phase 4 security notes

The dependency count was not reduced. `npm audit --omit=dev` from phase 3 still stands: 4 critical and 35 high. No `npm audit fix --force` was run. `pdfjs-dist` 3.11.174, `xlsx` 0.18.5, and `react-scripts` 5.0.1 were not upgraded.

## Create React App replacement

Vite could replace `react-scripts` for the development server and the production bundle. That change also moves Jest, the public-path setup, and every dashboard import that assumes the current build. The same toolchain builds the live NAC dashboard, not only the restaurant demo. A half-finished Vite tree would not be a safe local checkpoint, so the replacement was not started. It remains a separate engineering milestone and a production release blocker.

Spreadsheet export should move off the vulnerable `xlsx` 0.18.5 line onto a maintained parser, with the cash-up and Foodics workbooks rechecked. PDF text extraction should move to a pdf.js release above 4.1.392, with the worker import rechecked. Neither swap was applied.

## Controls changed in this phase

- `/health` no longer returns request counters. It still answers without a staff token and reports only that the local process is up.
- New guest join codes already expire after 24 hours. Old rows with a null expiry still work. They were not rotated.
- An automation rule cannot be set to active. Sandbox runs write a sandbox row and do not create a live task or a payment.
- Guest merge is limited to a manager in the same branch. It retires the duplicate and does not rewrite payments.

## Controls that remain

- Owner actions still use the fixed email list.
- The local demo password is shared and is accepted only on loopback.
- There is no gateway rate limit. A process-local limit was not added because the staff screen polls continuously and a tight limit would lock the demo.
- Staff session rows already expire. A dedicated revoke button was not added.
- Critical and high dependency findings remain exploitable in the components that parse uploaded PDF and spreadsheet files, and in the development toolchain. They are production release blockers.
