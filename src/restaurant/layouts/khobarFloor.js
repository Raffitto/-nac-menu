/**
 * Khobar floor geometry aligned to the live SevenRooms NAC Khobar floor plan.
 * Reference: docs/restaurant/khobar-sevenrooms-floorplan-reference.png
 * This is the layout source for service tables. It is not a second table store.
 * Coordinates are percentages of the floor canvas. Seats are omitted on purpose:
 * the floor plan does not publish verified seat capacities into this map.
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
  { label: "34", zone: "outdoor", shape: "round", x: 48, y: 27 },
  { label: "33", zone: "outdoor", shape: "round", x: 56, y: 26 },
  { label: "32", zone: "outdoor", shape: "square", x: 66, y: 24 },
  { label: "40", zone: "outdoor", shape: "square", x: 76, y: 24 },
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

/**
 * Demo operational covers for seating and booking inventory.
 * Not a surveyed seat audit — labelled "operational" in the service snapshot.
 */
export function operationalCovers(table) {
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
  return Math.min(2.4, Math.max(0.55, Math.round(value * 100) / 100));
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
