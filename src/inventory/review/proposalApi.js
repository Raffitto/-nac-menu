/**
 * Authenticated ingredient proposal API. Role and branch come from vault RPCs.
 */
import { loadVaultAccess } from "./recipeReviewApi.js";
import { recipeProjectRefusal } from "../../restaurant/security/stagingTarget.js";
import { createProposalStore, seedProposalsIfNeeded } from "./proposalStore.js";
import { canReviewRecipeEvidence } from "./recipeReview.js";

function tokenFrom(request) {
  const header = request.headers?.get?.("authorization") || request.headers?.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(String(header).trim());
  return match?.[1] || "";
}

function reply(status, body) {
  return { status, headers: { "cache-control": "no-store" }, body: { writes: body.writes ?? 0, ...body } };
}

export async function handleProposalRequest(request, {
  verifyToken,
  loadAccess,
  store = createProposalStore(),
  supabaseUrl = "",
  seedPath,
} = {}) {
  const project = recipeProjectRefusal(supabaseUrl);
  if (project) return reply(503, { ok: false, reason: project.reason });
  const token = tokenFrom(request);
  const user = token ? await verifyToken(token) : null;
  if (!user?.email) return reply(401, { ok: false, reason: "session_missing" });
  const access = await loadAccess(token);
  const decision = canReviewRecipeEvidence({
    role: access?.role,
    branchIds: access?.branchIds || [],
    branchId: "khobar",
  });
  if (!decision.ok) {
    return reply(403, { ok: false, reason: decision.reason, rows: [], counts: {} });
  }

  seedProposalsIfNeeded(store, seedPath);
  const actor = {
    email: user.email,
    role: access.role,
    branchIds: access.branchIds || [],
  };

  if (request.method === "GET") {
    const url = new URL(request.url, "http://local");
    const listed = store.list({
      status: url.searchParams.get("status") || "proposed",
      query: url.searchParams.get("q") || "",
      confidence: url.searchParams.get("confidence") || null,
      family: url.searchParams.get("family") || null,
    });
    return reply(200, {
      ok: true,
      operational: false,
      approvedForConsumption: false,
      writes: 0,
      ...listed,
    });
  }

  if (request.method !== "POST") return reply(405, { ok: false, reason: "method_not_allowed" });
  const body = await request.json().catch(() => ({}));
  if (body.action === "bulk") {
    const result = store.bulkDecide({
      proposalIds: body.proposalIds || [],
      action: body.decision,
      actor,
      confirmAmbiguous: body.confirmAmbiguous === true,
    });
    return reply(200, { ...result, writes: result.results?.filter((row) => row.ok).length || 0, active: false });
  }
  if (body.action === "verify" || body.action === "reject") {
    const result = store.decide({
      proposalId: body.proposalId,
      action: body.action,
      actor,
      confirmAmbiguous: body.confirmAmbiguous === true,
      note: body.note || null,
      nacIngredientId: body.nacIngredientId || null,
    });
    const safe = {
      ok: result.ok,
      reason: result.reason || null,
      status: result.status || null,
      record: result.record || null,
      counts: result.counts || null,
      active: false,
    };
    if (!result.ok) return reply(409, { ...safe, writes: 0 });
    return reply(200, { ...safe, writes: 1 });
  }
  return reply(400, { ok: false, reason: "unknown_action" });
}

export { loadVaultAccess };
