/**
 * One restaurant snapshot round trip.
 * The API pool has a single connection to a remote database, so a chain of
 * selects spends almost all of its time waiting on the network. The Affogato
 * handoff table is optional and is queried only after to_regclass says it exists.
 */

const LIGHT_ACTIONS = new Set([
  "recordSimulatedPayment",
  "finalizeBill",
  "addItem",
  "sendItems",
  "settleSimulatedCheck",
  "setKitchenStatus",
  "markServed",
  "openWalkIn",
  "openBill",
  "stockBoard",
  "discountBill",
  "voidItem",
  "recordRefund",
  "reserve",
  "seatParty",
  "markArrived",
]);

export function actionNeedsFullSnapshot(action) {
  return !LIGHT_ACTIONS.has(action);
}

export const SNAPSHOT_SQL = `
select jsonb_build_object(
  'tables', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select t.id, t.branch_id, t.label, t.active, t.removed_at, t.hold, t.verified_seats, t.min_party_size,
           s.id as session_id, s.status as session_status,
           r.id as reservation_id, r.status as reservation_status
    from restaurant_tables t
    left join restaurant_sessions s on s.table_id = t.id and s.status = 'open'
    left join restaurant_reservations r on r.table_id = t.id and r.status in ('booked','arrived','seated')
      and (r.status = 'seated' or r.service_date is null or r.service_date <= public.restaurant_business_date(t.branch_id))
    where t.branch_id = $1
  ) x), '[]'::jsonb),
  'joined', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select st.table_id, st.session_id, st.relationship
    from restaurant_session_tables st
    join restaurant_sessions s on s.id = st.session_id
    where s.branch_id = $1 and s.status = 'open'
  ) x), '[]'::jsonb),
  'guests', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, branch_id, name, phone, allergies, preferences, notes, vip, dietary, seating_preference
    from restaurant_guests where branch_id = $1 and retired_at is null
  ) x), '[]'::jsonb),
  'reservations', coalesce((select jsonb_agg((to_jsonb(x) - 'created_at') order by x.service_time nulls last, x.created_at) from (
    select id, branch_id, guest_id, party_size, to_char(service_date, 'YYYY-MM-DD') as service_date,
           service_time, status, table_id, revision, source, duration_minutes, created_at
    from restaurant_reservations where branch_id = $1
  ) x), '[]'::jsonb),
  'sessions', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select s.id, s.branch_id, s.reservation_id, s.table_id, s.status, s.revision, s.created_at, r.guest_id,
           (select e.actor_email from restaurant_audit_events e
            where e.branch_id = s.branch_id and e.entity_id::text = s.id::text and e.action = 'session_opened'
            order by e.created_at desc limit 1) as server_email
    from restaurant_sessions s
    left join restaurant_reservations r on r.id = s.reservation_id
    where s.branch_id = $1
  ) x), '[]'::jsonb),
  'orders', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, session_id, branch_id, status from restaurant_orders where branch_id = $1
  ) x), '[]'::jsonb),
  'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, order_id, client_key, item_name, quantity, note, allergy_alert, status, status_at, modifier_ids,
           catalogue_item_id, base_unit_minor, modifier_snapshot, unit_minor, line_minor, currency,
           tax_minor, priced_at, station_id, station_code, station_name, course, course_source
    from restaurant_order_items where branch_id = $1
  ) x), '[]'::jsonb),
  'stages', coalesce((select jsonb_agg(to_jsonb(x) order by x.position) from (
    select order_item_id, position, station_code, task, status
    from restaurant_preparation_stages where branch_id = $1
  ) x), '[]'::jsonb),
  'stations', coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from (
    select id, code, name, active from restaurant_stations where branch_id = $1
  ) x), '[]'::jsonb),
  'item_stations', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select a.catalogue_item_id, a.station_id, s.code, s.name
    from restaurant_item_stations a
    join restaurant_stations s on s.id = a.station_id
    where a.branch_id = $1
  ) x), '[]'::jsonb),
  'bills', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, session_id, branch_id, status, tax_treatment, taxable_minor, vat_minor, gross_minor, finalized_at
    from restaurant_bills where branch_id = $1
  ) x), '[]'::jsonb),
  'payments', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from (
    select id, bill_id, method, amount_minor, actor_email, created_at
    from restaurant_payments where branch_id = $1
  ) x), '[]'::jsonb),
  'shifts', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, status, opening_float_minor, expected_cash_minor, counted_cash_minor, variance_minor, detail, opened_by, closed_at
    from restaurant_shifts where branch_id = $1 order by opened_at desc limit 5
  ) x), '[]'::jsonb),
  'drawer', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, kind, tender, amount_minor, reason, actor_email, payment_id, session_id, created_at
    from restaurant_drawer_entries where branch_id = $1 order by created_at desc limit 40
  ) x), '[]'::jsonb),
  'incidents', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, kind, actor_email, entity_type, entity_id, reason, resolution, created_at, resolved_at
    from restaurant_incidents where branch_id = $1 order by created_at desc limit 40
  ) x), '[]'::jsonb),
  'tax_setting', (
    select to_jsonb(x) from (
      select treatment, rate_numerator, rate_denominator, source_note
      from restaurant_tax_settings where branch_id = $1
    ) x
  ),
  'waitlist', coalesce((select jsonb_agg((to_jsonb(x) - 'created_at') order by x.created_at) from (
    select id, name, party_size, status, estimate_note, priority, created_at
    from restaurant_waitlist where branch_id = $1 and status = 'waiting'
  ) x), '[]'::jsonb),
  'layouts', coalesce((select jsonb_agg((to_jsonb(x) - 'created_at') order by x.created_at desc) from (
    select id, name, status, document, revision, created_at
    from restaurant_floor_layouts where branch_id = $1
  ) x), '[]'::jsonb),
  'drafts', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select id, session_id, client_key, item_id, item_name, quantity, modifier_ids, instructions, course, held, unit_minor, seat_number
    from restaurant_waiter_drafts where branch_id = $1
  ) x), '[]'::jsonb),
  'adjustments', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from (
    select id, bill_id, session_id, kind, item_id, basis, amount_minor, parts, reason, actor_email, idempotency_key, check_bill_id, created_at
    from restaurant_adjustments where branch_id = $1
  ) x), '[]'::jsonb),
  'revision', (select count(*)::int from restaurant_audit_events where branch_id = $1),
  'can_contact', (select public.restaurant_can($1, 'guest_contact')),
  'guest_orders_pending', (
    select count(*)::int
    from restaurant_guest_baskets b
    join restaurant_guest_access a on a.id = b.access_id
    where a.branch_id = $1 and b.status = 'pending_staff' and a.revoked_at is null
  ),
  'handoff_table', to_regclass('public.restaurant_affogato_handoffs') is not null
) as payload
`;

