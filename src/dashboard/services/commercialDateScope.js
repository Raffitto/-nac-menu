/** Commercial dates follow the NAC 03:00 Riyadh business-day boundary. */
export function commercialBusinessDate(now = new Date()) {
  const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit",day:"2-digit"}).format(shifted);
}

export function commercialDateWindow(mode, now = new Date()) {
  const today = commercialBusinessDate(now);
  const anchor = new Date(today + "T12:00:00Z");
  if (mode === "last_week") {
    // Saturday's operating day closes at Sunday 03:00 Riyadh.
    anchor.setUTCDate(anchor.getUTCDate() - (anchor.getUTCDay() + 1));
    return {days:7,endDate:anchor.toISOString().slice(0,10),label:"Last completed Sun–Sat"};
  }
  if (mode === "today") return {days:1,endDate:today,label:"Today · business date"};
  if (mode === "mtd") return {days:Number(today.slice(-2)),endDate:today,label:"Month-to-date"};
  const days = [7,14,30].includes(Number(mode)) ? Number(mode) : 30;
  return {days,endDate:today,label:"Last " + days + " business dates"};
}
