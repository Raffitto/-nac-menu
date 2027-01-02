/** Local synthetic Postgres via PGlite; does not open hosted connections. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const sql = await readFile(new URL('../../supabase/migrations/20270102142000_private_guest_catalogue_rls.sql', import.meta.url), 'utf8');
const uid = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row = async (q,args=[]) => (await db.query(q,args)).rows[0];
const rows = async (q,args=[]) => (await db.query(q,args)).rows;
const role = async (r,branch='') => {await db.exec('reset role; set role '+r);await db.query("select set_config('fixture.branch',$1,false)",[branch]);};
let pass=0;
function done(s){pass++;console.log('PASS',s);}
try {
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create table public.branches(id text primary key,is_active boolean not null,menu_public boolean not null);
 create table public.categories(id uuid primary key,branch_id text not null references public.branches(id),active boolean);
 create table public.sections(id uuid primary key,branch_id text not null references public.branches(id),active boolean);
 create table public.menu_items(id uuid primary key,branch_id text not null references public.branches(id),active boolean,hidden_until timestamptz,name_en text);
 create table public.item_addons(item_id uuid references public.menu_items(id),addon_id uuid,sort_order integer,primary key(item_id,addon_id));
 create table public.item_allergens(item_id uuid references public.menu_items(id),allergen_id uuid,seq serial,primary key(item_id,allergen_id));
 create table public.add_ons(id uuid primary key,name_en text,active boolean);
 create table public.allergens(id uuid primary key,code text);
 create function public.nac_menu_item_branch(p_item_id uuid) returns text language sql stable security definer set search_path='public' as $$select mi.branch_id from public.menu_items mi where mi.id=p_item_id$$;
 grant execute on function public.nac_menu_item_branch(uuid) to public,anon,authenticated,service_role;
 create function public.nac_menu_can_edit_branch(b text) returns boolean language sql stable as $$select b=current_setting('fixture.branch',true)$$;
 grant select on all tables in schema public to anon,authenticated,service_role;
 grant update on public.item_addons to authenticated;
 alter table public.branches enable row level security;
 alter table public.categories enable row level security;
 alter table public.sections enable row level security;
 alter table public.menu_items enable row level security;
 alter table public.item_addons enable row level security;
 alter table public.item_allergens enable row level security;
 create policy branches_select_public on public.branches for select to anon,authenticated using(is_active=true);
 create policy anon_select_active_categories on public.categories for select to anon using(active=true);
 create policy auth_select_categories on public.categories for select to authenticated using(true);
 create policy anon_select_active_sections on public.sections for select to anon using(active=true);
 create policy auth_select_sections on public.sections for select to authenticated using(true);
 create policy anon_select_visible_menu_items on public.menu_items for select to anon using(active=true and (hidden_until is null or hidden_until<=now()));
 create policy auth_select_menu_items on public.menu_items for select to authenticated using(true);
 create policy anon_select_item_addons on public.item_addons for select to anon using(true);
 create policy auth_select_item_addons on public.item_addons for select to authenticated using(true);
 create policy auth_update_item_addons on public.item_addons for update to authenticated using(public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id))) with check(public.nac_menu_can_edit_branch(public.nac_menu_item_branch(item_id)));
 create policy anon_select_item_allergens on public.item_allergens for select to anon using(true);
 create policy auth_select_item_allergens on public.item_allergens for select to authenticated using(true);
 insert into public.branches values('khobar',true,true),('riyadh',true,true),('jeddah',true,true),('hettin',true,false),('inactive',false,true);
 `);
 const branches=['khobar','riyadh','jeddah','hettin','inactive'];
 for(let i=0;i<branches.length;i++){
   const b=branches[i];
   await db.query('insert into public.categories values($1,$2,true),($3,$2,false)',[uid(100+i),b,uid(110+i)]);
   await db.query('insert into public.sections values($1,$2,true),($3,$2,false)',[uid(200+i),b,uid(210+i)]);
   await db.query("insert into public.menu_items values($1,$2,true,null,'Visible'),($3,$2,false,null,'Hidden'),($4,$2,true,now()+interval '2 hours','Timed hold'),($5,$2,true,now()-interval '1 hour','Expired hold')",[uid(10+i*4),b,uid(11+i*4),uid(12+i*4),uid(13+i*4)]);
   for(let j=0;j<4;j++){
    const item=uid(10+i*4+j);
    await db.query('insert into public.item_addons values($1,$2,0)',[item,uid(300)]);
    await db.query('insert into public.item_allergens(item_id,allergen_id) values($1,$2)',[item,uid(400)]);
   }
 }
 await db.query('insert into public.add_ons values($1,\'Shared addon\',true)',[uid(300)]);
 await db.query('insert into public.allergens values($1,\'shared\')',[uid(400)]);
 const canonical=async()=>Object.fromEntries(await Promise.all(['branches','categories','sections','menu_items','item_addons','item_allergens','add_ons','allergens'].map(async t=>[t,await rows('select to_jsonb(x) r from public.'+t+' x order by to_jsonb(x)::text')]))); 
 const allBefore=await canonical();
 const publicBranches=['khobar','riyadh','jeddah'];
 const guestProjection=async()=>Object.fromEntries(await Promise.all(publicBranches.map(async b=>[b,{
   branch:await rows('select * from public.branches where id=$1 order by id',[b]),
   categories:await rows('select * from public.categories where branch_id=$1 order by id',[b]),
   sections:await rows('select * from public.sections where branch_id=$1 order by id',[b]),
   items:await rows('select * from public.menu_items where branch_id=$1 order by id',[b]),
   addons:await rows('select a.* from public.item_addons a join public.menu_items m on m.id=a.item_id where m.branch_id=$1 order by a.item_id,a.addon_id',[b]),
   allergens:await rows('select a.* from public.item_allergens a join public.menu_items m on m.id=a.item_id where m.branch_id=$1 order by a.item_id,a.allergen_id',[b])
 }]))); 
 await role('anon');
 assert.equal((await row("select count(*)::int n from public.menu_items where branch_id='hettin'")).n,2);
 assert.equal((await row('select public.nac_menu_item_branch($1) r',[uid(22)])).r,'hettin');
 const publicBefore=await guestProjection();done('reproduces pre-migration anonymous private catalogue and UUID existence exposure');
 await db.exec('reset role');
 const dryRunSql=await readFile(new URL('../../docs/review-release/private-catalogue/preflight-rollback-only.sql',import.meta.url),'utf8');
 const dryRun=await db.exec(dryRunSql);
 const evidence=dryRun.flatMap(result=>result.rows||[]).find(r=>r.rollback_only_preflight)?.rollback_only_preflight;
 assert.equal(evidence?.go,true,'exact rollback-only preflight must pass against the synthetic fixture');
 await role('anon');
 assert.equal((await row("select count(*)::int n from public.menu_items where branch_id='hettin'")).n,2);
 await db.exec('reset role');
 done('exact atomic preflight passes and rolls back all policy/ACL changes');
 await db.exec(sql);
 assert.deepEqual(await canonical(),allBefore);done('migration changes policies/grants only; every canonical row byte-equivalent');
 await role('anon');
 for(const t of ['categories','sections','menu_items'])assert.equal((await row('select count(*)::int n from public.'+t+" where branch_id in ('hettin','inactive')")).n,0);
 assert.equal((await row("select count(*)::int n from public.branches where id in ('hettin','inactive')")).n,0);
 assert.equal((await row('select count(*)::int n from public.item_addons where item_id=$1',[uid(22)])).n,0);
 assert.equal((await row('select count(*)::int n from public.item_allergens where item_id=$1',[uid(22)])).n,0);
 await assert.rejects(()=>row('select public.nac_menu_item_branch($1) r',[uid(22)]),/permission denied/);
 done('anonymous cannot enumerate private/inactive branch registry, catalogue, junctions or UUID helper');
 assert.deepEqual(await guestProjection(),publicBefore);
 assert.equal((await row('select count(*)::int n from public.item_allergens where item_id=$1',[uid(11)])).n,0);
 assert.equal((await row('select count(*)::int n from public.item_addons where item_id=$1',[uid(12)])).n,0);
 assert.equal((await row('select count(*)::int n from public.add_ons')).n,1);
 assert.equal((await row('select count(*)::int n from public.allergens')).n,1);
 done('all visible public branch guest projections identical; hidden/timed orphan links removed from anonymous surface; shared dictionaries intact');
 await role('authenticated','hettin');
 assert.equal((await row("select count(*)::int n from public.menu_items where branch_id='hettin'")).n,4);
 assert.equal((await row("select count(*)::int n from public.branches where id='hettin'")).n,1);
 assert.equal((await row('select count(*)::int n from public.item_allergens where item_id=$1',[uid(22)])).n,1);
 assert.equal((await row('select public.nac_menu_item_branch($1) r',[uid(22)])).r,'hettin');
 assert.equal((await db.query('update public.item_addons set sort_order=1 where item_id=$1 returning item_id',[uid(22)])).rows.length,1);
 assert.equal((await db.query('update public.item_addons set sort_order=1 where item_id=$1 returning item_id',[uid(10)])).rows.length,0);
 await role('service_role');assert.equal((await row('select public.nac_menu_item_branch($1) r',[uid(22)])).r,'hettin');
 done('authenticated Hettin reads and scoped junction write helper intact; other-branch writes denied; service role intact');
 await db.exec('reset role');
 await db.exec("update public.branches set menu_public=true where id='hettin'");
 await role('anon');
 assert.equal((await row("select count(*)::int n from public.menu_items where branch_id='hettin'")).n,2);
 assert.equal((await row('select count(*)::int n from public.item_allergens where item_id=$1',[uid(22)])).n,1);
 done('explicit future branch activation allows only visible catalogue/junctions without schema or client changes');
 console.log(`${pass} private catalogue RLS checks passed.`);
} finally {await db.close();}
