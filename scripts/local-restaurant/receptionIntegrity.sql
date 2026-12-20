-- Local demo only. Do not apply this file to production.
alter table public.restaurant_bills drop constraint if exists restaurant_bills_status_check;
alter table public.restaurant_bills add constraint restaurant_bills_status_check
  check (status = any (array['open'::text, 'closed_unpaid'::text, 'closed_paid'::text]));

create table if not exists public.restaurant_waiter_drafts (
  id text primary key,
  branch_id text not null,
  session_id text not null references public.restaurant_sessions(id),
  client_key text not null,
  item_id text not null,
  item_name text not null,
  quantity integer not null check (quantity > 0),
  modifier_ids text[] not null default '{}',
  instructions text,
  course text,
  held boolean not null default false,
  unit_minor integer,
  unique (session_id, client_key)
);

grant select, insert, update, delete on public.restaurant_waiter_drafts to nac_restaurant_api;

create or replace function public.restaurant_close_paid(p_session_id text)
returns public.restaurant_sessions
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  session public.restaurant_sessions;
  bill public.restaurant_bills;
begin
  select * into session from public.restaurant_sessions where id = p_session_id and status = 'open' for update;
  if not found then raise exception 'session_not_open'; end if;
  if not public.restaurant_can(session.branch_id, 'bill_read')
     and not public.restaurant_can(session.branch_id, 'service_write') then
    raise exception 'branch_forbidden';
  end if;
  select * into bill from public.restaurant_bills where session_id = session.id and status = 'open' for update;
  if not found then raise exception 'bill_not_open'; end if;
  if bill.finalized_at is null then raise exception 'bill_not_finalized'; end if;
  update public.restaurant_bills set status = 'closed_paid' where id = bill.id;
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

update public.restaurant_bills b
set status = 'closed_paid'
where b.status = 'closed_unpaid'
  and b.finalized_at is not null
  and b.gross_minor is not null
  and b.gross_minor <= (
    select coalesce(sum(p.amount_minor), 0)
    from public.restaurant_payments p
    where p.bill_id = b.id
  );
