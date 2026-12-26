-- Local authentication, privilege, and financial integrity repairs.
-- Not a hosted migration. Historical rows are not rewritten.

create or replace function public.restaurant_record_pin_failure(p_employee text, p_branch text, p_now timestamptz)
returns table(failed_attempts integer, locked_until timestamptz, locked boolean)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  return query
  update public.restaurant_service_pins as pins
  set failed_attempts = pins.failed_attempts + 1,
      locked_until = case
        when pins.failed_attempts + 1 >= 5 then p_now + interval '15 minutes'
        else null
      end
  where pins.employee_id = p_employee
    and pins.branch_id = p_branch
    and pins.revoked_at is null
    and (pins.locked_until is null or pins.locked_until <= p_now)
  returning pins.failed_attempts, pins.locked_until, (pins.failed_attempts >= 5);
end;
$function$;

revoke all on function public.restaurant_record_pin_failure(text, text, timestamptz) from public;
grant execute on function public.restaurant_record_pin_failure(text, text, timestamptz) to nac_restaurant_api;

create or replace function public.restaurant_keep_pin_revoked()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if old.revoked_at is not null and new.revoked_at is null then
    raise exception 'pin_revoked';
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_service_pins_keep_revoked on public.restaurant_service_pins;
create trigger restaurant_service_pins_keep_revoked
  before update on public.restaurant_service_pins
  for each row execute function public.restaurant_keep_pin_revoked();

