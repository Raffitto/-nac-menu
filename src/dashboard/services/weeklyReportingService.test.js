import {
  aggregateOrdersForPeriod,
  beverageSales,
  applyV3WastageToSnapshot,
  assertReportAccess,
  buildWeeklySnapshotFromSources,
  coverageForDates,
  detectOrderRevisionConflicts,
  eachIsoDateInclusive,
  fetchWeeklyReportingSnapshot,
  buildStockPack,
  googleReputationAtWeekEnd,
  planWeeklyOrderReads,
  weeklyMenuActivity,
  cashUpArchiveEvidence,
  defaultDepartmentWeek,
  latestCompletedWeekEnding,
  wastageV3ParsedFromFacts,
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
    status: extras.status || "completed",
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


  test("does not certify open-only, void-only, null-sale, or mixed-valid-invalid days as zero or complete", () => {
    const rows = [
      order(WEEK_DATES[0], {status:"open", net_sales: 100}),
      order(WEEK_DATES[1], {status:"voided", net_sales: 0}),
      {...order(WEEK_DATES[2]), net_sales:null},
      order(WEEK_DATES[3], {id:"known-completed", net_sales:115}),
      {...order(WEEK_DATES[3], {id:"malformed-completed"}), net_sales:"  "},
      order(WEEK_DATES[4], {net_sales:0, covers:0}),
      order(WEEK_DATES[5], {net_sales:115}),
    ];
    const metric = aggregateOrdersForPeriod(rows, WEEK_DATES);
    expect(metric.netSalesMinor).toBeNull();
    expect(metric.coverage.coveredDates).toEqual(WEEK_DATES.slice(4, 6));
    expect(metric.partial).toMatchObject({netSalesMinor:10000, orders:2, zeroValueCompletedOrders:1});
    expect(metric.conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({type:"unverified_completed_sales_dates", dates:expect.arrayContaining([
        expect.objectContaining({date:WEEK_DATES[0],openOrders:1}),
        expect.objectContaining({date:WEEK_DATES[2],invalidCompletedSales:1}),
        expect.objectContaining({date:WEEK_DATES[3],invalidCompletedSales:1}),
      ])}),
    ]));
    expect(aggregateOrdersForPeriod(rows.slice(0,3), WEEK_DATES).partial).toBeNull();
  });

  test("preserves valid net sales but refuses to synthesize missing guest and discount amounts", () => {
    const metric = aggregateOrdersForPeriod([
      {...order(WEEK_DATES[0], {net_sales:115}), covers:null, discount:null},
    ], [WEEK_DATES[0]]);
    expect(metric).toMatchObject({netSalesMinor:10000,orders:1,guests:null,avgGuestMinor:null,discountMinor:null,discountExVatMinor:null});
  });

  test("only exposes mapped completed beverage item-line evidence as Ex-VAT partial, not a financial total", () => {
    const item = (date, category, amount, status="completed", branch="khobar") =>
      ({business_date:date,canonical_category:category,net_amount:amount,status,branch_id:branch});
    const rows = [
      item(WEEK_DATES[0],"coffee",220),  // 10 Cortado x SAR22 => SAR191.30 Ex-VAT.
      item(WEEK_DATES[0],"other_beverage",115),
      item(WEEK_DATES[0],"unclassified",99),
      item(WEEK_DATES[0],"coffee",100,"open"),
      item(WEEK_DATES[0],"coffee",100,"voided"),
      item(WEEK_DATES[0],"coffee",null),
      item(WEEK_DATES[0],"coffee",115,"completed","hettin"),
      item(WEEK_DATES[1],"coffee",115,"open"),
      item("2026-12-19","coffee",115),
    ];
    const result = beverageSales(rows,WEEK_DATES,"khobar");
    expect(result).toMatchObject({
      netSalesMinor:null, partialMinor:29130, status:"partial", mappedRows:2,
      unclassifiedRows:1, missingAmountRows:1, excludedNonCompletedRows:3,
      coverage:{available:1,expected:7,complete:false},
    });
    expect(result.basis).toMatch(/not a complete beverage sales total/);
    expect(result.coverage.label).toBe("1/7 dates with completed item-line evidence");
    const allDates = beverageSales(WEEK_DATES.map(d=>item(d,"coffee",115)),WEEK_DATES,"khobar");
    expect(allDates).toMatchObject({netSalesMinor:null,partialMinor:70000,status:"partial",coverage:{complete:true}});
    expect(beverageSales([item(WEEK_DATES[0],"food",115)],WEEK_DATES,"khobar")).toMatchObject({partialMinor:null,status:"unavailable"});
    expect(beverageSales([item(WEEK_DATES[0],"coffee",0)],WEEK_DATES,"khobar")).toMatchObject({partialMinor:0,status:"partial"});
    expect(beverageSales([item(WEEK_DATES[0],"coffee",100,"open")],WEEK_DATES,"khobar").partialMinor).toBeNull();
  });

  test("departmental report never prints management-week beverage evidence for another V3 range", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId:"khobar",weekEnding:"2026-12-26",sources:{
        orders:WEEK_DATES.map(d=>order(d)),
        orderItems:[{business_date:WEEK_DATES[0],canonical_category:"coffee",net_amount:220,status:"completed",branch_id:"khobar"}],
      },
    });
    expect(snapshot.departmental.bar).toMatchObject({
      beverageSalesMinor:null,mappedBeverageExVatSubtotal:"191.30 SAR",beverageStatus:"partial",
      beverageScope:"2026-12-20 to 2026-12-26",
    });
    const rebound = applyV3WastageToSnapshot(snapshot,{ok:true,records:[]},{deptStartDate:"2026-12-27",deptEndDate:"2026-12-30"});
    expect(rebound.departmental.bar).toMatchObject({
      mappedBeverageExVatSubtotal:"Unavailable", beverageStatus:"unavailable",
      beverageCoverage:"Department dates differ from the management-week sales query.",
    });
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
    expect(metric.grossSalesMinor).toBe(toHalalas(80) + toHalalas(100) * 6);
    expect(metric.netSalesMinor).toBe(Math.round((toHalalas(80) + toHalalas(100) * 6) / 1.15));
  });

  test("aggregates the exact Dec 20-26 completed commerce_orders week on the Ex-VAT basis", () => {
    const dates = WEEK_DATES;
    const orders = [];
    let remainingOrders = 728;
    let remainingCovers = 1570;
    let remainingSales = 128214;
    let remainingDiscount = 69;
    dates.forEach((date, dayIdx) => {
      const dayOrders = dayIdx === dates.length - 1 ? remainingOrders : 104;
      for (let i = 0; i < dayOrders; i += 1) {
        const last = remainingOrders === 1;
        const covers = last ? remainingCovers : Math.floor(remainingCovers / remainingOrders);
        const netSales = last ? remainingSales : Number((remainingSales / remainingOrders).toFixed(2));
        const discount = last ? remainingDiscount : Number((remainingDiscount / remainingOrders).toFixed(2));
        orders.push(order(date, {
          id: date + "-" + i,
          covers,
          net_sales: netSales,
          discount,
        }));
        remainingOrders -= 1;
        remainingCovers -= covers;
        remainingSales = Number((remainingSales - netSales).toFixed(2));
        remainingDiscount = Number((remainingDiscount - discount).toFixed(2));
      }
    });
    for (let i = 0; i < 28; i += 1) {
      orders.push(order("2026-12-26", {
        id: "open-" + i,
        status: "open",
        covers: 1,
        net_sales: 50,
        discount: 0,
      }));
    }

    expect(orders.filter((row) => row.status === "completed")).toHaveLength(728);
    const metric = aggregateOrdersForPeriod(orders, dates);
    expect(metric.orders).toBe(728);
    expect(metric.guests).toBe(1570);
    expect(metric.grossSalesMinor).toBe(12821400);
    expect(metric.netSalesMinor).toBe(11149043);
    expect(metric.vatMinor).toBe(1672357);
    expect(metric.discountMinor).toBe(6900);
    expect(metric.discountExVatMinor).toBe(6000);
    expect(metric.openOrders).toBe(28);
    expect(metric.coverage.label).toBe("7/7 days covered");
    expect(metric.coverage.complete).toBe(true);

    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: { orders },
    });
    expect(snapshot.commercial.week.netSalesMinor).toBe(11149043);
    expect(snapshot.commercial.week.grossSalesMinor).toBe(12821400);
    expect(snapshot.commercial.week.vatMinor).toBe(1672357);
    expect(snapshot.commercial.week.coverage.available).toBe(7);
    expect(snapshot.commercial.week.coverage.expected).toBe(7);
  });

  test("maps Feb 29 to Feb 28 for matched prior-year dates", () => {
    expect(matchedPriorYearDate("2024-02-29")).toBe("2023-02-28");
    expect(matchedPriorYearDate("2026-12-26")).toBe("2025-12-26");
  });

  test("defaults to the latest Sunday-Saturday week ending in Asia/Riyadh", () => {
    expect(latestCompletedWeekEnding(new Date("2026-12-26T12:00:00+03:00"))).toBe("2026-12-19");
    expect(latestCompletedWeekEnding(new Date("2026-12-27T02:59:59+03:00"))).toBe("2026-12-19");
    expect(latestCompletedWeekEnding(new Date("2026-12-27T03:00:00+03:00"))).toBe("2026-12-26");
    expect(coverageForDates(WEEK_DATES, new Set(WEEK_DATES)).complete).toBe(true);
  });

  test("defaults department dates to the Sunday six days before the completed Saturday", () => {
    expect(defaultDepartmentWeek(new Date("2026-12-28T09:00:00+03:00"))).toEqual({
      start: "2026-12-20",
      end: "2026-12-26",
    });
    expect(defaultDepartmentWeek(new Date("2026-12-28T09:00:00+03:00")).start <= "2026-12-26").toBe(true);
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
    expect(snapshot.stock.coverageLabel).toBe("No verified entries for this week");
    expect(snapshot.exceptions.some((e) => e.type === "hygiene_verify_candidates")).toBe(true);
    expect(snapshot.departmental.notice).toMatch(/pending owner\/Finance KPI signoff/);
  });

  test("classifies John department rows without fabricating SKUs or misattributing unmapped departments", () => {
    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: {
        orders: WEEK_DATES.map((d) => order(d)),
        ingredients: [
          { id: "raw-1", canonical_name: "Tomato", human_code: "RM-1", inventory_classification: "food_ingredient", base_inventory_unit: "gram" },
          { id: "prep-1", canonical_name: "Sauce", inventory_classification: "preparation", base_inventory_unit: "millilitre" },
          { id: "unk-1", canonical_name: "Mystery", inventory_classification: "other" },
        ],
        recipes: [],
        movements: [
          {
            id: "m1",
            ingredient_id: "raw-1",
            movement_type: "disposal",
            original_quantity: 12,
            original_unit: "gram",
            signed_canonical_quantity: -12,
            canonical_unit: "gram",
            business_date: "2026-12-21",
            reason_code: "spoilage",
            metadata: { department: "BOH" },
          },
          {
            id: "m2",
            ingredient_id: "prep-1",
            movement_type: "transfer_out",
            original_quantity: 2,
            original_unit: "millilitre",
            business_date: "2026-12-22",
            metadata: { department: "BAR", destination: "Khobar Bar" },
          },
          {
            id: "m3",
            ingredient_id: "unk-1",
            movement_type: "disposal",
            original_quantity: 1,
            original_unit: "each",
            business_date: "2026-12-23",
            metadata: {},
          },
          {
            id: "m4",
            ingredient_id: "raw-1",
            movement_type: "staff_meal",
            original_quantity: 3,
            original_unit: "gram",
            unit_cost: null,
            business_date: "2026-12-24",
            metadata: { department: "BOH" },
          },
        ],
      },
    });
    expect(snapshot.stock.john.boh_raw_waste).toHaveLength(1);
    expect(snapshot.stock.john.boh_raw_waste[0].sku).toBe("RM-1");
    expect(snapshot.stock.john.boh_raw_waste[0].days["2026-12-20"]).toBeNull();
    expect(snapshot.stock.john.boh_raw_waste[0].days["2026-12-21"]).toBe(12);
    expect(snapshot.stock.john.bar_production_transfer[0].sku).toBe("");
    expect(snapshot.stock.john.bar_production_transfer[0].destinationsByDay["2026-12-22"]).toBe("Khobar Bar");
    expect(snapshot.stock.john.boh_staff_food[0].unitPrice).toBeNull();
    expect(snapshot.exceptions.some((e) => e.type === "unmapped_department" && e.id === "m3")).toBe(true);
    expect(snapshot.stock.john.boh_raw_waste.some((row) => row.item === "Mystery")).toBe(false);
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
          is() { return chain; },
          limit() { return Promise.resolve({ data: [], error: null }); },
          range() { return Promise.resolve({ data: [], error: null }); },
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

  test("reconstructs synced wastage_v3 facts without inventing rows", () => {
    const parsed = wastageV3ParsedFromFacts([
      {
        dimensions: {
          pendingExcludedCount: 1,
          unverifiedBlankStatusCount: 0,
          record: { date: "2026-12-21", item: "Tomato", qty: 12, department: "BOH", type: "Waste" },
        },
      },
    ]);
    expect(parsed.ok).toBe(true);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.pendingExcludedCount).toBe(1);
    expect(wastageV3ParsedFromFacts([]).ok).toBe(false);
  });

  test("pages commerce_orders past the PostgREST 1,000-row cap so December completed and open orders are kept", async () => {
    const orders = [];
    for (let i = 0; i < 1200; i += 1) {
      orders.push({
        source: "foodics",
        source_order_id: "old-" + i,
        source_revision: "1",
        branch_id: "khobar",
        business_date: "2026-11-02",
        covers: 1,
        discount: 0,
        net_sales: 10,
        status: "completed",
      });
    }
    eachIsoDateInclusive("2026-12-20", "2026-12-26").forEach((date) => {
      orders.push({
        source: "foodics",
        source_order_id: date + "-c",
        source_revision: "1",
        branch_id: "khobar",
        business_date: date,
        covers: 2,
        discount: 0,
        net_sales: 115,
        status: "completed",
      });
    });
    orders.push({
      source: "foodics",
      source_order_id: "open-dec-26",
      source_revision: "1",
      branch_id: "khobar",
      business_date: "2026-12-26",
      covers: 1,
      discount: 0,
      net_sales: 50,
      status: "open",
    });

    const client = {
      from(table) {
        const chain = {
          select() { return chain; },
          eq() { return chain; },
          gte() { return chain; },
          lte() { return chain; },
          is() { return chain; },
          order() { return chain; },
          limit() { return Promise.resolve({ data: [], error: null }); },
          range(from, to) {
            if (table !== "commerce_orders") {
              return Promise.resolve({ data: [], error: null });
            }
            return Promise.resolve({ data: orders.slice(from, to + 1), error: null });
          },
        };
        return chain;
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    };

    const result = await fetchWeeklyReportingSnapshot({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      profile: gmProfile,
      client,
    });
    expect(result.ok).toBe(true);
    expect(result.snapshot.commercial.week.coverage.complete).toBe(true);
    expect(result.snapshot.commercial.week.orders).toBe(7);
    expect(result.snapshot.commercial.week.openOrders).toBe(1);
    expect(result.snapshot.commercial.week.netSalesMinor).not.toBeNull();
  });
});

