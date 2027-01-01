# Repository map

Concise index of authoritative files. Do not copy source into this file. Refresh it when an entry point moves, not after every edit. Deeper plans stay in the documents linked from each row.

Query with ripgrep. Do not install Aider, Serena, or GitNexus for this repo. ast-grep is not installed. Indexing stays on this machine. Do not scan `.env`, `build/`, `node_modules/`, `.backups`, or dumps.

## How to search

```bash
rg -n -g '!node_modules' -g '!build' -g '!.env*' "symbol" src scripts
node scripts/dev/repository-map-status.mjs
```

`repository-map-status.mjs` compares changed files with the paths named below. It does not rebuild an index.

## Areas

| Area | Authoritative files | Tests |
| --- | --- | --- |
| App entry | `index.html`, `src/index.js`, `src/App.js`, `vite.config.mjs`, `netlify.toml` | `src/App` tests beside the shell |
| Service POS | `src/restaurant/service/ServiceShell.jsx`, `src/restaurant/workspace/navigation.js`, `src/restaurant/service/WaiterWorkspace.jsx`, `src/restaurant/waiter/WaiterPos.jsx`, `scripts/local-restaurant/server.mjs` | `src/restaurant/workspace/navigation.test.js`, `src/restaurant/waiter/WaiterPos.test.js`, `src/restaurant/service/serviceWorkflow.test.js` |
| Reservations and floor | `src/restaurant/service/HostWorkspace.jsx`, `src/restaurant/layouts/khobarFloor.js`, `scripts/local-restaurant/phase4.mjs`, `scripts/local-restaurant/phase51-reservation.sql` | `src/restaurant/service/khobarFloor.test.js`, `src/restaurant/pro/phase4.test.js` |
| Kitchen | `src/restaurant/service/KitchenWorkspace.jsx`, `scripts/local-restaurant/phase5-service.mjs` | `src/restaurant/pro/phase5.handler.test.js` |
| Cashier | `src/restaurant/service/CashierWorkspace.jsx`, `scripts/local-restaurant/billingRounds.sql` | `src/restaurant/security/financialControls.test.js` |
| Guest CRM | `scripts/local-restaurant/phase2.mjs`, `scripts/local-restaurant/phase51-guests.sql` | `src/restaurant/pro/phase2` tests |
| Authentication | `scripts/local-restaurant/server.mjs`, `scripts/local-restaurant/servicePinAuth.mjs`, `src/restaurant/security/servicePermissions.js`, `src/restaurant/security/devFixture.js`, `src/restaurant/security/accessControls.js` | `src/restaurant/security/servicePin.test.js`, `src/restaurant/security/servicePermissions.test.js` |
| Schema and RLS | `scripts/local-restaurant/*.sql`, `staging/restaurant-migrations/order.json`, `supabase/migrations/` | `src/restaurant/security/isolation.test.js`, `src/restaurant/security/tenantIsolation.test.js` |
| Menu and catalogue | `src/dashboard/MenuManager.jsx`, `src/lib/menuApi.js`, `src/catalogue/`, `src/restaurant/catalogue/publishedCatalogue.js` | `src/restaurant/catalogue/publishedCatalogue.test.js` |
| Unification contracts | `src/restaurant/unification/contracts.js`, `src/restaurant/unification/operationalEvidence.js`, `src/restaurant/offline/outbox.js`, `src/restaurant/offline/waiterQueue.js`, `docs/engineering/NAC_OS_6_4_SECURITY_TRIAGE.md`, `docs/engineering/NAC_OS_6_5_CLOSURE.md`, `docs/engineering/NAC_OS_7_0_INTEGRATION_CONTRACT.md`, `src/restaurant/unification/integrationContract.json`, `src/restaurant/unification/evidenceFeed.js`, `src/restaurant/unification/businessDate.js` | `src/restaurant/unification/contracts.test.js`, `src/restaurant/unification/operationalEvidence.test.js`, `src/restaurant/unification/integrationContract.test.js`, `src/restaurant/unification/evidenceFeed.test.js`, `src/restaurant/unification/businessDate.test.js`, `src/restaurant/offline/outbox.test.js`, `src/restaurant/security/operationalReliability.test.js`, `src/restaurant/security/tenantBackfill.test.js`, `src/restaurant/security/drawerAuthorization.test.js`, `src/restaurant/security/migrationSequence.test.js` |
| Inventory | `src/inventory/InventoryApp.jsx`, `src/inventory/foodBible.js`, `src/inventory/truth/` | `src/inventory/**/*.test.js` |
| Foodics | `src/dashboard/utils/foodicsParser.js` | Foodics parser tests under `src/dashboard` |
| SevenRooms | No live API client. Floor reference only: `src/restaurant/layouts/khobarFloor.js`, `src/restaurant/service/bookingInventory.js` | `src/restaurant/service/khobarFloor.test.js` |
| Ask NAC | `src/intelligence/askNac/`, `supabase/functions/_shared/vaultDriveIngestion.ts` | `src/intelligence/askNac/**/*.test.js` |
| Analytics | `src/lib/analytics.js`, `src/dashboard/engines/exportEngine.js` | `src/dashboard/engines/reviewBranchExport.test.js` |
| Enterprise shell and coverage | `src/dashboard/theme/enterpriseDesignSystem.css`, `src/config/brandConfig.js`, `src/dashboard/services/operationalCoverageService.js`, `src/dashboard/components/DataSourceCoverageSummary.jsx`, `src/dashboard/components/DataSourceHealthDrawer.jsx`, `src/dashboard/components/AdminShellChrome.jsx` | `src/config/brandConfig.test.js`, `src/dashboard/services/operationalCoverageService.test.js`, `src/dashboard/components/charts/enterpriseChartMath.test.js`, `src/dashboard/components/enterprise/EnterprisePrimitives.test.jsx` |

## Production limits

Foodics is import-only. SevenRooms is not connected. Guest ordering and guest payments stay off. Do not deploy, push, or migrate production from a local milestone. See `NAC_GRAND_UNIFICATION_PLAN.md` before any unification work. Do not start that work unless the owner asks.
