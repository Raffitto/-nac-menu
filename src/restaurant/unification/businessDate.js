export const BUSINESS_TIME_ZONE = "Asia/Riyadh";

export function normalizeServiceBoundary(boundary) {
  const start = typeof boundary === "string" ? boundary : boundary?.start;
  if (typeof start !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return null;
  return start;
}

export function calendarDate(occurredAt, timeZone = BUSINESS_TIME_ZONE) {
  const parts = localParts(occurredAt, timeZone);
  if (!parts) return null;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function resolveBusinessDate(occurredAt, boundary, timeZone = BUSINESS_TIME_ZONE) {
  const start = normalizeServiceBoundary(boundary);
  if (!start) return { status: "not_configured", date: null, boundary: null, timeZone };
  const parts = localParts(occurredAt, timeZone);
  if (!parts) return { status: "unknown", date: null, boundary: start, timeZone };
  const calendar = `${parts.year}-${parts.month}-${parts.day}`;
  const minutes = parts.hour * 60 + parts.minute;
  const [hour, minute] = start.split(":").map(Number);
  if (minutes >= hour * 60 + minute) {
    return { status: "recorded", date: calendar, boundary: start, timeZone };
  }
  return { status: "recorded", date: previousDate(calendar), boundary: start, timeZone };
}

export function dateContract({ occurredAt = null, reservationServiceDate = null, boundary = null, settlement = false } = {}) {
  const calendar = calendarDate(occurredAt);
  const business = resolveBusinessDate(occurredAt, boundary);
  return {
    timeZone: BUSINESS_TIME_ZONE,
    occurredAt: occurredAt || null,
    calendarDate: calendar ? { status: "recorded", date: calendar } : { status: "unknown", date: null },
    businessDate: business,
    reservationServiceDate: reservationServiceDate
      ? { status: "recorded", date: String(reservationServiceDate).slice(0, 10) }
      : { status: "not_recorded", date: null },
    settlementDate: settlement ? business : { status: "not_applicable", date: null },
  };
}

function localParts(occurredAt, timeZone) {
  if (!occurredAt) return null;
  const date = new Date(occurredAt);
  if (Number.isNaN(date.getTime())) return null;
  const bag = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  const hour = bag.hour === "24" ? 0 : Number(bag.hour);
  if (!bag.year || !Number.isInteger(hour)) return null;
  return { year: bag.year, month: bag.month, day: bag.day, hour, minute: Number(bag.minute) };
}

function previousDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