test("selected week remains complete when historical orders fail (synthetic audit regression)", async () => {
  // Synthetic data reproduces the audit's totals; not production order records.
  const rows = Array.from({ length: 728 }, (_, i) => order(WEEK_DATES[i % 7], {
    id: "synthetic-" + i, covers: i < 114 ? 3 : 2,
    net_sales: i === 0 ? 128214 - 727 * 176 : 176,
    discount: i === 0 ? 69 : 0,
  }));
  for (let i = 0; i < 28; i++) rows.push(order(WEEK_DATES[i % 7], { id: "open-" + i, status: "open" }));
  const client = {
    from(table) {
      let start;
      const chain = {
        select() { return chain; }, eq() { return chain; }, is() { return chain; },
        gte(col, value) { if (col === "business_date") start = value; return chain; },
        lte() { return chain; }, order() { return chain; },
        limit() { return Promise.resolve({ data: [], error: null }); },
        range(from, to) {
          if (table !== "commerce_orders") return Promise.resolve({ data: [], error: null });
          if (start !== WEEK_DATES[0]) return Promise.resolve({ error: { message: "history timeout" } });
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
        then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); },
      };
      return chain;
    },
    rpc() { return Promise.resolve({ data: null, error: null }); },
  };
  const result = await fetchWeeklyReportingSnapshot({ branchId: "khobar", weekEnding: "2026-12-26", profile: gmProfile, client });
  expect(result.sourceErrors).toContain("commerce_orders_history");
  expect(result.snapshot.commercial.week).toMatchObject({
    orders: 728, guests: 1570, netSalesMinor: 11149043, grossSalesMinor: 12821400,
    vatMinor: 1672357, openOrders: 28, coverage: { available: 7, complete: true },
  });
  expect(result.snapshot.commercial.mtd.netSalesMinor).toBeNull();
});


