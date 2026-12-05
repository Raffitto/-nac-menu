/**
 * Authenticated recipe draft API. Drafts never approve or consume.
 */
import { loadVaultAccess } from "./recipeReviewApi.js";
import { recipeProjectRefusal } from "../../restaurant/security/stagingTarget.js";
import { createDraftVersionStore } from "./draftVersionStore.js";
import { canReviewRecipeEvidence } from "./recipeReview.js";
import { createProposalStore } from "./proposalStore.js";
import { classifyEvidence003Rows, verifyEvidence003Package } from "./evidence003.js";

function defaultLoadRegistry() {
  return createProposalStore().load().registry || [];
}

function defaultLoadExceptionQueues() {
  const verified = verifyEvidence003Package();
  if (!verified.ok) return null;
  const classified = classifyEvidence003Rows(verified);
  return { partialUnits: classified.partialUnits, conversionConflicts: classified.conversionConflicts };
}

function tokenFrom(request) {
  const header = request.headers?.get?.("authorization") || request.headers?.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(String(header).trim());
  return match?.[1] || "";
}

function reply(status, body) {
  return { status, headers: { "cache-control": "no-store" }, body: { writes: body.writes ?? 0, ...body } };
}

export async function handleDraftRequest(request, {
  verifyToken,
  loadAccess,
  store = createDraftVersionStore(),
  loadRegistry = defaultLoadRegistry,
  loadExceptionQueues = defaultLoadExceptionQueues,
  supabaseUrl = "",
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
  if (!decision.ok) return reply(403, { ok: false, reason: decision.reason });

  const actor = { email: user.email, role: access.role, branchIds: access.branchIds || [] };
  if (request.method === "GET") {
    return reply(200, { ...store.list(), operational: false, approvedForConsumption: false });
  }
  if (request.method !== "POST") return reply(405, { ok: false, reason: "method_not_allowed" });
  const body = await request.json().catch(() => ({}));
  const created = store.create({
    recipe: body.recipe,
    registry: await loadRegistry(),
    mappings: body.mappings || {},
    actor,
    effectiveFrom: body.effectiveFrom || null,
    exceptionQueues: await loadExceptionQueues(),
  });
  if (!created.ok) return reply(409, { ...created, writes: 0, active: false, approved: false });
  return reply(200, {
    ok: true,
    draft: created.draft,
    readiness: created.draft.readiness,
    errors: created.draft.errors || [],
    approval: created.approval,
    writes: 1,
    active: false,
    approved: false,
    consumptionEligible: false,
  });
}

export { loadVaultAccess };
