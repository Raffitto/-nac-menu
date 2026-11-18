#!/usr/bin/env node
/**
 * Run focused Jest files. Usage:
 *   npm run verify:focused -- src/path/to.test.js
 * If no paths given, runs the NAC high-risk subset (verify:nac).
 */
import { spawnSync } from "child_process";

const extra = process.argv.slice(2);
const defaults = [
  "src/intelligence/askNac/coverage/temporalCoverage.test.js",
  "src/intelligence/askNac/vault/vaultPeriodCompare.test.js",
  "src/dashboard/MenuManager.production.test.js",
  "src/dashboard/health/dataIntegrityScan.test.js",
  "src/dashboard/health/recipeMappingClassification.test.js",
  "src/intelligence/askNac/shared/nacBusinessWeek.test.js",
  "src/intelligence/askNac/coverage/comparisonContract.test.js",
  "src/dashboard/health/identityClusters.test.js",
  "src/dashboard/exportCenter/reportsReadiness.test.js",
  "src/platform/productionContracts.test.js",
  "src/inventory/truth/inventoryTruth.test.js",
  "src/inventory/truth/knownCases.test.js",
  "src/inventory/truth/salesSource.test.js",
  "src/lib/inventoryTruthApi.test.js",
  "src/lib/inventoryTruthApi.sales.test.js",
  "src/inventory/InventoryTruthView.test.js",
  "src/inventory/truth/readinessAudit.test.js",
  "src/inventory/truth/sourceEvidence.test.js",
  "src/lib/inventoryReadinessApi.test.js",
  "src/inventory/truth/recipeLineKind.test.js",
  "src/inventory/truth/recipeActivation.test.js",
  "src/inventory/truth/recipeValidityContract.test.js",
  "src/inventory/recipeActivation.contract.test.js",
  "src/inventory/FoodBibleCard.test.js",
];
const files = extra.length ? extra : defaults;
const result = spawnSync(
  "npm",
  ["test", "--", "--watchAll=false", "--forceExit", ...files],
  { stdio: "inherit", env: { ...process.env, CI: "true" } },
);
process.exit(result.status ?? 1);
