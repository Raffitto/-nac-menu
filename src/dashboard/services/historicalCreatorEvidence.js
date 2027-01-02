/**
 * Separate historical Foodics creator-report evidence. Never replace completed
 * checks, cash-up, or posted accounting figures; never add the sources together.
 */
import { fetchAllPagedRows } from "./postgrestPagedQuery";
import {
  addDaysIso, assertReportAccess, coverageForDates, eachIsoDateInclusive,
  matchedPriorYearDate, parseIsoDate,
} from "./weeklyReportingService";

export const HISTORICAL_CREATOR_BASIS =
  "Foodics daily sales-by-creator report (reported Ex-VAT net, checks and covers), separate historical aggregate evidence; not completed-order or accounting totals.";

export function historicalCreatorWindows(weekEnding) {
  const end = parseIsoDate(weekEnding);
  if (!end) return null;
  const priorEnd = matchedPriorYearDate(end);
  const make = (start, finish) => ({ start, end: finish, dates: eachIsoDateInclusive(start, finish) });
  return {
    mtd: make(end.slice(0, 8) + "01", end),
    ytd: make(end.slice(0, 4) + "-01-01", end),
    lyMtd: make(priorEnd.slice(0, 8) + "01", priorEnd),
    lyYtd: make(priorEnd.slice(0, 4) + "-01-01", priorEnd),
    trend90: make(addDaysIso(end, -89), end),
  };
}

/** Only fetch the union of required dates, not all intervening history. */
export function planHistoricalCreatorReads(windows) {
  if (!windows) return [];
  const intervals = [windows.ytd, windows.lyYtd, windows.trend90]
    .filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
  const merged = [];
  for (const next of intervals) {
    const last = merged.at(-1);
    if (last && next.start <= addDaysIso(last.end, 1)) {
      if (next.end > last.end) last.end = next.end;
    } else merged.push({ start: next.start, end: next.end });
  }
  return merged;
}

