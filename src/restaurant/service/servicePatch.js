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
