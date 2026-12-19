-- Phase 5 waiter drafts may remember the seat chosen on the open check.
-- Null means the whole table. Existing drafts are not rewritten.
-- This file does not insert stations and does not backfill channel_name.

alter table public.restaurant_waiter_drafts
  add column if not exists seat_number integer;