function numeric(value) {
  if ((typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function countMetric(value) {
  const n = numeric(value);
  return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * Aggregate only exact branch/current/day report rows from successful reads.
 * A malformed or duplicate source row invalidates that day's aggregate rather
 * than undercounting or turning a blank metric into zero.
 */
export function buildHistoricalCreatorEvidence({ branchId, weekEnding, reads = [] }) {
  const windows = historicalCreatorWindows(weekEnding);
  if (!branchId || !windows) return null;
  const allowed = new Set(planHistoricalCreatorReads(windows)
    .flatMap(({ start, end }) => eachIsoDateInclusive(start, end)));
  const queried = new Set();
  const invalidDates = new Set();
  const seenKeys = new Map();
  const byDate = new Map();
  const failedRanges = [];

  for (const read of reads) {
    const dates = eachIsoDateInclusive(read.start, read.end).filter(d => allowed.has(d));
    if (!read.ok || !Array.isArray(read.rows)) {
      failedRanges.push({ start: read.start, end: read.end });
      continue;
    }
    const readDates = new Set(dates);
    for (const date of dates) queried.add(date);
    for (const row of read.rows) {
      const date = parseIsoDate(row?.business_date);
      if (!date || !readDates.has(date)) continue;
      if (row.branch_id !== branchId || row.is_current !== true ||
          row.grain !== "day" || row.report_type !== "sales_by_creator") {
        invalidDates.add(date);
        continue;
      }
      const key = typeof row.business_key === "string" ? row.business_key.trim() : "";
      if (!key) { invalidDates.add(date); continue; }
      if (seenKeys.has(key)) {
        invalidDates.add(date);
        invalidDates.add(seenKeys.get(key));
        continue;
      }
      seenKeys.set(key, date);
      const net = numeric(row.metrics?.net_sales);
      const checks = countMetric(row.metrics?.order_count);
      const covers = countMetric(row.metrics?.guest_count);
      if (net === null || checks === null || covers === null) {
        invalidDates.add(date);
        continue;
      }
      const current = byDate.get(date) || { date, net: 0, checks: 0, covers: 0, rows: 0 };
      current.net += net;
      current.checks += checks;
      current.covers += covers;
      current.rows += 1;
      byDate.set(date, current);
    }
  }
  const daily = [...byDate.values()].filter(row => !invalidDates.has(row.date)).map(row => ({
    date: row.date, netSalesMinor: Math.round(row.net * 100),
    checks: row.checks, covers: row.covers, rows: row.rows,
  })).sort((a,b) => a.date.localeCompare(b.date));

  const dailyMap = new Map(daily.map(row => [row.date,row]));
  const period = ({ start, end, dates }) => {
    const coverage = coverageForDates(dates, new Set(dailyMap.keys()));
    const covered = coverage.coveredDates.map(date => dailyMap.get(date));
    return {
      start, end, coverage,
      queriedDays: dates.filter(date => queried.has(date)).length,
      invalidDates: dates.filter(date => invalidDates.has(date)),
      coveredNetMinor: covered.length ? covered.reduce((sum, row) => sum + row.netSalesMinor, 0) : null,
      checks: covered.length ? covered.reduce((sum,row) => sum + row.checks,0) : null,
      covers: covered.length ? covered.reduce((sum,row) => sum + row.covers,0) : null,
    };
  };
  return {
    branchId, weekEnding, basis: HISTORICAL_CREATOR_BASIS,
    periods: Object.fromEntries(["mtd","ytd","lyMtd","lyYtd"].map(key => [key,period(windows[key])])),
    daily, failedRanges,
    comparisonWindow: { start: windows.trend90.start, end: windows.trend90.end, expected: windows.trend90.dates.length },
  };
}

/** Match only existing canonical daily evidence, never silently extend it. */
export function compareHistoricalCreatorTrend(evidence, canonicalTrend) {
  if (!evidence) return null;
  const { start, end, expected } = evidence.comparisonWindow;
  const valid = new Map();
  const duplicateDates = new Set();
  for (const row of Array.isArray(canonicalTrend) ? canonicalTrend : []) {
    const date = parseIsoDate(row?.date);
    if (!date || date < start || date > end) continue;
    if (valid.has(date) || duplicateDates.has(date)) {
      duplicateDates.add(date); valid.delete(date); continue;
    }
    const net = numeric(row.netSalesMinor);
    const checks = countMetric(row.orders);
    const covers = countMetric(row.guests);
    if (net === null || !Number.isSafeInteger(net) || checks === null || covers === null) {
      duplicateDates.add(date); continue;
    }
    valid.set(date, { net, checks, covers });
  }
  const creatorDates = evidence.daily.filter(row => row.date >= start && row.date <= end);
  const comparison = creatorDates.filter(row => valid.has(row.date)).map(row => {
    const canonical = valid.get(row.date);
    return {
      date: row.date, creatorNetMinor: row.netSalesMinor, canonicalNetMinor: canonical.net,
      netDeltaMinor: row.netSalesMinor - canonical.net,
      checkDelta: row.checks - canonical.checks, coverDelta: row.covers - canonical.covers,
    };
  });
  const discrepancies = comparison.filter(row =>
    Math.abs(row.netDeltaMinor) > 2 || row.checkDelta !== 0 || row.coverDelta !== 0);
  return {
    start, end, expected,
    creatorDays: creatorDates.length, canonicalDays: valid.size,
    comparedDays: comparison.length, matchingDays: comparison.length - discrepancies.length,
    discrepancies, toleranceMinor: 2,
  };
}

/** Narrow authenticated retrieval; failed/truncated ranges are not evidence. */
export async function fetchHistoricalCreatorEvidence({
  client, profile, accountId, branchId, weekEnding, signal,
}) {
  const access = assertReportAccess({profile, branchId});
  const windows = historicalCreatorWindows(weekEnding);
  if (!client || !profile?.authenticated || profile.assignmentPending || !accountId ||
      !branchId || !access.ok || access.branchId !== branchId || !windows ||
      typeof client.auth?.getSession !== "function") {
    throw new Error("Historical creator report access unavailable.");
  }
  const checkAccount = async () => {
    if (signal?.aborted) throw new Error("Historical request cancelled.");
    const result = await client.auth.getSession();
    if (result?.error || result?.data?.session?.user?.id !== accountId) {
      throw new Error("Historical report account changed.");
    }
  };
  await checkAccount();
  const reads = await Promise.all(planHistoricalCreatorReads(windows).map(async range => {
    try {
      const result = await fetchAllPagedRows(() => {
        if (signal?.aborted) throw new Error("Historical request cancelled.");
        let q = client.from("foodics_normalized_observations")
          .select("business_key,branch_id,report_type,grain,business_date,metrics,is_current")
          .eq("branch_id",branchId).eq("report_type","sales_by_creator")
          .eq("grain","day").eq("is_current",true)
          .gte("business_date",range.start).lte("business_date",range.end)
          .order("business_date",{ascending:true}).order("business_key",{ascending:true});
        if(signal && typeof q.abortSignal === "function") q=q.abortSignal(signal);
        return q;
      },{maxRows:10000});
      return {...range,ok:!result?.error && !result?.truncated && Array.isArray(result?.data),
        rows:result?.data};
    } catch {
      return {...range,ok:false};
    }
  }));
  await checkAccount();
  return buildHistoricalCreatorEvidence({branchId,weekEnding,reads});
}
