-- Local demo only. Not a production migration.
-- A finalized bill keeps the items it settled. Later orders open another round.

alter table public.restaurant_order_items add column if not exists bill_id text;

alter table public.restaurant_adjustments drop constraint if exists restaurant_adjustments_kind_check;
alter table public.restaurant_adjustments add constraint restaurant_adjustments_kind_check
  check (kind in ('discount', 'void', 'split', 'discount_request', 'complimentary', 'rounding'));

create table if not exists public.restaurant_drawer_entries (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  shift_id uuid,
  session_id text,
  bill_id text,
  payment_id uuid,
  kind text not null check (kind in ('refund', 'cash_in', 'cash_out', 'correction_in', 'correction_out')),
  tender text not null check (tender in ('cash', 'card', 'guest_digital')),
  amount_minor integer not null check (amount_minor > 0),
  reason text not null,
  actor_email text,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurant_incidents (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  kind text not null,
  actor_email text,
  entity_type text,
  entity_id text,
  reason text not null,
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table public.restaurant_drawer_entries enable row level security;
alter table public.restaurant_incidents enable row level security;
drop policy if exists restaurant_drawer_branch on public.restaurant_drawer_entries;
create policy restaurant_drawer_branch on public.restaurant_drawer_entries
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
drop policy if exists restaurant_incident_branch on public.restaurant_incidents;
create policy restaurant_incident_branch on public.restaurant_incidents
  for all to nac_restaurant_api
  using (branch_id = current_setting('nac.branch', true))
  with check (branch_id = current_setting('nac.branch', true));
grant select, insert on public.restaurant_drawer_entries to nac_restaurant_api;
grant select, insert, update on public.restaurant_incidents to nac_restaurant_api;

create or replace function public.restaurant_record_incident(
  p_branch text, p_kind text, p_entity_type text, p_entity_id text, p_reason text, p_resolution text
) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  row_id uuid;
begin
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  insert into public.restaurant_incidents (branch_id, kind, actor_email, entity_type, entity_id, reason, resolution)
  values (p_branch, p_kind, public.nac_auth_email(), p_entity_type, p_entity_id, trim(p_reason), nullif(trim(coalesce(p_resolution, '')), ''))
  returning id into row_id;
  return row_id;
end;
$function$;

create or replace function public.restaurant_bill_gross(p_bill_id text)
returns integer language plpgsql stable security definer set search_path to 'public' as $function$
declare
  bill public.restaurant_bills;
  gross integer;
  missing integer;
  reductions integer;
  collector text;
begin
  select * into bill from public.restaurant_bills where id = p_bill_id;
  if not found then raise exception 'bill_not_found'; end if;
  select b.id into collector
  from public.restaurant_bills b
  where b.session_id = bill.session_id
    and b.finalized_at is null
    and b.status = 'open'
    and not exists (
      select 1 from public.restaurant_adjustments a
      where a.check_bill_id = b.id and a.kind = 'split'
    )
  order by b.created_at desc
  limit 1;
  select count(*) filter (where i.line_minor is null), coalesce(sum(i.line_minor), 0)
    into missing, gross
  from public.restaurant_order_items i
  join public.restaurant_orders o on o.id = i.order_id
  where o.session_id = bill.session_id
    and i.status <> 'cancelled'
    and (
      i.bill_id = bill.id
      or (i.bill_id is null and collector = bill.id)
    );
  if missing > 0 then raise exception 'price_snapshot_required'; end if;
  select coalesce(sum(amount_minor), 0) into reductions
  from public.restaurant_adjustments
  where bill_id = bill.id
    and kind in ('discount', 'complimentary')
    and amount_minor is not null
    and check_bill_id is null;
  if reductions > gross then raise exception 'discount_exceeds_total'; end if;
  return gross - reductions;
end;
$function$;

create or replace function public.restaurant_finalize_simulated_bill(p_bill_id text)
returns restaurant_bills language plpgsql security definer set search_path to 'public' as $function$
declare
  bill public.restaurant_bills;
  due integer;
  paid integer;
  allocated integer;
  check_paid integer;
  check_row record;
  tax public.restaurant_tax_settings;
  vat integer;
  session_gross integer;
  session_vat integer;
  formula integer;
  diff integer;
begin
  select * into bill from public.restaurant_bills where id = p_bill_id for update;
  if not found then raise exception 'bill_not_found'; end if;
  if bill.finalized_at is not null then return bill; end if;
  if bill.status <> 'open' then raise exception 'bill_not_open'; end if;
  if not public.restaurant_can(bill.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  select a.amount_minor into allocated
  from public.restaurant_adjustments a
  where a.check_bill_id = bill.id and a.kind = 'split' and a.amount_minor is not null
  limit 1;
  if found then
    select coalesce(sum(amount_minor), 0) into paid from public.restaurant_payments where bill_id = bill.id;
    if paid <> allocated then raise exception 'balance_unexplained'; end if;
    update public.restaurant_bills set finalized_at = now() where id = bill.id returning * into bill;
    perform public.restaurant_audit(bill.branch_id, 'check_finalized', bill.id, jsonb_build_object(
      'amount_minor', allocated, 'paid_minor', paid, 'test_mode', true
    ));
    return bill;
  end if;
  update public.restaurant_order_items i
    set bill_id = bill.id
  from public.restaurant_orders o
  where i.order_id = o.id
    and o.session_id = bill.session_id
    and i.bill_id is null
    and i.status <> 'cancelled'
    and not exists (
      select 1 from public.restaurant_adjustments a
      where a.check_bill_id = bill.id and a.kind = 'split'
    );
  due := public.restaurant_bill_gross(bill.id);
  for check_row in
    select check_bill_id, amount_minor
    from public.restaurant_adjustments
    where bill_id = bill.id and kind = 'split' and check_bill_id is not null and amount_minor is not null
  loop
    select coalesce(sum(amount_minor), 0) into check_paid
    from public.restaurant_payments where bill_id = check_row.check_bill_id;
    if check_paid <> check_row.amount_minor then raise exception 'balance_unexplained'; end if;
  end loop;
  select coalesce(sum(p.amount_minor), 0) into paid
  from public.restaurant_payments p
  where p.bill_id = bill.id
     or p.bill_id in (
       select check_bill_id from public.restaurant_adjustments
       where bill_id = bill.id and kind = 'split' and check_bill_id is not null
     );
  if paid <> due then raise exception 'balance_unexplained'; end if;
  update public.restaurant_bills
    set finalized_at = now()
    where id in (
      select check_bill_id from public.restaurant_adjustments
      where bill_id = bill.id and kind = 'split' and check_bill_id is not null
    ) and finalized_at is null;
  select * into tax from public.restaurant_tax_settings where branch_id = bill.branch_id;
  vat := null;
  if tax.treatment = 'inclusive' then
    vat := ((due * tax.rate_numerator) + ((tax.rate_denominator + tax.rate_numerator) / 2))
      / (tax.rate_denominator + tax.rate_numerator);
  end if;
  update public.restaurant_bills
    set gross_minor = due,
        tax_treatment = coalesce(tax.treatment, 'unconfigured'),
        tax_rate_numerator = tax.rate_numerator,
        tax_rate_denominator = tax.rate_denominator,
        vat_minor = vat,
        taxable_minor = case when vat is null then null else due - vat end,
        finalized_at = now()
    where id = bill.id
    returning * into bill;
  select coalesce(sum(gross_minor), 0), coalesce(sum(vat_minor), 0)
    into session_gross, session_vat
  from public.restaurant_bills
  where session_id = bill.session_id and finalized_at is not null and gross_minor is not null;
  if tax.treatment = 'inclusive' and session_gross > 0 then
    formula := ((session_gross * tax.rate_numerator) + ((tax.rate_denominator + tax.rate_numerator) / 2))
      / (tax.rate_denominator + tax.rate_numerator);
    diff := formula - session_vat;
    if diff <> 0 and not exists (
      select 1 from public.restaurant_adjustments
      where session_id = bill.session_id and kind = 'rounding' and amount_minor = diff
        and idempotency_key = 'rounding:' || bill.session_id || ':' || formula::text || ':' || session_vat::text
    ) then
      insert into public.restaurant_adjustments (
        branch_id, bill_id, session_id, kind, basis, amount_minor, reason, actor_email, idempotency_key
      ) values (
        bill.branch_id, bill.id, bill.session_id, 'rounding', 'inclusive_half_up', diff,
        'Session inclusive VAT differs from the sum of finalized bill snapshots by ' || diff || ' halalas.',
        public.nac_auth_email(),
        'rounding:' || bill.session_id || ':' || formula::text || ':' || session_vat::text
      );
      perform public.restaurant_record_incident(
        bill.branch_id, 'vat_rounding', 'session', bill.session_id,
        'Inclusive VAT rounding difference of ' || diff || ' halalas.',
        'Recorded. Finalized bill snapshots were not rewritten.'
      );
    end if;
  end if;
  perform public.restaurant_audit(bill.branch_id, 'bill_finalized', bill.id, jsonb_build_object(
    'gross_minor', bill.gross_minor, 'vat_minor', bill.vat_minor, 'tax_treatment', bill.tax_treatment, 'paid_minor', paid, 'test_mode', true
  ));
  return bill;
end;
$function$;

create or replace function public.restaurant_open_billing_round(p_session_id text)
returns restaurant_bills language plpgsql security definer set search_path to 'public' as $function$
declare
  sess public.restaurant_sessions;
  row public.restaurant_bills;
  next_id text;
  existing_count integer;
begin
  select * into sess from public.restaurant_sessions where id = p_session_id and status = 'open';
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_can(sess.branch_id, 'bill_read')
     and not public.restaurant_can(sess.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
  end if;
  select * into row
  from public.restaurant_bills b
  where b.session_id = sess.id and b.finalized_at is null and b.status = 'open'
    and not exists (
      select 1 from public.restaurant_adjustments a
      where a.check_bill_id = b.id and a.kind = 'split'
    )
  order by b.created_at desc
  limit 1;
  if found then return row; end if;
  select count(*) into existing_count from public.restaurant_bills where session_id = sess.id;
  next_id := case when existing_count = 0 then 'bill:' || sess.id else 'bill:' || sess.id || ':round:' || (existing_count + 1)::text end;
  insert into public.restaurant_bills (id, session_id, branch_id, status)
  values (next_id, sess.id, sess.branch_id, 'open')
  returning * into row;
  perform public.restaurant_audit(sess.branch_id, 'bill_opened', row.id, jsonb_build_object('round', true, 'payment', 'not_captured'));
  return row;
end;
$function$;

create or replace function public.restaurant_record_simulated_payment(p_bill_id text, p_method text, p_amount_minor integer, p_key text)
returns restaurant_payments language plpgsql security definer set search_path to 'public' as $function$
declare
  bill public.restaurant_bills;
  actor text := public.nac_auth_email();
  row public.restaurant_payments;
  paid integer;
  allocated integer;
  due integer;
  covered integer;
  is_check boolean := false;
begin
  if p_method not in ('cash', 'card', 'other') then raise exception 'tender_not_configured'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount_invalid'; end if;
  select * into bill from public.restaurant_bills where id = p_bill_id for update;
  if not found or bill.status <> 'open' or bill.finalized_at is not null then raise exception 'bill_not_open'; end if;
  if not public.restaurant_can(bill.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(bill.branch_id)
     or public.restaurant_branch_tenant(bill.branch_id) is distinct from nullif(current_setting('nac.tenant', true), '')
     or (bill.tenant_id is not null and bill.tenant_id is distinct from nullif(current_setting('nac.tenant', true), '')) then
    raise exception 'tenant_forbidden';
  end if;
  if p_key is not null then
    select * into row from public.restaurant_payments where bill_id = bill.id and idempotency_key = p_key;
    if found then return row; end if;
  end if;
  select a.amount_minor into allocated
  from public.restaurant_adjustments a
  where a.check_bill_id = bill.id and a.kind = 'split' and a.amount_minor is not null
  limit 1;
  if found then
    due := allocated;
    is_check := true;
  else
    select coalesce(sum(amount_minor), 0) into allocated
    from public.restaurant_adjustments
    where bill_id = bill.id and kind = 'split' and check_bill_id is not null and amount_minor is not null;
    due := public.restaurant_bill_gross(bill.id) - allocated;
  end if;
  select coalesce(sum(amount_minor), 0) into paid from public.restaurant_payments where bill_id = bill.id;
  if due < 0 or paid + p_amount_minor > due then raise exception 'overpayment'; end if;
  insert into public.restaurant_payments (branch_id, bill_id, method, amount_minor, idempotency_key, actor_email, test_mode)
  values (bill.branch_id, bill.id, p_method, p_amount_minor, nullif(trim(coalesce(p_key, '')), ''), actor, true)
  returning * into row;
  perform public.restaurant_audit(bill.branch_id, 'simulated_payment', row.id::text, jsonb_build_object(
    'bill_id', bill.id, 'method', p_method, 'amount_minor', p_amount_minor, 'test_mode', true, 'payment_captured', false
  ));
  covered := paid + p_amount_minor;
  if not is_check and allocated = 0 and covered = due and not exists (
    select 1 from public.restaurant_adjustments
    where bill_id = bill.id and kind = 'split' and check_bill_id is not null
  ) then
    perform public.restaurant_finalize_simulated_bill(bill.id);
  end if;
  return row;
end;
$function$;

create or replace function public.restaurant_record_adjustment(
  p_bill_id text, p_kind text, p_item_id uuid, p_basis text, p_amount_minor integer, p_parts integer, p_reason text, p_key text default null, p_check_bill_id text default null
) returns restaurant_adjustments language plpgsql security definer set search_path to 'public' as $function$
declare
  bill public.restaurant_bills;
  actor text := public.nac_auth_email();
  allowed boolean;
  row public.restaurant_adjustments;
begin
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  select * into bill from public.restaurant_bills where id = p_bill_id for update;
  if not found then raise exception 'bill_not_found'; end if;
  if bill.status <> 'open' or bill.finalized_at is not null then raise exception 'bill_not_open'; end if;
  if p_key is not null then
    select * into row from public.restaurant_adjustments where bill_id = bill.id and idempotency_key = p_key;
    if found then return row; end if;
  end if;
  if p_kind in ('discount', 'void', 'complimentary') then
    select exists (
      select 1 from public.restaurant_staff_grants g
      where g.branch_id = bill.branch_id and g.revoked_at is null and g.role in ('manager', 'administrator')
        and (lower(g.email) = lower(actor) or lower(split_part(g.email, '@', 1)) = lower(actor))
    ) into allowed;
    if not allowed then raise exception 'role_forbidden'; end if;
  elsif p_kind in ('discount_request', 'split') then
    if not public.restaurant_can(bill.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  else
    raise exception 'adjustment_not_supported';
  end if;
  if p_kind = 'void' then
    if p_item_id is null or not exists (
      select 1 from public.restaurant_order_items
      where id = p_item_id and branch_id = bill.branch_id and status <> 'cancelled'
    ) then raise exception 'item_not_found'; end if;
    update public.restaurant_order_items set status = 'cancelled'
    where id = p_item_id and branch_id = bill.branch_id;
  end if;
  insert into public.restaurant_adjustments (
    branch_id, bill_id, session_id, kind, item_id, basis, amount_minor, parts, reason, actor_email, idempotency_key, check_bill_id
  ) values (
    bill.branch_id, bill.id, bill.session_id, p_kind, p_item_id, p_basis, p_amount_minor, p_parts, trim(p_reason), actor, p_key, p_check_bill_id
  ) returning * into row;
  if p_kind in ('discount', 'void', 'complimentary') then
    perform public.restaurant_record_incident(bill.branch_id, p_kind, 'bill', bill.id, trim(p_reason), 'Recorded on the open bill.');
  end if;
  perform public.restaurant_audit(bill.branch_id, 'bill_adjusted', row.id::text, jsonb_build_object(
    'kind', p_kind, 'bill_id', bill.id, 'basis', p_basis, 'amount_minor', p_amount_minor, 'payment', 'not_captured'
  ));
  return row;
end;
$function$;

create or replace function public.restaurant_transfer_item(p_item_id uuid, p_target_bill text, p_reason text)
returns restaurant_order_items language plpgsql security definer set search_path to 'public' as $function$
declare
  item public.restaurant_order_items;
  source_session text;
  target public.restaurant_bills;
begin
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  select * into item from public.restaurant_order_items where id = p_item_id and status <> 'cancelled' for update;
  if not found then raise exception 'item_not_found'; end if;
  select o.session_id into source_session from public.restaurant_orders o where o.id = item.order_id;
  select * into target from public.restaurant_bills where id = p_target_bill and finalized_at is null and status = 'open' for update;
  if not found or target.session_id <> source_session then raise exception 'bill_not_open'; end if;
  if not public.restaurant_can(target.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  if item.bill_id is not null and exists (
    select 1 from public.restaurant_bills where id = item.bill_id and finalized_at is not null
  ) then raise exception 'bill_not_open'; end if;
  update public.restaurant_order_items set bill_id = target.id where id = item.id returning * into item;
  perform public.restaurant_record_incident(target.branch_id, 'item_transfer', 'order_item', item.id::text, trim(p_reason), 'Moved to ' || target.id);
  return item;
end;
$function$;

create or replace function public.restaurant_record_drawer_entry(
  p_kind text, p_tender text, p_amount_minor integer, p_reason text, p_payment_id uuid default null, p_session_id text default null, p_bill_id text default null
) returns restaurant_drawer_entries language plpgsql security definer set search_path to 'public' as $function$
declare
  actor text := public.nac_auth_email();
  branch text := public.nac_normalize_branch_id(current_setting('nac.branch', true));
  tenant text;
  session_tenant text := nullif(current_setting('nac.tenant', true), '');
  payment public.restaurant_payments;
  shift_id uuid;
  row public.restaurant_drawer_entries;
  already integer;
  financial_roles integer;
  unknown_roles integer;
  open_shifts integer;
begin
  if actor is null or actor = '' then raise exception 'sign_in_required'; end if;
  if branch is null then raise exception 'branch_required'; end if;
  tenant := public.restaurant_branch_tenant(branch);
  if tenant is null or session_tenant is null or tenant is distinct from session_tenant then
    raise exception 'tenant_forbidden';
  end if;
  if p_kind not in ('refund', 'cash_in', 'cash_out', 'correction_in', 'correction_out') then raise exception 'adjustment_not_supported'; end if;
  if p_tender not in ('cash', 'card', 'guest_digital') then raise exception 'tender_not_configured'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount_invalid'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  select count(*) into unknown_roles
  from public.restaurant_staff_grants g
  where g.branch_id = branch and g.revoked_at is null
    and (lower(g.email) = lower(actor) or lower(split_part(g.email, '@', 1)) = lower(actor))
    and g.role not in ('host', 'waiter', 'kitchen', 'cashier', 'manager', 'administrator', 'supervisor', 'food_runner', 'barista', 'beverage_runner', 'cleaner', 'maintenance');
  if unknown_roles > 0 then raise exception 'grant_conflict'; end if;
  select count(distinct g.role) into financial_roles
  from public.restaurant_staff_grants g
  where g.branch_id = branch and g.revoked_at is null
    and (lower(g.email) = lower(actor) or lower(split_part(g.email, '@', 1)) = lower(actor))
    and g.role in ('cashier', 'manager', 'administrator');
  if financial_roles = 0 then raise exception 'role_forbidden'; end if;
  if p_kind = 'refund' then
    select * into payment from public.restaurant_payments where id = p_payment_id for update;
    if not found or payment.branch_id is distinct from branch then raise exception 'branch_forbidden'; end if;
    if payment.tenant_id is not null and payment.tenant_id is distinct from session_tenant then
      raise exception 'tenant_forbidden';
    end if;
    select coalesce(sum(amount_minor), 0) into already
    from public.restaurant_drawer_entries where payment_id = payment.id and kind = 'refund';
    if already + p_amount_minor > payment.amount_minor then raise exception 'refund_exceeds_payment'; end if;
    p_bill_id := payment.bill_id;
  end if;
  select count(*) into open_shifts
  from public.restaurant_shifts where branch_id = branch and status = 'open';
  if open_shifts > 1 then raise exception 'shift_ambiguous'; end if;
  select id into shift_id
  from public.restaurant_shifts where branch_id = branch and status = 'open';
  insert into public.restaurant_drawer_entries (
    branch_id, shift_id, session_id, bill_id, payment_id, kind, tender, amount_minor, reason, actor_email, tenant_id
  ) values (
    branch, shift_id, p_session_id, p_bill_id, p_payment_id, p_kind, p_tender, p_amount_minor, trim(p_reason), actor, session_tenant
  ) returning * into row;
  perform public.restaurant_record_incident(branch, p_kind, 'drawer', row.id::text, trim(p_reason), 'Original payment rows were kept.');
  return row;
end;
$function$;

create or replace function public.restaurant_close_shift(p_shift_id uuid, p_counted_minor integer, p_note text)
returns restaurant_shifts language plpgsql security definer set search_path to 'public' as $function$
declare
  shift public.restaurant_shifts;
  cash_minor integer;
  card_minor integer;
  other_minor integer;
  refund_cash integer;
  cash_out integer;
  cash_in integer;
  reversal_cash integer;
  discount_minor integer;
  voided integer;
  unsettled integer;
  expected integer;
begin
  if nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'reason_required'; end if;
  if p_counted_minor is null or p_counted_minor < 0 then raise exception 'amount_invalid'; end if;
  select * into shift from public.restaurant_shifts where id = p_shift_id for update;
  if not found or shift.status <> 'open' then raise exception 'shift_not_open'; end if;
  if not public.restaurant_can(shift.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  select
    coalesce(sum(amount_minor) filter (where method = 'cash'), 0),
    coalesce(sum(amount_minor) filter (where method = 'card'), 0),
    coalesce(sum(amount_minor) filter (where method = 'other'), 0)
    into cash_minor, card_minor, other_minor
  from public.restaurant_payments
  where branch_id = shift.branch_id and created_at >= shift.opened_at;
  select
    coalesce(sum(amount_minor) filter (where kind = 'refund' and tender = 'cash'), 0),
    coalesce(sum(amount_minor) filter (where kind in ('cash_out', 'correction_out') and tender = 'cash'), 0),
    coalesce(sum(amount_minor) filter (where kind in ('cash_in', 'correction_in') and tender = 'cash'), 0),
    coalesce(sum(amount_minor) filter (where kind = 'reversal' and tender = 'cash'), 0)
    into refund_cash, cash_out, cash_in, reversal_cash
  from public.restaurant_drawer_entries
  where branch_id = shift.branch_id and created_at >= shift.opened_at;
  select coalesce(sum(amount_minor), 0) into discount_minor
  from public.restaurant_adjustments
  where branch_id = shift.branch_id and kind = 'discount' and created_at >= shift.opened_at;
  select count(*) into voided
  from public.restaurant_adjustments
  where branch_id = shift.branch_id and kind = 'void' and created_at >= shift.opened_at;
  select count(*) into unsettled
  from public.restaurant_bills
  where branch_id = shift.branch_id and status = 'open' and finalized_at is null;
  expected := shift.opening_float_minor + cash_minor + cash_in - refund_cash - cash_out - reversal_cash;
  update public.restaurant_shifts
    set status = 'closed',
        counted_cash_minor = p_counted_minor,
        expected_cash_minor = expected,
        variance_minor = p_counted_minor - expected,
        close_note = trim(p_note),
        closed_by = public.nac_auth_email(),
        closed_at = now(),
        detail = jsonb_build_object(
          'cash_minor', cash_minor,
          'card_minor', card_minor,
          'guest_digital_minor', other_minor,
          'cash_refund_minor', refund_cash,
          'cash_out_minor', cash_out,
          'cash_in_minor', cash_in,
          'cash_reversal_minor', reversal_cash,
          'discount_minor', discount_minor,
          'voids', voided,
          'unsettled_bills', unsettled,
          'test_mode', true
        )
    where id = shift.id
    returning * into shift;
  perform public.restaurant_audit(shift.branch_id, 'shift_closed', shift.id::text, shift.detail || jsonb_build_object(
    'expected_cash_minor', shift.expected_cash_minor,
    'counted_cash_minor', shift.counted_cash_minor,
    'variance_minor', shift.variance_minor
  ));
  return shift;
end;
$function$;

create or replace function public.restaurant_close_paid(p_session_id text)
returns restaurant_sessions language plpgsql security definer set search_path to 'public' as $function$
declare
  session public.restaurant_sessions;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_can(session.branch_id, 'bill_read')
     and not public.restaurant_can(session.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
  end if;
  if exists (
    select 1 from public.restaurant_bills
    where session_id = session.id and status = 'open' and finalized_at is null
  ) then raise exception 'bill_not_finalized'; end if;
  if not exists (
    select 1 from public.restaurant_bills
    where session_id = session.id and finalized_at is not null
  ) then raise exception 'bill_not_finalized'; end if;
  update public.restaurant_bills set status = 'closed_paid'
  where session_id = session.id and finalized_at is not null and status = 'open';
  update public.restaurant_sessions set status = 'closed', revision = revision + 1 where id = session.id returning * into session;
  update public.restaurant_reservations
    set status = 'completed', revision = revision + 1
    where id = session.reservation_id;
  update public.restaurant_tables
    set hold = 'cleaning'
    where id in (select table_id from public.restaurant_session_tables where session_id = session.id);
  perform public.restaurant_audit(session.branch_id, 'session_closed_paid', session.id, jsonb_build_object('payment', 'simulated_settled'));
  return session;
end;
$function$;

grant execute on function public.restaurant_record_incident(text, text, text, text, text, text) to nac_restaurant_api;
grant execute on function public.restaurant_open_billing_round(text) to nac_restaurant_api;
grant execute on function public.restaurant_transfer_item(uuid, text, text) to nac_restaurant_api;
grant execute on function public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text) to nac_restaurant_api;
