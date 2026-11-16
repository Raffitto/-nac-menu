/**
 * Guest Left vs table turnover.
 * Immediate release frees the table when the visit has no open kitchen work and no unpaid balance.
 * Cleaning keeps the existing turnover hold until staff mark Cleaning done.
 * Neither path records a payment or deletes orders, bills, or tickets.
 */
export function departureDecision({ outstandingMinor = 0, openKitchen = 0, turnover = "immediate" } = {}) {
  if (openKitchen > 0) return { ok: false, reason: "kitchen_open", release: null };
  if (outstandingMinor == null || !Number.isFinite(Number(outstandingMinor))) {
    return { ok: false, reason: "price_unresolved", release: null };
  }
  if (Number(outstandingMinor) > 0) return { ok: false, reason: "outstanding_balance", release: null };
  return {
    ok: true,
    release: turnover === "cleaning" ? "cleaning" : "available",
    paymentCaptured: false,
  };
}
