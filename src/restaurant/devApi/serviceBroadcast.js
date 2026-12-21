/** Public staging topic and event. The kitchen subscriber and the write broadcast must use these exact strings. */
export const SERVICE_REALTIME_TOPIC = "nac-khobar-service";
export const SERVICE_REALTIME_EVENT = "service";

// Actions with their own immediate table patches still use the fast write path.
const FLOOR_CHANGES = new Set([
  "saveLayout", "setTableHold", "markLeft", "assignTable", "combineTables",
  "transferTable", "closeTable", "openSession", "seatWaitlist", "bookWaitlist",
  "reserve", "updateReservation", "markArrived", "cancelReservation", "markNoShow",
]);

export function serviceChangePatch(action, patch) {
  return FLOOR_CHANGES.has(action) ? { ...patch, floorChanged: true } : patch;
}

export function serviceBroadcastRequest(url, apiKey, branchId, patch) {
  const base = String(url || "").replace(/\/$/, "");
  return {
    url: `${base}/realtime/v1/api/broadcast`,
    init: {
      method: "POST",
      headers: {
        apikey: apiKey,
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        messages: [{
          topic: SERVICE_REALTIME_TOPIC,
          event: SERVICE_REALTIME_EVENT,
          payload: { branchId, patch },
          private: false,
        }],
      }),
    },
  };
}

/** Await the Realtime HTTP broadcast. A fetch that is not awaited is dropped when the function returns. */
export async function broadcastServiceHttp({ url, apiKey, branchId, patch, fetchImpl = globalThis.fetch, timeoutMs = 800 }) {
  if (!url || !apiKey || !patch || typeof fetchImpl !== "function") return -1;
  const started = Date.now();
  const request = serviceBroadcastRequest(url, apiKey, branchId, patch);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(request.url, { ...request.init, signal: controller.signal });
    if (!response?.ok) return -1;
    return Date.now() - started;
  } catch {
    return -1;
  } finally {
    clearTimeout(timer);
  }
}
