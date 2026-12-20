/** Local bill cut after a confirmed discount. Percent uses the bill, not the raw percent as SAR. */
export function localDiscountCut(bill, payload) {
  const value = Number(payload?.value);
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (payload?.basis === "percent") {
    const base = Number.isFinite(bill?.outstanding) ? Number(bill.outstanding) : Number(bill?.total);
    if (!Number.isFinite(base) || base <= 0) return 0;
    return Math.round(base * value) / 100;
  }
  return value;
}

export function applyLocalDiscount(bills, payload) {
  if (!payload?.billId) return bills || [];
  return (bills || []).map((bill) => {
    if (bill.id !== payload.billId) return bill;
    const cut = localDiscountCut(bill, payload);
    const outstanding = Number.isFinite(bill.outstanding) ? Math.max(0, Number(bill.outstanding) - cut) : bill.outstanding;
    const total = Number.isFinite(bill.total) ? Math.max(0, Number(bill.total) - cut) : bill.total;
    return { ...bill, outstanding, total };
  });
}
