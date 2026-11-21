# NAC Grand Unification handover

This package describes the local restaurant platform on `feature/nac-os-4-guest`. It does not merge that branch, the production NAC OS, or ChatGPT Work. The owner is the only release approver.

An engineer can continue from the git checkpoint and the files named here. Chat history is not required.

## Checkpoints

| Milestone | Commit | Branch |
| --- | --- | --- |
| Connected guest QR | `5b28afc7` | `feature/nac-os-4-guest` |
| One open bill, several payments | `c9ca63f5` | `feature/nac-os-4-guest` |
| Billing rounds | `19d2cde88784eceb745fc7b081c7d6767fd82b4c` | `feature/nac-os-4-guest` |
| Service intelligence | `63c2dbcf435c607ccd185377c80b8e8a62a33ae5` | `feature/nac-os-4-guest` |
| Operational automation | `87a503c96ad831bf63de7106c94b8592bfd7cf0e` | `feature/nac-os-4-guest` |
| Infrastructure readiness | `6ef3faf08f2c36d3e55a95ad21835f0787e0b70a` | `feature/nac-os-4-guest` |
| Competitive advantage, phase 1 | `0dabf3abf6c17544d807c2f44be5648c8889dea8` | `feature/nac-os-4-guest` |
| Competitive advantage, phase 2 | `d4be569a2c741d736af74fce63f788e579699bad` | `feature/nac-os-4-guest` |
| Professional operations, phase 3 | `483165737bd1c41270de0fff4960506d87bc658e` | `feature/nac-os-4-guest` |
| Enterprise quality, phase 4 | `addecbb39dc3974a0da835b0de04d54ca80002b9` | `feature/nac-os-4-guest` |
| NAC OS 5.0 integration | the commit that adds `docs/engineering/NAC_OS_5_FINAL.md` | `feature/nac-os-4-guest` |

Production `main` was not moved. ChatGPT Work was not present in this checkout. Its repository, branch, and migrations are still missing.

## Feature inventory

- Public guest menu, unchanged in appearance. Ordering from a table QR stays off.
- Local floor, reservations, seating, combined tables, waiter drafts, kitchen status, cashier bills.
- Billing rounds, integer halalas, inclusive VAT, immutable finalized snapshots, simulated payments, refunds, drawer, shifts.
- Staff duties, sections, tasks, notifications, and live events.
- Service alerts, escalation, timelines, and manager performance without a score.
- Server-side service monitor with a silent first baseline.
- Recorded courses. Notes are not backfilled.
- Table turnover. Automatic cleaning is off.
- Inactive checklist templates and shift handover.
- Push subscription registry. Nothing is sent to a browser push service.
- Feature flags. Production default is off. Khobar demo overrides are explicit rows.

## Architecture

`docs/engineering/NAC_OS_4_5_ARCHITECTURE.md` records the Mac, Docker, Postgres, local API, synthetic auth, and which jobs need a persistent process.

The website can stay on Netlify. The database, after review, can stay on Supabase. The service monitor cannot reliably live inside an ordinary serverless request.

## Database

Local SQL stays in `scripts/local-restaurant/`. The proposed apply order is `staging/restaurant-migrations/order.json`. Do not copy those files into `supabase/migrations` until review.

Do not import synthetic guests, employees, payments, or demo reservations.

Finalized financial rows are immutable. A missing measurement stays missing. Zero is used only when the database recorded zero.

## API

Local base `http://127.0.0.1:4197`.

- `/state`, `/act` for the service shell.
- `/connected/inbox`, `/connected/tasks`, `/connected/signal`, `/events`.
- `/connected/intelligence` for alerts, monitor, checklists, handover, flags, and push registration.
- `/guest/self/*` only while `LOCAL_RESTAURANT_DEMO=1` and hosted Supabase auth is not the mode.

A successful order or payment is returned only after the server commits it.

## Authentication

Local demo: `LOCAL_RESTAURANT_DEMO=1` and synthetic bearer sessions. These are not production users.

Hosted design: Supabase access token, then `restaurant_staff_grants` for email, role, and branch. The browser does not choose the branch. This design is documented in `docs/engineering/restaurant-hosted-api.md` and has not been deployed.

Passkeys are a localhost option and are refused in hosted mode.

## Permissions

`src/restaurant/platform/permissions.js` is the registry.

Postgres `restaurant_can` enforces grant capabilities: guest contact, service write, kitchen read, bill read, and layout write. Bill read is cashier, manager, or administrator. A waiter grant does not record a payment.

Duties are separate and can stack. A person can be both waiter and manager. Monitor changes, checklist configuration, and a no-clean release require the manager duty in the same branch. The API checks the duty before writing. A hidden button is not the control.

Branch isolation uses `nac.branch` and row-level security for the API role. The API role is not superuser and does not bypass RLS. The local proof scripts use the `postgres` role inside a transaction that rolls back. Those proofs are not the production access path.

## Feature flags

