/**
 * Khobar floor geometry aligned to the live SevenRooms NAC Khobar floor plan.
 * Reference: docs/restaurant/khobar-sevenrooms-floorplan-reference.png
 * Capacities: SevenRooms table editor export, 29 Nov 2026, 56 tables.
 * Coordinates are percentages of the floor canvas. Positions are not rewritten
 * from the screenshot. minParty and maxParty are present only for an exact
 * table-number match with that export.
 */
export const KHOBAR_ZONES = Object.freeze([
  // Top Outdoor chevron, dipping toward table 55. Titles sit in open space inside each zone.
  { id: "outdoor-top", name: "Outdoor", points: "3,3 97,3 97,12 58,16 50,21 42,16 3,12", labelX: 43, labelY: 6 },
  { id: "waiting", name: "Waiting area", points: "3,24 27,24 27,39 3,39", labelX: 5, labelY: 27.5 },
  { id: "outdoor-mid", name: "Outdoor", points: "29,24 76,24 76,41 64,42 46,41.5 29,41", labelX: 64, labelY: 32.5 },
  { id: "indoor", name: "Indoor", points: "3,43 64,43 64,83 3,83", labelX: 42, labelY: 46.2 },
  { id: "bar", name: "Bar", points: "30,66 58,66 58,79 30,79", labelX: 41, labelY: 73 },
  { id: "kitchen", name: "Kitchen", points: "3,86 34,86 34,98 3,98", labelX: 11, labelY: 92.5 },
  { id: "outdoor-right", name: "Outdoor", points: "79,24 97,24 97,94 79,94", labelX: 81.2, labelY: 28 },
]);

export const KHOBAR_TABLES = Object.freeze([
  // Top Outdoor chevron, left to right. Rounded squares.
  { label: "50", zone: "outdoor", shape: "square", x: 8, y: 8 },
  { label: "51", zone: "outdoor", shape: "square", x: 16, y: 7 },
  { label: "52", zone: "outdoor", shape: "square", x: 24, y: 8 },
  { label: "53", zone: "outdoor", shape: "square", x: 33, y: 11 },
  { label: "54", zone: "outdoor", shape: "square", x: 41, y: 14 },
  { label: "55", zone: "outdoor", shape: "square", x: 50, y: 17 },
  { label: "56", zone: "outdoor", shape: "square", x: 59, y: 14 },
  { label: "57", zone: "outdoor", shape: "square", x: 67, y: 11 },
  { label: "58", zone: "outdoor", shape: "square", x: 76, y: 8 },
  { label: "59", zone: "outdoor", shape: "square", x: 84, y: 7 },
  { label: "60", zone: "outdoor", shape: "square", x: 92, y: 8 },

  // Middle Outdoor
  { label: "30", zone: "outdoor", shape: "round", x: 36, y: 28 },
  { label: "31", zone: "outdoor", shape: "round", x: 44, y: 30 },
  { label: "32", zone: "outdoor", shape: "square", x: 58, y: 28, rotation: 45 },
  { label: "40", zone: "outdoor", shape: "square", x: 68, y: 26, rotation: 45 },
  { label: "35", zone: "outdoor", shape: "round", x: 36, y: 37 },
  { label: "34", zone: "outdoor", shape: "square", x: 46, y: 37, rotation: 45 },
  { label: "33", zone: "outdoor", shape: "round", x: 56, y: 37 },
  { label: "41", zone: "outdoor", shape: "round", x: 70, y: 35 },

  // Indoor, left wall and nearby rounds
  { label: "15", zone: "indoor", shape: "round", x: 12, y: 46 },
  { label: "14", zone: "indoor", shape: "square", x: 8, y: 53, w: 3.6, h: 3.6 },
  { label: "12", zone: "indoor", shape: "square", x: 8, y: 62, w: 3.6, h: 3.6 },
  { label: "11", zone: "indoor", shape: "square", x: 8, y: 71, w: 3.6, h: 3.6 },
  { label: "10", zone: "indoor", shape: "square", x: 8, y: 80, w: 3.6, h: 3.6 },
  { label: "16", zone: "indoor", shape: "round", x: 19, y: 57 },
  { label: "17", zone: "indoor", shape: "round", x: 19, y: 71 },
  { label: "19", zone: "indoor", shape: "round", x: 29, y: 56 },
  { label: "18", zone: "indoor", shape: "round", x: 29, y: 71 },

  // Centre row
  { label: "20", zone: "indoor", shape: "square", x: 38, y: 50 },
  { label: "21", zone: "indoor", shape: "square", x: 45, y: 50 },
  { label: "22", zone: "indoor", shape: "square", x: 52, y: 50 },
  { label: "23", zone: "indoor", shape: "square", x: 59, y: 50 },
  { label: "24", zone: "indoor", shape: "round", x: 67, y: 50 },

  // Bar stools in one row above the Bar
  { label: "102", zone: "bar", shape: "round", x: 34, y: 62, w: 3.2, h: 3.2 },
  { label: "101", zone: "bar", shape: "round", x: 39.5, y: 62, w: 3.2, h: 3.2 },
  { label: "103", zone: "bar", shape: "round", x: 45, y: 62, w: 3.2, h: 3.2 },
  { label: "104", zone: "bar", shape: "round", x: 50.5, y: 62, w: 3.2, h: 3.2 },
  { label: "105", zone: "bar", shape: "round", x: 56, y: 62, w: 3.2, h: 3.2 },

  // Right of the Bar
  { label: "25", zone: "indoor", shape: "round", x: 66, y: 61 },
  { label: "26", zone: "indoor", shape: "square", x: 66, y: 69 },
  { label: "27", zone: "indoor", shape: "square", x: 66, y: 76 },
  { label: "28", zone: "indoor", shape: "round", x: 66, y: 86 },

  // Right strip
  { label: "49", zone: "outdoor", shape: "booth", x: 84, y: 36, w: 3.2, h: 8 },
  { label: "42", zone: "outdoor", shape: "round", x: 93, y: 36 },
  { label: "48", zone: "outdoor", shape: "booth", x: 84, y: 52, w: 3.2, h: 8 },
  { label: "43", zone: "outdoor", shape: "round", x: 93, y: 52 },
  { label: "47", zone: "outdoor", shape: "booth", x: 84, y: 68, w: 3.2, h: 8 },
  { label: "44", zone: "outdoor", shape: "round", x: 93, y: 68 },
  { label: "45", zone: "outdoor", shape: "square", x: 84, y: 84 },
]);

export const FLOOR_STORAGE_KEY = "nac-khobar-floor:v3-sevenrooms";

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
