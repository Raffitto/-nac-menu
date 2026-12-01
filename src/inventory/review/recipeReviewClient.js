import { supabase } from "../../lib/supabase";

/** Ask the review function for evidence. The browser does not send a role or a branch. */
export async function loadRecipeReview(fetchImpl = fetch) {
  const session = await supabase?.auth?.getSession();
  const token = session?.data?.session?.access_token || "";
  if (!token) return { ok: false, status: 401, reason: "session_missing" };
  const response = await fetchImpl("/.netlify/functions/recipe-review", {
    method: "GET",
    headers: { authorization: `Bearer ${token}` },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, reason: body.reason || "forbidden" };
  return {
    ok: true,
    document: body,
    exceptionStatus: body.exceptionStatus || null,
  };
}
