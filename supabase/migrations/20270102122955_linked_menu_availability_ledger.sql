-- Future explicit staff availability actions only. No backfill, auto-linking,
-- catalogue/content/reorder/publication writes, or guest-client contract change.
-- Apply only after isolated acceptance and approval. Existing guest readers
-- continue using canonical active / hidden_until / sold_out fields.
create schema if not exists nac_menu_availability_private;
revoke all on schema nac_menu_availability_private from public, anon, authenticated;
grant usage on schema nac_menu_availability_private to authenticated;

-- Record only rows changed by our linked hide. Independently inactive/staged
-- rows are never in this ledger. Prior timed hides survive group restoration.
create table nac_menu_availability_private.visibility_holds (
  branch_id text not null,
  identity_key text not null,
  item_id uuid not null,
  prior_active boolean,
  prior_hidden_until timestamptz,
  applied_active boolean,
  applied_hidden_until timestamptz,
  actor_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (branch_id,identity_key,item_id)
);
alter table nac_menu_availability_private.visibility_holds enable row level security;
revoke all on all tables in schema nac_menu_availability_private from public,anon,authenticated;

create function nac_menu_availability_private.authorize_branch(p_branch text)
returns text language plpgsql stable security invoker set search_path='' as $$
declare b text := public.nac_normalize_branch_id(p_branch);
begin
  if auth.uid() is null or b is null or not coalesce(public.nac_menu_can_edit_branch(b),false) then
    raise exception 'Menu availability access denied' using errcode='42501';
  end if;
  return b;
end;
$$;

-- Both the visibility operation and 86 are optional. They are independent;
-- changing sold_out does not write active/hidden_until, and vice versa.
-- The selected row's expected fields provide compare-and-swap protection.
create function nac_menu_availability_private.apply_menu_linked_availability(
  p_branch text,p_item_id uuid,p_expected_state jsonb,
  p_visibility_action text default null,p_hidden_until timestamptz default null,
  p_sold_out boolean default null
) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare
  b text := nac_menu_availability_private.authorize_branch(p_branch);
  selected public.menu_items%rowtype; member public.menu_items%rowtype;
  hold nac_menu_availability_private.visibility_holds%rowtype;
  identity text; member_ids uuid[]; original_active boolean; original_until timestamptz;
  next_active boolean; next_until timestamptz;
  visibility_changed integer := 0; sold_out_changed integer := 0; num integer;
  held_before integer; held_after integer;