export async function loadSnapshotBundle(client, branchId) {
  const payload = (await client.query(SNAPSHOT_SQL, [branchId])).rows[0].payload;
  let handoffs = [];
  if (payload.handoff_table === true) {
    handoffs = (await client.query(
      `select order_item_id, confirmed, confirmed_by_role, confirmed_at, event
       from restaurant_affogato_handoffs where branch_id = $1`,
      [branchId],
    )).rows;
  }
  return {
    tables: payload.tables,
    joined: payload.joined,
    guests: payload.guests,
    reservations: payload.reservations,
    sessions: payload.sessions,
    orders: payload.orders,
    items: payload.items,
    stages: payload.stages,
    stations: payload.stations,
    itemStations: payload.item_stations,
    bills: payload.bills,
    payments: payload.payments,
    shifts: payload.shifts,
    drawer: payload.drawer,
    incidents: payload.incidents,
    taxSetting: payload.tax_setting,
    waitlist: payload.waitlist,
    layouts: payload.layouts,
    drafts: payload.drafts,
    adjustments: payload.adjustments.map((row) => {
      const { created_at: createdAt, ...rest } = row;
      return { ...rest, createdAt: createdAt || null };
    }),
    revision: payload.revision,
    canContact: payload.can_contact === true,
    guestOrdersPending: payload.guest_orders_pending,
    handoffs,
  };
}
