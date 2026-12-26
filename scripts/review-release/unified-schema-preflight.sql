-- Metadata-only probe for the approved isolated staging database.
-- Do not run migrations or write production data. This query does not apply changes,
-- call application RPCs or query operational rows. Confirm project ref separately.
with expected_columns(table_name,column_name,expected_type) as (
 values ('inventory_recipes','name_en','text'),
        ('inventory_recipe_versions','updated_at','timestamp with time zone'),
        ('inventory_recipes','branch_id','text'),
        ('inventory_recipe_versions','recipe_id','uuid')
), columns_status as (
 select 'column'::text as kind, e.table_name||'.'||e.column_name as contract,
        case when c.column_name is null then 'MISSING'
             when c.data_type <> e.expected_type then 'TYPE_MISMATCH'
             else 'PRESENT' end as status,
        coalesce(c.data_type,'not found') as detail
 from expected_columns e left join information_schema.columns c
 on c.table_schema='public' and c.table_name=e.table_name and c.column_name=e.column_name
), expected_functions(signature) as (
 values ('public.get_vault_cash_up_range_aggregate(date,date,text,boolean)'),
        ('public.inventory_branch_allowed(text)'),
        ('public.inventory_can_approve(text)'),
        ('public.ask_nac_vault_branch_allowed(text)'),
        ('public.ask_nac_vault_has_all_branches()'),
        ('public.ask_nac_vault_can_read_sensitivity(text)')
), function_status as (
 select 'function'::text as kind, e.signature as contract,
        case when p.oid is null then 'MISSING'
             when e.signature like 'public.get_vault_cash_up_range_aggregate%' and
               (not p.prosecdef or has_function_privilege('anon',p.oid,'EXECUTE')
               or not has_function_privilege('authenticated',p.oid,'EXECUTE'))
               then 'GRANT_OR_SECURITY_REVIEW' else 'PRESENT' end as status,
        case when p.oid is null then 'not found' else
         'security_definer='||p.prosecdef::text||
         '; anon_execute='||has_function_privilege('anon',p.oid,'EXECUTE')::text||
         '; authenticated_execute='||has_function_privilege('authenticated',p.oid,'EXECUTE')::text end as detail
 from expected_functions e left join pg_proc p on p.oid=to_regprocedure(e.signature)
), expected_tables(table_name) as (
 values ('inventory_recipes'),('inventory_recipe_versions'),('inventory_recipe_version_lines'),
        ('inventory_recipe_stages'),('inventory_ingredients'),('ask_nac_structured_facts')
), table_status as (
 select 'table'::text as kind,e.table_name as contract,
 case when c.oid is null then 'MISSING' when not c.relrowsecurity then 'RLS_DISABLED' else 'PRESENT' end as status,
 case when c.oid is null then 'not found' else 'RLS='||c.relrowsecurity::text end as detail
 from expected_tables e left join pg_class c on c.oid=to_regclass('public.'||e.table_name)
)
select * from columns_status
union all select * from function_status
union all select * from table_status
order by kind,contract;
