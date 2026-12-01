/**
 * Read-only Khobar recipe review. The caller supplies a server-verified
 * session and staff record. Requested roles and branches are ignored.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRecipeReviewDocument, canReviewRecipeEvidence } from "./recipeReview";

export const SHARED_EVIDENCE_ROOT = "/Users/raffiazarian/Documents/NAC-OS-SHARED";
export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";

export const EVIDENCE_SHA256 = Object.freeze({
  phase2Manifest: "4413c8b9e3dc6a026a14907a3ecec074c4e4db3ae61271d12656c60b7ee8bacf",
  productMaster: "1cbceef9324c9a67d45a8762104747f4df56e25e1d9afcae5dcd4cdd21f81ac7",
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

export async function loadVaultAccess(token, supabaseUrl, anonKey, fetchImpl = fetch) {
  const headers = {
    apikey: anonKey,
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };
  const roleResponse = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/ask_nac_vault_role`, {
    method: "POST",
    headers,
    body: "{}",
  });
  const branchResponse = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/ask_nac_vault_branch_allowed`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_branch: "khobar" }),
  });
  if (!roleResponse.ok || !branchResponse.ok) return { role: null, branchIds: [] };
  const role = await roleResponse.json();
  const allowed = await branchResponse.json();
  return {
    role: typeof role === "string" ? role : null,
    branchIds: allowed === true ? ["khobar"] : [],
  };
}

export function readAuthoritativeEvidence(root = process.env.NAC_RECIPE_EVIDENCE_ROOT || SHARED_EVIDENCE_ROOT) {
  const phase2 = join(root, "recipes/integration/recipe-evidence-phase2-2026-11-30");
  const master = join(root, "recipes/master/recipe-recovery-2026-11-29/artifacts/recipe-recovery-2026-11-29");
  const manifest = join(phase2, "manifest.json");
  const products = join(master, "product-master.jsonl");
  const placements = join(master, "verified-catalogue-mappings.jsonl");
  const lines = join(phase2, "line-completeness.jsonl");
  if (![manifest, products, placements, lines].every((path) => existsSync(path))) {
    return { ok: false, reason: "evidence_unavailable" };
  }
  if (sha256(manifest) !== EVIDENCE_SHA256.phase2Manifest) return { ok: false, reason: "evidence_integrity" };
  if (sha256(products) !== EVIDENCE_SHA256.productMaster) return { ok: false, reason: "evidence_integrity" };
  if (sha256(placements) !== EVIDENCE_SHA256.catalogueMappings) return { ok: false, reason: "evidence_integrity" };
  if (sha256(lines) !== EVIDENCE_SHA256.lineCompleteness) return { ok: false, reason: "evidence_integrity" };
  return {
    ok: true,
    products: readJsonl(products),
    placements: readJsonl(placements),
    lines: readJsonl(lines),
  };
}

function tokenFrom(request) {
  const header = request.headers?.get?.("authorization") || request.headers?.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(String(header).trim());
  return match?.[1] || "";
}

function reply(status, body) {
  return { status, headers: { "cache-control": "no-store" }, body: { writes: 0, ...body } };
}

export async function handleRecipeReviewRequest(request, {
  verifyToken,
  loadAccess,
  readEvidence,
  supabaseUrl = "",
} = {}) {
  if (String(supabaseUrl).includes(PRODUCTION_PROJECT_REF)) {
    return reply(503, { ok: false, reason: "production_database" });
  }
  if (request.method !== "GET") {
    return reply(405, { ok: false, reason: "method_not_allowed" });
  }
  const token = tokenFrom(request);
  const user = token ? await verifyToken(token) : null;
  if (!user?.email) {
    return reply(401, { ok: false, reason: "session_missing" });
  }
  const access = await loadAccess(token);
  const decision = canReviewRecipeEvidence({
    role: access?.role,
    branchIds: access?.branchIds || [],
    branchId: "khobar",
  });
  if (!decision.ok) {
    return reply(403, {
      ok: false,
      reason: decision.reason,
      reviewable: [],
      blocked: [],
    });
  }
  const evidence = await readEvidence();
  if (!evidence?.ok) {
    return reply(503, { ok: false, reason: evidence?.reason || "evidence_unavailable" });
  }
  const document = buildRecipeReviewDocument(evidence);
  return reply(200, {
    ok: true,
    operational: false,
    approvedForConsumption: false,
    counts: document.counts,
    reviewable: document.reviewable,
    blocked: document.blocked,
  });
}
