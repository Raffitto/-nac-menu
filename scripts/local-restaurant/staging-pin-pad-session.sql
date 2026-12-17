-- Staging only. Idempotent pin lookup plus one-statement PIN pad login.
-- The app role cannot alter these objects. Apply with a privileged staging session.

alter table public.restaurant_service_pins
  add column if not exists pin_lookup text;

create unique index if not exists restaurant_service_pins_pin_lookup_branch
  on public.restaurant_service_pins (branch_id, pin_lookup)
  where revoked_at is null and pin_lookup is not null;

create or replace function public.restaurant_accept_pin_pad(
  p_device_hash text,
  p_lookup text,
  p_token_hash text,
  p_expires timestamptz,
  p_device_key text
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_branch text;
  v_attempts integer;
  v_pin public.restaurant_service_pins;
begin
  select d.branch_id into v_branch
  from public.restaurant_service_devices d
  where d.secret_hash = p_device_hash
    and d.revoked_at is null
  limit 1;
  if v_branch is null then
    return jsonb_build_object('ok', false, 'reason', 'device_forbidden');
  end if;

  select count(*)::integer into v_attempts
  from public.restaurant_auth_audit a
  where a.branch_id = v_branch
    and a.employee_id = p_device_key
    and a.event = 'pin_rejected'
    and a.created_at > now() - interval '15 minutes';
  if v_attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'pin_locked');
  end if;

  select * into v_pin
  from public.restaurant_service_pins p
  where p.branch_id = v_branch
    and p.pin_lookup = p_lookup
    and p.revoked_at is null
  limit 1;
  if v_pin.employee_id is null then
    insert into public.restaurant_auth_audit (branch_id, employee_id, event)
    values (v_branch, p_device_key, 'pin_rejected');
    return jsonb_build_object(
      'ok', false,
      'reason', case when v_attempts + 1 >= 5 then 'pin_locked' else 'pin_rejected' end
    );
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'pin_locked');
  end if;

  update public.restaurant_service_pins
    set failed_attempts = 0, locked_until = null
    where employee_id = v_pin.employee_id;

  insert into public.restaurant_service_sessions (
    token_hash, employee_id, branch_id, role, audience, mfa_verified, expires_at, tenant_id
  ) values (
    p_token_hash, v_pin.employee_id, v_branch, v_pin.role, 'service', false, p_expires, v_pin.tenant_id
  );

  insert into public.restaurant_auth_audit (branch_id, employee_id, event)
  values (v_branch, v_pin.employee_id, 'pin_accepted');

  return jsonb_build_object(
    'ok', true,
    'role', v_pin.role,
    'employeeId', v_pin.employee_id,
    'branchId', v_branch,
    'tenantId', v_pin.tenant_id,
    'expiresAt', p_expires
  );
end;
$function$;

revoke all on function public.restaurant_accept_pin_pad(text, text, text, timestamptz, text) from public;
grant execute on function public.restaurant_accept_pin_pad(text, text, text, timestamptz, text) to nac_restaurant_api;

-- Orange catalogue item deducts a 250 ml glass of NAC-Orange Juice, not soaked oats.
update public.restaurant_recipe_snapshots
set version_id = 'sk-1236',
    approved = true,
    document = (
      select jsonb_build_object(
        'name', 'Orange',
        'sku', 'sk-1236',
        'catalogueItemId', '2531503a-c456-42cf-817e-0a3e7e1e9826',
        'versionId', 'sk-1236',
        'approved', true,
        'consumptionSource', 'nac_khobar_staging',
        'lines', jsonb_build_array(
          jsonb_build_object(
            'ingredientId', element->>'ingredientId',
            'name', element->>'name',
            'sku', 'sk-1236',
            'quantity', '0.25',
            'unit', 'L',
            'yieldPercent', 100
          )
        )
      )
      from jsonb_array_elements(restaurant_recipe_snapshots.document->'lines') as element
      where element->>'sku' = 'sk-1236'
      limit 1
    )
where branch_id = 'khobar'
  and catalogue_item_id = '2531503a-c456-42cf-817e-0a3e7e1e9826'
  and id = 'menu-orange-oats'
  and exists (
    select 1
    from jsonb_array_elements(document->'lines') as element
    where element->>'sku' = 'sk-1236'
  );

update public.restaurant_recipe_snapshots
set approved = false
where branch_id = 'khobar'
  and catalogue_item_id = '2531503a-c456-42cf-817e-0a3e7e1e9826'
  and id <> 'menu-orange-oats'
  and approved = true;
