-- Local demo only. Lets a cashier record a discount request.
-- A manager still has to approve it as a discount. Do not apply this file to production.
alter table public.restaurant_adjustments drop constraint if exists restaurant_adjustments_kind_check;
alter table public.restaurant_adjustments add constraint restaurant_adjustments_kind_check
  check (kind = any (array['discount'::text, 'void'::text, 'split'::text, 'discount_request'::text]));

CREATE OR REPLACE FUNCTION public.restaurant_record_adjustment(p_bill_id text, p_kind text, p_item_id uuid, p_basis text, p_amount_minor integer, p_parts integer, p_reason text, p_key text DEFAULT NULL::text, p_check_bill_id text DEFAULT NULL::text)
 RETURNS restaurant_adjustments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  bill public.restaurant_bills;
  actor text := public.nac_auth_email();
  allowed boolean;
  row public.restaurant_adjustments;
begin
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'reason_required';
  end if;
  select * into bill from public.restaurant_bills where id = p_bill_id for update;
  if not found then raise exception 'bill_not_found'; end if;
  if bill.status <> 'open' then raise exception 'bill_not_open'; end if;
  if p_key is not null then
    select * into row from public.restaurant_adjustments
      where bill_id = bill.id and idempotency_key = p_key;
    if found then return row; end if;
  end if;
  if p_kind in ('discount', 'void') then
    select exists (
      select 1 from public.restaurant_staff_grants g
      where lower(g.email) = lower(actor)
        and g.branch_id = bill.branch_id
        and g.role in ('manager', 'administrator')
    ) into allowed;
    if not allowed then raise exception 'role_forbidden'; end if;
  elsif p_kind = 'discount_request' then
    if not public.restaurant_can(bill.branch_id, 'bill_read') then
      raise exception 'branch_forbidden';
    end if;
  elsif p_kind = 'split' then
    if not public.restaurant_can(bill.branch_id, 'bill_read') then
      raise exception 'branch_forbidden';
    end if;
  else
    raise exception 'adjustment_not_supported';
  end if;
  if p_kind = 'void' then
    if p_item_id is null or not exists (
      select 1 from public.restaurant_order_items
      where id = p_item_id and branch_id = bill.branch_id and status <> 'cancelled'
    ) then
      raise exception 'item_not_found';
    end if;
    update public.restaurant_order_items
      set status = 'cancelled'
      where id = p_item_id and branch_id = bill.branch_id;
  end if;
  insert into public.restaurant_adjustments (
    branch_id, bill_id, session_id, kind, item_id, basis, amount_minor, parts, reason, actor_email, idempotency_key, check_bill_id
  ) values (
    bill.branch_id, bill.id, bill.session_id, p_kind, p_item_id, p_basis, p_amount_minor, p_parts, trim(p_reason), actor, p_key, p_check_bill_id
  ) returning * into row;
  perform public.restaurant_audit(bill.branch_id, 'bill_adjusted', row.id::text, jsonb_build_object(
    'kind', p_kind, 'bill_id', bill.id, 'basis', p_basis, 'amount_minor', p_amount_minor, 'payment', 'not_captured'
  ));
  return row;
end;
$function$;

CREATE OR REPLACE FUNCTION public.restaurant_approve_discount_request(p_request_id text, p_bill_id text)
 RETURNS restaurant_adjustments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  request public.restaurant_adjustments;
  approved public.restaurant_adjustments;
begin
  select * into request
    from public.restaurant_adjustments
    where id::text = p_request_id and kind = 'discount_request'
    for update;
  if not found then raise exception 'discount_request_not_found'; end if;
  if p_bill_id is not null and request.bill_id <> p_bill_id then
    raise exception 'bill_not_found';
  end if;
  approved := public.restaurant_record_adjustment(
    request.bill_id, 'discount', null, 'amount', request.amount_minor, null,
    'Approved: ' || request.reason, 'approve:' || request.id, null
  );
  delete from public.restaurant_adjustments where id = request.id and kind = 'discount_request';
  return approved;
end;
$function$;

