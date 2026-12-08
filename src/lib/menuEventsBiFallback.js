/**
 * Client-side menu_events aggregation when RPC / rollup returns false zeros or missing item detail.
 */

import { queryMenuEvents, MENU_EVENTS_EXTENDED_SELECT } from "./menuEventsQuery";
import { getBusinessDayRange, getBusinessDayKey } from "../dashboard/utils/businessDay";
import {
  hourInRiyadh,
  fill24HourBuckets,
} from "../dashboard/utils/hourlyBucketLabels";
import { isCategoryNavEvent } from "./menuEventTypes";
import { hoursToRange, rangeToSince } from "../dashboard/utils/rangeState";
import { devLog } from "./devLog";
import { isBiTotalsEmpty } from "./biDashboardNormalize";
import { aggregateSessionQualityFromRows } from "./sessionQualityAggregate";
import { normalizeBranchForRpc } from "../dashboard/utils/branchIdentity";

export { normalizeBranchForRpc };

const ROW_LIMIT = 12000;

export function hoursToFilterRange(hours) {
  const h = Number(hours) || 24;
  return hoursToRange(h);
}

export { isBiTotalsEmpty } from "./biDashboardNormalize";

/** Rollup path omits item-level arrays even when session totals exist. */
export function biNeedsItemDetail(payload) {
  if (!payload || isBiTotalsEmpty(payload)) return false;
  const items = payload.top_items;
  if (Array.isArray(items) && items.length > 0) return false;
  const byType = payload.by_event_type || {};
  return (
    Number(byType.item_open) > 0 ||
    Number(byType.item_impression) > 0 ||
    Number(byType.category_open) > 0
  );
}

function logMenuEventsDiagnostics(ctx) {
  devLog("[menu_events BI]", ctx);
}

function sessionKey(row) {
  const id = (row.session_id || "").trim();
  return id || null;
}

export function aggregateRows(rows, referenceDate = new Date()) {
  const byEventType = {};
  const sessionFirstLang = new Map();
  const itemImpressions = new Map();
  const itemOpens = new Map();
  const categoryOpens = new Map();
  const addonPairs = new Map();
  const searches = new Map();
  const sessions = new Set();
  const qrSessionIds = new Set();
  const categorySessionIds = new Set();
  const itemOpenSessionIds = new Set();
  const hourly = new Map();

  const todayRange = getBusinessDayRange(referenceDate);

  for (const row of rows) {
    const et = row.event_type || "unknown";
    byEventType[et] = (byEventType[et] || 0) + 1;

    const sk = sessionKey(row);
    if (sk) {
      sessions.add(sk);
      if (et === "qr_session_start") qrSessionIds.add(sk);
      if (isCategoryNavEvent(et)) categorySessionIds.add(sk);
      if (et === "item_open") itemOpenSessionIds.add(sk);
      const langRaw = (row.language || "").toString().trim().slice(0, 2).toLowerCase();
      if (!sessionFirstLang.has(sk) && (langRaw === "en" || langRaw === "ar")) {
        sessionFirstLang.set(sk, langRaw);
      }
    }

    const h = row.created_at ? hourInRiyadh(row.created_at) : null;
    if (et === "qr_session_start" && h != null) {
      hourly.set(h, (hourly.get(h) || 0) + 1);
    }

    const name = (row.item_name_en || "").trim();
    if (et === "item_impression" && name) {
      const cur = itemImpressions.get(name) || { impressions: 0, impression_sessions: new Set() };
      cur.impressions += 1;
      if (sk) cur.impression_sessions.add(sk);
      itemImpressions.set(name, cur);
    }
    if (et === "item_open" && name) {
      itemOpens.set(name, (itemOpens.get(name) || 0) + 1);
    }
    if (isCategoryNavEvent(et) && row.category_id) {
      const cid = row.category_id;
      categoryOpens.set(cid, (categoryOpens.get(cid) || 0) + 1);
    }
    if (et === "add_on_click" && name && row.add_on_name) {
      const key = `${name}::${row.add_on_name}`;
      addonPairs.set(key, (addonPairs.get(key) || 0) + 1);
    }
    if ((et === "search_used" || et === "search_submit") && row.search_query) {
      const q = row.search_query.trim().toLowerCase();
      if (q) searches.set(q, (searches.get(q) || 0) + 1);
    }
  }

  const allNames = new Set([...itemImpressions.keys(), ...itemOpens.keys()]);
  const top_items = [...allNames]
    .map((name) => {
      const imp = itemImpressions.get(name);
      const impressions = imp?.impressions || 0;
      const opens = itemOpens.get(name) || 0;
      const impression_sessions = imp?.impression_sessions?.size || 0;
      return {
        name,
        impressions,
        opens,
        impression_sessions,
        visible_duration_ms: 0,
        deep_interest_rate:
          impressions > 0 ? Math.round((opens / impressions) * 1000) / 10 : null,
        avg_visible_duration_ms: 0,
      };
    })
    .filter((t) => t.opens > 0)
    .sort((a, b) => b.opens - a.opens || b.impressions - a.impressions)
    .slice(0, 20);

  const top_categories = [...categoryOpens.entries()]
    .map(([id, opens]) => ({ id, opens }))
    .sort((a, b) => b.opens - a.opens)
    .slice(0, 12);

  const top_addon_pairs = [...addonPairs.entries()]
    .map(([key, clicks]) => {
      const [item, addon] = key.split("::");
      return { item, addon, clicks };
    })
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 12);

  const byLanguage = {};
  for (const lang of sessionFirstLang.values()) {
    byLanguage[lang] = (byLanguage[lang] || 0) + 1;
  }
  const enSess = byLanguage.en || 0;
  const arSess = byLanguage.ar || 0;
  const lang_behavior = {
    en: { sessions: enSess, avg_events: 0, avg_duration: 0 },
    ar: { sessions: arSess, avg_events: 0, avg_duration: 0 },
  };

  const top_searches = [...searches.entries()]
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const by_hour = fill24HourBuckets(
    [...hourly.entries()].map(([hour, count]) => ({
      hour,
      count,
      granularity: "hour",
    })),
  );

  const todayQrSessions = new Set();
  const todayUniqueSessions = new Set();
  for (const row of rows) {
    const t = row.created_at ? new Date(row.created_at) : null;
    if (!t || t < todayRange.start || t > todayRange.end) continue;
    const sk = sessionKey(row);
    if (!sk) continue;
    todayUniqueSessions.add(sk);
    if (row.event_type === "qr_session_start") todayQrSessions.add(sk);
  }

  const sessionMetrics = aggregateSessionQualityFromRows(rows);

  return {
    total_events: rows.length,
    total_sessions: Math.max(sessions.size, sessionMetrics.total_sessions),
    by_language: byLanguage,
    by_event_type: byEventType,
    top_items,
    top_categories,
    top_addon_pairs,
    top_searches,
    by_hour,
    by_hour_qr: by_hour,
    dead_zones: [],
    lost_searches: [],
    session_quality: sessionMetrics.session_quality,
    lang_behavior,
    by_language_sessions: byLanguage,
    bounce_sessions: sessionMetrics.bounce_sessions,
    deep_sessions: sessionMetrics.deep_sessions,
    avg_time_spent: sessionMetrics.avg_time_spent,
    avg_items_per_session: sessionMetrics.avg_items_per_session,
    today_unique_sessions: todayUniqueSessions.size,
    today_qr_sessions: todayQrSessions.size,
    funnel: sessionMetrics.funnel?.distinct_session_hashes === true
      ? sessionMetrics.funnel
      : {
          distinct_session_hashes: true,
          qr_scans: qrSessionIds.size,
          category_opens: categorySessionIds.size,
          item_opens: itemOpenSessionIds.size,
        },
    session_diagnostics: sessionMetrics.session_diagnostics,
    strongest_hour: (() => {
      if (!by_hour.length) return null;
      const peak = by_hour.reduce((best, h) => (h.count > best.count ? h : best), by_hour[0]);
      const h = Number(peak.hour);
      return Number.isFinite(h) && h >= 0 && h <= 23 ? h : null;
    })(),
    business_day: {
      key: getBusinessDayKey(referenceDate),
      timezone: "Asia/Riyadh",
      note: "Operational day 03:00 – 02:59",
    },
    partial_mode: true,
    aggregation_note: "Aggregated from menu_events (client fallback)",
  };
}

