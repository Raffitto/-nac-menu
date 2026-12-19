-- Local tenant ownership for financial rows. Not a production migration.
-- Existing rows keep a null tenant_id and stay visible to their branch.
-- A client-supplied tenant that disagrees with the branch map is rejected.

alter table public.restaurant_bills add column if not exists tenant_id text;
alter table public.restaurant_payments add column if not exists tenant_id text;
alter table public.restaurant_adjustments add column if not exists tenant_id text;
alter table public.restaurant_drawer_entries add column if not exists tenant_id text;
alter table public.restaurant_audit_events add column if not exists tenant_id text;

create or replace function public.restaurant_stamp_financial_tenant()
returns trigger
language plpgsql
as $function$
declare
  mapped text;
begin
  select tenant_id into mapped
  from public.restaurant_branch_tenants
  where branch_id = new.branch_id;
  if mapped is not null and new.tenant_id is not null and new.tenant_id is distinct from mapped then
    raise exception 'tenant_forbidden';
  end if;
  if new.tenant_id is null then
    new.tenant_id := mapped;
  end if;
  return new;
end;
$function$;

drop trigger if exists restaurant_bills_stamp_tenant on public.restaurant_bills;
create trigger restaurant_bills_stamp_tenant
  before insert on public.restaurant_bills
  for each row execute function public.restaurant_stamp_financial_tenant();

drop trigger if exists restaurant_payments_stamp_tenant on public.restaurant_payments;
create trigger restaurant_payments_stamp_tenant
  before insert on public.restaurant_payments
  for each row execute function public.restaurant_stamp_financial_tenant();

drop trigger if exists restaurant_adjustments_stamp_tenant on public.restaurant_adjustments;
create trigger restaurant_adjustments_stamp_tenant
  before insert on public.restaurant_adjustments
  for each row execute function public.restaurant_stamp_financial_tenant();

drop trigger if exists restaurant_drawer_stamp_tenant on public.restaurant_drawer_entries;
create trigger restaurant_drawer_stamp_tenant
  before insert on public.restaurant_drawer_entries
  for each row execute function public.restaurant_stamp_financial_tenant();

drop trigger if exists restaurant_audit_stamp_tenant on public.restaurant_audit_events;
create trigger restaurant_audit_stamp_tenant
  before insert on public.restaurant_audit_events
  for each row execute function public.restaurant_stamp_financial_tenant();

drop policy if exists restaurant_api_read on public.restaurant_bills;
create policy restaurant_api_read on public.restaurant_bills
  for select to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_api_read on public.restaurant_payments;
create policy restaurant_api_read on public.restaurant_payments
  for select to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_api_read on public.restaurant_adjustments;
create policy restaurant_api_read on public.restaurant_adjustments
  for select to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_api_read on public.restaurant_audit_events;
create policy restaurant_api_read on public.restaurant_audit_events
  for select to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );

drop policy if exists restaurant_drawer_branch on public.restaurant_drawer_entries;
create policy restaurant_drawer_branch on public.restaurant_drawer_entries
  for all to nac_restaurant_api
  using (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  )
  with check (
    branch_id = current_setting('nac.branch', true)
    and (tenant_id is null or tenant_id = current_setting('nac.tenant', true))
  );
