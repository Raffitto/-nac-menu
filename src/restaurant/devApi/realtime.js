import { createClient } from "@supabase/supabase-js";
import { devRealtimeConfig } from "./client";
import { SERVICE_REALTIME_EVENT, SERVICE_REALTIME_TOPIC } from "./serviceBroadcast";

export { SERVICE_REALTIME_TOPIC };

function patchFrom(message, branchId) {
  const layers = [message, message?.payload, message?.payload?.payload, message?.payload?.record];
  for (const layer of layers) {
    if (branchId && layer?.branchId && layer.branchId !== branchId) return null;
    if (layer?.patch && typeof layer.patch === "object") return layer.patch;
  }
  return null;
}

/** Subscribe to the staging project, not the menu project's realtime socket. */
export function subscribeServiceRealtime(onPatch, { branchId, onSubscribed } = {}) {
  if (typeof onPatch !== "function") return () => {};
  let stopped = false;
  let client = null;
  let channel = null;
  if (typeof devRealtimeConfig === "function") {
    devRealtimeConfig()
      .then((body) => {
        if (stopped || !body?.ok || !body.url || !body.anonKey) return;
        client = createClient(body.url, body.anonKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        channel = client.channel(SERVICE_REALTIME_TOPIC, {
          config: { broadcast: { self: false } },
        });
        const deliver = (message) => {
          if (stopped) return;
          if (typeof document !== "undefined") document.documentElement.dataset.realtimeHeard = "1";
          const patch = patchFrom(message, branchId);
          if (patch) onPatch(patch);
        };
        channel.on("broadcast", { event: SERVICE_REALTIME_EVENT }, deliver);
        channel.on("broadcast", { event: "*" }, deliver);
        channel.on("service", {}, deliver);
        channel.subscribe((status) => {
          if (stopped || status !== "SUBSCRIBED") return;
          onSubscribed?.();
          if (typeof document !== "undefined") {
            document.documentElement.dataset.realtime = "live";
          }
        });
      })
      .catch(() => {});
  }
  return () => {
    stopped = true;
    if (client && channel) client.removeChannel(channel);
  };
}
