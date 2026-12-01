import { supabase } from "../../lib/supabase";

async function authHeaders() {
  const session = await supabase?.auth?.getSession();
  const token = session?.data?.session?.access_token || "";
  if (!token) return null;
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

export async function loadRecipeDrafts(fetchImpl = fetch) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, status: 401, reason: "session_missing" };
  const response = await fetchImpl("/.netlify/functions/recipe-drafts", { method: "GET", headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, reason: body.reason || "forbidden" };
  return { ok: true, ...body };
}

export async function createRecipeDraft(payload, fetchImpl = fetch) {
  const headers = await authHeaders();
  if (!headers) return { ok: false, status: 401, reason: "session_missing" };
  const response = await fetchImpl("/.netlify/functions/recipe-drafts", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, reason: body.reason || "forbidden", ...body };
  return { ok: true, ...body };
}
