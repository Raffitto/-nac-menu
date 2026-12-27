/**
 * Read models and screen-only helpers for the service floors.
 * Mutations stay in performServiceAction. Nothing here opens a second session,
 * order, ticket, or bill.
 */
import { canPerform, catalogueLine } from "../contracts";

export const BRANCHES = Object.freeze([
  { id: "khobar", label: "Khobar" },
  { id: "riyadh", label: "Riyadh" },
  { id: "jeddah", label: "Jeddah" },
]);

export const STATUS_LABEL = Object.freeze({
  open: "Open",
  assigned: "Assigned",
  reserved: "Reserved",
  occupied: "Occupied",
  booked: "Booked",
  arrived: "Arrived",
  seated: "Seated",
  combined: "Combined",
  queued: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  ordered: "Ordered",
  paid: "Paid",
  closed: "Closed",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
  cleaning: "Cleaning",
  blocked: "Blocked",
  closed_unpaid: "Closed unpaid",
  closed_paid: "Closed paid",
});

export const KITCHEN_COLUMNS = Object.freeze([
  { id: "queued", label: "New", hint: "Queued tickets wait here." },
  { id: "accepted", label: "Accepted", hint: "The kitchen has accepted the ticket. No preparation time is assumed." },
  { id: "preparing", label: "Preparing", hint: "The pass is working these tickets." },
  { id: "ready", label: "Ready", hint: "Waiting for the waiter to run them." },
  { id: "served", label: "Served", hint: "Served tickets land here." },
]);

export const DELAY_MS = Object.freeze({
  queued: 5 * 60 * 1000,
  preparing: 10 * 60 * 1000,
  ready: 3 * 60 * 1000,
});

export const SIMULATED_TENDERS = Object.freeze([
  { id: "cash", label: "Pay with cash", name: "Cash" },
  { id: "card", label: "Pay with card", name: "Card" },
  { id: "transfer", label: "Pay with transfer", name: "Transfer" },
]);

export const SEPARATE_BILL_MESSAGE = "Each session has one bill. Separate checks are not in the service contract. Take a partial payment to split the amount.";

export function emptyScreen() {
  return {
    waitlist: [],
    waitSeq: 1,
    notes: {},
    tenders: {},
    billRequests: {},
    clocks: {},
  };
}

