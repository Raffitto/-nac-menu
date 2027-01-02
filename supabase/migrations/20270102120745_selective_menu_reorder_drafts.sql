-- Reorder-only selected change pipeline. Existing guest clients continue reading
-- canonical menu_items. Never publish/restore the entire branch as a side effect.
-- Separate receipts intentionally do not certify unrelated historical differences.
-- Apply only after isolated staging/RLS and guest read acceptance.

-- Existing guest ranking remains the default on every section; only selected
-- reorder publish atomically opts that exact section into canonical item order.
alter table public.sections add column guest_order_mode text not null default 'legacy'
  check (guest_order_mode in ('legacy','canonical'));

create schema if not exists nac_menu_reorder_private;
revoke all on schema nac_menu_reorder_private from public, anon, authenticated;
grant usage on schema nac_menu_reorder_private to authenticated;

create table nac_menu_reorder_private.drafts (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  section_id uuid not null,
  base_order uuid[] not null,
  base_display_order uuid[] not null,
  desired_order uuid[] not null,
  base_snapshot jsonb not null,
  base_guest_order_mode text not null check(base_guest_order_mode in ('legacy','canonical')),
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(branch_id,section_id)
);
create table nac_menu_reorder_private.receipts (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  actor_id uuid not null,
  idempotency_key text not null,
  draft_ids uuid[] not null,
  selected_changes jsonb not null,
  applied_count integer not null,
  created_at timestamptz not null default now(),
  unique(branch_id,idempotency_key)
);
alter table nac_menu_reorder_private.drafts enable row level security;
alter table nac_menu_reorder_private.receipts enable row level security;
revoke all on all tables in schema nac_menu_reorder_private from public, anon, authenticated;

-- No exposed table policies or grants. Only branch-checked functions access records.
create function nac_menu_reorder_private.authorize_branch(p_branch text)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare b text := public.nac_normalize_branch_id(p_branch);
begin
  if auth.uid() is null or b is null or not coalesce(public.nac_menu_can_edit_branch(b),false) then
    raise exception 'Menu reorder access denied' using errcode = '42501';
  end if;
  return b;
end;
$$;

-- Complete section closure, regardless of guest active/hidden state.
-- Deterministic tie-break; NULLs appear last as in PostgreSQL ascending order.
create function nac_menu_reorder_private.section_snapshot(b text,s uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'sort_order',i.sort_order,
    'legacy_name',case when sec.guest_order_mode='legacy' then i.name_en else null end)
    order by i.sort_order nulls last,i.id),'[]'::jsonb)
  from public.menu_items i join public.sections sec on sec.id=i.section_id and sec.branch_id=i.branch_id
  where i.branch_id=b and i.section_id=s;
$$;
create function nac_menu_reorder_private.snapshot_order(s jsonb)
returns uuid[] language sql immutable security invoker set search_path = '' as $$
  select coalesce(array_agg((v->>'id')::uuid order by ord),array[]::uuid[])
  from jsonb_array_elements(s) with ordinality as e(v,ord);
$$;
-- Exactly the locked legacy public presentation ranks; preserve canonical
-- raw order among all unranked/equally ranked placements, including hidden.
create function nac_menu_reorder_private.legacy_section_order(s jsonb)
returns uuid[] language sql immutable security invoker set search_path = '' as $$
 select coalesce(array_agg((v->>'id')::uuid order by
  case v->>'legacy_name'
   when 'Crushed Milk Chocolate Cookies' then 0
   when 'Churros, Burnt Milk' then 1
   when 'Speculoos French Toast' then 2
   when 'Strawberry Pistachio Pavlova' then 3
   when 'Ricotta Pancakes' then 4
   when 'Affogato' then 5
   else 50 end,ord),array[]::uuid[])
 from jsonb_array_elements(s) with ordinality as e(v,ord);
$$;

create function nac_menu_reorder_private.valid_ids(ids uuid[])
returns boolean language sql immutable security invoker set search_path = '' as $$
  select coalesce(array_ndims(ids)=1 and cardinality(ids)>0 and cardinality(ids)<=500
    and cardinality(ids)=(select count(distinct i) from unnest(ids) as i),false);
$$;
create function nac_menu_reorder_private.draft_json(d nac_menu_reorder_private.drafts)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select to_jsonb(d)-'base_snapshot'-'actor_id';
$$;

