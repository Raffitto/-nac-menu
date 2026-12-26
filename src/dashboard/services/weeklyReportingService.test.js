import {
  aggregateOrdersForPeriod,
  assertReportAccess,
  buildWeeklySnapshotFromSources,
  coverageForDates,
  detectOrderRevisionConflicts,
  eachIsoDateInclusive,
  fetchWeeklyReportingSnapshot,
  latestCompletedWeekEnding,
  matchedPriorYearDate,
  toHalalas,
  weightedAvgCheckMinor,
  weightedAvgGuestMinor,
} from "./weeklyReportingService";
import { PERMISSIONS } from "../config/rbac";

const WEEK_DATES = eachIsoDateInclusive("2026-12-20", "2026-12-26");

function order(date, extras = {}) {
  return {
    source: "foodics",
    source_order_id: extras.id || date + "-1",
    source_revision: extras.revision || "1",
    branch_id: "khobar",
    business_date: date,
    covers: extras.covers ?? 2,
    discount: extras.discount ?? 0,
    net_sales: extras.net_sales ?? 100,
    status: extras.status || "closed",
  };
}

const gmProfile = {
  authenticated: true,
  permissions: [PERMISSIONS.VIEW_REPORTS, PERMISSIONS.EXPORT_DATA],
  allBranches: true,
  branchIds: ["khobar", "riyadh", "jeddah"],
};

describe("weeklyReportingService", () => {
  test("converts SAR to halalas and refuses unavailable averages", () => {
    expect(toHalalas(10.125)).toBe(1013);
    expect(toHalalas(null)).toBeNull();
    expect(weightedAvgGuestMinor(10000, 4)).toBe(2500);
    expect(weightedAvgGuestMinor(10000, 0)).toBeNull();
    expect(weightedAvgGuestMinor(null, 4)).toBeNull();
    expect(weightedAvgCheckMinor(9000, 3)).toBe(3000);
    expect(weightedAvgCheckMinor(9000, 0)).toBeNull();
    expect(weightedAvgCheckMinor(null, 3)).toBeNull();
  });

  test("treats missing days as incomplete and keeps covered zero distinct from Unavailable", () => {
    const rows = WEEK_DATES.filter((d) => d !== "2026-12-26").map((d) => order(d, { net_sales: 0, covers: 0 }));
    const metric = aggregateOrdersForPeriod(rows, WEEK_DATES);
    expect(metric.coverage.label).toBe("6/7 days covered (incomplete period)");
    expect(metric.netSalesMinor).toBeNull();
    expect(metric.incompleteLabel).toBe("Unavailable (incomplete: 6/7 days)");
    expect(metric.partial.netSalesMinor).toBe(0);
    expect(metric.partial.coveredDates).toHaveLength(6);

    const completeZero = aggregateOrdersForPeriod(
      WEEK_DATES.map((d) => order(d, { net_sales: 0, covers: 1 })),
      WEEK_DATES,
    );
    expect(completeZero.netSalesMinor).toBe(0);
    expect(completeZero.coverage.complete).toBe(true);
  });

  test("detects duplicate orders and conflicting revisions without summing them twice", () => {
    const rows = [
      order("2026-12-20", { id: "A", revision: "1", net_sales: 50 }),
      order("2026-12-20", { id: "A", revision: "2", net_sales: 80 }),
    ];
    const conflicts = detectOrderRevisionConflicts(rows);
    expect(conflicts[0].type).toBe("conflicting_revision");
    const metric = aggregateOrdersForPeriod(
      [...WEEK_DATES.slice(1).map((d) => order(d)), ...rows],
      WEEK_DATES,
    );
    expect(metric.conflicts).toHaveLength(1);
    expect(metric.netSalesMinor).toBe(toHalalas(80) + toHalalas(100) * 6);
  });

  test("maps Feb 29 to Feb 28 for matched prior-year dates", () => {
    expect(matchedPriorYearDate("2024-02-29")).toBe("2023-02-28");
    expect(matchedPriorYearDate("2026-12-26")).toBe("2025-12-26");
  });

  test("defaults to the latest Sunday-Saturday week ending in Asia/Riyadh", () => {
    expect(latestCompletedWeekEnding(new Date("2026-12-26T12:00:00+03:00"))).toBe("2026-12-26");
    expect(coverageForDates(WEEK_DATES, new Set(WEEK_DATES)).complete).toBe(true);
  });

  test("builds an immutable draft snapshot with unmapped feeds and no publish flag", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: WEEK_DATES.map((d) => order(d)),
        movements: [],
        invoices: [{ id: "inv-1", invoice_number: "VERIFY-1", notes: "ocr-verify" }],
        recipes: [{ id: "r1", active: true, recipe_type: "menu_item" }],
        ingredients: [{ id: "i1", active: true, recipe_cost_eligible: true, legitimate_zero_cost: false }],
      },
    });
    expect(snapshot.status).toBe("draft_requires_review");
    expect(snapshot.publishAllowed).toBe(false);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(snapshot.unmappedFeeds.every((f) => /Unavailable/.test(f.status))).toBe(true);
    expect(snapshot.stock.wastage.label).toBe("0 covered rows");
    expect(snapshot.exceptions.some((e) => e.type === "hygiene_verify_candidates")).toBe(true);
    expect(snapshot.departmental.notice).toMatch(/pending owner\/Finance KPI signoff/);
  });

  test("checks branch authorization before reads and suppresses results after revocation", async () => {
    const denied = await fetchWeeklyReportingSnapshot({
      branchId: "riyadh",
      weekEnding: "2026-12-26",
      profile: { authenticated: true, permissions: [PERMISSIONS.VIEW_REPORTS], branchIds: ["khobar"], allBranches: false },
      client: { from: jest.fn() },
    });
    expect(denied.suppressed).toBe(true);
    expect(denied.snapshot).toBeNull();

    let calls = 0;
    const client = {
      from() {
        calls += 1;
        const chain = {
          select() { return chain; },
          eq() { return chain; },
          gte() { return chain; },
          lte() { return chain; },
          order() { return chain; },
          limit() { return Promise.resolve({ data: [], error: null }); },
        };
        return chain;
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    };

    const revoked = await fetchWeeklyReportingSnapshot({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      getProfile: () => {
        calls += 1;
        if (calls > 2) {
          return { authenticated: true, permissions: [], branchIds: ["khobar"] };
        }
        return gmProfile;
      },
      client,
    });
    expect(revoked.suppressed).toBe(true);
    expect(assertReportAccess({ profile: gmProfile, branchId: "khobar" }).ok).toBe(true);
  });
});