test("weekly public Google rating uses only valid branch snapshots as of the week end", () => {
  const rows = [
    { branch_id: "khobar", snapshot_date: "2026-12-28", rating: 5, review_count: 4600 },
    { branch_id: "riyadh", snapshot_date: "2026-12-26", rating: 4.9, review_count: 200 },
    { branch_id: "khobar", snapshot_date: "2026-12-26", rating: null, review_count: 4500 },
    { branch_id: "khobar", snapshot_date: "2026-12-24", rating: 4.5, review_count: 4501 },
    { branch_id: "khobar", snapshot_date: "2026-12-22", rating: 4.4, review_count: 4490 },
  ];
  expect(googleReputationAtWeekEnd(rows, "khobar", "2026-12-26")).toEqual({ date: "2026-12-24", rating: 4.5, count: 4501 });
  const snapshot = buildWeeklySnapshotFromSources({ branchId: "khobar", weekEnding: "2026-12-26", sources: { googleSnapshots: rows } });
  expect(snapshot.reviews).toMatchObject({ googleRating: 4.5, googleReviewCount: 4501, googleSnapshotDate: "2026-12-24" });
  expect(snapshot.departmental.reception).toMatchObject({ googleRating: 4.5, googleReviewCount: 4501 });
  expect(snapshot.unmappedFeeds.some((feed) => feed.id === "google_rating")).toBe(false);
  const missing = buildWeeklySnapshotFromSources({ branchId: "khobar", weekEnding: "2026-12-19", sources: { googleSnapshots: rows } });
  expect(missing.reviews.googleRating).toBeNull();
  expect(missing.unmappedFeeds.find((feed) => feed.id === "google_rating").status).toMatch(/no verified stored snapshot/);
});

