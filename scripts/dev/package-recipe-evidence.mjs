/**
 * Package manager-facing recipe evidence for staging-compatible private use.
 * Does not copy the full recovery masters. Does not write Foodics or Supabase.
 */
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildRecipeReviewDocument } from "../../src/inventory/review/recipeReview.js";
import { buildHighConfidenceIngredientProposals } from "../../src/inventory/review/ingredientProposals.js";
import { classifyRecipeExceptions } from "../../src/inventory/review/exceptionQueue.js";

const hub = process.argv[2] || "/Users/raffiazarian/Documents/NAC-OS-SHARED";
const outRoot = process.argv[3] || "staging/recipe-evidence/2026-12-02";
const master = join(hub, "recipes/master/recipe-recovery-2026-11-29/artifacts/recipe-recovery-2026-11-29");
const phase2 = join(hub, "recipes/integration/recipe-evidence-phase2-2026-11-30");

function sha(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function jsonl(path) {
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

mkdirSync(outRoot, { recursive: true });
const products = jsonl(join(master, "product-master.jsonl"));
const recipes = jsonl(join(master, "recipe-master.jsonl"));
const placements = jsonl(join(master, "verified-catalogue-mappings.jsonl"));
const lines = jsonl(join(phase2, "line-completeness.jsonl"));
const ingredients = jsonl(join(master, "ingredient-master.jsonl"));
const document = buildRecipeReviewDocument({ products, placements, lines, recipes });
const proposals = buildHighConfidenceIngredientProposals({ ingredients, lines, recipes });
const exceptions = classifyRecipeExceptions({ document, lines });

const reviewPath = join(outRoot, "khobar-recipe-review.json");
const proposalsPath = join(outRoot, "ingredient-proposals.json");
const exceptionsPath = join(outRoot, "exception-queue.json");
writeFileSync(reviewPath, `${JSON.stringify(document)}\n`);
writeFileSync(proposalsPath, `${JSON.stringify(proposals)}\n`);
writeFileSync(exceptionsPath, `${JSON.stringify(exceptions)}\n`);
copyFileSync(join(phase2, "manifest.json"), join(outRoot, "phase2-manifest.json"));

const packageManifest = {
  contract: "nac_recipe_evidence_package_v1",
  createdOn: "2026-12-02",
  classification: "PRIVATE_EVIDENCE_NOT_APPROVED",
  sourceRoot: hub,
  sourceSha256: {
    "phase2/manifest.json": sha(join(phase2, "manifest.json")),
    "master/product-master.jsonl": sha(join(master, "product-master.jsonl")),
    "master/recipe-master.jsonl": sha(join(master, "recipe-master.jsonl")),
    "master/ingredient-master.jsonl": sha(join(master, "ingredient-master.jsonl")),
    "master/verified-catalogue-mappings.jsonl": sha(join(master, "verified-catalogue-mappings.jsonl")),
    "phase2/line-completeness.jsonl": sha(join(phase2, "line-completeness.jsonl")),
  },
  packageSha256: {},
  counts: {
    ...document.counts,
    ingredientProposals: proposals.proposals.length,
    preparationProposals: proposals.counts.preparations,
    exceptionGroups: exceptions.groups.length,
  },
};
for (const name of ["khobar-recipe-review.json", "ingredient-proposals.json", "exception-queue.json", "phase2-manifest.json"]) {
  packageManifest.packageSha256[name] = sha(join(outRoot, name));
}
writeFileSync(join(outRoot, "PACKAGE.json"), `${JSON.stringify(packageManifest, null, 2)}\n`);
writeFileSync("staging/recipe-evidence/current.json", `${JSON.stringify({ packageDir: outRoot, packageSha256: sha(join(outRoot, "PACKAGE.json")) })}\n`);
console.log(JSON.stringify({ ok: true, outRoot, counts: packageManifest.counts }, null, 2));
