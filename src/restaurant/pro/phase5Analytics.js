/**
 * Commercial intelligence from rows the caller already selected.
 * Collected payments are not recognized revenue.
 * A missing amount, cover, check, or turn stays null.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function commercialAccess(role) {
  if (role === "manager" || role === "cashier") return { ok: true };
  return { ok: false, reason: "revenue_restricted" };
}

function storedName(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text || null;
}

function integer(value) {
  return Number.isInteger(value) ? value : null;
}

function stamp(value) {
  if (!value) return null;
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? text : null;
}

function clockMinutes(clock) {
  const match = /^(\d{2}):(\d{2})$/.exec(clock || "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function inPeriod(iso, period) {
  const start = clockMinutes(period.startsAt);
  const end = clockMinutes(period.endsAt);
  if (start == null || end == null || start === end) return null;
  const minutes = clockMinutes(iso.slice(11, 16));
  if (minutes == null) return false;
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

function activePeriods(rows) {
  return (rows || []).filter((row) => row && row.id && row.active !== false).map((row) => ({
    id: String(row.id),
    name: storedName(row.name) || String(row.id),
    startsAt: row.startsAt || row.starts_at || null,
    endsAt: row.endsAt || row.ends_at || null,
  }));
}

function cancelled(row) {
  return row?.cancelled === true || row?.status === "cancelled";
}

function addBucket(map, key, amount) {
  const current = map.get(key) || { count: 0, amountMinor: 0 };
  current.count += 1;
  current.amountMinor += amount;
  map.set(key, current);
}

function collectionReport(payments) {
  const hours = new Map();
  const days = new Map();
  let collected = 0;
  let missingAmounts = 0;
  let missingTimestamps = 0;
  payments.forEach((row) => {
    const amount = integer(row.amountMinor);
    const iso = stamp(row.createdAt);
    if (amount == null) missingAmounts += 1;
    if (!iso) missingTimestamps += 1;
    if (amount == null || !iso) return;
    collected += amount;
    addBucket(hours, iso.slice(0, 13), amount);
    addBucket(days, iso.slice(0, 10), amount);
  });
  const rowsOf = (map, key) => [...map.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([label, bucket]) => ({ [key]: label, amountMinor: bucket.amountMinor, count: bucket.count }));
  let collectedMinor = collected;
  let status = "recorded_payment_timestamps";
  if (!payments.length) {
    collectedMinor = 0;
    status = "no_payments_in_selection";
  } else if (missingAmounts) {
    collectedMinor = null;
    status = "payment_amount_missing";
  } else if (missingTimestamps) {
    collectedMinor = null;
    status = "payment_timestamp_missing";
  }
  return {
    collectedMinor,
    collectedStatus: status,
    missingAmounts,
    missingTimestamps,
    hours: rowsOf(hours, "hour"),
    days: rowsOf(days, "day"),
    simulated: payments.length ? payments.every((row) => row.testMode !== false) : null,
  };
}

function rankProducts(lines) {
  const groups = new Map();
  let unnamedLines = 0;
  lines.filter((row) => !cancelled(row)).forEach((row) => {
    const name = storedName(row.itemName || row.name);
    if (!name) {
      unnamedLines += 1;
      return;
    }
    const current = groups.get(name) || { name, lines: 0, amountMinor: 0, missing: false };
    current.lines += 1;
    const amount = integer(row.lineMinor);
    if (amount == null) current.missing = true;
    else current.amountMinor += amount;
    groups.set(name, current);
  });
  const products = [];
  const skippedProducts = [];
  [...groups.values()].forEach((row) => {
    if (row.missing) skippedProducts.push({ name: row.name, reason: "line_amount_missing" });
    else products.push({ name: row.name, lines: row.lines, amountMinor: row.amountMinor, status: "recorded_item_lines" });
  });
  products.sort((left, right) => right.amountMinor - left.amountMinor || left.name.localeCompare(right.name));
  skippedProducts.sort((left, right) => left.name.localeCompare(right.name));
  return { products, skippedProducts, unnamedLines };
}

function groupedPerformance(lines, field) {
  const groups = new Map();
  let linesWithoutSnapshot = 0;
  lines.filter((row) => !cancelled(row)).forEach((row) => {
    const name = storedName(row[field]);
    if (!name) {
      linesWithoutSnapshot += 1;
      return;
    }
    const current = groups.get(name) || { name, lines: 0, amountMinor: 0, missing: false };
    current.lines += 1;
    const amount = integer(row.lineMinor);
    if (amount == null) current.missing = true;
    else current.amountMinor += amount;
    groups.set(name, current);
  });
  const rows = [...groups.values()].map((row) => ({
    name: row.name,
    lines: row.lines,
    amountMinor: row.missing ? null : row.amountMinor,
    status: row.missing ? "line_amount_missing" : "recorded_snapshot",
  })).sort((left, right) => {
    if (left.amountMinor == null && right.amountMinor == null) return left.name.localeCompare(right.name);
    if (left.amountMinor == null) return 1;
    if (right.amountMinor == null) return -1;
    return right.amountMinor - left.amountMinor || left.name.localeCompare(right.name);
  });
  return { linesWithoutSnapshot, rows };
}

function itemSales(lines) {
  const active = lines.filter((row) => !cancelled(row));
  let total = 0;
  let missing = false;
  active.forEach((row) => {
    const amount = integer(row.lineMinor);
    if (amount == null) missing = true;
    else total += amount;
  });
  if (!active.length) return { itemSalesMinor: 0, itemSalesStatus: "no_item_lines_in_selection", itemCount: 0 };
  if (missing) return { itemSalesMinor: null, itemSalesStatus: "line_amount_missing", itemCount: active.length };
  return { itemSalesMinor: total, itemSalesStatus: "recorded_item_lines", itemCount: active.length };
}

function sumKind(rows, kind, timestampsMissing) {
  const matched = rows.filter((row) => row.kind === kind);
  if (timestampsMissing) return { amountMinor: null, status: "adjustment_timestamp_missing" };
  if (!matched.length) return { amountMinor: 0, status: "verified_zero" };
  if (matched.some((row) => integer(row.amountMinor) == null)) {
    return { amountMinor: null, status: "adjustment_amount_missing" };
  }
  return {
    amountMinor: matched.reduce((sum, row) => sum + row.amountMinor, 0),
    status: "recorded_adjustments",
  };
}

function voidCount(rows, timestampsMissing) {
  const matched = rows.filter((row) => row.kind === "void");
  if (timestampsMissing) return { voidCount: null, voidStatus: "adjustment_timestamp_missing" };
  return { voidCount: matched.length, voidStatus: matched.length ? "recorded_adjustments" : "verified_zero" };
}

function spendPerGuest(lines) {
  const definition = "Item-line totals divided by covers stored on those same lines. Reservation party size is not joined in.";
  const active = lines.filter((row) => !cancelled(row));
  if (!active.length || active.some((row) => !Number.isInteger(row.covers))) {
    return { definition, status: "covers_not_joined_to_item_sales", spendPerGuestMinor: null, covers: null };
  }
  if (active.some((row) => integer(row.lineMinor) == null)) {
    return { definition, status: "line_amount_missing", spendPerGuestMinor: null, covers: null };
  }
  const covers = active.reduce((sum, row) => sum + row.covers, 0);
  const total = active.reduce((sum, row) => sum + row.lineMinor, 0);
  if (covers < 1) {
    return { definition, status: "covers_recorded_zero", spendPerGuestMinor: null, covers };
  }
  return {
    definition,
    status: "recorded_on_item_rows",
    spendPerGuestMinor: Math.round(total / covers),
    covers,
  };
}

function turnReport(turns) {
  const definition = "Mean of completed turn durations that are already stored in minutes. Open and close timestamps are not turned into a duration.";
  if (!Array.isArray(turns) || !turns.length) {
    return { definition, status: "completed_turn_times_not_recorded", averageMinutes: null, samples: Array.isArray(turns) ? 0 : null };
  }
  const completed = turns.filter((row) => row.completed === true);
  if (!completed.length) {
    return { definition, status: "completed_turn_times_not_recorded", averageMinutes: null, samples: 0 };
  }
  if (completed.some((row) => !Number.isInteger(row.durationMinutes) || row.durationMinutes < 0)) {
    return { definition, status: "turn_duration_missing", averageMinutes: null, samples: null };
  }
  const total = completed.reduce((sum, row) => sum + row.durationMinutes, 0);
  return {
    definition,
    status: "recorded_completed_turns",
    averageMinutes: Math.round(total / completed.length),
    samples: completed.length,
  };
}

function childSplits(splits) {
  const byParent = new Map();
  const childIds = new Set();
  (splits || []).forEach((row) => {
    const child = row.checkBillId || row.check_bill_id;
    const parent = row.billId || row.bill_id;
    if (!child || !parent) return;
    childIds.add(child);
    const list = byParent.get(parent) || [];
    list.push({ id: child, amountMinor: integer(row.amountMinor ?? row.amount_minor) });
    byParent.set(parent, list);
  });
  return { byParent, childIds };
}

function averageCheck(bills, splits, blockedStatus) {
  const definition = "Integer check totals divided by the check count. A split parent bill is not an extra check. The average stays blank when the count or a total is missing.";
  if (blockedStatus) {
    return { definition, status: blockedStatus, checkCount: null, totalMinor: null, averageCheckMinor: null };
  }
  if (!Array.isArray(bills)) {
    return { definition, status: "check_count_not_recorded", checkCount: null, totalMinor: null, averageCheckMinor: null };
  }
  const { byParent, childIds } = childSplits(splits);
  const checks = [];
  let missing = false;
  bills.forEach((bill) => {
    if (bill.finalized === false) return;
    if (childIds.has(bill.id)) return;
    const children = byParent.get(bill.id);
    if (children?.length) {
      children.forEach((child) => {
        if (child.amountMinor == null) missing = true;
        else checks.push(child);
      });
      return;
    }
    const total = integer(bill.grossMinor ?? bill.totalMinor);
    if (total == null) missing = true;
    else checks.push({ id: bill.id, amountMinor: total });
  });
  if (missing) {
    return { definition, status: "check_total_missing", checkCount: null, totalMinor: null, averageCheckMinor: null };
  }
  if (!checks.length) {
    return { definition, status: "no_checks_in_selection", checkCount: 0, totalMinor: 0, averageCheckMinor: null };
  }
  const totalMinor = checks.reduce((sum, row) => sum + row.amountMinor, 0);
  return {
    definition,
    status: "recorded_checks",
    checkCount: checks.length,
    totalMinor,
    averageCheckMinor: Math.round(totalMinor / checks.length),
    exact: totalMinor % checks.length === 0,
  };
}

function scopeTimestamp(row, period) {
  const iso = stamp(row.createdAt || row.finalizedAt);
  if (!iso) return "missing";
  const match = inPeriod(iso, period);
  if (match == null) return "unreadable";
  return match ? "in" : "out";
}

function filterByPeriod(rows, period) {
  if (!period) return { rows, missingTimestamps: 0, unreadable: false };
  let missingTimestamps = 0;
  const kept = [];
  for (const row of rows) {
    const scope = scopeTimestamp(row, period);
    if (scope === "unreadable") return { rows: null, missingTimestamps: 0, unreadable: true };
    if (scope === "missing") {
      missingTimestamps += 1;
      continue;
    }
    if (scope === "in") kept.push(row);
  }
  return { rows: kept, missingTimestamps, unreadable: false };
}

function drillDown(payments, lines, day) {
  const definition = "Up to 20 payment or item rows on the selected UTC day, with their ids. The rest of the ledger is not listed.";
  if (!DATE.test(day || "")) {
    return { definition, status: "day_not_selected", day: null, limit: 20, truncated: false, omitted: 0, rows: [] };
  }
  const rows = [];
  payments.forEach((row) => {
    const iso = stamp(row.createdAt);
    if (!iso || iso.slice(0, 10) !== day || !row.id) return;
    rows.push({
      kind: "payment",
      id: String(row.id),
      at: iso,
      amountMinor: integer(row.amountMinor),
      name: null,
    });
  });
  lines.forEach((row) => {
    if (cancelled(row) || !row.id) return;
    const iso = stamp(row.createdAt);
    if (!iso || iso.slice(0, 10) !== day) return;
    rows.push({
      kind: "item",
      id: String(row.id),
      at: iso,
      amountMinor: integer(row.lineMinor),
      name: storedName(row.itemName || row.name),
    });
  });
  rows.sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id));
  const listed = rows.slice(0, 20);
  return {
    definition,
    status: listed.length ? "selected_day_rows" : "no_rows_on_selected_day",
    day,
    limit: 20,
    truncated: rows.length > 20,
    omitted: Math.max(0, rows.length - 20),
    rows: listed,
  };
}

export function commercialIntelligence(input = {}) {
  const source = input.source === "synthetic_fixture" ? "synthetic_fixture" : "branch_recorded_rows";
  const periods = activePeriods(input.servicePeriods);
  let servicePeriod = {
    definition: "Active rows in restaurant_service_periods. When none are active, the status is service_period_not_configured. Lunch and dinner are not invented. A selected period matches the UTC clock time of each timestamp.",
    status: input.servicePeriodsUnavailable ? "service_period_unavailable" : "service_period_not_configured",
    applied: false,
    id: null,
    name: null,
    active: input.servicePeriodsUnavailable ? [] : periods,
  };
  let period = null;
  if (!input.servicePeriodsUnavailable && periods.length) {
    const requested = input.servicePeriodId ? String(input.servicePeriodId) : "";
    const found = requested ? periods.find((row) => row.id === requested) : null;
    if (!requested) {
      servicePeriod = { ...servicePeriod, status: "service_period_available", active: periods };
    } else if (!found) {
      servicePeriod = { ...servicePeriod, status: "service_period_not_in_active_rows", active: periods };
    } else if (clockMinutes(found.startsAt) == null || clockMinutes(found.endsAt) == null || clockMinutes(found.startsAt) === clockMinutes(found.endsAt)) {
      servicePeriod = { ...servicePeriod, status: "service_period_window_unreadable", id: found.id, name: found.name, active: periods };
    } else {
      period = found;
      servicePeriod = { ...servicePeriod, status: "service_period_applied", applied: true, id: found.id, name: found.name, active: periods };
    }
  }

  const paymentScope = filterByPeriod(input.payments || [], period);
  const itemScope = filterByPeriod(input.itemLines || [], period);
  const adjustmentScope = filterByPeriod(input.adjustments || [], period);
  const periodUnreadable = paymentScope.unreadable || itemScope.unreadable || adjustmentScope.unreadable;
  const payments = period && !periodUnreadable ? paymentScope.rows : (input.payments || []);
  const lines = period && !periodUnreadable ? itemScope.rows : (input.itemLines || []);
  const adjustments = period && !periodUnreadable ? adjustmentScope.rows : (input.adjustments || []);
  if (periodUnreadable) {
    servicePeriod = { ...servicePeriod, status: "service_period_window_unreadable", applied: false };
    period = null;
  }

  const periodApplied = servicePeriod.applied === true;
  const collections = collectionReport(payments);
  if (periodApplied && paymentScope.missingTimestamps > 0) {
    collections.collectedMinor = null;
    collections.collectedStatus = "payment_timestamp_missing";
  }
  const sales = itemSales(lines);
  if (periodApplied && itemScope.missingTimestamps > 0) {
    sales.itemSalesMinor = null;
    sales.itemSalesStatus = "line_timestamp_missing";
  }
  const ranked = rankProducts(lines);
  const categories = groupedPerformance(lines, "categoryName");
  const channels = groupedPerformance(lines, "channelName");
  const adjustmentTimestampsMissing = periodApplied && adjustmentScope.missingTimestamps > 0;
  const discount = sumKind(adjustments, "discount", adjustmentTimestampsMissing);
  const refund = sumKind(adjustments, "refund", adjustmentTimestampsMissing);
  const complimentary = sumKind(adjustments, "complimentary", adjustmentTimestampsMissing);
  const voids = voidCount(adjustments, adjustmentTimestampsMissing);
  let checkBlock = null;
  let bills = input.bills;
  if (periodApplied) {
    if (!Array.isArray(bills)) checkBlock = null;
    else if (bills.some((bill) => !stamp(bill.finalizedAt || bill.createdAt))) checkBlock = "check_timestamp_missing";
    else {
      const scoped = filterByPeriod(bills.map((bill) => ({ ...bill, createdAt: bill.finalizedAt || bill.createdAt })), period);
      bills = scoped.unreadable ? input.bills : scoped.rows;
      if (scoped.unreadable) checkBlock = "check_timestamp_missing";
    }
  }

  const from = DATE.test(input.from || "") ? input.from : null;
  const to = DATE.test(input.to || "") ? input.to : null;
  return {
    ok: true,
    source,
    fixtureLabel: source === "synthetic_fixture" ? "synthetic_fixture" : null,
    liveRestaurant: source !== "synthetic_fixture",
    branchId: input.branchId || null,
    from,
    to,
    periodLabel: from || to ? "filtered_payment_and_item_timestamps" : "all_recorded_rows",
    recognizedRevenueMinor: null,
    recognizedRevenueStatus: "collections_are_not_recognized_revenue",
    profitability: "recipe_cost_not_connected",
    profitabilityDefinition: "Recipe cost is not connected, so no food-cost figure is calculated.",
    collectedMinor: collections.collectedMinor,
    collectedStatus: collections.collectedStatus,
    collectedLabel: "simulated_payments_are_not_recognized_revenue",
    simulated: collections.simulated,
    hours: {
      definition: "Sum of recorded payment amounts grouped by the UTC hour of the payment timestamp. This is collected money, not recognized revenue.",
      status: collections.collectedStatus,
      missingAmounts: collections.missingAmounts,
      missingTimestamps: collections.missingTimestamps,
      rows: collections.hours,
    },
    days: {
      definition: "Sum of recorded payment amounts grouped by the UTC date of the payment timestamp. This is collected money, not recognized revenue.",
      status: collections.collectedStatus,
      rows: collections.days,
    },
    servicePeriod,
    ...sales,
    ...ranked,
    categories: {
      definition: "Sum of line_minor on lines that store category_name. Lines with no category snapshot are counted and are not assigned to a category.",
      ...categories,
    },
    channels: {
      definition: "Sum of line_minor on lines that store channel_name. Lines with no channel snapshot are counted and are not backfilled. waiter_pos is used only when that value is stored.",
      ...channels,
    },
    adjustments: {
      definition: "Sums of restaurant_adjustments for discount, refund, and complimentary. A missing amount stays blank. Void is a count.",
      discountMinor: discount.amountMinor,
      discountStatus: discount.status,
      refundMinor: refund.amountMinor,
      refundStatus: refund.status,
      complimentaryMinor: complimentary.amountMinor,
      complimentaryStatus: complimentary.status,
      ...voids,
    },
    averageCheck: averageCheck(bills, input.splits, checkBlock),
    spendPerGuest: spendPerGuest(lines),
    turnover: turnReport(input.turns),
    outstanding: {
      definition: "Open bills are not reconciled in this payment and item selection.",
      status: "outstanding_not_in_this_selection",
      amountMinor: null,
    },
    drillDown: drillDown(payments, lines, input.day),
  };
}
