-- Local tenant backfill. Not a production migration.
-- Updates only rows whose branch has exactly one mapped tenant and whose tenant_id is null.
-- A disagreement, an unmapped branch, or a payment that does not match its bill aborts the transaction.
--
-- Rollback, after reviewing restaurant_tenant_backfill_log:
--   update restaurant_bills b set tenant_id = null
--   from restaurant_tenant_backfill_log l
--   where l.table_name = 'restaurant_bills' and l.row_id = b.id and l.rolled_back_at is null;
--   Repeat for restaurant_payments, restaurant_adjustments, and restaurant_audit_events.
--   update restaurant_tenant_backfill_log set rolled_back_at = now() where rolled_back_at is null;
--
-- Verify:
--   select count(*) from restaurant_bills where tenant_id is null;
--   select count(*) from restaurant_payments p
--   join restaurant_bills b on b.id = p.bill_id
--   where p.tenant_id is distinct from b.tenant_id;

create table if not exists public.restaurant_tenant_backfill_log (
  id bigserial primary key,
  table_name text not null,
  row_id text not null,
  tenant_id text not null,
  applied_at timestamptz not null default now(),
  rolled_back_at timestamptz
);

create or replace function public.restaurant_backfill_financial_tenants()
returns table(table_name text, updated integer)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ambiguous integer;
begin
  select count(*) into ambiguous from (
    select branch_id from public.restaurant_branch_tenants
    group by branch_id having count(distinct tenant_id) <> 1
  ) mapped;
  if ambiguous > 0 then raise exception 'tenant_map_ambiguous'; end if;

  select count(*) into ambiguous from public.restaurant_bills b
  where (
    b.tenant_id is null and not exists (
      select 1 from public.restaurant_branch_tenants m where m.branch_id = b.branch_id
    )
  ) or (
    b.tenant_id is not null and exists (
      select 1 from public.restaurant_branch_tenants m
      where m.branch_id = b.branch_id and m.tenant_id is distinct from b.tenant_id
    )
  );
  if ambiguous > 0 then raise exception 'tenant_bill_ambiguous'; end if;

  select count(*) into ambiguous from public.restaurant_payments p
  left join public.restaurant_bills b on b.id = p.bill_id
  where b.id is null or p.branch_id is distinct from b.branch_id
     or (p.tenant_id is not null and b.tenant_id is not null and p.tenant_id is distinct from b.tenant_id);
  if ambiguous > 0 then raise exception 'payment_bill_mismatch'; end if;

  insert into public.restaurant_tenant_backfill_log (table_name, row_id, tenant_id)
  select 'restaurant_bills', b.id, m.tenant_id
  from public.restaurant_bills b
  join public.restaurant_branch_tenants m on m.branch_id = b.branch_id
  where b.tenant_id is null;

  update public.restaurant_bills b
  set tenant_id = m.tenant_id
  from public.restaurant_branch_tenants m
  where b.tenant_id is null and b.branch_id = m.branch_id;

  insert into public.restaurant_tenant_backfill_log (table_name, row_id, tenant_id)
  select 'restaurant_payments', p.id::text, b.tenant_id
  from public.restaurant_payments p
  join public.restaurant_bills b on b.id = p.bill_id
  where p.tenant_id is null and b.tenant_id is not null;

  update public.restaurant_payments p
  set tenant_id = b.tenant_id
  from public.restaurant_bills b
  where p.bill_id = b.id and p.tenant_id is null and b.tenant_id is not null;

  insert into public.restaurant_tenant_backfill_log (table_name, row_id, tenant_id)
  select 'restaurant_adjustments', a.id::text, m.tenant_id
  from public.restaurant_adjustments a
  join public.restaurant_branch_tenants m on m.branch_id = a.branch_id
  where a.tenant_id is null;

  update public.restaurant_adjustments a
  set tenant_id = m.tenant_id
  from public.restaurant_branch_tenants m
  where a.tenant_id is null and a.branch_id = m.branch_id;

  insert into public.restaurant_tenant_backfill_log (table_name, row_id, tenant_id)
  select 'restaurant_audit_events', e.id::text, m.tenant_id
  from public.restaurant_audit_events e
  join public.restaurant_branch_tenants m on m.branch_id = e.branch_id
  where e.tenant_id is null;

  update public.restaurant_audit_events e
  set tenant_id = m.tenant_id
  from public.restaurant_branch_tenants m
  where e.tenant_id is null and e.branch_id = m.branch_id;

  select count(*) into ambiguous from public.restaurant_payments p
  join public.restaurant_bills b on b.id = p.bill_id
  where p.tenant_id is distinct from b.tenant_id;
  if ambiguous > 0 then raise exception 'payment_tenant_mismatch'; end if;

  return query
  select 'restaurant_bills'::text, count(*)::integer from public.restaurant_bills where tenant_id is not null
  union all
  select 'restaurant_payments'::text, count(*)::integer from public.restaurant_payments where tenant_id is not null;
end;
$function$;

revoke all on function public.restaurant_backfill_financial_tenants() from public;

select * from public.restaurant_backfill_financial_tenants();
