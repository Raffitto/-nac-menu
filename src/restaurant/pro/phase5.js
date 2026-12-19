/**
 * Phase 5 waiter repetition.
 * Prices are integer halalas. A repeat is staged, never sent, and never priced from the earlier line.
 */

export function channelForNewWaiterLine(existingChannel) {
  if (existingChannel) return { channelName: existingChannel, backfilled: false };
  return { channelName: "waiter_pos", backfilled: false };
}

function modifierMinor(modifier) {
  if (!modifier || typeof modifier !== "object") return null;
  if (Number.isInteger(modifier.unitMinor)) return modifier.unitMinor;
  return null;
}

export function revalidateModifiers(product, modifiers = []) {
  const kept = [];
  const dropped = [];
  const catalogue = Array.isArray(product?.modifiers) ? product.modifiers : [];
  (modifiers || []).forEach((modifier) => {
    if (!modifier) return;
    const current = catalogue.find((row) => row && row.id === modifier.id);
    const unitMinor = current ? modifierMinor(current) : null;
    if (!current) {
      dropped.push({
        id: modifier.id || null,
        name: modifier.name || modifier.id || "Modifier",
        reason: "not_on_product",
      });
      return;
    }
    if (!Number.isInteger(unitMinor)) {
      dropped.push({
        id: current.id,
        name: current.name || modifier.name || current.id,
        reason: "no_price",
      });
      return;
    }
    kept.push({ id: current.id, name: current.name || modifier.name || current.id, unitMinor });
  });
  return { kept, dropped };
}

function quantityOf(line) {
  return Number.isInteger(line?.quantity) && line.quantity >= 1 && line.quantity <= 99 ? line.quantity : 1;
}

export function stageOpenCheck({ lines = [], products = [] } = {}) {
  const staged = [];
  const confirmations = [];
  const skipped = [];
  const droppedModifiers = [];
  (lines || []).forEach((line) => {
    if (!line || line.held === true) {
      skipped.push({ name: line?.name || null, reason: "held" });
      return;
    }
    if (line.status === "cancelled" || line.status === "void") {
      skipped.push({ name: line.name || null, reason: "not_eligible" });
      return;
    }
    const product = (products || []).find((row) => row && line.itemId && row.itemId === line.itemId)
      || (products || []).find((row) => row && line.name && row.name === line.name)
      || null;
    const modifiers = revalidateModifiers(product, line.modifiers || []);
    modifiers.dropped.forEach((modifier) => droppedModifiers.push({ ...modifier, itemName: line.name || null }));
    const currentUnitMinor = product && Number.isInteger(product.unitMinor)
      ? product.unitMinor + modifiers.kept.reduce((sum, modifier) => sum + modifier.unitMinor, 0)
      : null;
    const previousUnitMinor = Number.isInteger(line.unitMinor) ? line.unitMinor : null;
    const available = Boolean(product) && product.available !== false;
    let reason = null;
    if (line.allergenConflict === true) reason = "allergen_conflict";
    else if (!available) reason = "unavailable";
    else if (!Number.isInteger(currentUnitMinor)) reason = "current_price_not_recorded";
    else if (Number.isInteger(previousUnitMinor) && previousUnitMinor !== currentUnitMinor) reason = "price_changed";
    const row = {
      itemId: product?.itemId || line.itemId || null,
      name: line.name || product?.name || null,
      quantity: quantityOf(line),
      course: line.course || null,
      seat: Number.isInteger(line.seat) ? line.seat : null,
      instructions: String(line.instructions || "").slice(0, 140),
      modifiers: modifiers.kept,
      droppedModifiers: modifiers.dropped,
      currentUnitMinor,
      previousUnitMinor,
      orderId: line.orderId || null,
      sent: false,
      requiresSend: true,
      financialWrites: 0,
    };
    if (reason === "price_changed") {
      confirmations.push({ ...row, needsDecision: true, staged: false, reason, usesPreviousPrice: false });
      return;
    }
    if (reason) {
      skipped.push({ name: row.name, reason, droppedModifiers: modifiers.dropped, financialWrites: 0 });
      return;
    }
    staged.push({
      ...row,
      staged: true,
      unitMinor: currentUnitMinor,
      lineMinor: currentUnitMinor * row.quantity,
      usesPreviousPrice: false,
    });
  });
  return {
    ok: true,
    staged,
    confirmations,
    skipped,
    droppedModifiers,
    sent: false,
    financialWrites: 0,
    usesPreviousPrice: false,
  };
}

export function stagePreviousVisit({ guestId = null, priorOrderIds = [], lines = [], products = [] } = {}) {
  const empty = {
    staged: [],
    confirmations: [],
    skipped: [],
    droppedModifiers: [],
    sent: false,
    financialWrites: 0,
    usesPreviousPrice: false,
  };
  if (!guestId) {
    return { ...empty, ok: false, reason: "guest_not_seated", message: "No guest is seated on this check." };
  }
  const ids = (priorOrderIds || []).filter(Boolean);
  if (!ids.length) {
    return { ...empty, ok: false, reason: "no_prior_order", message: "No prior order is recorded for this guest." };
  }
  const tied = (lines || []).filter((line) => line && ids.includes(line.orderId));
  if (!tied.length) {
    return { ...empty, ok: false, reason: "no_prior_order", message: "No prior order is recorded for this guest." };
  }
  return { ...stageOpenCheck({ lines: tied, products }), ok: true, source: "prior_order" };
}
