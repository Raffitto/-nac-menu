// Optional isolated test dependency: PGlite 0.6.4 (not a runtime app dependency).
const { PGlite } = await import(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create function public.inventory_sales_allowed_branches() returns text[] language sql stable as $$
select case auth.uid() when '00000000-0000-0000-0000-000000000001'::uuid then array['khobar']::text[]
when '00000000-0000-0000-0000-000000000002'::uuid then array['riyadh']::text[] else array[]::text[] end
$$;
create table public.menu_events_daily_rollup(day_key date,branch_id text,event_type text,session_ids bigint,event_count bigint);
alter table public.menu_events_daily_rollup enable row level security;
insert into public.menu_events_daily_rollup values
('2026-12-20','khobar','qr_session_start',3,4),
('2026-12-20','khobar','qr_session_start',2,2),
('2026-12-21','khobar','item_open',4,5),
('2026-12-22','riyadh','qr_session_start',99,99),
('2026-12-23','khobar','qr_session_start',50,50);
`);
await db.exec(fs.readFileSync(process.argv[2] || new URL('../../supabase/migrations/20270101212212_management_calendar_menu_rollup.sql',import.meta.url),'utf8'));
const failures=[];
async function deny(sql,name){try {await db.query(sql);failures.push(name+' unexpectedly allowed')}catch(e){console.log('denied',name,e.code||e.message)}}
await db.exec("set role anon");
await deny("select * from public.get_admin_menu_calendar_rollup('khobar','2026-12-20','2026-12-21')","anonymous RPC");
await db.exec("reset role; set role authenticated");
await deny("select * from public.get_admin_menu_calendar_rollup('khobar','2026-12-20','2026-12-21')","auth without user");
await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)");
const result=await db.query("select day_key::text, branch_id, event_type, session_ids::text,event_count::text from public.get_admin_menu_calendar_rollup('khobar','2026-12-20','2026-12-21')");
assert.deepEqual(result.rows,[{day_key:'2026-12-20',branch_id:'khobar',event_type:'qr_session_start',session_ids:'5',event_count:'6'},{day_key:'2026-12-21',branch_id:'khobar',event_type:'item_open',session_ids:'4',event_count:'5'}]);
console.log('allowed scoped aggregate',result.rows);
await deny("select * from public.get_admin_menu_calendar_rollup('riyadh','2026-12-20','2026-12-22')","unauthorized sibling via public wrapper");
await deny("select * from nac_management_reporting_private.calendar_menu_rollup('riyadh','2026-12-20','2026-12-22')","unauthorized sibling via private function");
await deny("select * from public.get_admin_menu_calendar_rollup('khobar','2026-01-01','2026-12-31')","overlong range");
await deny("select * from public.get_admin_menu_calendar_rollup('khobar','2026-12-22','2026-12-21')","reversed range");
await deny("select * from public.get_admin_menu_calendar_rollup('khobar','2099-01-01','2099-01-02')","future range");
await deny("select * from public.menu_events_daily_rollup","direct rollup remains denied");
assert.deepEqual(failures,[]);
await db.close();
console.log('9 authorization/scope assertions passed');
