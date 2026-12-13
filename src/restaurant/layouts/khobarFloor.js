/**
 * Khobar floor geometry aligned to the live SevenRooms NAC Khobar floor plan.
 * Reference: docs/restaurant/khobar-sevenrooms-floorplan-reference.png
 * Capacities: SevenRooms table editor export, 29 Nov 2026, 56 tables.
 * Coordinates are percentages of the floor canvas. Positions are not rewritten
 * from the screenshot. minParty and maxParty are present only for an exact
 * table-number match with that export.
 */
export const KHOBAR_ZONES = Object.freeze([
  // Top crescent Outdoor (tables 50–60)
  { id: "outdoor-top", name: "Outdoor", points: "4,2 96,2 98,14 72,20 50,18 28,20 2,14" },
  // Central Outdoor (30s / 40s / 47–49)
  { id: "outdoor-mid", name: "Outdoor", points: "32,22 98,18 98,78 70,82 48,70 32,58" },
  { id: "waiting", name: "Waiting area", points: "2,22 30,22 30,40 2,40" },
  { id: "indoor", name: "Indoor", points: "2,42 58,42 58,86 2,86" },
  { id: "bar", name: "Bar", points: "38,68 58,68 58,82 38,82" },
  { id: "kitchen", name: "Kitchen", points: "2,88 34,88 34,98 2,98" },
]);

export const KHOBAR_TABLES = Object.freeze([
  // Top Outdoor crescent — left to right (SevenRooms 50–60)
  { label: "50", zone: "outdoor", shape: "round", x: 10, y: 8 },
  { label: "51", zone: "outdoor", shape: "round", x: 18, y: 6 },
  { label: "52", zone: "outdoor", shape: "round", x: 27, y: 7 },
  { label: "53", zone: "outdoor", shape: "round", x: 36, y: 10 },
  { label: "54", zone: "outdoor", shape: "round", x: 45, y: 13 },
  { label: "55", zone: "outdoor", shape: "round", x: 54, y: 14 },
  { label: "56", zone: "outdoor", shape: "round", x: 63, y: 13 },
  { label: "57", zone: "outdoor", shape: "round", x: 72, y: 11 },
  { label: "58", zone: "outdoor", shape: "round", x: 81, y: 9 },
  { label: "59", zone: "outdoor", shape: "round", x: 89, y: 7 },
  { label: "60", zone: "outdoor", shape: "round", x: 96, y: 8 },

  // Central Outdoor — upper cluster
  { label: "35", zone: "outdoor", shape: "round", x: 40, y: 28 },
  { label: "34", zone: "outdoor", shape: "square", x: 48, y: 27, rotation: 45 },
  { label: "33", zone: "outdoor", shape: "round", x: 56, y: 26 },
  { label: "32", zone: "outdoor", shape: "square", x: 66, y: 24, rotation: 45 },
  { label: "40", zone: "outdoor", shape: "square", x: 76, y: 24, rotation: 45 },
  { label: "41", zone: "outdoor", shape: "round", x: 86, y: 26 },

  // Central Outdoor — lower / mid cluster
  { label: "30", zone: "outdoor", shape: "round", x: 42, y: 38 },
  { label: "31", zone: "outdoor", shape: "round", x: 50, y: 37 },
  { label: "42", zone: "outdoor", shape: "square", x: 90, y: 40 },
  { label: "49", zone: "outdoor", shape: "booth", x: 82, y: 48, w: 3.4, h: 7.2 },
  { label: "48", zone: "outdoor", shape: "booth", x: 82, y: 62, w: 3.4, h: 7.2 },
  { label: "43", zone: "outdoor", shape: "square", x: 92, y: 58 },
  { label: "47", zone: "outdoor", shape: "square", x: 88, y: 74 },
  { label: "44", zone: "outdoor", shape: "square", x: 74, y: 78 },
  { label: "45", zone: "outdoor", shape: "square", x: 64, y: 80 },

  // Indoor — left dining room
  { label: "15", zone: "indoor", shape: "round", x: 12, y: 48 },
  { label: "14", zone: "indoor", shape: "round", x: 10, y: 56 },
  { label: "16", zone: "indoor", shape: "round", x: 22, y: 56 },
  { label: "19", zone: "indoor", shape: "round", x: 34, y: 50 },
  { label: "12", zone: "indoor", shape: "square", x: 10, y: 64 },
  { label: "18", zone: "indoor", shape: "round", x: 22, y: 64 },
  { label: "11", zone: "indoor", shape: "square", x: 10, y: 72 },
  { label: "17", zone: "indoor", shape: "round", x: 22, y: 72 },
  { label: "10", zone: "indoor", shape: "square", x: 10, y: 80 },
  { label: "20", zone: "indoor", shape: "square", x: 36, y: 54 },
  { label: "21", zone: "indoor", shape: "square", x: 44, y: 54 },
  { label: "22", zone: "indoor", shape: "square", x: 52, y: 54 },
  { label: "23", zone: "indoor", shape: "square", x: 36, y: 62 },
  { label: "24", zone: "indoor", shape: "square", x: 44, y: 62 },
  { label: "25", zone: "indoor", shape: "square", x: 52, y: 62 },
  { label: "26", zone: "indoor", shape: "square", x: 36, y: 72 },
  { label: "27", zone: "indoor", shape: "square", x: 44, y: 72 },
  { label: "28", zone: "indoor", shape: "square", x: 52, y: 72 },

  // Bar stools / high tops beside the bar
  { label: "105", zone: "bar", shape: "square", x: 42, y: 70 },
  { label: "104", zone: "bar", shape: "square", x: 48, y: 70 },
  { label: "103", zone: "bar", shape: "square", x: 54, y: 70 },
  { label: "102", zone: "bar", shape: "square", x: 42, y: 76 },
  { label: "101", zone: "bar", shape: "square", x: 50, y: 76 },
]);

