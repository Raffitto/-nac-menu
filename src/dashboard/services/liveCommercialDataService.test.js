import {
  UNAVAILABLE_LABEL,
  fetchLiveCommercialSnapshot,
  filterOutVerifyRecords,
  formatCountMetric,
  formatPercentMetric,
  formatSarMetric,
  isVerifyTestRecord,
} from "./liveCommercialDataService";

function createMockSupabase({ handlers = {}, rpcHandler = null } = {}) {
  const queriedTables = [];
  const client = {
    queriedTables,
    from(table) {
      queriedTables.push(table);
      const state = { table, filters: {} };
      const chain = {
        select() { return chain; },
        eq(col, val) {
          state.filters[col] = val;
          return chain;
        },
        gte(col,val) { state.filters["gte:"+col]=val; return chain; },
        lte(col,val) { state.filters["lte:"+col]=val; return chain; },
        order() { return chain; },
        limit() { return chain; },
        range() { return chain; },
        is() { return chain; },
        then(resolve, reject) {
          const fn = handlers[table];
          const res = fn ? fn(state) : { data: [], error: null };
          return Promise.resolve(res).then(resolve, reject);
        },
      };
      return chain;
    },
    rpc(fnName, params) {
      if (rpcHandler) return Promise.resolve(rpcHandler(fnName, params));
      return Promise.resolve({ data: null, error: null });
    },
  };
  return client;
}

