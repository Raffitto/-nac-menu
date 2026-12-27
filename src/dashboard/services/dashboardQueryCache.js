/**
 * Shared 60s TTL cache + in-flight dedupe for Overview / coverage / weekly queries.
 * Invalidated on Drive OAuth completion and explicit Refresh.
 */

const TTL_MS = 60_000;
const store = new Map();
const inflight = new Map();

function cacheKey(parts) {
  return parts.map((part) => String(part ?? "")).join("|");
}

export function invalidateDashboardQueryCache(prefix = "") {
  if (!prefix) {
    store.clear();
    inflight.clear();
    return;
  }
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
}

export function peekDashboardQueryCache(keyParts) {
  const key = cacheKey(keyParts);
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  return undefined;
}

export async function cachedDashboardQuery(keyParts, loader, { bypass = false } = {}) {
  const key = cacheKey(keyParts);
  if (!bypass) {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    if (inflight.has(key)) return inflight.get(key);
  }
  const pending = Promise.resolve()
    .then(loader)
    .then((value) => {
      store.set(key, { at: Date.now(), value });
      inflight.delete(key);
      return value;
    })
    .catch((err) => {
      inflight.delete(key);
      throw err;
    });
  inflight.set(key, pending);
  return pending;
}

if (typeof window !== "undefined") {
  window.addEventListener("nac:drive-oauth-complete", () => {
    invalidateDashboardQueryCache();
  });
}
