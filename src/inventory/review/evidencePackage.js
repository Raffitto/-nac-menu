/**
 * Staging-compatible private evidence package loader.
 * Prefers the shared hub masters. Falls back to a packaged review document.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SHARED_EVIDENCE_ROOT = "/Users/raffiazarian/Documents/NAC-OS-SHARED";

export const EVIDENCE_SHA256 = Object.freeze({
  phase2Manifest: "4413c8b9e3dc6a026a14907a3ecec074c4e4db3ae61271d12656c60b7ee8bacf",
  productMaster: "1cbceef9324c9a67d45a8762104747f4df56e25e1d9afcae5dcd4cdd21f81ac7",
  recipeMaster: "573ebcf011fee893ea7292867a6669ea8265d90bc6f1178446cc38d6f24175de",
  catalogueMappings: "a9c8ee4ed19c90a400de4eeb3a742939fd2b48bdd33dc7667b0ab4a9c16d5033",
  lineCompleteness: "2108278321a06652313fdecc55ad64f71f1dc7633ffeef3328164374f078679f",
});

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function readJsonl(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

export function readAuthoritativeEvidence(root = process.env.NAC_RECIPE_EVIDENCE_ROOT || SHARED_EVIDENCE_ROOT) {
  const phase2 = join(root, "recipes/integration/recipe-evidence-phase2-2026-11-30");
  const master = join(root, "recipes/master/recipe-recovery-2026-11-29/artifacts/recipe-recovery-2026-11-29");
  const manifest = join(phase2, "manifest.json");
  const products = join(master, "product-master.jsonl");
  const recipes = join(master, "recipe-master.jsonl");
  const placements = join(master, "verified-catalogue-mappings.jsonl");
  const lines = join(phase2, "line-completeness.jsonl");
  if (![manifest, products, placements, lines].every((path) => existsSync(path))) {
    return { ok: false, reason: "evidence_unavailable" };
  }
  if (sha256(manifest) !== EVIDENCE_SHA256.phase2Manifest) return { ok: false, reason: "evidence_integrity" };
  if (sha256(products) !== EVIDENCE_SHA256.productMaster) return { ok: false, reason: "evidence_integrity" };
  if (existsSync(recipes) && sha256(recipes) !== EVIDENCE_SHA256.recipeMaster) return { ok: false, reason: "evidence_integrity" };
  if (sha256(placements) !== EVIDENCE_SHA256.catalogueMappings) return { ok: false, reason: "evidence_integrity" };
  if (sha256(lines) !== EVIDENCE_SHA256.lineCompleteness) return { ok: false, reason: "evidence_integrity" };
  return {
    ok: true,
    mode: "shared_hub_masters",
    products: readJsonl(products),
    recipes: existsSync(recipes) ? readJsonl(recipes) : [],
    placements: readJsonl(placements),
    lines: readJsonl(lines),
    sourceSha256: EVIDENCE_SHA256,
  };
}

export function loadEvidencePackage({
  hubRoot = process.env.NAC_RECIPE_EVIDENCE_ROOT || SHARED_EVIDENCE_ROOT,
  packageDir = process.env.NAC_RECIPE_EVIDENCE_PACKAGE || null,
  currentPointer = "staging/recipe-evidence/current.json",
} = {}) {
  const masters = readAuthoritativeEvidence(hubRoot);
  if (masters.ok) return masters;
  let dir = packageDir;
  if (!dir && existsSync(currentPointer)) {
    const pointer = JSON.parse(readFileSync(currentPointer, "utf8"));
    dir = pointer.packageDir;
  }
  if (!dir) return { ok: false, reason: "evidence_unavailable" };
  const packagePath = join(dir, "PACKAGE.json");
  const reviewPath = join(dir, "khobar-recipe-review.json");
  if (!existsSync(packagePath) || !existsSync(reviewPath)) return { ok: false, reason: "evidence_unavailable" };
  const manifest = JSON.parse(readFileSync(packagePath, "utf8"));
  for (const [name, expected] of Object.entries(manifest.packageSha256 || {})) {
    const path = join(dir, name);
    if (!existsSync(path) || sha256(path) !== expected) return { ok: false, reason: "evidence_integrity" };
  }
  return {
    ok: true,
    mode: "packaged_review",
    document: JSON.parse(readFileSync(reviewPath, "utf8")),
    proposals: existsSync(join(dir, "ingredient-proposals.json"))
      ? JSON.parse(readFileSync(join(dir, "ingredient-proposals.json"), "utf8"))
      : null,
    exceptions: existsSync(join(dir, "exception-queue.json"))
      ? JSON.parse(readFileSync(join(dir, "exception-queue.json"), "utf8"))
      : null,
    packageManifest: manifest,
  };
}
