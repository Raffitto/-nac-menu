-- Local drawer reversals. Not a production migration.
-- A reversal is a new row. Closed shift detail is not rewritten.

alter table public.restaurant_drawer_entries
  add column if not exists reverses_entry_id uuid references public.restaurant_drawer_entries(id);

alter table public.restaurant_drawer_entries drop constraint if exists restaurant_drawer_entries_kind_check;
alter table public.restaurant_drawer_entries add constraint restaurant_drawer_entries_kind_check
  check (kind = any (array['refund'::text, 'cash_in'::text, 'cash_out'::text, 'correction_in'::text, 'correction_out'::text, 'reversal'::text]));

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
