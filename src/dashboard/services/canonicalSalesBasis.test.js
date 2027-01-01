import {
  aggregateCanonicalSales,
  discountExVat,
  exVatFromSubtotalAndDiscount,
  exVatNetSales,
  fourWeekNorm,
  compareWindowTotals,
  isCompletedOrder,
  isOpenOrder,
  trueVatAmount,
} from "./canonicalSalesBasis";

function order(date, extras = {}) {
  return {
    business_date: date,
    covers: extras.covers ?? 2,
    net_sales: extras.net_sales ?? 115,
    discount: extras.discount ?? 0,
    subtotal: extras.subtotal ?? extras.net_sales ?? 115,
    tax: extras.tax ?? 15,
    status: extras.status || "completed",
    order_type: extras.order_type || "dine_in",
    source_order_id: extras.id || date + "-1",
  };
}

describe("canonicalSalesBasis", () => {
  test("computes Ex-VAT, true VAT, and discount identities", () => {
    expect(exVatNetSales(128214)).toBe(111490.43);
    expect(trueVatAmount(128214)).toBe(16723.57);
    expect(discountExVat(69)).toBe(60);
    expect(exVatFromSubtotalAndDiscount(111550.43, 69)).toBe(111490.43);
    expect(isCompletedOrder("completed")).toBe(true);
    expect(isOpenOrder("open")).toBe(true);
    expect(isCompletedOrder("open")).toBe(false);
  });

  test("excludes open orders from revenue, orders, and covers", () => {
    const result = aggregateCanonicalSales([
      order("2026-12-22", { net_sales: 115, covers: 2 }),
      order("2026-12-22", { id: "open-1", status: "open", net_sales: 230, covers: 4 }),
    ]);
    expect(result.completedOrders).toBe(1);
    expect(result.covers).toBe(2);
    expect(result.grossSales).toBe(115);
    expect(result.exVatNetSales).toBe(100);
    expect(result.openOrders).toBe(1);
    expect(result.openCovers).toBe(4);
  });

  test("computes true 15% VAT on a 100%-discounted completed order instead of summing raw tax", () => {
    const result = aggregateCanonicalSales([
      order("2026-12-22", {
        net_sales: 0,
        subtotal: 80,
        discount: 92,
        tax: -12,
        covers: 2,
      }),
    ]);
    expect(result.completedOrders).toBe(1);
    expect(result.grossSales).toBe(0);
    expect(result.exVatNetSales).toBe(0);
    expect(result.vatAmount).toBe(0);
    expect(result.zeroValueCompletedOrders).toBe(1);
    expect(result.zeroValueCompleted).toHaveLength(1);
  });

  test("locks the verified Dec 20-26 Khobar completed totals", () => {
    const dates = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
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
        rows.push(order(date, {
          id: date + "-" + i,
          covers,
          net_sales: netSales,
          discount: date === "2026-12-22" && i === 0 ? 69 : 0,
        }));
        remainingOrders -= 1;
        remainingCovers -= covers;
        remainingSales = Number((remainingSales - netSales).toFixed(2));
      }
    });
    for (let i = 0; i < 28; i += 1) {
      rows.push(order("2026-12-26", {
        id: "open-" + i,
        status: "open",
        covers: i === 27 ? 22 : 1,
        net_sales: i === 27 ? 1433 : 1,
      }));
    }

    expect(rows.filter((r) => r.status === "completed")).toHaveLength(728);
    const result = aggregateCanonicalSales(rows);
    expect(result.completedOrders).toBe(728);
    expect(result.covers).toBe(1570);
    expect(result.grossSales).toBe(128214);
    expect(result.exVatNetSales).toBe(111490.43);
    expect(result.vatAmount).toBe(16723.57);
    expect(result.discountVatInc).toBe(69);
    expect(result.discountExVat).toBe(60);
    expect(result.openOrders).toBe(28);
    expect(result.openCovers).toBe(49);
  });

  test("never treats missing rows as zero", () => {
    const empty = aggregateCanonicalSales([]);
    expect(empty.status).toBe("unavailable");
    expect(empty.exVatNetSales).toBeNull();
    expect(empty.completedOrders).toBeNull();
    expect(empty.covers).toBeNull();
  });

  test("only compares the exact contiguous calendar ranges through the requested anchor", () => {
    const rows = Array.from({ length: 31 }, (_, i) => ({
      date: "2026-12-" + String(i + 1).padStart(2, "0"),
      exVatNetSales: 100, covers: 10, orders: 5,
    }));
    const absent = { current: null, prior: null, deltaPct: null };
    const absentNorm = { currentWeek: null, norm: null, deltaPct: null };
    expect(compareWindowTotals(rows, 7, 7, "2027-01-01")).toEqual(absent);
    expect(fourWeekNorm(rows, "2027-01-01")).toEqual(absentNorm);
    const gap = rows.filter(row => row.date !== "2026-12-25");
    expect(compareWindowTotals(gap, 7, 7, "2026-12-31")).toEqual(absent);
    expect(fourWeekNorm(gap, "2026-12-31")).toEqual(absentNorm);
    const newYear = [...rows, {date:"2027-01-01", exVatNetSales:200, covers:20, orders:10}];
    expect(compareWindowTotals(newYear, 7, 7, "2027-01-01")).toEqual({
      current: {exVatNetSales:800,covers:80,orders:40},
      prior: {exVatNetSales:700,covers:70,orders:35},
      deltaPct: 14.29,
    });
    expect(fourWeekNorm(newYear, "2027-01-01")).toEqual({currentWeek:800,norm:700,deltaPct:14.29});
  });

  test("computes week-over-week and 4-week norm from daily Ex-VAT series", () => {
    const series = Array.from({ length: 28 }, (_, i) => ({
      date: "2026-12-" + String(i + 1).padStart(2, "0"),
      exVatNetSales: 100,
      covers: 10,
      orders: 5,
    }));
    const wow = fourWeekNorm(series);
    expect(wow.currentWeek).toBe(700);
    expect(wow.norm).toBe(700);
    expect(wow.deltaPct).toBe(0);
  });
});