describe("liveCommercialDataService", () => {
  test("renders Unavailable (never 0) for missing numeric metrics", () => {
    expect(formatSarMetric(null)).toBe(UNAVAILABLE_LABEL);
    expect(formatSarMetric(undefined)).toBe(UNAVAILABLE_LABEL);
    expect(formatSarMetric("")).toBe(UNAVAILABLE_LABEL);
    expect(formatCountMetric(null)).toBe(UNAVAILABLE_LABEL);
    expect(formatPercentMetric(undefined)).toBe(UNAVAILABLE_LABEL);
    expect(formatPercentMetric(NaN)).toBe(UNAVAILABLE_LABEL);

    expect(formatSarMetric(1250)).toBe("1,250 SAR");
    expect(formatCountMetric(42)).toBe("42");
    expect(formatPercentMetric(0.539, { decimals: 2 })).toBe("0.54%");
  });

  test("filters out VERIFY / INV-OCR-VERIFY test rows from inventory records", () => {
    const rows = [
      { id: 1, invoice_number: "INV-2026-0812", supplier_name: "Almarai" },
      { id: 2, invoice_number: "INV-OCR-VERIFY-001", supplier_name: "Test Vendor" },
      { id: 3, reference_code: "VERIFY-BATCH-4", notes: "smoke test" },
      { id: 4, invoice_number: "INV-2026-0901", notes: "Fresh produce delivery" },
    ];
    expect(isVerifyTestRecord(rows[0])).toBe(false);
    expect(isVerifyTestRecord(rows[1])).toBe(true);
    expect(isVerifyTestRecord(rows[2])).toBe(true);

    const clean = filterOutVerifyRecords(rows);
    expect(clean.map((r) => r.id)).toEqual([1, 4]);
  });

  test("aggregates connected live tables and never queries service-role-only tables directly", async () => {
    const mockClient = createMockSupabase({
      handlers: {
        commerce_dataset_freshness: () => ({
          data: [{ dataset: "orders", branch_id: "khobar", data_through: "2026-12-25", status: "ready" }],
          error: null,
        }),
        foodics_sync_state: () => ({
          data: [
            { report_type: "menu_engineering", branch_id: "khobar", last_success_date: "2026-12-25" },
            { report_type: "sales_by_creator", branch_id: "khobar", last_success_date: "2026-12-25" },
          ],
          error: null,
        }),
        commerce_orders: () => ({
          data: [
            { business_date: "2026-12-22", covers: 10, net_sales: 1000, discount: 0, tax: 150, status: "completed" },
            { business_date: "2026-12-23", covers: 12, net_sales: 1200, discount: 0, tax: 180, status: "completed" },
            { business_date: "2026-12-24", covers: 15, net_sales: 1800, discount: 0, tax: 270, status: "completed" },
            { business_date: "2026-12-25", covers: 20, net_sales: 2400, discount: 0, tax: 360, status: "completed" },
            { business_date: "2026-12-25", covers: 2, net_sales: 500, discount: 0, tax: 0, status: "voided" },
          ],
          error: null,
        }),
        commerce_published_snapshots: () => ({
          data: [
            {
              period_start: "2026-12-19",
              period_end: "2026-12-25",
              status: "published",
              mix: {
                byArchetype: {
                  full_service: { covers: 820, netSales: 113541 },
                  coffee_only: { covers: 580, netSales: 25059 },
                },
              },
            },
          ],
          error: null,
        }),
        foodics_normalized_observations: ({ filters }) => {
          if (filters.report_type === "menu_engineering") {
            return {
              data: [
                {
                  business_date: "2026-12-25",
                  normalized_entity_label: "truffle burger",
                  metrics: { sales: 3200, quantity: 40, total_profit: 2100, class: "Star" },
                },
              ],
              error: null,
            };
          }
          return {
            data: [
              {
                business_date: "2026-12-25",
                normalized_entity_label: "abu sofian",
                metrics: { net_sales: 3638.26, guest_count: 45, order_count: 14, void_amount: 0 },
              },
            ],
            error: null,
          };
        },
        commerce_reconciliation: () => ({
          data: [
            {
              business_date: "2026-11-12",
              cash_up_sales: 24699.13,
              foodics_sales: 24799.13,
              absolute_difference: -100,
              percentage_difference: -0.405,
            },
          ],
          error: null,
        }),
        google_review_tracking_entries: () => ({
          data: [{ review_date: "2026-11-12", staff_name: "Nora", review_count: 12 }],
          error: null,
        }),
      },
      rpcHandler: (fnName) => {
        if (fnName === "get_bi_dashboard_from_rollup") {
          return {
            data: {
              funnel: { qr_scans: 7155, item_opens: 2943, addon_clicks: 127 },
              by_hour: [{ business_day_key: "2026-12-25", count: 42000 }],
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });

    const snap = await fetchLiveCommercialSnapshot({ branchId: "khobar", days: 30, supabaseClient: mockClient });

    expect(snap.orders.status).toBe("live");
    expect(snap.orders.grossSales).toBe(6400); // voided row excluded
    expect(snap.orders.netSales).toBe(5565.22); // Ex-VAT: 6400 / 1.15
    expect(snap.orders.vatAmount).toBe(834.78);
    expect(snap.orders.covers).toBe(57);
    expect(snap.orders.orderCount).toBe(4);
    expect(snap.orders.latestDate).toBe("2026-12-25");

    expect(snap.menuEngineering.topItems[0].label).toBe("truffle burger");
    expect(snap.creatorSales.leaders[0].label).toBe("abu sofian");
    expect(snap.reconciliation.status).toBe("lagged");
    expect(snap.reconciliation.avgAbsVariancePct).toBeCloseTo(0.405, 2);
    expect(snap.menuRollup.qrScans).toBe(7155);
    expect(snap.insights.length).toBeGreaterThanOrEqual(4);

    // Must NEVER hit service-role-only tables directly from browser
    expect(mockClient.queriedTables).not.toContain("menu_events_daily_rollup");
    expect(mockClient.queriedTables).not.toContain("supernova_review_scans");
  });

  test("falls back gracefully to Unavailable (never 0) when queries fail or return empty", async () => {
    const failingClient = createMockSupabase({
      handlers: {
        commerce_orders: () => ({ data: null, error: { message: "permission denied", code: "42501" } }),
        commerce_reconciliation: () => ({ data: null, error: { message: "RLS blocked", code: "42501" } }),
      },
      rpcHandler: () => ({ data: null, error: { message: "RPC missing", code: "PGRST202" } }),
    });

    const snap = await fetchLiveCommercialSnapshot({ branchId: "khobar", days: 14, supabaseClient: failingClient });

    expect(snap.orders.status).toBe("unavailable");
    expect(snap.orders.netSales).toBeNull();
    expect(snap.orders.covers).toBeNull();
    expect(snap.reconciliation.status).toBe("unavailable");
    expect(snap.reconciliation.avgAbsVariancePct).toBeNull();
    expect(snap.menuRollup.status).toBe("unavailable");
    expect(snap.menuRollup.qrScans).toBeNull();
    expect(snap.errors.length).toBeGreaterThanOrEqual(3);
  });

  test("pages commerce_orders beyond 1,000 rows so the latest completed and open orders are not truncated", async () => {
    const orders = [];
    for (let i = 0; i < 1100; i += 1) {
      orders.push({
        source_order_id: "old-" + i,
        business_date: "2026-11-20",
        covers: 1,
        net_sales: 11.5,
        discount: 0,
        tax: 1.5,
        status: "completed",
      });
    }
    orders.push({
      source_order_id: "dec-complete",
      business_date: "2026-12-25",
      covers: 4,
      net_sales: 115,
      discount: 0,
      tax: 15,
      status: "completed",
    });
    orders.push({
      source_order_id: "dec-open",
      business_date: "2026-12-25",
      covers: 2,
      net_sales: 80,
      discount: 0,
      tax: 0,
      status: "open",
    });

    const mockClient = {
      from(table) {
        const chain = {
          select() { return chain; },
          eq() { return chain; },
          gte() { return chain; },
          order() { return chain; },
          limit() { return chain; },
          range(from, to) {
            if (table === "commerce_orders") {
              return Promise.resolve({ data: orders.slice(from, Math.min(to + 1, from + 1000)), error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          then(resolve, reject) {
            const data = table === "commerce_dataset_freshness"
              ? [{ dataset: "orders", branch_id: "khobar", data_through: "2026-12-25", status: "ready" }]
              : [];
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          },
        };
        return chain;
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    };

    const snap = await fetchLiveCommercialSnapshot({ branchId: "khobar", days: 90, supabaseClient: mockClient });
    expect(snap.orders.status).toBe("live");
    expect(snap.orders.latestDate).toBe("2026-12-25");
    expect(snap.orders.orderCount).toBe(1101);
    expect(snap.orders.openOrders).toBe(1);
  });
});


test("Today uses the explicit business date, never yesterday's sales or a rolling menu RPC", async()=>{
  const orders=[
    {source_order_id:"yesterday",business_date:"2026-12-31",net_sales:115,covers:1,status:"completed"},
    {source_order_id:"today",business_date:"2027-01-01",net_sales:230,covers:2,status:"completed"},
    {source_order_id:"future",business_date:"2027-01-02",net_sales:1150,covers:10,status:"completed"},
  ];
  const mock=createMockSupabase({handlers:{
    commerce_dataset_freshness:()=>({data:[{dataset:"orders",data_through:"2026-12-31"}],error:null}),
    commerce_orders:({filters})=>{
      expect(filters["lte:business_date"]).toBe("2027-01-01");return {data:orders,error:null};
    },
    google_review_snapshots:()=>({data:[
      {branch_id:"khobar",snapshot_date:"2027-01-02",rating:5,review_count:5000},
      {branch_id:"khobar",snapshot_date:"2026-12-31",rating:4.5,review_count:4636},
    ],error:null}),
    google_review_tracking_entries:()=>({data:[
      {review_date:"2026-12-31",review_count:22},{review_date:"2027-01-01",review_count:6},{review_date:"2027-01-02",review_count:10}
    ],error:null}),
  },rpcHandler:(name,params)=>{
    expect(name).toBe("get_admin_menu_calendar_rollup");
    expect(params).toEqual({p_branch:"khobar",p_start:"2027-01-01",p_end:"2027-01-01"});
      return {data:[
        {branch_id:"khobar",day_key:"2027-01-01",event_type:"qr_session_start",session_ids:10,event_count:10},
        {branch_id:"khobar",day_key:"2027-01-01",event_type:"category_open",session_ids:8,event_count:8},
        {branch_id:"khobar",day_key:"2027-01-01",event_type:"item_open",session_ids:5,event_count:5},
        {branch_id:"khobar",day_key:"2027-01-02",event_type:"qr_session_start",session_ids:10000,event_count:10000},
      ],error:null};
  }});
  const result=await fetchLiveCommercialSnapshot({branchId:"khobar",days:1,endDate:"2027-01-01",supabaseClient:mock});
  expect(result.orders.netSales).toBe(200);
  expect(result.orders.windowCoverage).toMatchObject({complete:true,available:1,expected:1});
  expect(result.menuRollup.qrScans).toBe(10);
  expect(mock.queriedTables).not.toContain("menu_events_daily_rollup");
  expect(result.menuRollup.itemOpens).toBe(5);
  expect(result.googleSnapshots.rating).toBe(4.5);
  expect(result.googleSnapshots.latestDate).toBe("2026-12-31");
  expect(result.reviewTracking.totalReviews).toBe(6);
  const missing=createMockSupabase({handlers:{commerce_orders:()=>({data:[orders[0]],error:null})}});
  const empty=await fetchLiveCommercialSnapshot({branchId:"khobar",days:1,endDate:"2027-01-01",supabaseClient:missing});
  expect(empty.orders.netSales).toBeNull();
  expect(empty.orders.windowCoverage.complete).toBe(false);
});

test("network does not silently query Khobar as a fake all-branch total", async()=>{
  const client=createMockSupabase();
  const result=await fetchLiveCommercialSnapshot({branchId:"all",days:30,supabaseClient:client});
  expect(result.orders.netSales).toBeNull();
  expect(result.branchId).toBe("all");
  expect(client.queriedTables).toHaveLength(0);
});


test("explicit date revenue arrives before slow freshness and optional source reads", async()=>{
  let release;
  const deferred=new Promise(resolve=>{release=resolve});
  const client=createMockSupabase({handlers:{
    commerce_dataset_freshness:()=>deferred,
    commerce_orders:()=>({data:[{source_order_id:"fixture",business_date:"2027-01-01",net_sales:115,covers:2,status:"completed"}],error:null}),
  }});
  let publish;
  const first=new Promise(resolve=>{publish=resolve});
  let settled=false;
  const final=fetchLiveCommercialSnapshot({branchId:"khobar",days:1,endDate:"2027-01-01",supabaseClient:client,onPartialSnapshot:publish}).then(value=>{settled=true;return value;});
  const early=await first;
  expect(settled).toBe(false);
  expect(early.pendingSources).toBe(true);
  expect(early.orders.netSales).toBe(100);
  release({data:[],error:null});
  const complete=await final;
  expect(complete.pendingSources).toBeUndefined();
  expect(complete.orders.netSales).toBe(100);
});


test("an explicit new-year date with incomplete order coverage cannot report a stale week-to-week comparison", async () => {
  const orders = Array.from({length: 31}, (_, index) => ({
    source_order_id:"fixture-"+index, business_date:"2026-12-"+String(index+1).padStart(2,"0"),
    net_sales:115, covers:2, status:"completed",
  }));
  const client=createMockSupabase({handlers:{commerce_orders:()=>({data:orders,error:null})}});
  const missing=await fetchLiveCommercialSnapshot({branchId:"khobar",days:7,endDate:"2027-01-01",supabaseClient:client});
  expect(missing.orders.netSales).toBe(600);
  expect(missing.orders.windowCoverage).toMatchObject({available:6,expected:7,complete:false});
  expect(missing.orders.wow).toEqual({current:null,prior:null,deltaPct:null});
  expect(missing.orders.fourWeekNorm).toEqual({currentWeek:null,norm:null,deltaPct:null});
  expect(missing.orders.deltas.netSalesPct).toBeNull();
  expect(missing.insights.find(insight=>insight.id==="sales-momentum")?.detail).not.toContain("vs. prior week");
  const present=await fetchLiveCommercialSnapshot({branchId:"khobar",days:7,endDate:"2026-12-31",supabaseClient:client});
  expect(present.orders.netSales).toBe(700);
  expect(present.orders.windowCoverage.complete).toBe(true);
  expect(present.orders.wow.current.exVatNetSales).toBe(700);
  expect(present.orders.wow.prior.exVatNetSales).toBe(700);
  expect(present.orders.wow.deltaPct).toBe(0);
  expect(present.orders.fourWeekNorm.norm).toBe(700);
});