/**
 * Fetch menu_events in range and build a get_bi_dashboard-shaped payload.
 */
export async function fetchBiFromMenuEvents(supabase, { branch = null, hours = 24 } = {}) {
  if (!supabase) return null;

  const pBranch = normalizeBranchForRpc(branch);
  const range = hoursToFilterRange(hours);
  const since = rangeToSince(range);
  const businessWindow = getBusinessDayRange();

  logMenuEventsDiagnostics({
    phase: "fetch_start",
    branch: pBranch,
    hours,
    range,
    businessDay: businessWindow,
    since,
  });

  let countQuery = supabase
    .from("menu_events")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since)
    .lte("created_at", new Date().toISOString());
  if (pBranch) countQuery = countQuery.eq("branch_id", pBranch);
  const countRes = await countQuery;
  const rowCount = countRes.count ?? 0;

  logMenuEventsDiagnostics({
    phase: "count",
    menu_events_in_range: rowCount,
    count_error: countRes.error?.message || null,
    filters: { branch: pBranch, since, hours, range },
  });

  if (countRes.error || rowCount === 0) {
    return null;
  }

  const { data: rows, error } = await queryMenuEvents(
    supabase,
    MENU_EVENTS_EXTENDED_SELECT,
    (q) => {
      let query = q
        .gte("created_at", since)
        .lte("created_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT);
      if (pBranch) query = query.eq("branch_id", pBranch);
      return query;
    },
  );

  if (error) {
    logMenuEventsDiagnostics({ phase: "query_error", message: error.message });
    return null;
  }

  const list = rows || [];
  logMenuEventsDiagnostics({
    phase: "aggregating",
    fetched_rows: list.length,
    capped: list.length >= ROW_LIMIT,
  });

  if (!list.length) return null;

  return aggregateRows(list);
}

/**
 * Item-level slices only (merge into rollup / partial RPC payloads).
 */
export async function fetchBiItemDetailFromMenuEvents(supabase, { branch = null, hours = 24 } = {}) {
  const full = await fetchBiFromMenuEvents(supabase, { branch, hours });
  if (!full) return null;
  return {
    top_items: full.top_items,
    top_categories: full.top_categories,
    top_addon_pairs: full.top_addon_pairs,
    top_searches: full.top_searches,
    dead_zones: full.dead_zones,
  };
}

/** Session-quality metrics only (rollup / RPC gaps). */
export async function fetchBiSessionQualityFromMenuEvents(supabase, { branch = null, hours = 24 } = {}) {
  const full = await fetchBiFromMenuEvents(supabase, { branch, hours });
  if (!full) return null;
  return {
    session_quality: full.session_quality,
    bounce_sessions: full.bounce_sessions,
    deep_sessions: full.deep_sessions,
    avg_time_spent: full.avg_time_spent,
    avg_items_per_session: full.avg_items_per_session,
    total_sessions: full.total_sessions,
    funnel: full.funnel,
    session_diagnostics: full.session_diagnostics,
  };
}
