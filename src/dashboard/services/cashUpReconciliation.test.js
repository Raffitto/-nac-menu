import {
  DEC22_COMP_ORDER,
  dailyPostDiscountExVat,
  dec22CompOrderExVat,
  enrichReconciliationRows,
} from "./cashUpReconciliation";

describe("cashUpReconciliation", () => {
  test("Dec 22 100% comp keeps historical SAR 60 audit and reconciles current post-discount Ex-VAT to 0.00", () => {
    expect(dec22CompOrderExVat()).toBe(0);

    const orders = [
      DEC22_COMP_ORDER,
      {
        business_date: "2026-12-22",
        status: "completed",
        net_sales: 11410.001,
        subtotal: 9921.74,
        discount: 0,
      },
    ];
    expect(dailyPostDiscountExVat(orders).get("2026-12-22")).toBe(9921.74);

    const [row] = enrichReconciliationRows([
      {
        business_date: "2026-12-22",
        cash_up_sales: 9921.74,
        foodics_sales: 9981.74,
        absolute_difference: -60,
        percentage_difference: -0.601,
      },
    ], orders);

    expect(row.historical_foodics_sales).toBe(9981.74);
    expect(row.historical_absolute_difference).toBe(-60);
    expect(row.post_discount_ex_vat).toBe(9921.74);
    expect(row.foodics_sales).toBe(9921.74);
    expect(row.absolute_difference).toBe(0);
    expect(row.audit_note).toMatch(/SAR 60\.00/);
    expect(row.audit_note).toMatch(/bd53937e-2e87-471e-a8c8-4567fc007268/);
  });
});
