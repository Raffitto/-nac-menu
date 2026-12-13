/**
 * Read-only dry-run. Prints a JSON report. Does not open a database connection.
 */
import { readFileSync } from "node:fs";
import { buildRecipeEvidenceDryRun } from "../../src/inventory/intelligence/recipeEvidenceBridge.js";

const root = process.argv[2];
if (!root) {
  console.error("Usage: node scripts/dev/recipe-bridge-dry-run.mjs <package-dir> [catalogue.json] [phase2-dir]");
  process.exit(1);
}

function readJsonl(name) {
  return readFileSync(`${root}/${name}`, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const cataloguePath = process.argv[3];
const phase2Path = process.argv[4];
const catalogueIds = cataloguePath
  ? JSON.parse(readFileSync(cataloguePath, "utf8")).items.map((item) => item.id)
  : [];

function readPhase2(name) {
  return readFileSync(`${phase2Path}/${name}`, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const report = buildRecipeEvidenceDryRun({
  products: readJsonl("product-master.jsonl"),
  ingredients: readJsonl("ingredient-master.jsonl"),
  recipes: readJsonl("recipe-master.jsonl"),
  lines: readJsonl("recipe-line-master.jsonl"),
  modifiers: readJsonl("modifier-link-master.jsonl"),
  placements: readJsonl("verified-catalogue-mappings.jsonl"),
  staging: {
    branchId: "khobar",
    cataloguePlacementIds: catalogueIds,
  },
  phase2: phase2Path
    ? {
      lines: readPhase2("line-completeness.jsonl"),
      costObservations: readPhase2("source-line-cost-observations.jsonl"),
      historicalPrices: readPhase2("historical-price-observations.jsonl"),
    }
    : null,
});

const summary = {
  ...report,
  recipes: {
    ...report.recipes,
    candidateIdentities: report.recipes.candidateIdentities.slice(0, 10),
    candidateIdentityCount: report.recipes.candidateIdentities.length,
  },
};
console.log(JSON.stringify(summary, null, 2));
