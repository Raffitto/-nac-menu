export function kitchenLineToken(itemId) {
  const compact = String(itemId || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  return compact.slice(-4) || "none";
}

export function kitchenLineControlName(action, item = {}, tableLabel = "unknown table") {
  const modifiers = (Array.isArray(item.modifiers) ? item.modifiers : [])
    .map((row) => row?.name)
    .filter(Boolean);
  const instructions = String(item.instructions || "").trim();
  const course = item.course ? String(item.course) : "round not recorded";
  return [
    action,
    item.name || "item",
    `line ${kitchenLineToken(item.id)}`,
    item.status || "status unknown",
    course,
    modifiers.length ? modifiers.join(", ") : "no modifiers",
    instructions ? instructions.slice(0, 80) : "no special instructions",
    tableLabel || "unknown table",
  ].join(", ");
}
