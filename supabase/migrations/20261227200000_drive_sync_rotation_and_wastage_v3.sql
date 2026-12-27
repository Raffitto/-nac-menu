-- Idempotent Drive scheduler rotation.
-- maxFolders=1 previously always selected cash_up (priority 0) and skipped
-- daily_logbook / wastage_v3. Staggered cron slots plus least-recently-synced
-- selection keep Cash Up, Logbook, and wastage_v3 from starving each other.
-- daily_logbook is capped at one file per run to stay under the Edge worker limit.

create or replace function public.invoke_nac_scheduled_drive_ingest()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $func$
begin
  perform public.invoke_nac_scheduled_drive_ingest_for(null, 1, 5);
end;
$func$;

create or replace function public.invoke_nac_scheduled_drive_ingest_for(
  p_report_type text,
  p_max_folders integer default 1,
  p_max_files integer default 5
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $func$
declare
  v_secret text;
  v_request_id bigint;
  v_report_types jsonb;
  v_max_files integer;
  v_body jsonb;
  v_url constant text := 'https://zeyhvjuraqnlbdycgrme.supabase.co/functions/v1/vault-drive-sync';
begin
  select decrypted_secret
    into v_secret
  from vault.decrypted_secrets
  where name = 'drive_scheduled_ingest_secret'
  order by created_at desc
  limit 1;

  if coalesce(v_secret, '') = '' then
    raise exception 'invoke_nac_scheduled_drive_ingest: vault secret drive_scheduled_ingest_secret missing';
  end if;

  if coalesce(p_report_type, '') = '' then
    v_report_types := jsonb_build_array('cash_up', 'daily_logbook', 'wastage_v3', 'google_review_tracking');
  else
    v_report_types := jsonb_build_array(p_report_type);
  end if;

  v_max_files := greatest(1, coalesce(p_max_files, 5));
  if p_report_type = 'daily_logbook' then
    v_max_files := 1;
  end if;

  v_body := jsonb_build_object(
    'action', 'scheduled_ingest',
    'maxFolders', greatest(1, coalesce(p_max_folders, 1)),
    'maxFilesPerRun', v_max_files,
    'reportTypes', v_report_types
  );

  if coalesce(p_report_type, '') <> '' then
    v_body := v_body || jsonb_build_object('reportType', p_report_type);
  end if;

  select net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := v_body,
    timeout_milliseconds := 55000
  )
  into v_request_id;

  if v_request_id is null then
    raise exception 'invoke_nac_scheduled_drive_ingest: pg_net did not accept the request';
  end if;

  insert into public.ask_nac_drive_scheduler_submissions (request_id, attempt, status)
  values (v_request_id, 1, 'submitted');
end;
$func$;

comment on function public.invoke_nac_scheduled_drive_ingest() is
  'Submits vault-drive-sync scheduled_ingest for cash_up, daily_logbook, wastage_v3, and google_review_tracking. Folder selection is least-recently-synced. Cron success means pg_net accepted the request.';

comment on function public.invoke_nac_scheduled_drive_ingest_for(text, integer, integer) is
  'Submits one scheduled Drive ingest slot. daily_logbook is capped at maxFilesPerRun=1.';

revoke all on function public.invoke_nac_scheduled_drive_ingest() from public;
revoke all on function public.invoke_nac_scheduled_drive_ingest() from authenticated;
revoke all on function public.invoke_nac_scheduled_drive_ingest() from anon;
grant execute on function public.invoke_nac_scheduled_drive_ingest() to postgres;

revoke all on function public.invoke_nac_scheduled_drive_ingest_for(text, integer, integer) from public;
revoke all on function public.invoke_nac_scheduled_drive_ingest_for(text, integer, integer) from authenticated;
revoke all on function public.invoke_nac_scheduled_drive_ingest_for(text, integer, integer) from anon;
grant execute on function public.invoke_nac_scheduled_drive_ingest_for(text, integer, integer) to postgres;

do $cron$
declare
  r record;
  v_job_id bigint;
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    raise notice 'cron.schedule unavailable; Drive ingest jobs not rescheduled.';
    return;
  end if;

  for r in
    select jobid from cron.job
    where jobname in (
      'nac_scheduled_drive_ingest',
      'nac_scheduled_drive_cash_up',
      'nac_scheduled_drive_logbook',
      'nac_scheduled_drive_wastage_v3',
      'nac_scheduled_drive_review_tracking'
    )
  loop
    perform cron.unschedule(r.jobid);
  end loop;

  select cron.schedule(
    'nac_scheduled_drive_cash_up',
    '0 0 * * *',
    $job$select public.invoke_nac_scheduled_drive_ingest_for('cash_up', 1, 5);$job$
  ) into v_job_id;

  select cron.schedule(
    'nac_scheduled_drive_logbook',
    '20 0 * * *',
    $job$select public.invoke_nac_scheduled_drive_ingest_for('daily_logbook', 1, 1);$job$
  ) into v_job_id;

  select cron.schedule(
    'nac_scheduled_drive_wastage_v3',
    '40 0 * * *',
    $job$select public.invoke_nac_scheduled_drive_ingest_for('wastage_v3', 1, 5);$job$
  ) into v_job_id;

  select cron.schedule(
    'nac_scheduled_drive_review_tracking',
    '0 1 * * *',
    $job$select public.invoke_nac_scheduled_drive_ingest_for('google_review_tracking', 1, 5);$job$
  ) into v_job_id;
end;
$cron$;
