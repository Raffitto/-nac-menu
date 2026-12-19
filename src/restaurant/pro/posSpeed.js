/**
 * Waiter ordering speed helpers.
 * A held line stays on the check until the waiter fires it.
 * An unavailable product can be shown, but it cannot be added.
 */

export const ACTION_TAPS = Object.freeze({
  searchAndAdd: 2,
  repeatItem: 1,
  fireHeld: 1,
  sendCourse: 1,
});

export function rankProducts(lines = [], { query = "", favorites = [], recentIds = [], limit = 48 } = {}) {
  const needle = String(query || "").trim().toLowerCase();
  const favoriteIds = new Set(favorites);
  const recentRank = new Map(recentIds.map((id, index) => [id, index]));
  const ranked = [];
  lines.forEach((line) => {
    if (!line) return;
    const name = String(line.name || "");
    const haystack = [name, line.nameAr, line.sectionName, line.categoryName].join(" ").toLowerCase();
    if (needle && !haystack.includes(needle)) return;
    const available = line.available !== false && line.outOfStock !== true;
    let score = 0;
    if (needle && name.toLowerCase().startsWith(needle)) score += 40;
    if (favoriteIds.has(line.itemId)) score += 30;
    if (recentRank.has(line.itemId)) score += 20 - Math.min(recentRank.get(line.itemId), 19);
    if (!available) score -= 100;
    ranked.push({ line, score, available });
  });
  ranked.sort((left, right) => right.score - left.score || String(left.line.name || "").localeCompare(String(right.line.name || "")));
  return ranked.slice(0, limit).map((row) => ({
    ...row.line,
    unavailable: !row.available,
    favorite: favoriteIds.has(row.line.itemId),
    recent: recentRank.has(row.line.itemId),
  }));
}

export function seatTarget(covers, seatNumber) {
  if (seatNumber == null || seatNumber === "" || seatNumber === "table") {
    return { ok: true, scope: "table", seat: null };
  }
  const seat = Number(seatNumber);
  if (!Number.isInteger(seat) || seat < 1) return { ok: false, reason: "seat_required" };
  if (Number.isInteger(covers) && seat > covers) return { ok: false, reason: "seat_not_in_party" };
  return { ok: true, scope: "seat", seat };
}

export function partitionHeld(lines = []) {
  return {
    send: lines.filter((line) => !line?.held),
    held: lines.filter((line) => line?.held),
  };
}

export function repeatableItems(items = []) {
  return items.filter((item) => item && item.status !== "cancelled" && item.status !== "void").map((item) => ({
    itemId: item.itemId,
    name: item.name,
    quantity: item.quantity,
    course: item.course || null,
    modifierIds: (item.modifiers || []).map((modifier) => modifier.id),
    instructions: item.instructions || "",
  }));
}
