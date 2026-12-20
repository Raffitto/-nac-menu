import { applyLocalDiscount, localDiscountCut } from "./staffDiscount";

test("a 10 percent discount on a 100 SAR bill cuts 10 SAR, not 10 percent as SAR until reload", () => {
  const bill = { id: "bill-1", total: 100, outstanding: 100 };
  expect(localDiscountCut(bill, { basis: "percent", value: 10 })).toBe(10);
  const next = applyLocalDiscount([bill], { billId: "bill-1", basis: "percent", value: 10 });
  expect(next[0].outstanding).toBe(90);
  expect(next[0].total).toBe(90);
});

test("a SAR discount still subtracts the entered amount", () => {
  const next = applyLocalDiscount(
    [{ id: "bill-1", total: 100, outstanding: 100 }],
    { billId: "bill-1", basis: "amount", value: 15 },
  );
  expect(next[0].outstanding).toBe(85);
});
