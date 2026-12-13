import { commercialAccess, commercialIntelligence } from "../../src/restaurant/pro/phase5Analytics.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function minor(value) {
  if (Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const number = Number(value);
    if (Number.isInteger(number)) return number;
  }
  return null;
}

function iso(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function windowed(column) {
  return `branch_id = $1
    and ($2::date is null or ${column} >= $2::date)
    and ($3::date is null or ${column} < ($3::date + interval '1 day'))`;
}

export async function handlePhase5Analytics(client, session, body) {
  if (!body || body.action !== "commercialIntelligence") return null;
  const access = commercialAccess(session?.role);
  if (!access.ok) return access;
  if (!session?.branchId) return { ok: false, reason: "branch_not_recorded" };
  const branchId = session.branchId;
  const from = DATE.test(body.from || "") ? body.from : null;
  const to = DATE.test(body.to || "") ? body.to : null;
  const day = DATE.test(body.day || "") ? body.day : null;
  const servicePeriodId = typeof body.servicePeriodId === "string" && body.servicePeriodId.trim()
    ? body.servicePeriodId.trim().slice(0, 80)
    : null;

  const payments = (await client.query(
    `select id, amount_minor, created_at, test_mode
     from restaurant_payments
     where ${windowed("created_at")}`,
    [branchId, from, to],
  )).rows;
  const items = (await client.query(
    `select id, item_name, line_minor, status, category_name, channel_name, created_at
     from restaurant_order_items
     where ${windowed("created_at")}`,
    [branchId, from, to],
  )).rows;
  const adjustments = (await client.query(
    `select id, kind, amount_minor, created_at, bill_id
     from restaurant_adjustments
     where ${windowed("created_at")}`,
    [branchId, from, to],
  )).rows;

  let servicePeriods = [];
  let servicePeriodsUnavailable = false;
  try {
    servicePeriods = (await client.query(
      `select id, name, starts_at, ends_at
       from restaurant_service_periods
       where branch_id = $1 and active = true
       order by name`,
      [branchId],
    )).rows;
  } catch {
    servicePeriodsUnavailable = true;
    servicePeriods = [];
  }

  let bills = [];
  let splits = [];
  try {
    bills = (await client.query(
      `select id, gross_minor, finalized_at
       from restaurant_bills
       where finalized_at is not null and ${windowed("finalized_at")}`,
      [branchId, from, to],
    )).rows;
    const ids = bills.map((row) => row.id);
    if (ids.length) {
      splits = (await client.query(
        `select bill_id, check_bill_id, amount_minor
         from restaurant_adjustments
         where branch_id = $1 and kind = 'split'
           and (bill_id = any($2::text[]) or check_bill_id = any($2::text[]))`,
        [branchId, ids],
      )).rows;
    }
  } catch {
    bills = null;
    splits = [];
  }

  return commercialIntelligence({
    source: "branch_recorded_rows",
    branchId,
    from,
    to,
    day,
    servicePeriodId,
    servicePeriodsUnavailable,
    servicePeriods: servicePeriods.map((row) => ({
      id: row.id,
      name: row.name,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      active: true,
    })),
    payments: payments.map((row) => ({
      id: row.id,
      amountMinor: minor(row.amount_minor),
      createdAt: iso(row.created_at),
      testMode: row.test_mode !== false,
    })),
    itemLines: items.map((row) => ({
      id: row.id,
      itemName: row.item_name,
      lineMinor: minor(row.line_minor),
      status: row.status,
      categoryName: row.category_name,
      channelName: row.channel_name,
      createdAt: iso(row.created_at),
    })),
    adjustments: adjustments.map((row) => ({
      id: row.id,
      kind: row.kind,
      amountMinor: minor(row.amount_minor),
      billId: row.bill_id,
      createdAt: iso(row.created_at),
    })),
    bills: Array.isArray(bills) ? bills.map((row) => ({
      id: row.id,
      grossMinor: minor(row.gross_minor),
      finalizedAt: iso(row.finalized_at),
      finalized: true,
    })) : null,
    splits: splits.map((row) => ({
      billId: row.bill_id,
      checkBillId: row.check_bill_id,
      amountMinor: minor(row.amount_minor),
    })),
    turns: null,
  });
}
