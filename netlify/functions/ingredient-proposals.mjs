import { verifySupabaseAccessToken } from "../../scripts/local-restaurant/hostedAuth.mjs";
import { handleProposalRequest, loadVaultAccess } from "../../src/inventory/review/proposalApi.js";
import { createProposalStore } from "../../src/inventory/review/proposalStore.js";

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "");
}

export default async function ingredientProposals(request) {
  const supabaseUrl = setting("SUPABASE_URL").replace(/\/$/, "");
  const anonKey = setting("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return Response.json({ ok: false, reason: "service_unavailable", writes: 0 }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const result = await handleProposalRequest(request, {
    supabaseUrl,
    verifyToken: (token) => verifySupabaseAccessToken(token),
    loadAccess: (token) => loadVaultAccess(token, supabaseUrl, anonKey),
    store: createProposalStore(),
  });
  return Response.json(result.body, { status: result.status, headers: result.headers });
}