create function nac_menu_reorder_private.stage_menu_reorder(
  p_branch text,p_section_id uuid,p_item_ids uuid[],p_expected_order uuid[],
  p_expected_draft_id uuid default null,p_expected_guest_order_mode text default 'legacy'
) returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare b text := nac_menu_reorder_private.authorize_branch(p_branch);
  s jsonb; o uuid[]; display_o uuid[]; current_mode text; previous nac_menu_reorder_private.drafts%rowtype;
  saved nac_menu_reorder_private.drafts%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
  select guest_order_mode into current_mode from public.sections where id=p_section_id and branch_id=b;
  if not found then
    raise exception 'Section does not belong to permitted branch' using errcode='22023';
  end if;
  if p_expected_guest_order_mode is distinct from current_mode then
    raise exception 'Section presentation mode changed; refresh before staging' using errcode='40001';
  end if;
  s := nac_menu_reorder_private.section_snapshot(b,p_section_id);
  o := nac_menu_reorder_private.snapshot_order(s);
  display_o := case when current_mode='legacy' then nac_menu_reorder_private.legacy_section_order(s) else o end;
  if p_expected_order is distinct from o then
    raise exception 'Section order changed; refresh before staging' using errcode='40001';
  end if;
  if not nac_menu_reorder_private.valid_ids(p_item_ids)
     or cardinality(p_item_ids)<>cardinality(o)
     or not (p_item_ids @> o and o @> p_item_ids)
     or p_item_ids=display_o then
    raise exception 'Select a changed full-section permutation, including hidden placements' using errcode='22023';
  end if;
  select * into previous from nac_menu_reorder_private.drafts
    where branch_id=b and section_id=p_section_id for update;
  if previous.id is distinct from p_expected_draft_id then
    raise exception 'Reorder draft changed; refresh before replacing' using errcode='40001';
  end if;
  if previous.id is not null and (previous.base_guest_order_mode is distinct from current_mode or previous.base_snapshot is distinct from s) then
    raise exception 'Existing reorder draft is stale; discard and restage explicitly' using errcode='40001';
  end if;
  if previous.id is not null then
    delete from nac_menu_reorder_private.drafts where id=previous.id;
  end if;
  insert into nac_menu_reorder_private.drafts(branch_id,section_id,base_order,base_display_order,desired_order,base_snapshot,base_guest_order_mode,actor_id)
  values(b,p_section_id,o,display_o,p_item_ids,s,current_mode,auth.uid()) returning * into saved;
  return nac_menu_reorder_private.draft_json(saved);
end;
$$;

