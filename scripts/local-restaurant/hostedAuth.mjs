/** Verify a Supabase access token. The anon key identifies the project. It is not a database password. */
import { assertProductionIdentityUrl, assertStagingSupabaseUrl } from "../../src/restaurant/security/stagingTarget.js";

let verifier = null;

export function setSupabaseUserVerifier(next) {
  verifier = next;
}

export async function verifySupabaseAccessToken(token, fetchImpl = fetch) {
  if (!token || String(token).split(".").length < 3) return null;
  if (verifier) return verifier(token);
  const url = process.env.SUPABASE_URL || "";
  const anonKey = process.env.SUPABASE_ANON_KEY || "";
  const mainSiteIdentity = process.env.RESTAURANT_MAIN_SITE === "1"
    && process.env.RESTAURANT_IDENTITY_IS_PRODUCTION === "1";
  const allowed = mainSiteIdentity ? assertProductionIdentityUrl(url).ok : assertStagingSupabaseUrl(url).ok;
  if (!allowed || !anonKey) return null;
  const response = await fetchImpl(`${url.replace(/\/$/, "")}/auth/v1/user`, {
    headers: {
      authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
  });
  if (!response.ok) return null;
  const body = await response.json();
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email) return null;
  let aal = body?.aal || body?.app_metadata?.aal || null;
  if (!aal) {
    try {
      const payload = JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString("utf8"));
      aal = payload?.aal || null;
    } catch {
      aal = null;
    }
  }
  return { email, id: body.id || "", aal: aal === "aal2" ? "aal2" : null };
}