begin
  if p_item_id is null or jsonb_typeof(p_expected_state) is distinct from 'object'
    or not coalesce(p_expected_state ?& array['placement_group_id','active','hidden_until','sold_out'],false)
    or (p_visibility_action is not null and p_visibility_action not in ('hide_group','hide_group_until','restore_group','show_placement'))
    or (p_visibility_action is null and p_sold_out is null)
    or (p_visibility_action='hide_group_until' and (p_hidden_until is null or p_hidden_until<=now()))
    or (p_hidden_until is not null and p_visibility_action is distinct from 'hide_group_until') then
      raise exception 'Explicit availability action and expected row state required' using errcode='22023';
  end if;
  -- Serialize with existing menu reorder/content/publication operations and
  -- legacy direct writes, including changes to group membership.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nac_menu_publish:'||b));
  lock table public.menu_items in share row exclusive mode;
  select * into selected from public.menu_items where id=p_item_id and branch_id=b;
  if not found then raise exception 'Menu placement is not in the permitted branch' using errcode='42501'; end if;
  if selected.placement_group_id is distinct from (p_expected_state->>'placement_group_id')::uuid
    or selected.active is distinct from (p_expected_state->>'active')::boolean
    or selected.hidden_until is distinct from (p_expected_state->>'hidden_until')::timestamptz
    or selected.sold_out is distinct from (p_expected_state->>'sold_out')::boolean then
    raise exception 'Menu availability changed; refresh before retrying' using errcode='40001';
  end if;
  identity := case when selected.placement_group_id is null then 'item:'||selected.id::text else 'group:'||selected.placement_group_id::text end;
  select array_agg(i.id order by i.id) into member_ids from public.menu_items i
    where i.branch_id=b and (i.id=p_item_id or (selected.placement_group_id is not null and i.placement_group_id=selected.placement_group_id));
  if coalesce(cardinality(member_ids),0)=0 or cardinality(member_ids)>500 then
    raise exception 'Invalid linked placement closure' using errcode='22023';
  end if;
  select count(*) into held_before from nac_menu_availability_private.visibility_holds h where h.branch_id=b and h.identity_key=identity;

  if p_visibility_action is not null and exists(
    select 1 from nac_menu_availability_private.visibility_holds h where h.branch_id=b and h.item_id=any(member_ids) and h.identity_key<>identity
  ) then raise exception 'Placement was relinked during a visibility hold; review before editing' using errcode='40001'; end if;

  -- A legacy write, removal, or relink while a hold exists is not safe to
  -- restore automatically. Do not guess. Abort before updating any row.
  if p_visibility_action is not null and exists(
    select 1 from nac_menu_availability_private.visibility_holds h
    left join public.menu_items i on i.id=h.item_id and i.branch_id=h.branch_id
    where h.branch_id=b and h.identity_key=identity and
      (i.id is null or not (i.id=any(member_ids)) or i.active is distinct from h.applied_active or i.hidden_until is distinct from h.applied_hidden_until)
  ) then raise exception 'Linked visibility hold changed; review placements before restoring or hiding' using errcode='40001'; end if;

  if p_visibility_action in ('hide_group','hide_group_until') then
    for member in select * from public.menu_items i where i.branch_id=b and i.id=any(member_ids) order by i.id loop
      select * into hold from nac_menu_availability_private.visibility_holds h
        where h.branch_id=b and h.identity_key=identity and h.item_id=member.id;
      if found then original_active:=hold.prior_active; original_until:=hold.prior_hidden_until;
      elsif member.active is distinct from false then original_active:=member.active; original_until:=member.hidden_until;
      else continue; -- independently inactive / staged placement: never claim it as ours
      end if;
      if p_visibility_action='hide_group' then
        next_active:=false; next_until:=member.hidden_until;
      else
        next_active:=original_active; next_until:=greatest(original_until,p_hidden_until);
      end if;
      if member.active is not distinct from next_active and member.hidden_until is not distinct from next_until then continue; end if;
      insert into nac_menu_availability_private.visibility_holds(branch_id,identity_key,item_id,prior_active,prior_hidden_until,applied_active,applied_hidden_until,actor_id)
      values(b,identity,member.id,original_active,original_until,next_active,next_until,auth.uid())
      on conflict(branch_id,identity_key,item_id) do update set applied_active=excluded.applied_active,
        applied_hidden_until=excluded.applied_hidden_until,actor_id=excluded.actor_id,updated_at=now();
      update public.menu_items i set active=next_active,hidden_until=next_until where i.branch_id=b and i.id=member.id;
      get diagnostics num=row_count;
      if num<>1 then raise exception 'Linked hide did not update the expected placement' using errcode='40001'; end if;
      visibility_changed:=visibility_changed+num;
    end loop;
  elsif p_visibility_action='restore_group' then
    -- Restore only the rows recorded in the hold, even when the clicked row
    -- is independently hidden. No ledger means no change, not global show.
    for hold in select * from nac_menu_availability_private.visibility_holds h where h.branch_id=b and h.identity_key=identity order by h.item_id loop
      update public.menu_items i set active=hold.prior_active,hidden_until=hold.prior_hidden_until where i.branch_id=b and i.id=hold.item_id;
      get diagnostics num=row_count;
      if num<>1 then raise exception 'Linked restore did not update the expected placement' using errcode='40001'; end if;
      visibility_changed:=visibility_changed+num;
    end loop;
    delete from nac_menu_availability_private.visibility_holds h where h.branch_id=b and h.identity_key=identity;
  elsif p_visibility_action='show_placement' then
    -- This is an explicit activation of ONE independent placement. It never
    -- implicitly restores a group or overrides an outstanding linked hold.
    if held_before>0 then raise exception 'Restore linked visibility before showing an independent placement' using errcode='40001'; end if;
    update public.menu_items i set active=true,hidden_until=null where i.branch_id=b and i.id=p_item_id
      and (i.active is distinct from true or i.hidden_until is not null);
    get diagnostics visibility_changed=row_count;
  end if;

  if p_sold_out is not null then
    update public.menu_items i set sold_out=p_sold_out where i.branch_id=b and i.id=any(member_ids)
      and i.sold_out is distinct from p_sold_out;
    get diagnostics sold_out_changed=row_count;
    if exists(select 1 from public.menu_items i where i.branch_id=b and i.id=any(member_ids) and i.sold_out is distinct from p_sold_out) then
      raise exception 'Linked 86 verification failed' using errcode='40001';
    end if;
  end if;
  select count(*) into held_after from nac_menu_availability_private.visibility_holds h where h.branch_id=b and h.identity_key=identity;
  return jsonb_build_object('ok',true,'branch_id',b,'item_id',p_item_id,'visibility_action',p_visibility_action,
    'visibility_changed_count',visibility_changed,'sold_out_changed_count',sold_out_changed,
    'member_count',cardinality(member_ids),'held_count',held_after);
end;
$$;

revoke all on all functions in schema nac_menu_availability_private from public,anon,authenticated;
grant execute on function nac_menu_availability_private.apply_menu_linked_availability(text,uuid,jsonb,text,timestamptz,boolean) to authenticated;
create function public.apply_menu_linked_availability(p_branch text,p_item_id uuid,p_expected_state jsonb,
  p_visibility_action text default null,p_hidden_until timestamptz default null,p_sold_out boolean default null)
returns jsonb language sql security invoker set search_path='' as $$
 select nac_menu_availability_private.apply_menu_linked_availability(p_branch,p_item_id,p_expected_state,p_visibility_action,p_hidden_until,p_sold_out);
$$;
revoke all on function public.apply_menu_linked_availability(text,uuid,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.apply_menu_linked_availability(text,uuid,jsonb,text,timestamptz,boolean) to authenticated;
