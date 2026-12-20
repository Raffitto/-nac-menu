function mergeById(current, incoming) {
  const rows = Array.isArray(current) ? current.map((row) => ({ ...row })) : [];
  for (const row of incoming || []) {
    if (!row?.id) continue;
    const index = rows.findIndex((item) => item.id === row.id);
    if (index >= 0) rows[index] = { ...rows[index], ...row };
    else rows.push(row);
  }
  return rows;
}

/** Merge the slice returned by a write, or pushed to another screen, into the branch state. */
export function applyServicePatch(state, patch) {
  if (!state || !patch || typeof patch !== "object") return state;
  const next = { ...state };
  if (patch.tables) next.tables = mergeById(state.tables, patch.tables);
  if (patch.sessions) next.sessions = mergeById(state.sessions, patch.sessions);
  if (patch.reservations) next.reservations = mergeById(state.reservations, patch.reservations);
  if (patch.guests) next.guests = mergeById(state.guests, patch.guests);
  if (patch.tickets) next.tickets = mergeById(state.tickets, patch.tickets);
  if (patch.bills) next.bills = mergeById(state.bills, patch.bills);
  if (patch.orders) {
    const orders = (state.orders || []).map((order) => ({ ...order, items: [...(order.items || [])] }));
    for (const incoming of patch.orders) {
      if (!incoming?.id && !incoming?.sessionId) continue;
      const index = orders.findIndex((order) => order.id === incoming.id || (incoming.sessionId && order.sessionId === incoming.sessionId));
      if (index < 0) {
        orders.push({ ...incoming, items: incoming.items || [] });
        continue;
      }
      const items = [...(orders[index].items || [])];
      for (const item of incoming.items || []) {
        const itemIndex = items.findIndex((row) => (item.id && row.id === item.id) || (item.clientKey && row.clientKey === item.clientKey));
        if (itemIndex >= 0) items[itemIndex] = { ...items[itemIndex], ...item };
        else items.push(item);
      }
      if (incoming.itemsStatus) {
        for (let cursor = 0; cursor < items.length; cursor += 1) {
          if (incoming.station && items[cursor].station && items[cursor].station !== incoming.station) continue;
          items[cursor] = { ...items[cursor], status: incoming.itemsStatus };
        }
      }
      const { items: _items, itemsStatus: _status, station: _station, ...rest } = incoming;
      orders[index] = { ...orders[index], ...rest, items };
    }
    next.orders = orders;
  }
  return next;
}

function lineName(line) {
  return line?.name || line?.itemName || "Item";
}

