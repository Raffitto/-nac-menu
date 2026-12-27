# Commercial architecture readiness

NAC Hospitality OS is the first live deployment of a restaurant operations platform. This note records what is configurable today, which source contracts the product already honours, and which tenancy limits remain. It does not authorize billing, external customer signup, or a production tenancy change.

## Brand and configuration

Reusable management modules should read identity from `src/config/brandConfig.js`:

- Product name, logos, currency, timezone, VAT rate
- Colour tokens (`#30484e`, `#8f7a57`, `#f9f9f7`)
- Typography (Josefin Sans display, Segoe UI body)
- Branch labels for Khobar, Laysen Valley, Jeddah, and Hettin
- Reporting windows: Sunday–Saturday management week and Sunday–Saturday departmental workbooks

`src/config/brandingConfig.js` and `src/config/companyConfig.js` remain the lower-level NAC defaults. Guest menus keep their existing brand presentation.

A future restaurant organization should be able to change name, logo, colours, VAT, and branch labels without rewriting Overview, Finance, Weekly Reports, or Print Center.

## Data connectors and source contracts

| Domain | Authoritative source | Contract |
| --- | --- | --- |
| Sales, orders, covers | `commerce_orders` with `status = 'completed'` | Ex-VAT = `net_sales / 1.15`. Gross = `net_sales`. VAT = `net_sales - exVat`. Open orders stay excluded and are tracked separately. |
| Freshness | `commerce_dataset_freshness`, `foodics_sync_state` | `data_through` / `last_success_date` are the coverage anchors. |
| Menu engineering | `foodics_normalized_observations` (`menu_engineering`) | Current observations only. Missing class stays unclassified. |
| Cash-Up | `commerce_reconciliation` | Cash-Up and Foodics stay separate. Variance is not silently averaged into revenue. |
| Reviews | `google_review_snapshots`, `review_events`, `review_portal_staff` | Rating and counts stay Unavailable when snapshots are missing. |
| Drive workbooks and logbooks | `ask_nac_files` by `report_type` | Ingested vault files are evidence. Drive reconnect is a Settings and Weekly Reports action. |
| Recipes and costing | `inventory_recipes`, ingredient cost history | Unverified or blank cost stays blank. It is never shown as 0. |
| Invoices and purchasing | `inventory_invoices` | Review-only. VERIFY / OCR test rows stay excluded from commercial totals. |
| Wastage, transfers, staff meals | `inventory_movements` and John's v3 workbook | Live stock deductions remain inactive. |
| Historical P&L | Official 128-line structure plus local workbook validator | Unmapped finance lines stay Unavailable. |
| SevenRooms | Not connected | No live reservation client. Floor reference data is not reservation performance. |

Coverage for these sources is assembled in `src/dashboard/services/operationalCoverageService.js` and shown as **Data Source Coverage & Freshness**.

## Truth semantics

Every management surface must distinguish:

- **Verified zero (`0`)** — the source returned a real zero
- **Unavailable** — missing, failed, unauthorized, or not connected
- **Stale** — a last verified date exists but is older than the freshness window
- **Partial** — some dates or branches are covered
- **Unreconciled** — two official sources disagree or Cash-Up has not been closed

Null, failed, stale, and unavailable values are never coerced to zero. Incompatible accounting definitions are not combined.

## Reporting definitions

- Management week: Sunday through Saturday, previous completed week selected automatically
- Departmental window: Monday through Saturday of that week, unless a manager overrides the dates
- BOH workbook: John's official 6-sheet template
- Bar workbook: John's official 5-sheet template
- Finance: official NAC P&L groups; actual vs budget and prior year only where those inputs exist
- Foodics remains import-only unless a later change clearly shows a live integration

## Branch onboarding

Current production isolation is `branch_id` plus RLS. Adding a NAC branch should primarily require:

1. Branch registry / display configuration
2. Staff grants
3. Foodics and Drive source mapping
4. Menu availability and guest URL
5. Review-portal staff slugs

Application rewrites should not be required for labels, colours, or report titles. Hardcoded branch constraints elsewhere in the product are a separate migration stream and are not changed here.

## Remaining multi-organization limits

These limits still block independent restaurant companies on this deployment:

- Production schema is single-tenant. Rows carry `branch_id`, not `tenant_id`.
- Auth, RBAC, and RLS are NAC staff grants, not customer organizations.
- Foodics, Drive, and review connectors are configured for NAC sources.
- Guest ordering, payments, live inventory deductions, and billing stay off.
- Hettin guest-menu publication and January menu activation remain owner-approved actions.

Until a tenant key exists in SQL and RLS, this codebase can prepare configuration seams. It must not pretend that independent companies are already isolated.

## What this milestone does not do

- No production database migration
- No Google Drive OAuth callback rewrite (that hotfix lives on its own pull request)
- No Hettin database migration
- No menu publish
- No billing or speculative multi-tenant signup
