-- Local demo only. Not a production migration.

alter table public.restaurant_order_items add column if not exists course text;
alter table public.restaurant_order_items add column if not exists course_source text;

create table if not exists public.restaurant_service_monitor (
  branch_id text primary key,
  enabled boolean not null default true,
  interval_seconds integer not null default 60 check (interval_seconds between 15 and 3600),
  baseline_at timestamptz,
  last_run_at timestamptz,
  last_error text,
  paused_at timestamptz,
  paused_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurant_turnover_settings (
  branch_id text primary key,
  auto_clean boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurant_turnover (
  id text primary key,
  branch_id text not null,
  session_id text not null,
  table_id text not null,
  phase text not null,
  departed_at timestamptz,
  cleaning_requested_at timestamptz,
  ready_at timestamptz,
  task_id text,
  unique (branch_id, session_id, table_id)
);

create table if not exists public.restaurant_checklist_templates (
  id text primary key,
  branch_id text not null,
  name text not null,
  kind text not null,
  duty text not null,
  active boolean not null default false,
  schedule_times text[] not null default '{}',
  escalate_seconds integer not null default 1800 check (escalate_seconds between 60 and 86400),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurant_checklist_template_items (
  id text primary key,
  template_id text not null,
  branch_id text not null,
  label text not null,
  sort integer not null default 0
);

create table if not exists public.restaurant_checklist_runs (
  id text primary key,
  branch_id text not null,
  template_id text not null,
  slot text not null,
  due_at timestamptz not null,
  status text not null default 'open',
  verified_by text,
  verified_at timestamptz,
  unique (branch_id, template_id, slot)
);

create table if not exists public.restaurant_checklist_responses (
  id text primary key,
  run_id text not null,
  branch_id text not null,
  item_id text not null,
  state text not null default 'pending',
  note text,
  evidence_ref text,
  completed_at timestamptz,
  completed_by text,
  unique (run_id, item_id)
);

create table if not exists public.restaurant_handovers (
  id text primary key,
  branch_id text not null,
  outgoing_email text not null,
  note text,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by text
);

create table if not exists public.restaurant_push_subscriptions (
  id text primary key,
  branch_id text not null,
  email text not null,
  endpoint text not null,
  p256dh text not null,
  auth_secret text not null,
  preferences jsonb not null default '{}',
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  expired_at timestamptz,
  unique (branch_id, endpoint)
);

create table if not exists public.restaurant_push_attempts (
  id text primary key,
  branch_id text not null,
  subscription_id text not null,
  dedupe_key text not null,
  status text not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (subscription_id, dedupe_key)
);

alter table public.restaurant_service_monitor enable row level security;
alter table public.restaurant_turnover_settings enable row level security;
alter table public.restaurant_turnover enable row level security;
alter table public.restaurant_checklist_templates enable row level security;
alter table public.restaurant_checklist_template_items enable row level security;
alter table public.restaurant_checklist_runs enable row level security;
alter table public.restaurant_checklist_responses enable row level security;
alter table public.restaurant_handovers enable row level security;
alter table public.restaurant_push_subscriptions enable row level security;
alter table public.restaurant_push_attempts enable row level security;

do $$
declare
  name text;
begin
  foreach name in array array[
    'restaurant_service_monitor',
    'restaurant_turnover_settings',
    'restaurant_turnover',
    'restaurant_checklist_templates',
    'restaurant_checklist_template_items',
    'restaurant_checklist_runs',
    'restaurant_checklist_responses',
    'restaurant_handovers',
    'restaurant_push_subscriptions',
    'restaurant_push_attempts'
  ]
  loop
    execute format('drop policy if exists %I_branch on public.%I', name, name);
    execute format(
      'create policy %I_branch on public.%I for all to nac_restaurant_api using (branch_id = current_setting(''nac.branch'', true)) with check (branch_id = current_setting(''nac.branch'', true))',
      name, name
    );
    execute format('grant select, insert, update on public.%I to nac_restaurant_api', name);
  end loop;
end $$;

grant update (course, course_source) on public.restaurant_order_items to nac_restaurant_api;
