import { verifySupabaseAccessToken } from "../../scripts/local-restaurant/hostedAuth.mjs";
import { handleDraftRequest, loadVaultAccess } from "../../src/inventory/review/draftApi.js";
import { createDraftVersionStore } from "../../src/inventory/review/draftVersionStore.js";

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "");
}

export default async function recipeDrafts(request) {
  const supabaseUrl = setting("SUPABASE_URL").replace(/\/$/, "");
  const anonKey = setting("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return Response.json({ ok: false, reason: "service_unavailable", writes: 0 }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const result = await handleDraftRequest(request, {
    supabaseUrl,
    verifyToken: (token) => verifySupabaseAccessToken(token),
    loadAccess: (token) => loadVaultAccess(token, supabaseUrl, anonKey),
    store: createDraftVersionStore(),
  });
  return Response.json(result.body, { status: result.status, headers: result.headers });
}
