/** Local cashier payment list. Channel taps do not call the server. */

export const CASHIER_SECTIONS = Object.freeze([
  { id: "indoor", label: "Indoor" },
  { id: "outdoor", label: "Outdoor Lagoon" },
  { id: "bar", label: "Bar Section" },
  { id: "takeaway", label: "Take Away" },
]);

export const PAYMENT_CHANNELS = Object.freeze([
  { id: "mada", label: "Mada", tender: "card" },
  { id: "visa", label: "Visa", tender: "card" },
  { id: "mastercard", label: "Mastercard", tender: "card" },
  { id: "cash", label: "Cash", tender: "cash" },
  { id: "transfer", label: "Transfer", tender: "transfer" },
]);

export function sectionForTable(table) {
  const zone = String(table?.floorId || table?.zone || "indoor").toLowerCase();
  if (zone.includes("bar")) return "bar";
  if (zone.includes("take")) return "takeaway";
  if (zone.includes("out")) return "outdoor";
  return "indoor";
}

export function toMinor(amount) {
  const value = Number(String(amount ?? "").replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

export function minorToAmount(minor) {
  return (Number(minor) / 100).toFixed(2);
}

export function includedVatMajor(gross) {
  const amount = Number(gross);
  if (!Number.isFinite(amount)) return null;
  return Math.round((amount * 15) / 115 * 100) / 100;
}

export function includedVatLabel(gross) {
  const vat = includedVatMajor(gross);
  if (vat == null) return null;
  return `incl. VAT 15%: ${vat.toFixed(2)} SAR`;
}

/** Paid checks show the net that was actually taken, after discount. */
export function settledCheckFigures(bill) {
  if (!bill?.finalizedAt) return null;
  const vat = Number.isInteger(bill.vatMinor) && bill.vatMinor > 0 ? bill.vatMinor / 100 : null;
  const subtotal = Number.isInteger(bill.taxableMinor) && bill.taxableMinor > 0 ? bill.taxableMinor / 100 : null;
  const net = subtotal != null && vat != null
    ? Math.round((subtotal + vat) * 100) / 100
    : (Number.isFinite(bill.total) ? bill.total : (Number.isInteger(bill.grossMinor) ? bill.grossMinor / 100 : null));
  if (!Number.isFinite(net) || net <= 0) return { subtotal: null, vat: null, total: null };
  const settledVat = vat != null ? vat : includedVatMajor(net);
  const settledSubtotal = subtotal != null
    ? subtotal
    : (settledVat == null ? null : Math.round((net - settledVat) * 100) / 100);
  return { subtotal: settledSubtotal, vat: settledVat, total: net };
}

export function paidAmountLabel(value) {
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${text} SAR`;
}

export function adjustmentAmount(raw) {
  const value = Number(String(raw ?? "").replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

export function allocatedMinor(allocations = []) {
  return allocations.reduce((sum, row) => sum + (Number(row.amountMinor) || 0), 0);
}

export function remainingMinor(dueMinor, allocations = []) {
  return Math.max(0, Number(dueMinor || 0) - allocatedMinor(allocations));
}

export function canSubmitPayment(dueMinor, allocations = [], submitting = false) {
  return !submitting
    && Number(dueMinor) > 0
    && allocations.length > 0
    && remainingMinor(dueMinor, allocations) === 0
    && allocations.every((row) => row.amountMinor > 0);
}

let allocationSeq = 0;

export function addAllocation(allocations, { channel, dueMinor, amountMinor = null, tipMinor = 0, id } = {}) {
  const remaining = remainingMinor(dueMinor, allocations);
  if (!channel || remaining <= 0) return { allocations, changeMinor: 0, rejected: "nothing_remaining" };
  const requested = amountMinor == null ? remaining : Number(amountMinor);
  if (!Number.isInteger(requested) || requested <= 0) return { allocations, changeMinor: 0, rejected: "amount_invalid" };
  const applied = Math.min(requested, remaining);
  const changeMinor = channel.tender === "cash" ? Math.max(0, requested - remaining) : 0;
  if (channel.tender !== "cash" && requested > remaining) {
    return { allocations, changeMinor: 0, rejected: "over_remaining" };
  }
  allocationSeq += 1;
  const row = {
    id: id || `alloc-${allocationSeq}`,
    channelId: channel.id,
    label: channel.label,
    tender: channel.tender,
    amountMinor: applied,
    tipMinor: Number(tipMinor) > 0 ? Number(tipMinor) : 0,
    changeMinor,
  };
  return { allocations: [...allocations, row], changeMinor, rejected: null };
}

export function removeAllocation(allocations, id) {
  return allocations.filter((row) => row.id !== id);
}

export function allocationKey(billId, allocation) {
  return `pay:${billId}:${allocation.id}:${allocation.tender}:${allocation.amountMinor}`;
}

export function paymentAlreadyRecorded(beforePaidMinor, afterPaidMinor, amountMinor) {
  return Number(afterPaidMinor) >= Number(beforePaidMinor) + Number(amountMinor);
}

export function keypadDigit(current, key) {
  if (key === "C") return "";
  if (key === "." && String(current).includes(".")) return String(current);
  const next = `${current || ""}${key}`.replace(/^0+(?=\d)/, "");
  const [whole, fraction] = next.split(".");
  if (fraction && fraction.length > 2) return String(current || "");
  if (whole && whole.length > 7) return String(current || "");
  return next;
}
