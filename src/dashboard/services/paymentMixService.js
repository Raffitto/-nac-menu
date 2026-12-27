/**
 * Read-only Cash-Up payment mix from ask_nac_structured_facts.
 * Missing facts stay Unavailable. Never synthesizes a zero mix.
 */

import { supabase } from "../../lib/supabase";
import { paymentMixFromFacts } from "./executiveChartData";
import { cachedDashboardQuery } from "./dashboardQueryCache";

export async function fetchPaymentMix({ branchId = "khobar", supabaseClient = supabase } = {}) {
  const branch = String(branchId || "khobar");
  if (!supabaseClient) {
    return { status: "unavailable", parts: [], latestDate: null, reason: "Supabase client not configured." };
  }

  return cachedDashboardQuery(["payment-mix", branch], async () => {
    try {
      const res = await supabaseClient
        .from("ask_nac_structured_facts")
        .select("metric_key,metric_value,dimensions,period_end,branch_id,report_type")
        .eq("branch_id", branch)
        .eq("report_type", "cash_up")
        .eq("metric_key", "payment_method")
        .is("archived_at", null)
        .order("period_end", { ascending: false })
        .limit(80);
      if (res?.error) {
        return { status: "unavailable", parts: [], latestDate: null, reason: "Payment mix is unavailable." };
      }
      const rows = Array.isArray(res?.data) ? res.data : [];
      const latestDate = rows[0]?.period_end || null;
      const latestRows = latestDate ? rows.filter((row) => row.period_end === latestDate) : rows;
      const parts = paymentMixFromFacts(latestRows);
      if (!parts.length) {
        return { status: "unavailable", parts: [], latestDate, reason: "No Cash-Up payment mix facts for this branch." };
      }
      return { status: "live", parts, latestDate, reason: null };
    } catch {
      return { status: "unavailable", parts: [], latestDate: null, reason: "Payment mix is unavailable." };
    }
  });
}