export const REASON_MESSAGES = Object.freeze({
  password_required: "Enter the local development password, then Sign in.",
  sign_in_failed: "Sign in failed. Use the local development password from scripts/local-restaurant/.env.",
  demo_session_local_only: "Passwordless demo sign-in is only available on this computer.",
  demo_account_unknown: "That staff member is not a local demo account.",
  rate_limited: "Too many sign-in attempts. Wait a minute and try again.",
  service_unavailable: "Restaurant API unreachable. Use Demo NAC OS.command so the UI talks to port 4197, not a stale tab.",
  branch_forbidden: "That staff role is not granted for this branch.",
  role_forbidden: "This role cannot do that.",
  discount_request_not_found: "That discount request is no longer waiting for approval.",
  outstanding_balance: "This guest still has an unpaid bill. Settle it in Cashier before marking Left.",
  kitchen_open: "Kitchen tickets are still open. Finish or cancel them before marking Left.",
  table_unavailable: "That table was just seated. Choose another open table.",
  service_action_failed: "That action could not be completed. Nothing was saved.",
  status_invalid: "That kitchen status is not valid for this ticket.",
  kitchen_status_invalid: "That kitchen status is not valid for this ticket.",
  amount_invalid: "Enter a valid payment amount.",
  bill_not_found: "That bill was not found.",
  bill_not_open: "That bill is no longer open.",
  tenant_forbidden: "That check is not on this branch.",
  price_snapshot_required: "A saved price is missing, so the check cannot be settled.",
  balance_unexplained: "The payment does not match the remaining balance.",
  price_unresolved: "A price on this check is unresolved, so the table cannot be released.",
  station_not_on_ticket: "That station has no items on this ticket.",
  pilot_disabled: "Restaurant Pilot Mode is off. Launch with LOCAL_RESTAURANT_DEMO=1 for the local demo.",
  shift_not_open: "No shift is open yet. A manager must open the shift before recording payments.",
  sign_in_required: "Sign in to NAC OS first. The restaurant does not use a separate password.",
  transition_not_allowed: "That item status transition is not allowed.",
  bill_finalized: "This bill is finalized and can no longer be changed.",
  session_not_open: "This dining session is no longer open.",
  kitchen_incomplete: "Kitchen stage must be completed before runner handoff.",
  runner_handoff_required: "Runner handoff is required before Bar preparation.",
  preparation_incomplete: "Complete the active preparation stage before advancing this item.",
  recall_not_allowed: "This item cannot be recalled.",
  item_not_found: "Order item was not found.",
  order_not_found: "Order was not found.",
  runner_required: "This action requires a food runner.",
  management_session_required: "Management sign-in is required for this action.",
  mfa_required: "Two-factor verification is required for this management action.",
  pin_revoked: "This service PIN has been revoked.",
  pin_locked: "This PIN pad is locked for 15 minutes.",
  pin_rejected: "That PIN was not recognized.",
  manager_pin_required: "A manager PIN is required for this.",
  grant_revoked: "This manager account is not allowed to change the check.",
  device_forbidden: "This device is not registered. A manager PIN registers it once.",
  pin_login_unavailable: "PIN sign-in is not available on this site.",
  already_collected: "This item was already collected.",
  already_delivered: "This item was already delivered.",
  not_ready: "This item is not ready yet.",
  not_collected: "Collect this item from the pass before marking it served.",
  payment_not_recorded: "Payment was not recorded.",
  unpaid_bill: "This bill is still unpaid.",
  overpayment: "Payment exceeds the remaining bill balance.",
  refund_exceeds_payment: "Refund exceeds the original payment amount.",
  bill_not_open: "This bill is not open.",
  void_requires_reason: "Enter a reason before voiding an item.",
  table_in_service: "This table is currently in service.",
  affogato_stages_required: "This item does not have multi-stage preparation.",
  station_not_configured: "No active station is configured for this item.",
  party_too_large: "That party is larger than this table's seats.",
});

export function mappedReasonText(reason, fallback = "Sign in failed.") {
  if (reason && Object.prototype.hasOwnProperty.call(REASON_MESSAGES, reason)) {
    return REASON_MESSAGES[reason];
  }
  return fallback;
}

export function reasonText(reason) {
  if (reason && Object.prototype.hasOwnProperty.call(REASON_MESSAGES, reason)) {
    return REASON_MESSAGES[reason];
  }
  const text = String(reason || "unknown").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function statusLabel(status) {
  return STATUS_LABEL[status] || "Status unavailable";
}

export function tableStatusLabel(status) {
  if (status === "open") return "Available";
  return statusLabel(status);
}

export function money(value) {
  if (!Number.isFinite(value)) return "Amount unavailable";
  return `${value} SAR`;
}

export function serviceSlots() {
  const slots = [];
  for (let minutes = 8 * 60; minutes <= 23 * 60 + 30; minutes += 30) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    slots.push(`${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`);
  }
  return slots;
}

export function formatServiceTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Time unavailable";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function formatElapsed(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const total = Math.floor(safe / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function ticketDelay(status, since, now) {
  const limitMs = DELAY_MS[status] ?? null;
  if (!Number.isFinite(since) || !Number.isFinite(now)) {
    return { delayed: false, elapsedMs: 0, limitMs };
  }
  const elapsedMs = Math.max(0, now - since);
  return { delayed: Boolean(limitMs) && elapsedMs > limitMs, elapsedMs, limitMs };
}

export function guestName(state, guestId) {
  const guest = state.guests.find((row) => row.id === guestId);
  return guest?.name || "Guest name missing";
}

export function paidToward(payments, billId) {
  return (payments || []).filter((row) => row.billId === billId).reduce((sum, row) => sum + row.amount, 0);
}

