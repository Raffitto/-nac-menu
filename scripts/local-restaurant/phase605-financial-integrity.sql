-- Local financial integrity. Not a production migration.
-- Refunds lock the original payment. A payment cannot name a different tenant than its bill.
-- Existing rows are not rewritten.

create or replace function public.restaurant_record_drawer_entry(
  p_kind text, p_tender text, p_amount_minor integer, p_reason text, p_payment_id uuid default null, p_session_id text default null, p_bill_id text default null
) returns restaurant_drawer_entries language plpgsql security definer set search_path to 'public' as $function$
declare
  actor text := public.nac_auth_email();
  branch text;
  payment public.restaurant_payments;
  shift_id uuid;
  row public.restaurant_drawer_entries;
  already integer;
begin
  if p_kind not in ('refund', 'cash_in', 'cash_out', 'correction_in', 'correction_out') then raise exception 'adjustment_not_supported'; end if;
  if p_tender not in ('cash', 'card', 'guest_digital') then raise exception 'tender_not_configured'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount_invalid'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  select g.branch_id into branch from public.restaurant_staff_grants g
  where lower(g.email) = lower(actor) and g.branch_id <> '*' limit 1;
  if branch is null or not public.restaurant_can(branch, 'bill_read') then raise exception 'branch_forbidden'; end if;
  if p_kind in ('cash_in', 'cash_out', 'correction_in', 'correction_out', 'refund') then
    if not exists (
      select 1 from public.restaurant_staff_grants g
      where lower(g.email) = lower(actor) and g.branch_id = branch and g.role in ('manager', 'administrator', 'cashier')
    ) then raise exception 'role_forbidden'; end if;
  end if;
  if p_kind = 'refund' then
    select * into payment from public.restaurant_payments where id = p_payment_id and branch_id = branch for update;
    if not found then raise exception 'payment_not_found'; end if;
    select coalesce(sum(amount_minor), 0) into already
    from public.restaurant_drawer_entries where payment_id = payment.id and kind = 'refund';
    if already + p_amount_minor > payment.amount_minor then raise exception 'refund_exceeds_payment'; end if;
    p_bill_id := payment.bill_id;
  end if;
  select id into shift_id from public.restaurant_shifts where branch_id = branch and status = 'open' limit 1;
  insert into public.restaurant_drawer_entries (
    branch_id, shift_id, session_id, bill_id, payment_id, kind, tender, amount_minor, reason, actor_email
  ) values (
    branch, shift_id, p_session_id, p_bill_id, p_payment_id, p_kind, p_tender, p_amount_minor, trim(p_reason), actor
  ) returning * into row;
  perform public.restaurant_record_incident(branch, p_kind, 'drawer', row.id::text, trim(p_reason), 'Original payment rows were kept.');
  return row;
end;
$function$;

create or replace function public.restaurant_reject_cross_tenant_payment()
returns trigger
language plpgsql
as $function$
declare
  bill_tenant text;
begin
  if new.tenant_id is null or new.bill_id is null then
    return new;
  end if;
  select tenant_id into bill_tenant from public.restaurant_bills where id = new.bill_id;
  if bill_tenant is not null and bill_tenant is distinct from new.tenant_id then
    raise exception 'tenant_forbidden';
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_payments_reject_cross_tenant on public.restaurant_payments;
create trigger restaurant_payments_reject_cross_tenant
  before insert on public.restaurant_payments
  for each row execute function public.restaurant_reject_cross_tenant_payment();