create function nac_menu_reorder_private.list_menu_reorder_drafts(p_branch text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b text := nac_menu_reorder_private.authorize_branch(p_branch);
begin
  return coalesce((select jsonb_agg(nac_menu_reorder_private.draft_json(d)
    order by d.updated_at,d.id) from nac_menu_reorder_private.drafts d where d.branch_id=b),'[]'::jsonb);
end;
$$;

create function nac_menu_reorder_private.publish_menu_reorder_drafts(
  p_branch text,p_draft_ids uuid[],p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare b text := nac_menu_reorder_private.authorize_branch(p_branch);
  ids uuid[]; d nac_menu_reorder_private.drafts%rowtype;
  r nac_menu_reorder_private.receipts%rowtype;
  selected jsonb := '[]'::jsonb; affected integer := 0; n integer;
  k text := btrim(p_idempotency_key);
begin
  if not nac_menu_reorder_private.valid_ids(p_draft_ids) or cardinality(p_draft_ids)>50 or k is null or length(k)<1 or length(k)>160 then
    raise exception 'Unique selected draft IDs and idempotency key required' using errcode='22023';
  end if;
  select array_agg(i order by i) into ids from unnest(p_draft_ids) as i;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
  select * into r from nac_menu_reorder_private.receipts where branch_id=b and idempotency_key=k;
  if found then
    if r.draft_ids is distinct from ids or r.actor_id is distinct from auth.uid() then
      raise exception 'Idempotency key does not match request' using errcode='22023';
    end if;
    return jsonb_build_object('ok',true,'receipt_id',r.id,'branch_id',b,'draft_ids',ids,
      'applied_count',r.applied_count,'idempotent',true);
  end if;
  -- Existing legacy clients can write live rows without advisory locks. Explicit
  -- short table locks serialize this bounded transaction with those writes, including inserts.
  lock table public.sections in share row exclusive mode;
  lock table public.menu_items in share row exclusive mode;
  if (select count(*) from nac_menu_reorder_private.drafts where branch_id=b and id=any(ids))<>cardinality(ids) then
    raise exception 'Selected reorder draft missing or changed; refresh' using errcode='40001';
  end if;
  -- Validate EVERY selection before any update. A stale dependency aborts all.
  for d in select * from nac_menu_reorder_private.drafts where branch_id=b and id=any(ids) order by section_id for update loop
    if not exists(select 1 from public.sections where id=d.section_id and branch_id=b)
      or (select guest_order_mode from public.sections where id=d.section_id and branch_id=b) is distinct from d.base_guest_order_mode
      or nac_menu_reorder_private.section_snapshot(b,d.section_id) is distinct from d.base_snapshot then
      raise exception 'Canonical section order changed; refresh before publishing' using errcode='40001';
    end if;
    if not nac_menu_reorder_private.valid_ids(d.desired_order)
      or cardinality(d.desired_order)<>cardinality(d.base_order)
      or not (d.desired_order @> d.base_order and d.base_order @> d.desired_order) then
      raise exception 'Invalid stored dependency closure' using errcode='22023';
    end if;
    selected := selected || jsonb_build_array(jsonb_build_object(
      'draft_id',d.id,'section_id',d.section_id,'base_order',d.base_order,'base_display_order',d.base_display_order,'desired_order',d.desired_order,
      'base_guest_order_mode',d.base_guest_order_mode,'guest_order_mode','canonical','base_snapshot',d.base_snapshot));
  end loop;
  for d in select * from nac_menu_reorder_private.drafts where branch_id=b and id=any(ids) order by section_id loop
    update public.menu_items i set sort_order=(v.ord-1)::integer
    from unnest(d.desired_order) with ordinality as v(item_id,ord)
    where i.id=v.item_id and i.branch_id=b and i.section_id=d.section_id
      and i.sort_order is distinct from (v.ord-1)::integer;
    get diagnostics n = row_count;
    affected := affected+n;
    if nac_menu_reorder_private.snapshot_order(nac_menu_reorder_private.section_snapshot(b,d.section_id))
       is distinct from d.desired_order then
      raise exception 'Selected reorder verification failed' using errcode='40001';
    end if;
    update public.sections set guest_order_mode='canonical' where id=d.section_id and branch_id=b and guest_order_mode<>'canonical';
  end loop;
  insert into nac_menu_reorder_private.receipts(branch_id,actor_id,idempotency_key,draft_ids,selected_changes,applied_count)
    values(b,auth.uid(),k,ids,selected,affected) returning * into r;
  delete from nac_menu_reorder_private.drafts where branch_id=b and id=any(ids);
  return jsonb_build_object('ok',true,'receipt_id',r.id,'branch_id',b,'draft_ids',ids,
    'applied_count',affected,'idempotent',false);
end;
$$;

create function nac_menu_reorder_private.discard_menu_reorder_drafts(p_branch text,p_draft_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare b text := nac_menu_reorder_private.authorize_branch(p_branch); n integer;
begin
  if not nac_menu_reorder_private.valid_ids(p_draft_ids) or cardinality(p_draft_ids)>50 then
    raise exception 'Unique selected reorder draft IDs required' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
  if (select count(*) from nac_menu_reorder_private.drafts where branch_id=b and id=any(p_draft_ids))<>cardinality(p_draft_ids) then
    raise exception 'Selected reorder draft missing or changed; refresh' using errcode='40001';
  end if;
  delete from nac_menu_reorder_private.drafts where branch_id=b and id=any(p_draft_ids);
  get diagnostics n = row_count;
  return jsonb_build_object('ok',true,'branch_id',b,'draft_ids',p_draft_ids,'discarded_count',n);
end;
$$;

revoke all on all functions in schema nac_menu_reorder_private from public, anon, authenticated;
grant execute on function nac_menu_reorder_private.stage_menu_reorder(text,uuid,uuid[],uuid[],uuid,text) to authenticated;
grant execute on function nac_menu_reorder_private.list_menu_reorder_drafts(text) to authenticated;
grant execute on function nac_menu_reorder_private.publish_menu_reorder_drafts(text,uuid[],text) to authenticated;
grant execute on function nac_menu_reorder_private.discard_menu_reorder_drafts(text,uuid[]) to authenticated;

-- Exposed functions are security invoker. Private definer functions authenticate
-- and authorize again, even when called directly; table grants remain revoked.
create function public.stage_menu_reorder(p_branch text,p_section_id uuid,p_item_ids uuid[],p_expected_order uuid[],
 p_expected_draft_id uuid default null,p_expected_guest_order_mode text default 'legacy')
returns jsonb language sql security invoker set search_path = '' as $$
 select nac_menu_reorder_private.stage_menu_reorder(p_branch,p_section_id,p_item_ids,p_expected_order,p_expected_draft_id,p_expected_guest_order_mode);
$$;
create function public.list_menu_reorder_drafts(p_branch text)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select nac_menu_reorder_private.list_menu_reorder_drafts(p_branch);
$$;
create function public.publish_menu_reorder_drafts(p_branch text,p_draft_ids uuid[],p_idempotency_key text)
returns jsonb language sql security invoker set search_path = '' as $$
 select nac_menu_reorder_private.publish_menu_reorder_drafts(p_branch,p_draft_ids,p_idempotency_key);
$$;
create function public.discard_menu_reorder_drafts(p_branch text,p_draft_ids uuid[])
returns jsonb language sql security invoker set search_path = '' as $$
 select nac_menu_reorder_private.discard_menu_reorder_drafts(p_branch,p_draft_ids);
$$;
revoke all on function public.stage_menu_reorder(text,uuid,uuid[],uuid[],uuid,text) from public,anon,authenticated;
revoke all on function public.list_menu_reorder_drafts(text) from public,anon,authenticated;
revoke all on function public.publish_menu_reorder_drafts(text,uuid[],text) from public,anon,authenticated;
revoke all on function public.discard_menu_reorder_drafts(text,uuid[]) from public,anon,authenticated;
grant execute on function public.stage_menu_reorder(text,uuid,uuid[],uuid[],uuid,text) to authenticated;
grant execute on function public.list_menu_reorder_drafts(text) to authenticated;
grant execute on function public.publish_menu_reorder_drafts(text,uuid[],text) to authenticated;
grant execute on function public.discard_menu_reorder_drafts(text,uuid[]) to authenticated;
