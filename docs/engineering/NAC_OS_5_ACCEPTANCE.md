# NAC OS 5.0 acceptance register

Phase 5 workstreams are in isolated worktrees and are not accepted yet. A passing unit test or a rendered card is not acceptance.

| Workstream | Status | Evidence expected |
| --- | --- | --- |
| Security and toolchain | Implemented, automated tests passed, not independently accepted | Worktree `ee58940b`. Vite replaces Create React App. Production audit fell from 4 critical and 35 high to 1 critical and 7 high. `pdfjs-dist` 3.11.174 and `xlsx` 0.18.5 remain high. |
| Reservations and guest CRM | Implemented, automated tests passed, not independently accepted | Worktree `fe42f9b6`. Drag, conflict, duration, source, VIP, and a rolled-back synthetic merge are tested. The live board was not clicked. |
| POS, kitchen, expediter | Implemented, automated tests passed, not independently accepted | Worktree `a67868c5`. Repeats stage at the current price. Remake, transfer, collect, and deliver do not add a charge. The service journey was not clicked in the browser. |
| Commercial intelligence | Implemented, automated tests passed, not independently accepted | Worktree `98391a5e`. Synthetic collections are 270.00 SAR and are not recognized revenue. Live covers, turns, and outstanding stay blank. |
| Configuration and sandbox | Implemented, automated tests passed, not independently accepted | Worktree `1666d3ea`, integrated on `feature/nac-os-5-phase5`. Tax and currency stay locked. Sandbox tasks are not live tasks. |
| Independent acceptance | Not started | Browser, mobile, money, concurrency, branch isolation, public menu |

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