create or replace function public.restaurant_lookup_service_session(p_hash text)
returns table(employee_id text, role text, branch_id text, audience text, tenant_id text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select s.employee_id, s.role, s.branch_id, s.audience, s.tenant_id
  from public.restaurant_service_sessions s
  join public.restaurant_service_pins p
    on p.employee_id = s.employee_id
   and p.branch_id = s.branch_id
   and p.revoked_at is null
  where s.token_hash = p_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and s.audience = 'service'
    and not exists (
      select 1
      from public.restaurant_staff_grants g
      where lower(g.email) = lower(s.employee_id)
        and g.branch_id = s.branch_id
        and g.revoked_at is not null
        and not exists (
          select 1
          from public.restaurant_staff_grants live
          where lower(live.email) = lower(s.employee_id)
            and live.branch_id = s.branch_id
            and live.revoked_at is null
        )
    );
$function$;

revoke all on function public.restaurant_lookup_service_session(text) from public;
grant execute on function public.restaurant_lookup_service_session(text) to nac_restaurant_api;

create or replace function public.restaurant_ensure_service_grant(p_employee text, p_branch text, p_role text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  raise exception 'service_grant_forbidden';
end;
$function$;

revoke all on function public.restaurant_ensure_service_grant(text, text, text) from public;
grant execute on function public.restaurant_ensure_service_grant(text, text, text) to nac_restaurant_api;

create or replace function public.restaurant_record_incident(
  p_branch text, p_kind text, p_entity_type text, p_entity_id text, p_reason text, p_resolution text
) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare
  row_id uuid;
  actor text := public.nac_auth_email();
begin
  if actor is null or actor = '' then raise exception 'sign_in_required'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  if not exists (
    select 1
    from public.restaurant_staff_grants g
    where g.branch_id = p_branch
      and g.revoked_at is null
      and (
        lower(g.email) = actor
        or lower(split_part(g.email, '@', 1)) = actor
      )
  ) then
    raise exception 'role_forbidden';
  end if;
  insert into public.restaurant_incidents (branch_id, kind, actor_email, entity_type, entity_id, reason, resolution)
  values (p_branch, p_kind, actor, p_entity_type, p_entity_id, trim(p_reason), nullif(trim(coalesce(p_resolution, '')), ''))
  returning id into row_id;
  return row_id;
end;
$function$;

revoke all on function public.restaurant_record_incident(text, text, text, text, text, text) from public;
grant execute on function public.restaurant_record_incident(text, text, text, text, text, text) to nac_restaurant_api;

create or replace function public.restaurant_reject_revoked_adjustment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.kind in ('discount', 'void', 'complimentary') and not exists (
    select 1
    from public.restaurant_staff_grants g
    where g.branch_id = new.branch_id
      and g.role in ('manager', 'administrator')
      and g.revoked_at is null
      and (
        lower(g.email) = lower(coalesce(new.actor_email, public.nac_auth_email()))
        or lower(split_part(g.email, '@', 1)) = lower(coalesce(new.actor_email, public.nac_auth_email()))
      )
  ) then
    raise exception 'grant_revoked';
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_adjustments_live_grant on public.restaurant_adjustments;
create trigger restaurant_adjustments_live_grant
  before insert on public.restaurant_adjustments
  for each row execute function public.restaurant_reject_revoked_adjustment();

create or replace function public.restaurant_limit_concurrent_discount()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  gross integer;
  prior integer;
begin
  if new.kind is distinct from 'discount' or new.amount_minor is null then
    return new;
  end if;
  perform 1 from public.restaurant_bills where id = new.bill_id for update;
  select coalesce(sum(i.line_minor), 0) into gross
  from public.restaurant_order_items i
  join public.restaurant_orders o on o.id = i.order_id
  join public.restaurant_bills b on b.session_id = o.session_id
  where b.id = new.bill_id
    and i.status <> 'cancelled'
    and i.line_minor is not null;
  select coalesce(sum(amount_minor), 0) into prior
  from public.restaurant_adjustments
  where bill_id = new.bill_id
    and kind = 'discount'
    and amount_minor is not null;
  if prior + new.amount_minor > gross then
    raise exception 'discount_exceeds_total';
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_adjustments_discount_cap on public.restaurant_adjustments;
create trigger restaurant_adjustments_discount_cap
  before insert on public.restaurant_adjustments
  for each row execute function public.restaurant_limit_concurrent_discount();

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
  open_shifts integer;
  is_check boolean := false;
  request_key text := nullif(left(trim(coalesce(p_key, '')), 80), '');
begin
  if p_method not in ('cash', 'card', 'other') then raise exception 'tender_not_configured'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount_invalid'; end if;
  if request_key is null then raise exception 'idempotency_key_required'; end if;
  select * into bill from public.restaurant_bills where id = p_bill_id for update;
  if not found then raise exception 'bill_not_found'; end if;
  if not public.restaurant_can(bill.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(bill.branch_id)
     or public.restaurant_branch_tenant(bill.branch_id) is distinct from nullif(current_setting('nac.tenant', true), '')
     or (bill.tenant_id is not null and bill.tenant_id is distinct from nullif(current_setting('nac.tenant', true), '')) then
    raise exception 'tenant_forbidden';
  end if;
  select * into row from public.restaurant_payments where bill_id = bill.id and idempotency_key = request_key;
  if found then
    if row.method is distinct from p_method or row.amount_minor is distinct from p_amount_minor then
      raise exception 'idempotency_conflict';
    end if;
    return row;
  end if;
  if bill.status <> 'open' or bill.finalized_at is not null then raise exception 'bill_not_open'; end if;
  select count(*) into open_shifts
  from public.restaurant_shifts
  where branch_id = bill.branch_id and status = 'open';
  if open_shifts = 0 then raise exception 'shift_not_open'; end if;
  if open_shifts > 1 then raise exception 'shift_ambiguous'; end if;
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
  begin
    insert into public.restaurant_payments (branch_id, bill_id, method, amount_minor, idempotency_key, actor_email, test_mode)
    values (bill.branch_id, bill.id, p_method, p_amount_minor, request_key, actor, true)
    returning * into row;
  exception
    when unique_violation then
      select * into row from public.restaurant_payments where bill_id = bill.id and idempotency_key = request_key;
      if not found then raise; end if;
      if row.method is distinct from p_method or row.amount_minor is distinct from p_amount_minor then
        raise exception 'idempotency_conflict';
      end if;
      return row;
  end;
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

revoke all on function public.restaurant_record_simulated_payment(text, text, integer, text) from public;
grant execute on function public.restaurant_record_simulated_payment(text, text, integer, text) to nac_restaurant_api;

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
    coalesce(sum(amount_minor) filter (where kind in ('cash_in', 'correction_in') and tender = 'cash'), 0)
    into refund_cash, cash_out, cash_in
  from public.restaurant_drawer_entries
  where branch_id = shift.branch_id and created_at >= shift.opened_at and kind <> 'reversal';
  select coalesce(sum(
    case
      when original.kind in ('cash_out', 'correction_out', 'refund') then entry.amount_minor
      when original.kind in ('cash_in', 'correction_in') then -entry.amount_minor
      else 0
    end
  ), 0) into reversal_cash
  from public.restaurant_drawer_entries entry
  join public.restaurant_drawer_entries original on original.id = entry.reverses_entry_id
  where entry.branch_id = shift.branch_id
    and entry.created_at >= shift.opened_at
    and entry.kind = 'reversal'
    and entry.tender = 'cash';
  select coalesce(sum(amount_minor), 0) into discount_minor
  from public.restaurant_adjustments
  where branch_id = shift.branch_id and kind = 'discount' and created_at >= shift.opened_at;
  select count(*) into voided
  from public.restaurant_adjustments
  where branch_id = shift.branch_id and kind = 'void' and created_at >= shift.opened_at;
  select count(*) into unsettled
  from public.restaurant_bills
  where branch_id = shift.branch_id and status = 'open' and finalized_at is null;
  expected := shift.opening_float_minor + cash_minor + cash_in - refund_cash - cash_out + reversal_cash;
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

revoke all on function public.restaurant_close_shift(uuid, integer, text) from public;
grant execute on function public.restaurant_close_shift(uuid, integer, text) to nac_restaurant_api;

create or replace function public.restaurant_owner_switch_summary()
returns table(restaurant_pilot_enabled boolean, guest_ordering_enabled boolean, guest_payments_enabled boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    coalesce(bool_or(restaurant_pilot_enabled), false),
    coalesce(bool_or(guest_ordering_enabled), false),
    coalesce(bool_or(guest_payments_enabled), false)
  from public.restaurant_owner_settings;
$function$;

revoke all on function public.restaurant_owner_switch_summary() from public;
grant execute on function public.restaurant_owner_switch_summary() to nac_restaurant_api;

do $policy$
declare
  rel text;
begin
  foreach rel in array array['restaurant_owner_settings', 'restaurant_branch_tenants']
  loop
    execute format('alter table public.%I enable row level security', rel);
    execute format('alter table public.%I force row level security', rel);
    execute format('drop policy if exists restaurant_api_branch on public.%I', rel);
    execute format(
      'create policy restaurant_api_branch on public.%I for all to nac_restaurant_api using (branch_id = current_setting(''nac.branch'', true)) with check (branch_id = current_setting(''nac.branch'', true))',
      rel
    );
    execute format('revoke all on table public.%I from public', rel);
  end loop;
  alter table public.restaurant_passkeys enable row level security;
  alter table public.restaurant_passkeys force row level security;
  drop policy if exists restaurant_passkeys_api on public.restaurant_passkeys;
  create policy restaurant_passkeys_api on public.restaurant_passkeys
    for all to nac_restaurant_api
    using (true)
    with check (true);
  revoke all on table public.restaurant_passkeys from public;
  alter table public.restaurant_tenants enable row level security;
  alter table public.restaurant_tenants force row level security;
  drop policy if exists restaurant_tenants_api on public.restaurant_tenants;
  create policy restaurant_tenants_api on public.restaurant_tenants
    for all to nac_restaurant_api
    using (true)
    with check (true);
  revoke all on table public.restaurant_tenants from public;
  alter table public.restaurant_tenant_backfill_log enable row level security;
  alter table public.restaurant_tenant_backfill_log force row level security;
  revoke all on table public.restaurant_tenant_backfill_log from public;
end
$policy$;

do $grants$
declare
  fn regprocedure;
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated']
  loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      for fn in
        select p.oid::regprocedure
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname like 'restaurant_%'
      loop
        execute format('revoke all on function %s from %I', fn, role_name);
      end loop;
      execute format('revoke %I from nac_restaurant_api', role_name);
      execute format('revoke nac_restaurant_api from %I', role_name);
    end if;
  end loop;
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'restaurant_%'
  loop
    execute format('revoke all on function %s from public', fn);
    execute format('grant execute on function %s to nac_restaurant_api', fn);
  end loop;
  begin
    alter role nac_restaurant_api nosuperuser nobypassrls nocreaterole;
  exception
    when insufficient_privilege then
      if exists (
        select 1 from pg_roles
        where rolname = 'nac_restaurant_api'
          and (rolsuper or rolbypassrls or rolcreaterole)
      ) then
        raise;
      end if;
  end;
end
$grants$;
