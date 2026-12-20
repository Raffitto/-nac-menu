# NAC OS 5.0 acceptance register

Phase 5 is integrated and is not a commercial release. A passing unit test or a rendered card is not full acceptance.

| Workstream | Status | Evidence |
| --- | --- | --- |
| Security and toolchain | Automated tests passed. Browser session on the old token was rejected. Fresh login, revoke, wrong password, and cross-branch login were checked. | Audit is 1 critical and 6 high. `tar` is not installed. `pdfjs-dist` and `xlsx` stay high. Vite build `local-1795277340847`. |
| Reservations and guest CRM | Automated tests passed. Not browser-accepted on the live floor. | Duration, source, conflict, and merge tests exist. No existing reservation was moved. |
| POS, kitchen, expediter | Automated tests passed. Not browser-accepted as a full party journey. | A price-changing expedite or transfer is rolled back. |
| Commercial intelligence | Workspace rendered. Live totals were not loaded with the stored browser token. | Synthetic fixture remains in the unit test. Service periods are not configured, so the filter says all recorded times. |
| Configuration and sandbox | Workspace rendered. Nothing was saved. | Name, currency, and tax show locked. Settings, periods, and sandbox rows stayed at zero. |
| Public menu | Browser verified | Dinner and Mains opened. Truffle Burger showed 79 SAR. |
| Independent party journey | Not accepted | Scenarios A through D and F were not executed against new synthetic parties in the browser. |

## Phase 4 register

A feature is complete only when the screen, the saved record, the authorization check, the validation, the empty state, and a test all exist. A card or a note is not complete.

This register is the phase 4 status. It does not claim production release.

| Area | Status | Evidence | What is still missing |
| --- | --- | --- | --- |
| Reservation time change | Partial | `changeReservation` saves time and duration and writes `restaurant_reservation_changes`. A move without a saved duration is refused. A saved overlap is refused. | The reception screen does not yet drag a reservation. Existing rows have no duration, so they cannot be moved until a manager records one. |
| Verified capacity | Partial | `setVerifiedSeats` stores an explicit integer and does not copy the operational estimate. | No Khobar table was given a verified seat count. Utilization still cannot be called surveyed. |
| Named service periods | Not configured | The table exists and is empty. | No period editor was saved, because the current NAC configuration must stay unchanged. |
| Reservation source | Not recorded | The column exists. Every current row is null. | No source has been entered. |
| VIP arrival | Partial | The pacing board says when an arrived guest is marked VIP. | It is not a separate arrival banner with a sound or a task. |
| Kitchen collect and deliver | Partial | Ready items can be marked collected once. Delivery then uses the existing served transition and does not add a charge. A second collection is refused. | The expediter was not clicked against a live ticket in the browser, so demo tickets were not moved. Recall returns an uncollected ticket to queued. |
| Remake and cancellation | Existing | A remake row is zero. Cancellation of a priced item stays on the cashier path. | The expediter does not run the cashier void. |
| Revenue date filter | Partial | Commercial totals and payment hours accept a from/to date. Item sales and collections stay separate. | There is no chart library, no service-period filter, and no drill-down to a bill. |
| Category and channel | Partial | New waiter lines store `channel_name` as `waiter_pos` and a category only when the catalogue item has one. | Existing lines were not backfilled. Category performance of old checks is unavailable. |
| Average check, spend per guest, turnover | Not calculated | The card says why. | Covers are not joined to item sales, and completed turn times are not recorded. |
| Guest profile fields | Partial | Search, history, allergies, and service-recovery text save for a host. | The directory is still a list on the staff home, not a full editor. |
| Guest merge | Partial | A manager merge moves reservations to the keeper, retires the duplicate, and writes an audit row. Payments are not rewritten. | It was proved by the decision test and the SQL. No demo guest was merged. |
| Repeat at a new price | Partial | The waiter is told both prices and must press “Add at the current price”. The line is not sent. | Whole-check and previous-visit reorder are not a single action. |
| Item transfer | Existing | The cashier can move an item between open rounds. | The waiter does not have that control. |
| Restaurant settings | Partial | Brand, currency, and tax writes are refused. Allowed keys are not saved during this NAC phase. | Logo, language, and timezone are not applied to the interface. |
| Autopilot | Partial | A rule cannot become active. Sandbox execution writes only `restaurant_automation_sandbox` and creates no live task. | No synthetic notification was delivered to a device. |
| Security advisories | Blocked | See `NAC_OS_5_SECURITY_PHASE3.md` and `NAC_OS_5_SECURITY_PHASE4.md`. | Critical and high dependency findings are unresolved. |
| Onboarding templates | Documented | `NAC_OS_5_ONBOARDING.md` | No tenant can be created from a template yet. |

Production release remains blocked by the dependency advisories, the unfinished workspaces above, and the owner’s release approval.
