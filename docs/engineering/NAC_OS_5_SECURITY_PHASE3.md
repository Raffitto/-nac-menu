# Phase 3 security notes

`npm audit --omit=dev` on 18 November 2026 reported 4 critical and 35 high findings. The count is not a clearance. No package was force-upgraded.

## Direct packages

| Package | Installed | Advisory | Runtime |
| --- | --- | --- | --- |
| pdfjs-dist | 3.11.174 | High. Arbitrary JavaScript when a malicious PDF is opened. Patched line in the advisory is above 4.1.392. | Used when Company Knowledge extracts text from an uploaded PDF. A staff member must open that file. It is not on the public menu. Moving to 4.x changes the worker API and was not done in this phase. |
| xlsx | 0.18.5 | High. Prototype pollution and a regular-expression denial of service. The advisory range is every 0.18.x release on npm. | Used by Foodics workbook import and report export. A crafted spreadsheet can reach it. The maintained replacement is the SheetJS community build outside the vulnerable npm line. That swap can change workbook output and was isolated, not applied. |
| react-scripts | 5.0.1 | High, through the Create React App toolchain. | The production browser bundle does not run webpack-dev-server. The critical findings below sit in that toolchain. |

## Critical findings pulled in by the toolchain

- `proxy-addr` 1.1.0–2.0.7, IP spoofing through a mapped IPv6 trust subnet. It arrives with the development server.
- `shell-quote` at or below 1.8.4, newline escaping and a parse denial of service. It arrives through Jest.
- `tar` at or below 7.5.20, path traversal on archive extraction. It arrives through `@mapbox/node-pre-gyp`.
- `websocket-driver` at or below 0.7.4, compression and length-header issues. It arrives through the development socket stack.

Replacing `react-scripts` is a build-system change. It was not mixed into this operations phase. These four remain production release blockers until that upgrade is tested on its own.

## Guest join codes

New seated guest checkouts store `join_code_expires_at` 24 hours ahead. The lookup ignores a code after that time. Existing rows have no expiry and still match their stored hash. Historical 8-character codes cannot be lengthened in place. Rotation means issuing a new code and replacing the hash. That was not done to current demo checkouts.

## Authorization boundaries that remain

Owner actions still use the fixed `OWNER_EMAILS` list. The local demo password is shared. `/health` answers without a staff token and includes request counters. It does not include guest records or secrets. None of these were widened. Closing `/health` or replacing the owner list needs an owner decision because monitors and the local desk depend on the current behavior.
