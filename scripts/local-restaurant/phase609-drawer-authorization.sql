-- Local drawer authorization. Not a production migration.
-- The branch comes from nac.branch set by the server session, not from grant row order.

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
  where lower(g.email) = lower(actor)
    and g.branch_id = branch
    and g.revoked_at is null
    and g.role not in ('host', 'waiter', 'kitchen', 'cashier', 'manager', 'administrator', 'supervisor', 'food_runner', 'barista', 'beverage_runner', 'cleaner', 'maintenance');
  if unknown_roles > 0 then raise exception 'grant_conflict'; end if;
  select count(distinct g.role) into financial_roles
  from public.restaurant_staff_grants g
  where lower(g.email) = lower(actor)
    and g.branch_id = branch
    and g.revoked_at is null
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

revoke all on function public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text) from public;
grant execute on function public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text) to nac_restaurant_api;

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


revoke all on function public.restaurant_record_simulated_payment(text, text, integer, text) from public;
grant execute on function public.restaurant_record_simulated_payment(text, text, integer, text) to nac_restaurant_api;

create or replace function public.restaurant_reverse_drawer_entry(p_entry_id uuid, p_reason text)
returns restaurant_drawer_entries
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  actor text := public.nac_auth_email();
  original public.restaurant_drawer_entries;
  already integer;
  row public.restaurant_drawer_entries;
begin
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  select * into original from public.restaurant_drawer_entries where id = p_entry_id for update;
  if not found then raise exception 'entry_not_found'; end if;
  if original.kind = 'reversal' then raise exception 'reversal_not_supported'; end if;
  if public.nac_normalize_branch_id(current_setting('nac.branch', true)) is distinct from public.nac_normalize_branch_id(original.branch_id) then
    raise exception 'branch_forbidden';
  end if;
  if public.restaurant_branch_tenant(original.branch_id) is distinct from nullif(current_setting('nac.tenant', true), '') then
    raise exception 'tenant_forbidden';
  end if;
  if not public.restaurant_can(original.branch_id, 'bill_read') then raise exception 'branch_forbidden'; end if;
  if not exists (
    select 1 from public.restaurant_staff_grants g
    where lower(g.email) = lower(actor)
      and g.branch_id = original.branch_id
      and g.role in ('cashier', 'manager', 'administrator')
      and g.revoked_at is null
  ) then raise exception 'role_forbidden'; end if;
  select coalesce(sum(amount_minor), 0) into already
  from public.restaurant_drawer_entries
  where reverses_entry_id = original.id and kind = 'reversal';
  if already + original.amount_minor > original.amount_minor then raise exception 'reversal_exceeds_entry'; end if;
  insert into public.restaurant_drawer_entries (
    branch_id, shift_id, session_id, bill_id, payment_id, kind, tender, amount_minor, reason, actor_email, reverses_entry_id
  ) values (
    original.branch_id, original.shift_id, original.session_id, original.bill_id, original.payment_id,
    'reversal', original.tender, original.amount_minor, trim(p_reason), actor, original.id
  ) returning * into row;
  perform public.restaurant_audit(original.branch_id, 'drawer_reversed', row.id::text, jsonb_build_object(
    'reverses_entry_id', original.id, 'amount_minor', original.amount_minor, 'original_unchanged', true
  ));
  return row;
end;
$function$;


revoke all on function public.restaurant_reverse_drawer_entry(uuid, text) from public;
grant execute on function public.restaurant_reverse_drawer_entry(uuid, text) to nac_restaurant_api;