test("John's V3 categories do not mix unrelated stock movements and show the actual mapped date", () => {
  const ingredients = [{ id: "raw-1", canonical_name: "Tomato", human_code: "RM-1", inventory_classification: "food_ingredient", base_inventory_unit: "gram" }];
  const movements = [{ id:"m1", ingredient_id:"raw-1", movement_type:"disposal", original_quantity:12, original_unit:"gram", business_date:"2026-12-21", metadata:{department:"BOH"} }];
  const v3Wastage = { ok: true, records: [
    { date: "2026-12-24", item: "Lime cordial", qty: 1, unit: "litre", department: "BAR", type: "Waste", sheetKey: "bar_production_waste", movementKind: "waste", sku:"BAR-1", estCost: null },
    { date: "2026-12-26", item: "Unmapped", qty: 5, unit: "gram", department: "BOH", type: "Waste", sheetKey: null, movementKind: "waste" },
    { date: "2026-12-27", item: "Next week", qty: 1, unit: "litre", department: "BAR", type: "Waste", sheetKey: "bar_production_waste", movementKind: "waste", estCost: null },
  ] };
  const pack = buildStockPack({ movements, ingredients, recipes: [], invoices: [], weekDates: WEEK_DATES, branchId: "khobar", v3Wastage });
  expect(pack.source).toBe("v3_wastage_workbook");
  expect(pack.john.boh_raw_waste).toEqual([]);
  expect(pack.john.bar_production_waste).toHaveLength(1);
  expect(pack.lastMappedEntryDate).toBe("2026-12-24");
  expect(pack.mappedEntryDates).toEqual(["2026-12-24"]);
  const snapshot = buildWeeklySnapshotFromSources({ branchId:"khobar", weekEnding:"2026-12-26", sources:{ movements, ingredients, v3Wastage } });
  expect(snapshot.provenance.stock).toMatchObject({ source:"v3_wastage_workbook", revisionOrFreshness:"2026-12-24", coveredDays:{expected:7, available:1} });
  const empty = buildStockPack({ movements, ingredients, recipes: [], invoices: [], weekDates: WEEK_DATES, branchId: "khobar", v3Wastage: { ok: true, records: [] } });
  expect(empty.source).toBe("v3_wastage_workbook");
  expect(empty.lastMappedEntryDate).toBeNull();
  expect(empty.john.boh_raw_waste).toEqual([]);
  expect(empty.coverageLabel).toMatch(/No V3 entries/);
});