/** Screen state applied before the write returns. The server patch replaces it on success. */
export function optimisticServicePatch(action, payload, state) {
  const current = state || {};
  if (action === "openWalkIn" && payload?.tableId) {
    const table = (current.tables || []).find((row) => row.id === payload.tableId);
    const guestId = `pending-guest-${payload.tableId}`;
    return {
      tables: [{ id: payload.tableId, status: "occupied", label: table?.label, sessionId: `pending-session-${payload.tableId}` }],
      guests: [{ id: guestId, name: "Walk-in" }],
      reservations: [{
        id: `pending-${payload.tableId}`,
        tableId: payload.tableId,
        guestId,
        source: "walk-in",
        status: "seated",
        partySize: Number(payload.partySize) || 2,
      }],
      sessions: [{
        id: `pending-session-${payload.tableId}`,
        tableId: payload.tableId,
        guestId,
        status: "open",
      }],
    };
  }
  if (action === "addItem" && Array.isArray(payload)) {
    const sessionId = payload[0];
    const line = payload[1] || {};
    const order = (current.orders || []).find((row) => row.sessionId === sessionId);
    const session = (current.sessions || []).find((row) => row.id === sessionId);
    const orderId = order?.id || `pending-order-${sessionId}`;
    const clientKey = line.clientKey || `pending-${line.itemId || "item"}`;
    const quantity = line.quantity || 1;
    const addMajor = Number.isFinite(line.price) ? line.price * quantity : null;
    const bill = (current.bills || []).find((row) => row.sessionId === sessionId && !row.finalizedAt);
    const bills = bill && Number.isFinite(addMajor) && Number.isFinite(bill.outstanding)
      ? [{
        id: bill.id,
        sessionId,
        total: Number.isFinite(bill.total) ? bill.total + addMajor : bill.total,
        outstanding: bill.outstanding + addMajor,
      }]
      : [];
    return {
      sessions: [{ id: sessionId, tableId: session?.tableId, status: "open" }],
      orders: [{
        id: orderId,
        sessionId,
        items: [{
          id: `sent-${clientKey}`,
          clientKey,
          name: lineName(line),
          quantity,
          price: Number.isFinite(line.price) ? line.price : null,
          status: "queued",
          station: "kitchen",
        }],
      }],
      tickets: [{
        id: `ticket:${orderId}:kitchen`,
        orderId,
        sessionId,
        station: "kitchen",
        status: "queued",
      }],
      bills,
    };
  }
  if (action === "sendItems" && Array.isArray(payload)) {
    const sessionId = payload[0];
    const lines = Array.isArray(payload[1]) ? payload[1] : [];
    const order = (current.orders || []).find((row) => row.sessionId === sessionId);
    const session = (current.sessions || []).find((row) => row.id === sessionId);
    const orderId = order?.id || `pending-order-${sessionId}`;
    return {
      sessions: [{ id: sessionId, tableId: session?.tableId, status: "open" }],
      orders: [{
        id: orderId,
        sessionId,
        items: lines.map((line) => ({
          id: `sent-${line.clientKey}`,
          clientKey: line.clientKey,
          name: lineName(line),
          quantity: line.quantity || 1,
          status: "queued",
          station: "kitchen",
        })),
      }],
      tickets: [{
        id: `ticket:${orderId}:kitchen`,
        orderId,
        sessionId,
        station: "kitchen",
        status: "queued",
      }],
    };
  }
  if (action === "setKitchenStatus" && Array.isArray(payload) && payload[1] === "ready") {
    const station = payload[2] || "kitchen";
    return {
      tickets: [{ id: `ticket:${payload[0]}:${station}`, orderId: payload[0], station, status: "ready" }],
      orders: [{ id: payload[0], itemsStatus: "ready", station }],
    };
  }
  if ((action === "settleSimulatedCheck" || action === "recordSimulatedPayment") && payload?.sessionId) {
    const session = (current.sessions || []).find((row) => row.id === payload.sessionId);
    return {
      sessions: [{ id: payload.sessionId, status: "closed" }],
      tables: session?.tableId ? [{ id: session.tableId, status: "open", sessionId: null }] : [],
      bills: payload.billId ? [{ id: payload.billId, sessionId: payload.sessionId, status: "paid", finalizedAt: new Date().toISOString() }] : [],
    };
  }
  if (action === "seatParty") {
    const reservationId = payload?.reservationId || (Array.isArray(payload) ? payload[0] : null);
    const tableId = payload?.primaryTableId || (Array.isArray(payload) ? payload[1] : null);
    if (!reservationId || !tableId) return null;
    return {
      tables: [{ id: tableId, status: "occupied", sessionId: `session-${reservationId}` }],
      sessions: [{ id: `session-${reservationId}`, tableId, reservationId, status: "open" }],
      reservations: [{ id: reservationId, tableId, status: "seated" }],
    };
  }
  return null;
}

export function dropPendingServiceRows(state) {
  if (!state) return state;
  const pending = (row) => String(row?.id || "").startsWith("pending-");
  return {
    ...state,
    guests: (state.guests || []).filter((row) => !pending(row)),
    reservations: (state.reservations || []).filter((row) => !pending(row)),
    sessions: (state.sessions || []).filter((row) => !pending(row)),
    orders: (state.orders || []).filter((row) => !pending(row)),
    tickets: (state.tickets || []).filter((row) => !String(row?.orderId || "").startsWith("pending-")),
  };
}
