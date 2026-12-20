import { randomBytes } from "node:crypto";
import { hourlySales, presentGuest, remakeRequest } from "../../src/restaurant/pro/operations.js";

const MANAGER = new Set(["manager", "administrator"]);
const HOST = new Set(["manager", "administrator", "host"]);

function clean(value, max = 80) {
  const text = String(value || "").trim();
  return text ? text.slice(0, max) : null;
}

async function guestRow(client, branchId, guestId) {
  const guest = (await client.query(
    `select id, name, phone, allergies, preferences, notes, vip, dietary, seating_preference,
            birthday, anniversary, communication, management_notes, service_recovery
     from restaurant_guests where id = $1 and branch_id = $2`,
    [guestId, branchId],
  )).rows[0];
  if (!guest) return null;
  const visits = (await client.query(
    `select count(*)::int as visits,
            count(*) filter (where status = 'no_show')::int as no_shows
     from restaurant_reservations where guest_id = $1 and branch_id = $2`,
    [guestId, branchId],
  )).rows[0];
  const spend = (await client.query(
    `select count(p.id)::int as payments, sum(p.amount_minor)::int as minor
     from restaurant_payments p
     join restaurant_bills b on b.id = p.bill_id
     join restaurant_sessions s on s.id = b.session_id
     join restaurant_reservations r on r.id = s.reservation_id
     where r.guest_id = $1 and r.branch_id = $2`,
    [guestId, branchId],
  )).rows[0];
  const history = (await client.query(
    `select to_char(service_date, 'YYYY-MM-DD') as service_date, service_time, status, party_size
     from restaurant_reservations
     where guest_id = $1 and branch_id = $2
     order by service_date desc nulls last, service_time desc nulls last
     limit 8`,
    [guestId, branchId],
  )).rows;
  const dishes = (await client.query(
    `select i.item_name as name, count(*)::int as times
     from restaurant_order_items i
     join restaurant_orders o on o.id = i.order_id
     join restaurant_sessions s on s.id = o.session_id
     join restaurant_reservations r on r.id = s.reservation_id
     where r.guest_id = $1 and r.branch_id = $2 and i.status <> 'cancelled'
     group by i.item_name
     order by count(*) desc, i.item_name
     limit 5`,
    [guestId, branchId],
  )).rows;
  return {
    ...guest,
    visits: visits.visits,
    noShows: visits.no_shows,
    spendMinor: spend.payments > 0 && Number.isInteger(spend.minor) ? spend.minor : null,
    linkedPayments: spend.payments,
    inferredDishes: dishes,
    reservations: history,
  };
}