test("order read windows partition requested periods without double-counting and preserve MTD on archive failure", async () => {
  const windows = buildWeeklySnapshotFromSources({ branchId:"khobar", weekEnding:"2026-12-26" }).windows;
  const plan = planWeeklyOrderReads(windows);
  const plannedDays = plan.flatMap(p=>eachIsoDateInclusive(p.start,p.end));
  const expectedDays = [...new Set(Object.values(windows).flatMap(w=>w?.dates || []))].sort();
  expect(plannedDays.slice().sort()).toEqual(expectedDays);
  expect(new Set(plannedDays).size).toBe(plannedDays.length);
  const rows = eachIsoDateInclusive("2026-12-01","2026-12-26").map(date=>order(date,{net_sales:115}));
  const priorRows = eachIsoDateInclusive("2025-12-01","2025-12-26").map(date=>order(date,{net_sales:115}));
  const client = {
    from(table) {
      let start,end;
      const chain = {
        select(){return chain},eq(){return chain},is(){return chain},
        gte(col,value){if(col==="business_date")start=value;return chain},
        lte(col,value){if(col==="business_date")end=value;return chain},
        order(){return chain},limit(){return Promise.resolve({data:[],error:null})},
        range(a,b) {
          if (table!=="commerce_orders")return Promise.resolve({data:[],error:null});
          if (start!=="2026-12-01" && start!=="2026-12-20" && start!=="2025-12-01")return Promise.resolve({error:{message:"archive delayed"}});
          return Promise.resolve({data:[...rows,...priorRows].filter(r=>r.business_date>=start && r.business_date<=end).slice(a,b+1),error:null});
        },
        then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)},
      };return chain;
    },rpc(){return Promise.resolve({data:null,error:null})}
  };
  const result=await fetchWeeklyReportingSnapshot({branchId:"khobar",weekEnding:"2026-12-26",profile:gmProfile,client});
  expect(result.snapshot.commercial.week.netSalesMinor).toBe(70000);
  expect(result.snapshot.commercial.mtd.netSalesMinor).toBe(260000);
  expect(result.snapshot.commercial.lyMtd.netSalesMinor).toBe(260000);
  expect(result.snapshot.commercial.ytd.netSalesMinor).toBeNull();
  expect(result.sourceErrors).toContain("commerce_orders_history");
});

