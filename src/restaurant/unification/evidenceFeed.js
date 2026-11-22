import { dateContract, normalizeServiceBoundary } from "./businessDate.js";
import { classifyFinancialEvent, eventIdentity, serviceDay } from "./integrationContract.js";

export const EVIDENCE_ROLES = Object.freeze(["cashier", "supervisor", "manager", "administrator"]);

export function evidenceAccess(session) {
  if (!session?.email || !session?.branchId) return { ok: false, reason: "sign_in_required", writable: false };
  const audienceOk = session.audience === "service"
    || session.audience === "development"
    || (session.audience === "management" && session.mfaVerified === true);
  if (!audienceOk || !EVIDENCE_ROLES.includes(session.role)) {
    return { ok: false, reason: "evidence_forbidden", writable: false };
  }
  return { ok: true, writable: false, writes: 0 };
}

function at(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const AUDIT_DETAIL_KEYS = new Set([
  "table_id", "bill_id", "amount_minor", "method", "test_mode", "payment", "kind",
  "reverses_entry_id", "status", "round", "vat_minor", "paid_minor", "gross_minor",
  "tax_treatment", "payment_captured", "resulting_state", "previous_state",
]);

function event(row, boundary) {
  const financial = row.financial || { recognizedRevenue: false, testMode: false, source: "restaurant_operational", amountMinor: null };
  const occurredAt = at(row.occurredAt);
  return {
    sourceId: row.sourceId,
    eventType: row.eventType,
    tenantId: row.tenantId || null,
    branchId: row.branchId,
    employeeId: row.employeeId || null,
    tableId: row.tableId || null,
    sessionId: row.sessionId || null,
    orderId: row.orderId || null,
    itemId: row.itemId || null,
    occurredAt,
    serviceDate: serviceDay({ serviceDate: row.serviceDate || null }),
    dates: dateContract({
      occurredAt,
      reservationServiceDate: row.serviceDate || null,
      boundary,
      settlement: row.settlement === true,
    }),
    financial,
    testMode: financial.testMode === true,
    provenance: "restaurant_service",
    recordKind: row.recordKind || "snapshot",
    historicalTransition: row.historicalTransition === true,
    reversesId: financial.reversesId || null,
    identity: eventIdentity({
      id: row.sourceId,
      kind: row.eventType,
      testMode: financial.testMode === true,
      source: financial.source === "foodics_historical" ? "foodics" : undefined,
    }),
    inventory: { stockDeducted: false, foodicsMovement: false },
    audit: row.audit || null,
  };
}

export function projectEvidence(bundle = {}, branchId, boundary = null) {
  const events = [];
  for (const row of bundle.reservations || []) {
    if (row.branch_id !== branchId) continue;
    events.push(event({
      recordKind: "snapshot",
      historicalTransition: false,
      sourceId: `reservation:${row.id}`,
      eventType: `reservation_${row.status || "unknown"}`,
      tenantId: row.tenant_id,
      branchId: row.branch_id,
      tableId: row.table_id,
      occurredAt: row.created_at,
      serviceDate: row.service_date,
    }, boundary));
  }
  for (const row of bundle.sessions || []) {
    if (row.branch_id !== branchId) continue;
    events.push(event({
      recordKind: "snapshot",
      historicalTransition: false,
      sourceId: `session:${row.id}`,
      eventType: `session_${row.status || "unknown"}`,
      branchId: row.branch_id,
      tableId: row.table_id,
      sessionId: row.id,
      occurredAt: row.created_at,
      serviceDate: row.service_date,
    }, boundary));
  }
  for (const row of bundle.items || []) {
    if (row.branch_id !== branchId) continue;
    events.push(event({
      recordKind: "snapshot",
      historicalTransition: false,
      sourceId: `item:${row.id}`,
      eventType: row.station_code ? "kitchen_routed" : "order_item",
      branchId: row.branch_id,
      sessionId: row.session_id,
      orderId: row.order_id,
      itemId: row.catalogue_item_id || row.id,
      occurredAt: row.priced_at || row.created_at,
      serviceDate: row.service_date,
    }, boundary));
  }
  for (const row of bundle.payments || []) {
    if (row.branch_id !== branchId) continue;
    const financial = classifyFinancialEvent({ id: row.id, test_mode: row.test_mode === true, amount_minor: row.amount_minor });
    events.push(event({
      recordKind: "snapshot",
      historicalTransition: false,
      settlement: true,
      sourceId: `payment:${row.id}`,
      eventType: "payment",
      tenantId: row.tenant_id,
      branchId: row.branch_id,
      employeeId: row.actor_email,
      sessionId: row.session_id,
      occurredAt: row.created_at,
      serviceDate: row.service_date,
      financial,
    }, boundary));
  }
  for (const row of bundle.drawer || []) {
    if (row.branch_id !== branchId) continue;
    const kind = row.kind === "refund" || row.kind === "reversal" ? row.kind : "drawer";
    const financial = classifyFinancialEvent({
      id: row.id,
      kind: kind === "drawer" ? undefined : kind,
      test_mode: false,
      amount_minor: row.amount_minor,
      reverses_entry_id: row.reverses_entry_id,
      payment_id: row.payment_id,
    });
    financial.testMode = row.test_mode === true;
    financial.recognizedRevenue = false;
    events.push(event({
      recordKind: "snapshot",
      historicalTransition: false,
      settlement: true,
      sourceId: `drawer:${row.id}`,
      eventType: kind,
      tenantId: row.tenant_id,
      branchId: row.branch_id,
      employeeId: row.actor_email,
      sessionId: row.session_id,
      occurredAt: row.created_at,
      serviceDate: row.service_date,
      financial,
    }, boundary));
  }
  for (const row of bundle.audits || []) {
    if (row.branch_id !== branchId || row.action === "guest_created") continue;
    const detail = sanitizeAuditDetail(row.detail);
    events.push(event({
      recordKind: "audit",
      historicalTransition: true,
      sourceId: `audit:${row.id}`,
      eventType: row.action,
      tenantId: row.tenant_id,
      branchId: row.branch_id,
      employeeId: row.actor_email,
      tableId: detail.table_id || null,
      sessionId: String(row.action || "").startsWith("session_") ? row.entity_id : null,
      occurredAt: row.created_at,
      audit: { action: row.action, entityId: row.entity_id, detail },
    }, boundary));
  }
  events.sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt)) || a.sourceId.localeCompare(b.sourceId));
  return events;
}

