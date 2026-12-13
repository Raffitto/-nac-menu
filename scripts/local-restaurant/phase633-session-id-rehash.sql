-- Rehash every submitted session id with the row branch, including a value
-- that is already 64 hex. Does not rewrite phase632. A client cannot choose
-- the stored identifier. The analytics feed drops session-id fields from
-- metadata and leaves the rest of an authorized branch's metadata.

create extension if not exists pgcrypto;

create or replace function public.menu_events_guest_row()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch text;
begin
  if current_user = 'anon' then
    new.branch_id := 'khobar';
    new.metadata := null;
    new.employee_role := null;
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  if coalesce(trim(new.session_id), '') = '' then
    new.session_id := null;
  else
    new.session_id := encode(digest(v_branch || ':' || trim(new.session_id), 'sha256'), 'hex');
  end if;
  return new;
end;
$$;

revoke all on function public.menu_events_guest_row() from public;

create or replace function public.review_session_links_guard()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch text;
begin
  if current_user = 'anon' then
    new.branch_id := 'khobar';
  end if;
  v_branch := coalesce(public.nac_normalize_branch_id(new.branch_id), 'unknown');
  new.branch_id := v_branch;
  if coalesce(trim(new.menu_session_id), '') = '' then
    new.menu_session_id := null;
  else
    new.menu_session_id := encode(digest(v_branch || ':' || trim(new.menu_session_id), 'sha256'), 'hex');
  end if;
  return new;
end;
$$;

revoke all on function public.review_session_links_guard() from public;

create or replace function public.menu_analytics_feed_metadata(p_metadata jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then p_metadata
    else p_metadata
      - 'session_id'
      - 'menu_session_id'
      - 'sessionId'
      - 'guest_session_id'
      - 'raw_session_id'
      - 'linked_session_id'
  end;
$$;

revoke all on function public.menu_analytics_feed_metadata(jsonb) from public;

create or replace function public.get_session_analytics_feed(
  p_branch text default null,
  p_hours int default 24,
  p_limit int default 45
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch text := public.menu_analytics_caller_branch(p_branch);
  v_body jsonb;
begin
  if to_regprocedure('public.get_session_analytics_feed_unscoped(text, integer, integer)') is not null then
    v_body := public.get_session_analytics_feed_unscoped(v_branch, p_hours, p_limit);
  else
    v_body := coalesce((
      select jsonb_agg(row_to_json(f)::jsonb order by f.created_at desc)
      from (
        select id, created_at, event_type, language, category_id, item_name_en, item_name_ar,
          search_query, add_on_name, branch_id, metadata, employee_role
        from public.menu_events
        where branch_id = v_branch
        order by created_at desc
        limit least(greatest(coalesce(p_limit, 45), 1), 50)
      ) f
    ), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(
      case
        when jsonb_typeof(elem -> 'metadata') = 'object'
          then jsonb_set(elem, '{metadata}', public.menu_analytics_feed_metadata(elem -> 'metadata'), true)
        else elem
      end
      order by elem ->> 'created_at' desc
    )
    from jsonb_array_elements(coalesce(v_body, '[]'::jsonb)) elem
  ), '[]'::jsonb);
end;
$$;

do $$
begin
  if to_regrole('anon') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to anon';
    execute 'grant execute on function public.review_session_links_guard() to anon';
  end if;
  if to_regrole('authenticated') is not null then
    execute 'grant execute on function public.menu_events_guest_row() to authenticated';
    execute 'grant execute on function public.review_session_links_guard() to authenticated';
    execute 'grant execute on function public.get_session_analytics_feed(text, integer, integer) to authenticated';
  end if;
  execute 'revoke all on function public.get_session_analytics_feed(text, integer, integer) from public';
  if to_regrole('anon') is not null then
    execute 'revoke execute on function public.get_session_analytics_feed(text, integer, integer) from anon';
  end if;
end $$;