test("weekly menu activity reads only selected branch and calendar dates and never calls missing days zero", () => {
  const rows = WEEK_DATES.flatMap(day_key => [
    {branch_id:"khobar",day_key,event_type:"qr_session_start",session_ids:10},
    {branch_id:"khobar",day_key,event_type:"category_open",session_ids:8},
    {branch_id:"khobar",day_key,event_type:"item_open",session_ids:4},
  ]);
  rows.push({branch_id:"riyadh",day_key:WEEK_DATES[0],event_type:"qr_session_start",session_ids:10000});
  rows.push({branch_id:"khobar",day_key:"2026-12-27",event_type:"qr_session_start",session_ids:10000});
  const complete = weeklyMenuActivity(rows,"khobar",WEEK_DATES);
  expect(complete.qrScans).toBe(70);
  expect(complete.menuOpens).toBe(28);
  expect(complete.basis).toMatch(/calendar date/);
  const partial = weeklyMenuActivity(rows.filter(row=>row.day_key!==WEEK_DATES[1]),"khobar",WEEK_DATES);
  expect(partial.qrScans).toBeNull();
  expect(partial.partial.qrScans).toBe(60);
  const snapshot=buildWeeklySnapshotFromSources({branchId:"khobar",weekEnding:"2026-12-26",sources:{menuRollupRows:rows,reviews:[{branch_id:"khobar",review_date:"2026-12-21",review_count:6}]}});
  expect(snapshot.departmental.reception.qrScans).toBe(70);
  expect(snapshot.departmental.reception.trackedStaffReviewCount).toBe(6);
  expect(snapshot.reviews.redirectCount).toBeNull();
});


