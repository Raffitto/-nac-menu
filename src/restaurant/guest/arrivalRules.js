/**
 * Guest arrival decisions. The browser never decides availability or price.
 * A table QR is an entry point. It does not occupy a table.
 */

export function tableAvailability({ table, reservations = [], now = new Date(), suspended = false } = {}) {
  if (suspended) return "suspended";
  if (!table || table.active === false || table.removed) return "blocked";
  if (table.hold === "blocked") return "blocked";
  if (table.hold === "cleaning") return "cleaning";
  if (table.status === "occupied" || table.status === "combined" || table.status === "assigned") return "occupied";
  const today = now.toISOString().slice(0, 10);
  const reserved = (reservations || []).some((row) => (
    row.tableId === table.id
    && ["booked", "arrived", "seated"].includes(row.status)
    && (!row.date || String(row.date).slice(0, 10) <= today)
  ));
  if (reserved) return "reserved";
  if (table.status !== "open") return "unavailable";
  return "available";
}

export function rejectBrowserPrice(offered, authoritativeMinor) {
  if (offered == null || offered === "") return { ok: true };
  const value = Number(offered);
  if (!Number.isInteger(authoritativeMinor) || !Number.isFinite(value) || Math.round(value) !== authoritativeMinor) {
    return { ok: false, reason: "price_mismatch" };
  }
  return { ok: true };
}

export function singleWinner(attempts = []) {
  const ranked = [...attempts].filter((row) => row?.id).sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)));
  return ranked[0]?.id || null;
}

export function guestCopy(availability, isArabic = false) {
  const copy = {
    available: ["This table is open. You can order when you are ready to pay.", "هذه الطاولة متاحة. يمكنكم الطلب عند الاستعداد للدفع."],
    occupied: ["This table is already with a party. Ask them for an invitation, or see reception.", "هذه الطاولة مشغولة. اطلبوا دعوة من الجالسين، أو راجعوا الاستقبال."],
    reserved: ["This table is reserved. Please see reception.", "هذه الطاولة محجوزة. يرجى مراجعة الاستقبال."],
    cleaning: ["This table is being prepared. Please see reception.", "يجري تجهيز هذه الطاولة. يرجى مراجعة الاستقبال."],
    blocked: ["This table is not available. Please see reception.", "هذه الطاولة غير متاحة. يرجى مراجعة الاستقبال."],
    suspended: ["Guest ordering is paused. A waiter can still take your order.", "طلب الضيوف متوقف. يمكن للنادل تسجيل طلبكم."],
    unavailable: ["This table cannot be seated from the menu. Please see reception.", "لا يمكن الجلوس عبر القائمة على هذه الطاولة. يرجى مراجعة الاستقبال."],
  };
  const pair = copy[availability] || copy.unavailable;
  return isArabic ? pair[1] : pair[0];
}
