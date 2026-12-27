import { aggregateCanonicalSales } from "./canonicalSalesBasis";
import { aggregateOrdersForPeriod, buildWeeklySnapshotFromSources, eachIsoDateInclusive } from "./weeklyReportingService";
import { buildLiveFinanceDraft } from "./financeCenterService";
import { weeklyManagementPrintJob } from "./phase1ExportService";

function buildDec2026Orders() {
  const dates = eachIsoDateInclusive("2026-12-20", "2026-12-26");
  const rows = [];
  let remainingOrders = 728;
  let remainingCovers = 1570;
  let remainingSales = 128214;
  dates.forEach((date, dayIdx) => {
    const dayOrders = dayIdx === dates.length - 1 ? remainingOrders : 104;
    for (let i = 0; i < dayOrders; i += 1) {
      const last = remainingOrders === 1;
      const covers = last ? remainingCovers : Math.floor(remainingCovers / remainingOrders);
      const netSales = last ? remainingSales : Number((remainingSales / remainingOrders).toFixed(2));
      rows.push({
        source: "foodics",
        source_order_id: date + "-" + i,
        source_revision: "1",
        branch_id: "khobar",
        business_date: date,
        covers,
        net_sales: netSales,
        discount: 0,
        status: "completed",
      });
      remainingOrders -= 1;
      remainingCovers -= covers;
      remainingSales = Number((remainingSales - netSales).toFixed(2));
    }
  });
  for (let i = 0; i < 28; i += 1) {
    rows.push({
      source: "foodics",
      source_order_id: "open-" + i,
      source_revision: "1",
      branch_id: "khobar",
      business_date: "2026-12-26",
      covers: 1,
      net_sales: 50,
      discount: 0,
      status: "open",
    });
  }
  return rows;
}

describe("canonical sales basis consistency", () => {
  test("locks Dec 20-26 Khobar figures across Overview, Weekly, Finance, and Print payloads", () => {
    const orders = buildDec2026Orders();
    const overview = aggregateCanonicalSales(orders);
    expect(overview.completedOrders).toBe(728);
    expect(overview.covers).toBe(1570);
    expect(overview.exVatNetSales).toBe(111490.43);
    expect(overview.grossSales).toBe(128214);
    expect(overview.vatAmount).toBe(16723.57);
    expect(overview.openOrders).toBe(28);

    const weekly = aggregateOrdersForPeriod(orders, eachIsoDateInclusive("2026-12-20", "2026-12-26"));
    expect(weekly.orders).toBe(728);
    expect(weekly.guests).toBe(1570);
    expect(weekly.netSalesMinor).toBe(11149043);
    expect(weekly.grossSalesMinor).toBe(12821400);
    expect(weekly.vatMinor).toBe(1672357);
    expect(weekly.openOrders).toBe(28);

    const snapshot = buildWeeklySnapshotFromSources({
      branchId: "khobar",
      weekEnding: "2026-12-26",
      sources: { orders },
    });
    expect(snapshot.commercial.week.netSalesMinor).toBe(overview.exVatNetSales * 100);
    expect(snapshot.commercial.week.grossSalesMinor).toBe(overview.grossSales * 100);
    expect(snapshot.commercial.week.vatMinor).toBe(overview.vatAmount * 100);

    const finance = buildLiveFinanceDraft(snapshot);
    expect(finance.supplementaryConnectedRevenue.netSalesMinor).toBe(snapshot.commercial.week.netSalesMinor);
    expect(finance.supplementaryConnectedRevenue.display).toMatch(/111,490.43/);

    const printJob = weeklyManagementPrintJob(snapshot);
    const weekRows = printJob.sections[0].rows;
    expect(weekRows.find((row) => row[0] === "Ex-VAT Net Sales")[1]).toMatch(/111,490.43/);
    expect(weekRows.find((row) => row[0] === "Open orders excluded")[1]).toBe("28");
  });
});