test("current revenue can render before the archive finishes, with exports explicitly pending", async()=>{
  let releaseArchive;
  const slowArchive=new Promise(resolve=>{releaseArchive=resolve});
  const rows=eachIsoDateInclusive("2026-12-01","2026-12-26").map(date=>order(date,{net_sales:115}));
  const client={
    from(table){
      let start,end;
      const q={
        select(){return q},eq(){return q},is(){return q},order(){return q},
        gte(col,value){if(col==="business_date")start=value;return q},
        lte(col,value){if(col==="business_date")end=value;return q},
        limit(){return Promise.resolve({data:[],error:null})},
        range(a,b){
          if(table!=="commerce_orders")return Promise.resolve({data:[],error:null});
          if(["2026-12-01","2026-12-20"].includes(start))return Promise.resolve({data:rows.filter(row=>row.business_date>=start&&row.business_date<=end).slice(a,b+1),error:null});
          return slowArchive.then(()=>({data:[],error:null}));
        },
        then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}
      };return q;
    }
  };
  let publish;
  const published=new Promise(resolve=>{publish=resolve});
  let finished=false;
  const full=fetchWeeklyReportingSnapshot({branchId:"khobar",weekEnding:"2026-12-26",profile:gmProfile,client,onPartialSnapshot:publish}).then(result=>{finished=true;return result;});
  const partial=await published;
  expect(finished).toBe(false);
  expect(partial.pendingSources).toBe(true);
  expect(partial.commercial.week.netSalesMinor).toBe(70000);
  expect(partial.commercial.mtd.netSalesMinor).toBe(260000);
  releaseArchive();
  const settled=await full;
  expect(settled.snapshot.pendingSources).toBeUndefined();
  expect(settled.snapshot.commercial.mtd.netSalesMinor).toBe(260000);
});


test("cash-up reported evidence deduplicates cents, excludes conflicting days and never combines sources",()=>{
 const windows=buildWeeklySnapshotFromSources({branchId:"khobar",weekEnding:"2026-12-26"}).windows;
 const fact=(date,value,branch="khobar")=>({branch_id:branch,metric_key:"net_sales",metric_value:value,period_start:date,period_end:date});
 const rows=[fact("2026-12-21",100.00001),fact("2026-12-21",100),fact("2026-12-22",200),fact("2026-12-22",201),fact("2026-12-23",300),fact("2026-12-24",999,"riyadh"),fact("2026-12-27",999)];
 const evidence=cashUpArchiveEvidence(rows,"khobar",windows);
 expect(evidence.week.reportedNetMinor).toBeNull();
 expect(evidence.week.coveredNetMinor).toBe(40000);
 expect(evidence.week.coverage.available).toBe(2);
 expect(evidence.week.conflicts).toEqual(["2026-12-22"]);
 const full=buildWeeklySnapshotFromSources({branchId:"khobar",weekEnding:"2026-12-26",sources:{orders:WEEK_DATES.map(date=>order(date,{net_sales:115})),cashUpNetRows:rows}});
 expect(full.commercial.week.netSalesMinor).toBe(70000);
 expect(full.cashUpEvidence.week.coveredNetMinor).toBe(40000);
});