`src/restaurant/platform/featureFlags.js` lists every module. Each production default is false. `restaurant_feature_flags` stores a branch override. Khobar currently enables the staff modules that the demo already uses and leaves guest ordering, guest payments, background push, automatic cleaning, and mandatory checklists off.

## Dependencies and licenses

No package was added in 4.5. Earlier local work added `qrcode` 1.5.4, MIT. The research register is `docs/engineering/NAC_OS_4_RESEARCH.md`. Node timers and Postgres advisory locks are used instead of a job library. `web-push` was not installed.

## Known limitations

- Historical kitchen notes are not recorded courses.
- The service monitor's first run is silent. Later runs notify only for conditions that start after the baseline.
- Checklist photo bytes are not stored. No checklist is mandatory.
- Web Push is not delivered to a phone.
- Automatic cleaning is off.
- ChatGPT Work is absent.
- Foodics is not live.
- Production HACCP and staff tasks are not replaced.
- A full Jest run with many workers stalled once while the dev server and API were also running. The stall was not a failed assertion. A later run with four workers passed. See the 4.5 verification note in the commit message and `docs/engineering/NAC_OS_4_5_ARCHITECTURE.md` does not hide it; the verification report is the commit handover.
- `pg_dump` is not installed on the Mac. Backup uses `pg_dump` inside the Docker container that publishes `LOCAL_DB_PORT`.

## Integration risks

- Applying local functions over production functions can change bill identity and VAT snapshots.
- One session with several finalized rounds breaks a screen that assumes a single `bill:{session}`.
- Guest self-ordering on a hosted deploy is a production change. The local demo flag is not that approval.
- Occupied local parties must not be reset or copied into production.
- Manager notification lists include branch events. A non-manager list is limited to that person's rows.

## Proposed sequence

1. Obtain the ChatGPT Work repository, branch, checkpoint, and migrations. Stop if they are missing.
2. Review `staging/restaurant-migrations` against the production schema on a disposable database.
3. Map local grant roles and duties onto production grants. Do not collapse them.
4. Choose one staff home. Keep the public menu unchanged.
5. Promote sessions and bills only after the VAT and billing-round tests pass on that disposable database.
6. Leave Foodics, live payments, public QR, and the service monitor off until a separate approval.
7. Run one production deploy only after that approval. This package does not deploy.

## Testing

- Focused tests: `src/restaurant/platform/permissions.test.js` and `featureFlags.test.js`.
- Full regression: `CI=true npm test -- --watchAll=false`.
- Production build: `CI=true npm run build`.
- Local proofs that roll back: `serviceCheck.mjs`, `serviceAutomationCheck.mjs`.
- Backup: `scripts/local-restaurant/backup.mjs`. It restores into `nac_restaurant_restore_45` and drops only that database.

## Rollback

- Check out the previous local commit. Production `main` is unchanged.
- Restore a database backup into a new database name. Do not drop `nac_reservations_dev` or the production database.
- Unset hosted restaurant flags. The public menu does not require the restaurant function while guest ordering is off.

## Security review

An independent review of `scripts/local-restaurant` and `src/restaurant` is recorded as [Security Review](f0f52c2a-1236-4422-8b33-b4198a4c6cf8). It did not contact production.

Fixed in this milestone:

- Staff actions use the signed-in branch and role. They no longer take the first grant for that email.
- Passwordless demo sessions stay on loopback. Turning on LAN mode does not issue them.
- Browser CORS is limited to loopback origins unless LAN mode is on, and then only to private-network origins.

Still open, and acceptable only on the local demo:

- One shared development password can sign in as any synthetic staff email. Hosted mode refuses that password.
- Join codes are shortened before hashing.
- Owner controls use a fixed email list.
- Health and pilot status are unauthenticated and contain no guest names.
- `npm audit --omit=dev` reported 4 critical and 35 high advisories. The direct application packages in that set are `pdfjs-dist`, `react-scripts`, and `xlsx`. They come from the existing admin app. This milestone did not add a package and did not upgrade those libraries.

## NAC OS 5.0 phase 1

`docs/engineering/NAC_OS_5_COMPETITIVE_REGISTER.md` records what was verified from public competitor pages and what NAC has not built. `docs/engineering/nac-os-5.0-inventory.json` marks each new module as partial, logic-only, or preview-only.

The waiter POS can rank a search, show recent items on the open check, assign a line to a seat or the whole table, and keep a held line off the send. Guest profile rules hide management notes from waiters. Revenue, forecast, pairing, and automation helpers refuse missing evidence and refuse financial actions. They are not yet workspaces.

Dependency advisories from `npm audit` and the shortened guest join code remain production release blockers. They were not force-upgraded in this phase.

## Missing from other streams

- ChatGPT Work repository URL, branch, commit, file tree, and SQL.
- Confirmation of the production Supabase project. This work did not connect to it.
- Whether ChatGPT Work copied an external POS or ERP.
- The owner's current Netlify and Supabase invoices. Capacity was not read from those accounts.
