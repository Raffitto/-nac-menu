/**
 * Read-only Khobar recipe review. The caller supplies a server-verified
 * session and staff record. Requested roles and branches are ignored.
 */
import { buildRecipeReviewDocument, canReviewRecipeEvidence } from "./recipeReview.js";
import {
  EVIDENCE_SHA256,
  SHARED_EVIDENCE_ROOT,
  loadEvidencePackage,
  readAuthoritativeEvidence,
} from "./evidencePackage.js";

export { EVIDENCE_SHA256, SHARED_EVIDENCE_ROOT, readAuthoritativeEvidence };

export const PRODUCTION_PROJECT_REF = "zeyhvjuraqnlbdycgrme";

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
  const document = evidence.document || buildRecipeReviewDocument(evidence);
  return reply(200, {
    ok: true,
    operational: false,
    approvedForConsumption: false,
    counts: document.counts,
    reviewable: document.reviewable,
    blocked: document.blocked,
    evidenceMode: evidence.mode || "shared_hub_masters",
  });
}

export function defaultReadEvidence() {
  return loadEvidencePackage();
}
