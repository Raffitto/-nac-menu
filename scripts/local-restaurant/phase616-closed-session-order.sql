-- Local only. Not a hosted migration.
-- A priced item cannot be inserted after its dining session is closed.
-- A refund must use the same tender as the original simulated payment.

create or replace function public.restaurant_reject_closed_session_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sess public.restaurant_sessions;
begin
  select s.* into sess
  from public.restaurant_sessions s
  join public.restaurant_orders o on o.session_id = s.id
  where o.id = new.order_id
  for update of s;
  if not found or sess.status is distinct from 'open' then
    raise exception 'session_not_open';
  end if;
  return new;
end;
$$;

drop trigger if exists restaurant_order_items_open_session on public.restaurant_order_items;
create trigger restaurant_order_items_open_session
  before insert on public.restaurant_order_items
  for each row execute function public.restaurant_reject_closed_session_item();

create or replace function public.restaurant_reject_refund_tender_mismatch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  method text;
begin
  if new.kind = 'refund' and new.payment_id is not null then
    select p.method into method from public.restaurant_payments p where p.id = new.payment_id;
    if method = 'card' and new.tender is distinct from 'card' then
      raise exception 'tender_mismatch';
    end if;
    if method = 'cash' and new.tender is distinct from 'cash' then
      raise exception 'tender_mismatch';
    end if;
    if method = 'other' and new.tender is distinct from 'guest_digital' then
      raise exception 'tender_mismatch';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists restaurant_drawer_refund_tender on public.restaurant_drawer_entries;
create trigger restaurant_drawer_refund_tender
  before insert on public.restaurant_drawer_entries
  for each row execute function public.restaurant_reject_refund_tender_mismatch();
