import { supabase } from "../../lib/supabase";

/** Staging service writes broadcast on this public Supabase Realtime topic. */
export const SERVICE_REALTIME_TOPIC = "nac-khobar-service";

export function subscribeServiceRealtime(onPatch) {
  if (!supabase || typeof onPatch !== "function") return () => {};
  const channel = supabase.channel(SERVICE_REALTIME_TOPIC, {
    config: { broadcast: { self: false } },
  });
  channel.on("broadcast", { event: "service" }, (message) => {
    const patch = message?.payload?.patch;
    if (patch) onPatch(patch);
  });
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED" && typeof document !== "undefined") {
      document.documentElement.dataset.realtime = "live";
    }
  });
  return () => {
    supabase.removeChannel(channel);
  };
}