export function dedupeTickets(tickets) {
  const seen = new Set();
  const unique = [];
  let duplicates = 0;
  for (const ticket of tickets || []) {
    if (!ticket?.id || seen.has(ticket.id)) {
      duplicates += 1;
      continue;
    }
    seen.add(ticket.id);
    unique.push(ticket);
  }
  return { tickets: unique, duplicates };
}

export function buildOrderMenu(externalRows, simulatedMenu) {
  const menu = simulatedMenu || [];
  const menuIds = new Set(menu.map((row) => row.id));
  const source = Array.isArray(externalRows) && externalRows.length
    ? externalRows
    : menu.map((row) => ({
      itemId: row.id,
      name: row.name,
      price: row.price,
      modifiers: row.modifiers || [],
      available: row.available !== false,
      image: row.image || null,
      categoryId: row.categoryId || null,
      categoryName: row.categoryName || null,
      calories: row.calories ?? null,
    }));
  const lines = [];
  let rejected = 0;
  let unavailable = 0;
  for (const row of source) {
    const parsed = catalogueLine(row);
    if (!parsed.ok) {
      rejected += 1;
      continue;
    }
    if (parsed.line.available === false) {
      unavailable += 1;
      continue;
    }
    lines.push({
      ...parsed.line,
      categoryId: row.categoryId || parsed.line.categoryId || null,
      categoryName: row.categoryName || parsed.line.categoryName || "Menu",
      sectionName: row.sectionName || "",
      sectionSort: Number.isFinite(Number(row.sectionSort)) ? Number(row.sectionSort) : 999,
      image: row.image || parsed.line.image || null,
      calories: row.calories ?? parsed.line.calories ?? null,
      orderable: menuIds.has(parsed.line.itemId),
    });
  }
  return { lines, rejected, unavailable };
}

export function paymentCall(amount, tender = null) {
  return { amount: Number(amount), method: "simulated", tender };
}

export function discountExplanation(role) {
  const permitted = canPerform(role, "discount");
  if (!permitted) {
    return {
      permitted: false,
      message: "This role is not permitted to discount, and the service contract has no discount action. The bill total is unchanged.",
    };
  }
  return {
    permitted: true,
    message: "Permission would allow this role through, but the service contract has no discount action. The bill total is unchanged.",
  };
}

export function openSessionForTable(state, tableId) {
  const table = (state.tables || []).find((row) => row.id === tableId);
  if (table?.sessionId) {
    const linked = (state.sessions || []).find((row) => row.id === table.sessionId && row.status === "open");
    if (linked) return linked;
  }
  return (state.sessions || []).find((row) => row.tableId === tableId && row.status === "open")
    || (state.sessions || []).find((row) => row.status === "open" && (row.combinedTableIds || []).includes(tableId))
    || null;
}

export function reservationByTable(state, tableId) {
  const direct = (state.reservations || []).find((row) => row.tableId === tableId && row.status === "seated");
  if (direct) return direct;
  const session = openSessionForTable(state, tableId);
  if (!session?.reservationId) return null;
  return (state.reservations || []).find((row) => row.id === session.reservationId && row.status === "seated") || null;
}

export function tableGroupLabel(state, tableId) {
  const session = openSessionForTable(state, tableId);
  const primary = session ? (state.tables || []).find((row) => row.id === session.tableId) : null;
  const extras = session
    ? (session.combinedTableIds || []).map((id) => (state.tables || []).find((row) => row.id === id)?.label).filter(Boolean)
    : [];
  const labels = [...new Set([primary?.label, ...extras].filter(Boolean))];
  if (labels.length > 1) return `Tables ${labels.join(" + ")}`;
  const own = (state.tables || []).find((row) => row.id === tableId);
  return `Table ${labels[0] || own?.label || ""}`.trim();
}

export function stockQuantityLabel(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value == null ? "" : String(value);
  return (Math.round(number * 100) / 100).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

export function orderForSession(state, sessionId) {
  return state.orders.find((row) => row.sessionId === sessionId) || null;
}

export function ticketForOrder(state, orderId) {
  return state.tickets.find((row) => row.orderId === orderId) || null;
}
