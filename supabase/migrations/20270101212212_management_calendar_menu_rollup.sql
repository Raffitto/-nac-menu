-- Management-only, read-only date-bound menu rollup.
-- This does not alter menu_events, public QR routing, refresh jobs, or any
-- existing grants/policies on menu_events_daily_rollup.
-- Validate on an isolated staging database before applying in production.

create schema if not exists nac_management_reporting_private;
revoke all on schema nac_management_reporting_private from public, anon, authenticated;
grant usage on schema nac_management_reporting_private to authenticated;

create or replace function nac_management_reporting_private.calendar_menu_rollup(
  p_branch text,
  p_start date,
  p_end date
)
returns table (
  day_key date,
  branch_id text,
  event_type text,
  session_ids bigint,
  event_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  -- Reuse the same active, permitted branch list as commerce_orders RLS.
  -- An authenticated session is not by itself permission for every branch.
  if auth.uid() is null
     or p_branch is null
     or not coalesce(p_branch = any(coalesce(public.inventory_sales_allowed_branches(), array[]::text[])), false) then
    raise exception 'Management report branch is not authorized' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start
     or p_end - p_start > 89
     or p_end > (current_timestamp at time zone 'Asia/Riyadh')::date then
    raise exception 'Select an inclusive calendar-date range of 1 to 90 days ending no later than today'
      using errcode = '22023';
  end if;

  -- Aggregates only; no raw sessions, staff or guest identifiers, no writes.
  return query
    select r.day_key, r.branch_id, r.event_type,
      sum(r.session_ids)::bigint, sum(r.event_count)::bigint
    from public.menu_events_daily_rollup r
    where r.branch_id = p_branch and r.day_key between p_start and p_end
    group by r.day_key, r.branch_id, r.event_type
    order by r.day_key, r.event_type;
end;
$function$;

revoke all on function nac_management_reporting_private.calendar_menu_rollup(text,date,date) from public, anon, authenticated;
grant execute on function nac_management_reporting_private.calendar_menu_rollup(text,date,date) to authenticated;

-- Expose an invoker wrapper, not an unrestricted SECURITY DEFINER endpoint.
create or replace function public.get_admin_menu_calendar_rollup(
  p_branch text,
  p_start date,
  p_end date
)
returns table (
  day_key date,
  branch_id text,
  event_type text,
  session_ids bigint,
  event_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from nac_management_reporting_private.calendar_menu_rollup(p_branch,p_start,p_end);
$function$;

revoke all on function public.get_admin_menu_calendar_rollup(text,date,date) from public, anon, authenticated;
grant execute on function public.get_admin_menu_calendar_rollup(text,date,date) to authenticated;
comment on function public.get_admin_menu_calendar_rollup(text,date,date) is
  'Read-only management reporting for a permitted branch, Riyadh calendar dates, max 90 days. Approximate distinct session slices, not 03:00 operational business days.';
