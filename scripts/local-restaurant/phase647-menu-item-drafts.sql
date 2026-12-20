-- Staging menu drafts. Guest reads stay on public.menu_items.
-- A draft row is visible only to a menu editor for that branch.
-- Apply on nac-os-staging only. Do not apply to production.

create table if not exists public.menu_item_drafts (
  item_id uuid primary key references public.menu_items(id) on delete cascade,
  branch_id text not null,
  payload jsonb not null default '{}'::jsonb,
  allergen_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.menu_item_drafts enable row level security;

revoke all on public.menu_item_drafts from anon, public;
grant select, insert, update, delete on public.menu_item_drafts to authenticated;

drop policy if exists menu_item_drafts_editor on public.menu_item_drafts;
create policy menu_item_drafts_editor on public.menu_item_drafts
  for all to authenticated
  using (public.nac_menu_can_edit_branch(branch_id))
  with check (public.nac_menu_can_edit_branch(branch_id));
