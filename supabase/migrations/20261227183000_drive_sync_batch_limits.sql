-- Idempotent Drive sync batch hardening.
-- Scheduled ingest processes one priority folder and at most five files per run
-- so Cashup and Logbook cannot exhaust the Edge Function worker together.
-- Stuck running/queued sync rows older than 5 minutes are reconciled to partial.

create or replace function public.invoke_nac_scheduled_drive_ingest()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $func$
declare
  v_secret text;
  v_request_id bigint;
  v_body constant jsonb := jsonb_build_object(
    'action', 'scheduled_ingest',
    'maxFolders', 1,
    'maxFilesPerRun', 5,
    'reportTypes', jsonb_build_array('cash_up', 'daily_logbook')
  );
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
  'Submits vault-drive-sync scheduled_ingest with maxFolders=1 and maxFilesPerRun=5. Cron success means the request was accepted by pg_net, not that Cash Up or Logbook rows were published.';

update public.ask_nac_drive_sync_runs
set
  status = 'partial',
  runtime_stage = 'stale_run_reconciled',
  finished_at = coalesce(finished_at, now())
where status in ('running', 'queued')
  and coalesce(started_at, created_at) < now() - interval '5 minutes';
