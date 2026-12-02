/**
 * Build the Khobar recipe review document from the verified evidence packages.
 * Reads files and writes one JSON document. It does not open a database.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildRecipeReviewDocument } from "../../src/inventory/review/recipeReview.js";

const master = process.argv[2];
const phase2 = process.argv[3];
const output = process.argv[4];
if (!master || !phase2 || !output) {
  console.error("Usage: node scripts/dev/recipe-review-index.mjs <master-dir> <phase2-dir> <output.json>");
  process.exit(1);
}

function readJsonl(directory, name) {
  return readFileSync(`${directory}/${name}`, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const document = buildRecipeReviewDocument({
  products: readJsonl(master, "product-master.jsonl"),
  recipes: readJsonl(master, "recipe-master.jsonl"),
  placements: readJsonl(master, "verified-catalogue-mappings.jsonl"),
  lines: readJsonl(phase2, "line-completeness.jsonl"),
});
writeFileSync(output, `${JSON.stringify(document)}\n`);
console.log(JSON.stringify(document.counts));
