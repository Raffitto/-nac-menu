import { createClient } from "@supabase/supabase-js";
import { devToken } from "./client";
import { restaurantApiBase } from "./endpoint";

/** Staging service writes broadcast on this public Supabase Realtime topic. */
export const SERVICE_REALTIME_TOPIC = "nac-khobar-service";

function patchFrom(message) {
  const layers = [message, message?.payload, message?.payload?.payload, message?.payload?.record];
  for (const layer of layers) {
    if (layer?.patch && typeof layer.patch === "object") return layer.patch;
  }
  return null;
}

/** Subscribe to the staging project, not the menu project's realtime socket. */
export function subscribeServiceRealtime(onPatch) {
  if (typeof onPatch !== "function") return () => {};
  let stopped = false;
  let client = null;
  let channel = null;
  const base = restaurantApiBase();
  const token = typeof devToken === "function" ? devToken() : "";
  if (base && token && typeof fetch !== "undefined") {
    fetch(`${base}/service/realtime`, { headers: { authorization: `Bearer ${token}` } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (stopped || !body?.ok || !body.url || !body.anonKey) return;
        client = createClient(body.url, body.anonKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        channel = client.channel(SERVICE_REALTIME_TOPIC, {
          config: { broadcast: { self: false } },
        });
        const deliver = (message) => {
          if (typeof document !== "undefined") document.documentElement.dataset.realtimeHeard = "1";
          const patch = patchFrom(message);
          if (patch) onPatch(patch);
        };
        channel.on("broadcast", { event: "service" }, deliver);
        channel.on("broadcast", { event: "*" }, deliver);
        channel.on("service", {}, deliver);
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED" && typeof document !== "undefined") {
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
