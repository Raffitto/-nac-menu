-- Local Khobar service-day boundary. Not a hosted migration.
-- Owner-approved rule: the Khobar business day starts at 06:00 Asia/Riyadh.
-- Historical reservation service dates are not rewritten.
-- Riyadh, Jeddah, and Hettin are not configured here.

insert into public.restaurant_branch_settings (branch_id, key, value)
values ('khobar', 'service_day_boundary', '{"start":"06:00"}'::jsonb)
on conflict (branch_id, key) do update
  set value = excluded.value,
      updated_at = now()
  where public.restaurant_branch_settings.value is distinct from excluded.value;
