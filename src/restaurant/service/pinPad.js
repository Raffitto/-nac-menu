export const PIN_LENGTH = 5;
export const IDLE_LOCK_MS = 2 * 60 * 1000;
export const MANAGER_PIN_ACTIONS = Object.freeze(["voidItem", "discountBill", "recordRefund"]);

export function pinDigits(current, key) {
  const digits = String(current || "").replace(/\D/g, "").slice(0, PIN_LENGTH);
  if (key === "clear" || key === "C") return "";
  if (!/^\d$/.test(String(key || ""))) return digits;
  if (digits.length >= PIN_LENGTH) return digits;
  return `${digits}${key}`;
}

export function pinComplete(digits) {
  return String(digits || "").length === PIN_LENGTH;
}

export function idleLocked(lastActivity, now, limit = IDLE_LOCK_MS) {
  const idle = Number(now) - Number(lastActivity);
  return Number.isFinite(idle) && idle >= limit;
}

export function managerPinRequired(role, action) {
  if (!MANAGER_PIN_ACTIONS.includes(action)) return false;
  return role !== "manager" && role !== "administrator";
}