export const FLOOR_STORAGE_KEY = "nac-khobar-floor:v2-sevenrooms";

/** Exact table-number matches from the 29 Nov 2026 SevenRooms capacity export. */
export const KHOBAR_VERIFIED_CAPACITY = Object.freeze({
  10: { min: 1, max: 2, area: "indoor" },
  11: { min: 1, max: 2, area: "indoor" },
  12: { min: 1, max: 2, area: "indoor" },
  14: { min: 1, max: 3, area: "indoor" },
  15: { min: 4, max: 7, area: "indoor" },
  16: { min: 2, max: 4, area: "indoor" },
  17: { min: 2, max: 4, area: "indoor" },
  18: { min: 2, max: 4, area: "indoor" },
  19: { min: 1, max: 2, area: "indoor" },
  20: { min: 1, max: 3, area: "indoor" },
  21: { min: 1, max: 2, area: "indoor" },
  22: { min: 1, max: 2, area: "indoor" },
  23: { min: 1, max: 3, area: "indoor" },
  24: { min: 4, max: 7, area: "indoor" },
  25: { min: 3, max: 4, area: "indoor" },
  26: { min: 1, max: 2, area: "indoor" },
  27: { min: 1, max: 2, area: "indoor" },
  28: { min: 4, max: 7, area: "indoor" },
  29: { min: 1, max: 4, area: "indoor" },
  30: { min: 1, max: 2, area: "outdoor" },
  31: { min: 1, max: 2, area: "outdoor" },
  32: { min: 2, max: 2, area: "outdoor" },
  33: { min: 2, max: 4, area: "outdoor" },
  34: { min: 2, max: 3, area: "outdoor" },
  35: { min: 2, max: 4, area: "outdoor" },
  36: { min: 1, max: 2, area: "outdoor" },
  40: { min: 2, max: 3, area: "outdoor" },
  41: { min: 2, max: 5, area: "outdoor" },
  42: { min: 1, max: 2, area: "outdoor" },
  43: { min: 1, max: 2, area: "outdoor" },
  44: { min: 1, max: 2, area: "outdoor" },
  45: { min: 2, max: 5, area: "outdoor" },
  47: { min: 2, max: 3, area: "outdoor" },
  48: { min: 2, max: 5, area: "outdoor" },
  49: { min: 2, max: 5, area: "outdoor" },
  50: { min: 1, max: 3, area: "outdoor" },
  51: { min: 1, max: 3, area: "outdoor" },
  52: { min: 1, max: 3, area: "outdoor" },
  53: { min: 1, max: 3, area: "outdoor" },
  54: { min: 1, max: 3, area: "outdoor" },
  55: { min: 1, max: 3, area: "outdoor" },
  56: { min: 1, max: 3, area: "outdoor" },
  57: { min: 1, max: 3, area: "outdoor" },
  58: { min: 1, max: 3, area: "outdoor" },
  59: { min: 1, max: 3, area: "outdoor" },
  60: { min: 1, max: 3, area: "outdoor" },
  99: { min: 1, max: 2, area: "outdoor" },
  101: { min: 1, max: 1, area: "bar" },
  102: { min: 1, max: 1, area: "bar" },
  103: { min: 1, max: 1, area: "bar" },
  104: { min: 1, max: 1, area: "bar" },
  105: { min: 1, max: 1, area: "bar" },
  106: { min: 1, max: 1, area: "bar" },
  1030: { min: 1, max: 1, area: "bar" },
  1040: { min: 1, max: 1, area: "bar" },
  1050: { min: 1, max: 1, area: "bar" },
});

