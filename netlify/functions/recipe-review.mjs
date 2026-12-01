import { verifySupabaseAccessToken } from "../../scripts/local-restaurant/hostedAuth.mjs";
import { handleRecipeReviewRequest, loadVaultAccess, readAuthoritativeEvidence } from "../../src/inventory/review/recipeReviewApi.js";

function setting(name) {
  const env = globalThis.Netlify?.env;
  return String(env?.get?.(name) || process.env[name] || "");
}

export default async function recipeReview(request) {
  const supabaseUrl = setting("SUPABASE_URL").replace(/\/$/, "");
  const anonKey = setting("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return Response.json({ ok: false, reason: "service_unavailable", writes: 0 }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const result = await handleRecipeReviewRequest(request, {
    supabaseUrl,
    verifyToken: (token) => verifySupabaseAccessToken(token),
    loadAccess: (token) => loadVaultAccess(token, supabaseUrl, anonKey),
    readEvidence: () => readAuthoritativeEvidence(),
  });
  return Response.json(result.body, { status: result.status, headers: result.headers });
}
