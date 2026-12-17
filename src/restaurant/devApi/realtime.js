import { supabase } from "../../lib/supabase";

/** Staging service writes broadcast on this public Supabase Realtime topic. */
export const SERVICE_REALTIME_TOPIC = "nac-khobar-service";

export function subscribeServiceRealtime(onEvent) {
  if (!supabase || typeof onEvent !== "function") return () => {};
  const channel = supabase.channel(SERVICE_REALTIME_TOPIC);
  channel.on("broadcast", { event: "service" }, () => onEvent());
  channel.subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