const PLACED_LABELS = new Set(KHOBAR_TABLES.map((table) => table.label));

/** PDF tables with no confirmed position on the Khobar floor drawing. */
export const KHOBAR_UNPLACED_TABLES = Object.freeze(
  Object.keys(KHOBAR_VERIFIED_CAPACITY).filter((label) => !PLACED_LABELS.has(label)),
);

export function verifiedCapacity(label) {
  return KHOBAR_VERIFIED_CAPACITY[String(label)] || null;
}

/**
 * Bookable covers. Verified PDF maxima are used when the table number matches.
 * Unmatched tables keep the previous operational estimate and stay unverified.
 */
export function operationalCovers(table) {
  const verified = verifiedCapacity(table?.label);
  if (verified) return verified.max;
  if (!table) return 4;
  if (table.shape === "booth") return 6;
  if (table.zone === "bar") return 2;
  return 4;
}

export function khobarOperationalByLabel() {
  const map = new Map();
  KHOBAR_TABLES.forEach((table) => {
    map.set(table.label, {
      covers: operationalCovers(table),
      zone: table.zone,
      shape: table.shape,
    });
  });
  return map;
}

export const BOOKING_WINDOWS = Object.freeze([
  { id: "morning", label: "Morning", start: "09:00", end: "12:00" },
  { id: "afternoon", label: "Afternoon", start: "12:00", end: "17:00" },
  { id: "evening", label: "Evening", start: "17:00", end: "23:30" },
]);

export function windowSlots(windowId) {
  const chosen = BOOKING_WINDOWS.find((row) => row.id === windowId) || BOOKING_WINDOWS[2];
  const [startH, startM] = chosen.start.split(":").map(Number);
  const [endH, endM] = chosen.end.split(":").map(Number);
  const start = startH * 60 + startM;
  const end = endH * 60 + endM;
  const slots = [];
  for (let minute = start; minute <= end; minute += 15) {
    const hours = Math.floor(minute / 60);
    const mins = minute % 60;
    slots.push(`${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`);
  }
  return slots;
}

export function clampZoom(scale) {
  const value = Number(scale);
  if (!Number.isFinite(value)) return 1;
  return Math.min(2.4, Math.max(0.2, Math.round(value * 100) / 100));
}

export function loadFloorPositions(storage) {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(FLOOR_STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFloorPositions(storage, positions) {
  if (!storage) return;
  storage.setItem(FLOOR_STORAGE_KEY, JSON.stringify(positions));
}

export function placedTables(overrides = {}) {
  return KHOBAR_TABLES.map((table) => {
    const saved = overrides[table.label];
    if (saved && Number.isFinite(Number(saved.x)) && Number.isFinite(Number(saved.y))) {
      return { ...table, x: Number(saved.x), y: Number(saved.y) };
    }
    return table;
  });
}
