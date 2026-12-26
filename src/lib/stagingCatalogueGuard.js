import {
  PRODUCTION_PROJECT_REF,
  STAGING_PROJECT_REF,
  assertStagingSupabaseUrl,
} from "../restaurant/security/stagingTarget";
import { isProductionHost } from "../restaurant/stagingMode";

function currentHostname(env = {}) {
  if (env.hostname != null) return String(env.hostname || "");
  return typeof window !== "undefined" ? window.location.hostname : "";
}

export function isIsolatedCatalogueHost(hostname = "") {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].split(":")[0];
  if (!host || isProductionHost(host)) return false;
  if (host.endsWith("--nac-os.netlify.app")) return true;
  if (host === "nac-os-staging.netlify.app" || host.endsWith("--nac-os-staging.netlify.app")) return true;
  return false;
}

function isHiddenStagingItem(item, nowMs = Date.now()) {
  if (!item) return true;
  if (item.active === false) return true;
  const raw = item.hidden_until ?? item.hiddenUntil;
  if (!raw) return false;
  const until = new Date(raw).getTime();
  return Number.isFinite(until) && until > nowMs;
}

export { PRODUCTION_PROJECT_REF, STAGING_PROJECT_REF };

export function isStagingCatalogueMode(env = process.env) {
  if (String(env.REACT_APP_NAC_STAGING || "") === "1") return true;
  return isIsolatedCatalogueHost(currentHostname(env));
}

export function assertStagingCatalogueTarget(env = process.env) {
  if (!isStagingCatalogueMode(env)) return { ok: true, staging: false };
  return assertStagingSupabaseUrl(env.REACT_APP_SUPABASE_URL || "");
}

export function applyStagingDraftItemWrite(payload = {}, env = process.env) {
  if (!isStagingCatalogueMode(env)) return payload;
  return {
    ...payload,
    active: false,
    hidden_until: payload.hidden_until ?? null,
  };
}

export function stagingGuestVisibleWriteRefusal(item, env = process.env) {
  if (!isStagingCatalogueMode(env)) return null;
  if (!item || isHiddenStagingItem(item)) return null;
  return "Staging can change only hidden test items, not the live guest catalogue.";
}

export function stagingPublishRefusal(env = process.env) {
  if (!isStagingCatalogueMode(env)) return null;
  return "Staging cannot publish the live guest menu.";
}

export function stagingCatalogueWriteError(env = process.env) {
  const target = assertStagingCatalogueTarget(env);
  if (target.ok) return null;
  return new Error("Staging cannot write the live guest catalogue.");
}
