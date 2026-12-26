-- The client sends qr_scan, copy_review, and google_redirect.
-- The table created by unified_restaurant_intelligence.sql allows a shorter
-- list and rejects qr_scan. This replaces that check with the union of the
-- installed values and the client values. Existing valid rows stay valid.
-- This file does not apply a standalone review policy script.

do $$
declare
  r record;
begin
  if to_regclass('public.review_events') is null then
    return;
  end if;
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'review_events'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%event_type%'
  loop
    execute format('alter table public.review_events drop constraint %I', r.conname);
  end loop;
  alter table public.review_events
    add constraint review_events_event_type_check check (
      event_type in (
        'qr_scan',
        'review_page_open',
        'review_open',
        'review_generate',
        'review_regenerate',
        'review_copy',
        'copy_review',
        'review_google_click',
        'google_redirect',
        'review_language_change'
      )
    );
end $$;
