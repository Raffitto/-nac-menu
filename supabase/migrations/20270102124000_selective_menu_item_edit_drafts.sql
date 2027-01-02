-- Private field-only item edits. Never update guest rows until exact selected publish.
-- Depends on the preceding selective reorder migration's private authorization helper.
create table nac_menu_reorder_private.item_edit_drafts (
 id uuid primary key default gen_random_uuid(),
 branch_id text not null, item_id uuid not null, group_key text not null,
 scope text not null check(scope in ('placement','linked')), scope_key text not null,
 placement_ids uuid[] not null, changes jsonb not null, base_values jsonb not null,
 actor_id uuid not null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(branch_id,scope_key)
);
create table nac_menu_reorder_private.item_edit_receipts (
 id uuid primary key default gen_random_uuid(), branch_id text not null,
 actor_id uuid not null, idempotency_key text not null, draft_ids uuid[] not null,
 selected_changes jsonb not null, applied_count integer not null,
 created_at timestamptz not null default now(),unique(branch_id,idempotency_key)
);
alter table nac_menu_reorder_private.item_edit_drafts enable row level security;
alter table nac_menu_reorder_private.item_edit_receipts enable row level security;
revoke all on nac_menu_reorder_private.item_edit_drafts,nac_menu_reorder_private.item_edit_receipts from public,anon,authenticated;