export async function handlePhase2(client, session, body) {
  const role = session.role;
  const branchId = session.branchId;
  if (body.action === "searchGuests") {
    const needle = clean(body.query, 40) || "";
    const rows = (await client.query(
      `select id, name, vip from restaurant_guests
       where branch_id = $1 and retired_at is null and ($2 = '' or name ilike '%' || $2 || '%')
       order by name limit 30`,
      [branchId, needle],
    )).rows;
    return { ok: true, guests: rows.map((row) => ({ id: row.id, name: row.name, vip: HOST.has(role) ? row.vip : null })) };
  }
  if (body.action === "guestProfile") {
    const row = await guestRow(client, branchId, body.guestId);
    return presentGuest(row, role);
  }
  if (body.action === "saveGuestFacts") {
    if (!HOST.has(role)) return { ok: false, reason: "guest_profile_restricted" };
    const id = clean(body.guestId, 80);
    if (!id) return { ok: false, reason: "guest_not_recorded" };
    const saved = await client.query(
      `update restaurant_guests set
         dietary = $3, allergies = $4, seating_preference = $5, vip = coalesce($6::boolean, vip),
         birthday = $7, anniversary = $8, communication = $9, notes = $10,
         service_recovery = $13,
         management_notes = case when $11::boolean then $12 else management_notes end
       where id = $1 and branch_id = $2
       returning id`,
      [
        id,
        branchId,
        clean(body.dietary),
        clean(body.allergies),
        clean(body.seating),
        clean(body.vip, 24),
        clean(body.birthday, 10),
        clean(body.anniversary, 10),
        clean(body.communication, 40),
        clean(body.notes, 240),
        MANAGER.has(role),
        MANAGER.has(role) ? clean(body.managementNotes, 240) : null,
        clean(body.serviceRecovery, 240),
      ],
    );
    if (!saved.rowCount) return { ok: false, reason: "guest_not_recorded", writes: 0 };
    return presentGuest(await guestRow(client, branchId, id), role);
  }
  if (body.action === "mergeGuests") {
    if (!MANAGER.has(role)) return { ok: false, reason: "merge_not_authorized" };
    const keeper = clean(body.keeperId, 80);
    const duplicate = clean(body.duplicateId, 80);
    if (!keeper || !duplicate || keeper === duplicate) return { ok: false, reason: "merge_target_required" };
    const rows = (await client.query(
      `select id, branch_id, retired_at from restaurant_guests where branch_id = $1 and id = any($2::uuid[])`,
      [branchId, [keeper, duplicate]],
    )).rows;
    const keeperRow = rows.find((row) => row.id === keeper);
    const duplicateRow = rows.find((row) => row.id === duplicate);
    if (!keeperRow || !duplicateRow) return { ok: false, reason: "guest_not_recorded", financialWrites: 0 };
    if (keeperRow.retired_at || duplicateRow.retired_at) return { ok: false, reason: "profile_retired", financialWrites: 0 };
    const moved = await client.query(
      `update restaurant_reservations set guest_id = $1 where guest_id = $2 and branch_id = $3`,
      [keeper, duplicate, branchId],
    );
    const retired = await client.query(
      `update restaurant_guests set retired_at = now(), merged_into = $1 where id = $2 and branch_id = $3 and retired_at is null returning id`,
      [keeper, duplicate, branchId],
    );
    if (!retired.rowCount) throw new Error("guest_not_recorded");
    await client.query(
      `insert into restaurant_guest_merges (id, branch_id, keeper_id, duplicate_id, actor_email)
       values ($1, $2, $3, $4, $5)`,
      [`merge-${randomBytes(8).toString("hex")}`, branchId, keeper, duplicate, session.email],
    );
    return { ok: true, financialWrites: 0, reassignedReservations: moved.rowCount, retired: true, audit: "recorded" };
  }
  if (body.action === "favorites") {
    const rows = (await client.query(
      "select item_id from restaurant_staff_favorites where branch_id = $1 and lower(email) = lower($2) order by created_at",
      [branchId, session.email],
    )).rows;
    return { ok: true, itemIds: rows.map((row) => row.item_id) };
  }
  if (body.action === "toggleFavorite") {
    const itemId = clean(body.itemId, 80);
    if (!itemId) return { ok: false, reason: "item_required" };
    const existing = (await client.query(
      "delete from restaurant_staff_favorites where branch_id = $1 and lower(email) = lower($2) and item_id = $3 returning item_id",
      [branchId, session.email, itemId],
    )).rows[0];
    if (!existing) {
      await client.query(
        "insert into restaurant_staff_favorites (branch_id, email, item_id) values ($1, $2, $3)",
        [branchId, session.email, itemId],
      );
    }
    return handlePhase2(client, session, { action: "favorites" });
  }
  if (body.action === "pairings") {
    const rows = (await client.query(
      `select from_name, to_name, evidence, support_count, allergen_tags
       from restaurant_pairings where branch_id = $1 and active = true
       order by evidence, from_name`,
      [branchId],
    )).rows;
    return {
      ok: true,
      pairings: rows.filter((row) => row.evidence === "manager_configured" || (row.evidence === "recorded_orders" && row.support_count >= 2)),
      autoAdd: false,
    };
  }
  if (body.action === "savePairing") {
    if (!MANAGER.has(role)) return { ok: false, reason: "pairing_not_authorized" };
    const fromName = clean(body.fromName);
    const toName = clean(body.toName);
    if (!fromName || !toName) return { ok: false, reason: "pairing_required" };
    await client.query(
      `insert into restaurant_pairings (branch_id, from_name, to_name, evidence, support_count)
       values ($1, $2, $3, 'manager_configured', null)
       on conflict (branch_id, from_name, to_name, evidence) do update set active = true`,
      [branchId, fromName, toName],
    );
    return handlePhase2(client, session, { action: "pairings" });
  }
  if (body.action === "revenue") {
    if (!MANAGER.has(role) && role !== "cashier") return { ok: false, reason: "revenue_restricted" };
    const rows = (await client.query(
      `select amount_minor, created_at, test_mode from restaurant_payments where branch_id = $1 order by created_at`,
      [branchId],
    )).rows;
    const summary = hourlySales(rows.map((row) => ({
      amountMinor: Number.isInteger(row.amount_minor) ? row.amount_minor : null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      testMode: row.test_mode !== false,
    })));
    const adjustmentCounts = (await client.query(
      `select kind, count(*)::int as count from restaurant_adjustments where branch_id = $1 group by kind`,
      [branchId],
    )).rows;
    return { ok: true, ...summary, adjustmentCounts, foodCost: null, foodCostStatus: "recipe_cost_not_connected" };
  }
  if (body.action === "requestRemake") {
    if (!new Set(["kitchen", "manager", "administrator"]).has(role)) return { ok: false, reason: "remake_not_authorized" };
    const request = remakeRequest(body);
    if (!request.ok) return request;
    await client.query(
      `insert into restaurant_remakes (id, branch_id, item_id, reason, created_by, amount_minor)
       values ($1, $2, $3, $4, $5, 0)`,
      [`remake-${randomBytes(8).toString("hex")}`, branchId, request.itemId, request.reason, session.email],
    );
    return { ok: true, amountMinor: 0, createsRevenue: false };
  }
  return null;
}
