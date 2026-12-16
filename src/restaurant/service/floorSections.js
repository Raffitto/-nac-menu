/** Khobar sections for the shared floor. Tabs filter cards already on screen. */

export const FLOOR_SECTIONS = Object.freeze([
  { id: "indoor-right", label: "Indoor Right" },
  { id: "outdoor-left", label: "Outdoor Left" },
  { id: "outdoor-right", label: "Outdoor Right" },
  { id: "outdoor-lagoon", label: "Outdoor Lagoon" },
  { id: "bar", label: "Bar Section" },
]);

export function floorSection(table) {
  const zone = String(table?.zone || table?.floorId || "").toLowerCase();
  const label = Number(table?.label);
  const x = Number(table?.x);
  const y = Number(table?.y);
  if (zone.includes("bar") || (label >= 100 && label < 200)) return "bar";
  const outdoor = zone.includes("out") || (Number.isFinite(y) && y < 20 && !zone.includes("indoor"));
  if (outdoor) {
    if (Number.isFinite(y) && y < 18) return "outdoor-lagoon";
    if (Number.isFinite(x) && x >= 70) return "outdoor-right";
    return "outdoor-left";
  }
  return "indoor-right";
}

export function minutesSeated(seatedAt, now = Date.now()) {
  const at = Date.parse(seatedAt || "");
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.floor((now - at) / 60000));
}

export function seatedBorder(minutes) {
  if (minutes == null) return "#d4bd92";
  if (minutes < 20) return "#8f7a57";
  if (minutes < 45) return "#a35f34";
  return "#8a2418";
}
