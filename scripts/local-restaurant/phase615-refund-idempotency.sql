-- Local refund replay protection. Not a hosted migration.
-- The same branch and request key returns the original drawer row.
-- A second key is a separate refund. The payment cap still applies.
-- Replay does not append another audit event.

alter table public.restaurant_drawer_entries
  add column if not exists idempotency_key text;

create unique index if not exists restaurant_drawer_idempotency
  on public.restaurant_drawer_entries (branch_id, idempotency_key)
  where idempotency_key is not null;

drop function if exists public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text);

create or replace function public.restaurant_record_drawer_entry(
  p_kind text,
  p_tender text,
  p_amount_minor integer,
  p_reason text,
  p_payment_id uuid default null,
  p_session_id text default null,
  p_bill_id text default null,
  p_key text default null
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
  request_key text := nullif(left(trim(coalesce(p_key, '')), 80), '');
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
  where g.branch_id = branch
    and g.revoked_at is null
    and (lower(g.email) = lower(actor) or lower(split_part(g.email, '@', 1)) = lower(actor))
    and g.role not in ('host', 'waiter', 'kitchen', 'cashier', 'manager', 'administrator', 'supervisor', 'food_runner', 'barista', 'beverage_runner', 'cleaner', 'maintenance');
  if unknown_roles > 0 then raise exception 'grant_conflict'; end if;
  select count(distinct g.role) into financial_roles
  from public.restaurant_staff_grants g
  where g.branch_id = branch
    and g.revoked_at is null
    and (lower(g.email) = lower(actor) or lower(split_part(g.email, '@', 1)) = lower(actor))
    and g.role in ('cashier', 'manager', 'administrator');
  if financial_roles = 0 then raise exception 'role_forbidden'; end if;
  if request_key is null then raise exception 'idempotency_key_required'; end if;
  if request_key is not null then
    select * into row
    from public.restaurant_drawer_entries
    where branch_id = branch and idempotency_key = request_key;
    if found then
      if row.kind is distinct from p_kind
         or row.amount_minor is distinct from p_amount_minor
         or row.payment_id is distinct from p_payment_id
         or row.tender is distinct from p_tender then
        raise exception 'idempotency_conflict';
      end if;
      return row;
    end if;
  end if;
  if p_kind = 'refund' then
    select * into payment from public.restaurant_payments where id = p_payment_id for update;
    if not found or payment.branch_id is distinct from branch then raise exception 'branch_forbidden'; end if;
    if payment.tenant_id is not null and payment.tenant_id is distinct from session_tenant then
      raise exception 'tenant_forbidden';
    end if;
    if request_key is not null then
      select * into row
      from public.restaurant_drawer_entries
      where branch_id = branch and idempotency_key = request_key;
      if found then
        if row.kind is distinct from p_kind
           or row.amount_minor is distinct from p_amount_minor
           or row.payment_id is distinct from p_payment_id
           or row.tender is distinct from p_tender then
          raise exception 'idempotency_conflict';
        end if;
        return row;
      end if;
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
  begin
    insert into public.restaurant_drawer_entries (
      branch_id, shift_id, session_id, bill_id, payment_id, kind, tender, amount_minor, reason, actor_email, tenant_id, idempotency_key
    ) values (
      branch, shift_id, p_session_id, p_bill_id, p_payment_id, p_kind, p_tender, p_amount_minor, trim(p_reason), actor, session_tenant, request_key
    ) returning * into row;
  exception
    when unique_violation then
      select * into row
      from public.restaurant_drawer_entries
      where branch_id = branch and idempotency_key = request_key;
      if not found then raise; end if;
      if row.kind is distinct from p_kind
         or row.amount_minor is distinct from p_amount_minor
         or row.payment_id is distinct from p_payment_id
         or row.tender is distinct from p_tender then
        raise exception 'idempotency_conflict';
      end if;
      return row;
  end;
  perform public.restaurant_record_incident(branch, p_kind, 'drawer', row.id::text, trim(p_reason), 'Original payment rows were kept.');
  perform public.restaurant_audit(branch, 'drawer_entry', row.id::text, jsonb_build_object(
    'kind', p_kind,
    'amount_minor', p_amount_minor,
    'method', p_tender,
    'bill_id', p_bill_id,
    'payment', p_payment_id,
    'session_id', p_session_id,
    'test_mode', coalesce(payment.test_mode, false),
    'resulting_state', p_kind
  ));
  return row;
end;
$function$;

revoke all on function public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text, text) from public;
grant execute on function public.restaurant_record_drawer_entry(text, text, integer, text, uuid, text, text, text) to nac_restaurant_api;