create function nac_menu_reorder_private.valid_item_changes(c jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare k text; v jsonb;
begin
 if c is null or jsonb_typeof(c)<>'object' or c='{}'::jsonb then return false; end if;
 for k,v in select key,value from jsonb_each(c) loop
  if k in ('name_en','name_ar','price') then
   if jsonb_typeof(v)<>'string' or length(btrim(v#>>'{}'))=0 or length(v#>>'{}')>500 then return false; end if;
  elsif k in ('desc_en','desc_ar','calories') then
   if jsonb_typeof(v) not in ('string','null') or length(v#>>'{}')>10000 then return false; end if;
  elsif k in ('vegetarian','vegan','featured','new_item') then
   if jsonb_typeof(v) not in ('boolean','null') then return false; end if;
  else return false;
  end if;
 end loop;
 return true;
end;$$;

create function nac_menu_reorder_private.item_group_key(b text,i uuid)
returns text language sql stable security invoker set search_path='' as $$
 select case when m.placement_group_id is null then 'i:'||m.id::text
  else 'g:'||m.placement_group_id::text end from public.menu_items m where m.id=i and m.branch_id=b;
$$;

create function nac_menu_reorder_private.item_snapshot(b text,g text,c jsonb,i uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(m.id::text,
   (select jsonb_object_agg(k,to_jsonb(m)->k) from jsonb_object_keys(c) k)),'{}'::jsonb)
 from public.menu_items m
 where m.branch_id=b and (case when m.placement_group_id is null then 'i:'||m.id::text
  else 'g:'||m.placement_group_id::text end)=g and (i is null or m.id=i);
$$;
create function nac_menu_reorder_private.item_snapshot_ids(s jsonb)
returns uuid[] language sql immutable security invoker set search_path='' as $$
 select coalesce(array_agg(k::uuid order by k::uuid),array[]::uuid[]) from jsonb_object_keys(s) k;
$$;
create function nac_menu_reorder_private.item_draft_json(d nac_menu_reorder_private.item_edit_drafts)
returns jsonb language sql stable security invoker set search_path='' as $$
 select to_jsonb(d)-'actor_id'-'group_key'-'scope_key';
$$;

create function nac_menu_reorder_private.stage_menu_item_edit(p_branch text,p_item_id uuid,p_changes jsonb,p_expected_values jsonb,p_expected_draft_id uuid default null,p_scope text default 'placement')
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare b text:=nac_menu_reorder_private.authorize_branch(p_branch);
 g text;sk text;s jsonb;ids uuid[];
 previous nac_menu_reorder_private.item_edit_drafts%rowtype;
 saved nac_menu_reorder_private.item_edit_drafts%rowtype;
begin
 if p_scope is null or p_scope not in ('placement','linked') then
  raise exception 'Explicit item edit scope required' using errcode='22023'; end if;
 if not nac_menu_reorder_private.valid_item_changes(p_changes) then
  raise exception 'Unsupported or invalid item fields' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
 g:=nac_menu_reorder_private.item_group_key(b,p_item_id);
 if g is null then raise exception 'Item does not belong to permitted branch' using errcode='22023'; end if;
 sk:=case when p_scope='placement' then 'placement:'||p_item_id::text else 'linked:'||g end;
 s:=nac_menu_reorder_private.item_snapshot(b,g,p_changes,case when p_scope='placement' then p_item_id else null end);
 ids:=nac_menu_reorder_private.item_snapshot_ids(s);
 if not nac_menu_reorder_private.valid_ids(ids) or p_expected_values is distinct from s then
  raise exception 'Linked placements or selected values changed; refresh' using errcode='40001'; end if;
 if not exists(select 1 from jsonb_each(s) v where v.value is distinct from p_changes) then
  raise exception 'No changed fields; discard the existing draft to undo' using errcode='22023'; end if;
 if exists(select 1 from nac_menu_reorder_private.item_edit_drafts where branch_id=b and scope_key<>sk and placement_ids&&ids) then
  raise exception 'An overlapping item draft already exists; discard it before changing scope' using errcode='40001'; end if;
 select * into previous from nac_menu_reorder_private.item_edit_drafts where branch_id=b and scope_key=sk for update;
 if previous.id is distinct from p_expected_draft_id then
  raise exception 'Item draft changed; refresh before replacing' using errcode='40001'; end if;
 -- An existing stale draft cannot be silently rebased by a different edit.
 if previous.id is not null and (previous.group_key is distinct from g or previous.base_values is distinct from nac_menu_reorder_private.item_snapshot(b,g,previous.changes,case when previous.scope='placement' then previous.item_id else null end)) then
  raise exception 'Existing item draft is stale; discard and restage explicitly' using errcode='40001'; end if;
 if previous.id is not null then delete from nac_menu_reorder_private.item_edit_drafts where id=previous.id; end if;
 insert into nac_menu_reorder_private.item_edit_drafts(branch_id,item_id,group_key,scope,scope_key,placement_ids,changes,base_values,actor_id)
 values(b,p_item_id,g,p_scope,sk,ids,p_changes,s,auth.uid()) returning * into saved;
 return nac_menu_reorder_private.item_draft_json(saved);
end;$$;

create function nac_menu_reorder_private.list_menu_item_edit_drafts(p_branch text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b text:=nac_menu_reorder_private.authorize_branch(p_branch);
begin
 return coalesce((select jsonb_agg(nac_menu_reorder_private.item_draft_json(d) order by d.updated_at,d.id)
  from nac_menu_reorder_private.item_edit_drafts d where d.branch_id=b),'[]'::jsonb);
end;$$;

create function nac_menu_reorder_private.publish_menu_item_edit_drafts(p_branch text,p_draft_ids uuid[],p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare b text:=nac_menu_reorder_private.authorize_branch(p_branch);
 ids uuid[];d nac_menu_reorder_private.item_edit_drafts%rowtype;
 r nac_menu_reorder_private.item_edit_receipts%rowtype;
 selected jsonb:='[]'::jsonb; affected integer:=0;n integer; k text:=btrim(p_idempotency_key); s jsonb;
begin
 if not nac_menu_reorder_private.valid_ids(p_draft_ids) or cardinality(p_draft_ids)>50 or k is null or length(k)<1 or length(k)>160 then
  raise exception 'Unique selected draft IDs and idempotency key required' using errcode='22023'; end if;
 select array_agg(i order by i) into ids from unnest(p_draft_ids) i;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
 select * into r from nac_menu_reorder_private.item_edit_receipts where branch_id=b and idempotency_key=k;
 if found then
  if r.draft_ids is distinct from ids or r.actor_id is distinct from auth.uid() then
   raise exception 'Idempotency key does not match request' using errcode='22023'; end if;
  return jsonb_build_object('ok',true,'receipt_id',r.id,'branch_id',b,'draft_ids',ids,'applied_count',r.applied_count,'idempotent',true);
 end if;
 lock table public.menu_items in share row exclusive mode;
 if (select count(*) from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(ids))<>cardinality(ids) then
  raise exception 'Selected item draft missing or changed; refresh' using errcode='40001'; end if;
 for d in select * from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(ids) order by group_key for update loop
  if not nac_menu_reorder_private.valid_item_changes(d.changes) or
   nac_menu_reorder_private.item_group_key(b,d.item_id) is distinct from d.group_key or
   nac_menu_reorder_private.item_snapshot(b,d.group_key,d.changes,case when d.scope='placement' then d.item_id else null end) is distinct from d.base_values then
   raise exception 'Linked placements or selected fields changed; refresh' using errcode='40001'; end if;
  selected:=selected||jsonb_build_array(nac_menu_reorder_private.item_draft_json(d));
 end loop;
 for d in select * from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(ids) order by group_key loop
  update public.menu_items m set
   name_en=case when d.changes?'name_en' then d.changes->>'name_en' else m.name_en end,
   name_ar=case when d.changes?'name_ar' then d.changes->>'name_ar' else m.name_ar end,
   desc_en=case when d.changes?'desc_en' then d.changes->>'desc_en' else m.desc_en end,
   desc_ar=case when d.changes?'desc_ar' then d.changes->>'desc_ar' else m.desc_ar end,
   price=case when d.changes?'price' then d.changes->>'price' else m.price end,
   calories=case when d.changes?'calories' then d.changes->>'calories' else m.calories end,
   vegetarian=case when d.changes?'vegetarian' then (d.changes->>'vegetarian')::boolean else m.vegetarian end,
   vegan=case when d.changes?'vegan' then (d.changes->>'vegan')::boolean else m.vegan end,
   featured=case when d.changes?'featured' then (d.changes->>'featured')::boolean else m.featured end,
   new_item=case when d.changes?'new_item' then (d.changes->>'new_item')::boolean else m.new_item end
  where m.branch_id=b and m.id=any(d.placement_ids) and (d.base_values->m.id::text) is distinct from d.changes;
  get diagnostics n=row_count;
  affected:=affected+n;
  s:=nac_menu_reorder_private.item_snapshot(b,d.group_key,d.changes,case when d.scope='placement' then d.item_id else null end);
  if nac_menu_reorder_private.item_snapshot_ids(s) is distinct from d.placement_ids or exists(select 1 from jsonb_each(s) v where v.value is distinct from d.changes) then
   raise exception 'Selected item edit verification failed' using errcode='40001'; end if;
 end loop;
 insert into nac_menu_reorder_private.item_edit_receipts(branch_id,actor_id,idempotency_key,draft_ids,selected_changes,applied_count)
 values(b,auth.uid(),k,ids,selected,affected) returning * into r;
 delete from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(ids);
 return jsonb_build_object('ok',true,'receipt_id',r.id,'branch_id',b,'draft_ids',ids,'applied_count',affected,'idempotent',false);
end;$$;

create function nac_menu_reorder_private.discard_menu_item_edit_drafts(p_branch text,p_draft_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare b text:=nac_menu_reorder_private.authorize_branch(p_branch);n integer;
begin
 if not nac_menu_reorder_private.valid_ids(p_draft_ids) or cardinality(p_draft_ids)>50 then
  raise exception 'Unique selected item draft IDs required' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
 if (select count(*) from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(p_draft_ids))<>cardinality(p_draft_ids) then
  raise exception 'Selected item draft missing or changed; refresh' using errcode='40001'; end if;
 delete from nac_menu_reorder_private.item_edit_drafts where branch_id=b and id=any(p_draft_ids);
 get diagnostics n=row_count;
 return jsonb_build_object('ok',true,'branch_id',b,'draft_ids',p_draft_ids,'discarded_count',n);
end;$$;

revoke all on function nac_menu_reorder_private.valid_item_changes(jsonb),nac_menu_reorder_private.item_group_key(text,uuid),nac_menu_reorder_private.item_snapshot(text,text,jsonb,uuid),nac_menu_reorder_private.item_snapshot_ids(jsonb),nac_menu_reorder_private.item_draft_json(nac_menu_reorder_private.item_edit_drafts),nac_menu_reorder_private.stage_menu_item_edit(text,uuid,jsonb,jsonb,uuid,text),nac_menu_reorder_private.list_menu_item_edit_drafts(text),nac_menu_reorder_private.publish_menu_item_edit_drafts(text,uuid[],text),nac_menu_reorder_private.discard_menu_item_edit_drafts(text,uuid[]) from public,anon,authenticated;
grant execute on function nac_menu_reorder_private.stage_menu_item_edit(text,uuid,jsonb,jsonb,uuid,text),nac_menu_reorder_private.list_menu_item_edit_drafts(text),nac_menu_reorder_private.publish_menu_item_edit_drafts(text,uuid[],text),nac_menu_reorder_private.discard_menu_item_edit_drafts(text,uuid[]) to authenticated;

create function public.stage_menu_item_edit(p_branch text,p_item_id uuid,p_changes jsonb,p_expected_values jsonb,p_expected_draft_id uuid default null,p_scope text default 'placement')
returns jsonb language sql security invoker set search_path='' as $$
 select nac_menu_reorder_private.stage_menu_item_edit(p_branch,p_item_id,p_changes,p_expected_values,p_expected_draft_id,p_scope);
$$;
create function public.list_menu_item_edit_drafts(p_branch text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select nac_menu_reorder_private.list_menu_item_edit_drafts(p_branch);
$$;
create function public.publish_menu_item_edit_drafts(p_branch text,p_draft_ids uuid[],p_idempotency_key text)
returns jsonb language sql security invoker set search_path='' as $$
 select nac_menu_reorder_private.publish_menu_item_edit_drafts(p_branch,p_draft_ids,p_idempotency_key);
$$;
create function public.discard_menu_item_edit_drafts(p_branch text,p_draft_ids uuid[])
returns jsonb language sql security invoker set search_path='' as $$
 select nac_menu_reorder_private.discard_menu_item_edit_drafts(p_branch,p_draft_ids);
$$;
revoke all on function public.stage_menu_item_edit(text,uuid,jsonb,jsonb,uuid,text),public.list_menu_item_edit_drafts(text),public.publish_menu_item_edit_drafts(text,uuid[],text),public.discard_menu_item_edit_drafts(text,uuid[]) from public,anon,authenticated;
grant execute on function public.stage_menu_item_edit(text,uuid,jsonb,jsonb,uuid,text),public.list_menu_item_edit_drafts(text),public.publish_menu_item_edit_drafts(text,uuid[],text),public.discard_menu_item_edit_drafts(text,uuid[]) to authenticated;