const SELECTS = Object.freeze([
  ["reservations", `select id::text, branch_id, table_id, status, service_date::text, created_at
    from restaurant_reservations where branch_id = $1`],
  ["sessions", `select s.id, s.branch_id, s.table_id, s.status, s.created_at, r.service_date::text
    from restaurant_sessions s
    left join restaurant_reservations r on r.id = s.reservation_id
    where s.branch_id = $1`],
  ["items", `select i.id::text, i.branch_id, i.order_id, o.session_id, i.catalogue_item_id, i.station_code, i.priced_at, i.created_at
    from restaurant_order_items i
    join restaurant_orders o on o.id = i.order_id
    where i.branch_id = $1`],
  ["payments", `select p.id::text, p.branch_id, p.tenant_id, p.amount_minor, p.test_mode, p.actor_email, p.created_at, b.session_id
    from restaurant_payments p
    join restaurant_bills b on b.id = p.bill_id
    where p.branch_id = $1`],
  ["drawer", `select d.id::text, d.branch_id, d.tenant_id, d.kind, d.amount_minor, d.actor_email, d.created_at,
      d.session_id, d.payment_id::text, d.reverses_entry_id::text, p.test_mode
    from restaurant_drawer_entries d
    left join restaurant_payments p on p.id = d.payment_id
    where d.branch_id = $1`],
  ["settings", `select value from restaurant_branch_settings where branch_id = $1 and key = 'service_day_boundary'`],
  ["audits", `select id::text, branch_id, tenant_id, action, entity_id, actor_email, detail, created_at
    from restaurant_audit_events where branch_id = $1`],
]);

export function filterEvidence(events, query = {}) {
  const recordKind = clean(query.recordKind);
  const eventType = clean(query.eventType);
  const businessDate = clean(query.businessDate);
  const from = clean(query.from);
  const to = clean(query.to);
  const cursor = clean(query.cursor);
  let rows = events.filter((event) => {
    if (recordKind && event.recordKind !== recordKind) return false;
    if (eventType && event.eventType !== eventType) return false;
    if (businessDate && event.dates?.businessDate?.date !== businessDate) return false;
    if (from && String(event.occurredAt || "") < from) return false;
    if (to && String(event.occurredAt || "") > to) return false;
    return true;
  });
  if (cursor) {
    const index = rows.findIndex((event) => event.sourceId === cursor);
    if (index < 0) return { ok: false, reason: "cursor_not_found", events: [] };
    rows = rows.slice(index + 1);
  }
  const matched = rows.length;
  if (query.limit == null || query.limit === "") {
    return { ok: true, events: rows, page: { limit: null, nextCursor: null, complete: true, matched } };
  }
  const limit = Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    return { ok: false, reason: "limit_invalid", events: [] };
  }
  const page = rows.slice(0, limit);
  const next = rows[limit];
  return {
    ok: true,
    events: page,
    page: { limit, nextCursor: next ? next.sourceId : null, complete: !next, matched },
  };
}

export async function readRestaurantEvidence(query, session) {
  const access = evidenceAccess(session);
  if (!access.ok) return access;
  const bundle = {};
  for (const [name, sql] of SELECTS) {
    if (!/^\s*select\s/i.test(sql)) throw new Error("evidence_query_not_read_only");
    bundle[name] = (await query(sql, [session.branchId])).rows;
  }
  const boundary = boundaryFromSetting(bundle.settings?.[0]?.value);
  const events = projectEvidence(bundle, session.branchId, boundary);
  return {
    ok: true,
    writable: false,
    writes: 0,
    contractVersion: "9.0",
    branchId: session.branchId,
    serviceDayBoundary: boundary,
    events,
  };
}

function clean(value) {
  const text = value == null ? "" : String(value).trim();
  return text || null;
}

function boundaryFromSetting(value) {
  if (!value || typeof value !== "object") return null;
  return normalizeServiceBoundary(value);
}

function sanitizeAuditDetail(detail) {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return {};
  const clean = {};
  for (const key of AUDIT_DETAIL_KEYS) {
    if (detail[key] !== undefined) clean[key] = detail[key];
  }
  return clean;
}
