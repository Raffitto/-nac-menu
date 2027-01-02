/** Isolated local PGlite fixture; never opens a hosted connection. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const db=new PGlite();
const migration=await readFile(new URL('../../supabase/migrations/20270102122955_linked_menu_availability_ledger.sql',import.meta.url),'utf8');
const reorder=await readFile(new URL('../../supabase/migrations/20270102120745_selective_menu_reorder_drafts.sql',import.meta.url),'utf8');
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const src=uid(1), breakfast=uid(2), evening=uid(3), daytime=uid(4), other=uid(5), group=uid(99);
const dessert=uid(11), breakfastCopy=uid(12), staged=uid(13), separateSameName=uid(14), timed=uid(15), crossBranch=uid(16), dessertOrderNeighbor=uid(17), otherGroup=uid(18), actor=uid(100);
const q=v=>"'"+String(v).replaceAll("'","''")+"'";
const arr=xs=>`array[${xs.map(q).join(',')}]::uuid[]`;
await db.exec(`
 create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated;
 create function public.nac_normalize_branch_id(text) returns text language sql immutable as $$ select case when $1 in ('khobar','riyadh') then $1 else null end $$;
 create function public.nac_menu_can_edit_branch(text) returns boolean language sql stable as $$ select $1=current_setting('fixture.branch',true) $$;
 create table public.sections(id uuid primary key,branch_id text not null);
 create table public.menu_items(id uuid primary key,branch_id text not null,section_id uuid references public.sections(id),sort_order integer,active boolean,hidden_until timestamptz,sold_out boolean,placement_group_id uuid,name_en text,price text);
 grant select on public.menu_items,public.sections to anon,authenticated;
 insert into public.sections values (${q(src)},'khobar'),(${q(breakfast)},'khobar'),(${q(evening)},'khobar'),(${q(daytime)},'khobar'),(${q(other)},'riyadh');
 insert into public.menu_items values
 (${q(dessert)},'khobar',${q(src)},2,true,null,false,${q(group)},'Linked dessert','45 SAR'),
 (${q(breakfastCopy)},'khobar',${q(breakfast)},7,true,null,true,${q(group)},'Breakfast dessert','45 SAR'),
 (${q(staged)},'khobar',${q(evening)},8,false,null,false,${q(group)},'Staged linked dessert','45 SAR'),
 (${q(separateSameName)},'khobar',${q(daytime)},5,true,null,false,null,'Linked dessert','45 SAR'),
 (${q(timed)},'khobar',${q(daytime)},4,true,'2090-01-01T00:00:00Z',false,${q(group)},'Linked timed dessert','45 SAR'),
 (${q(crossBranch)},'riyadh',${q(other)},0,true,null,false,${q(group)},'Linked dessert','45 SAR'),
 (${q(dessertOrderNeighbor)},'khobar',${q(src)},1,true,null,false,null,'Independent tart','55 SAR'),
 (${q(otherGroup)},'khobar',${q(evening)},1,false,null,false,${q(uid(98))},'Unrelated staged','12 SAR');
`);
const rows=async()=> (await db.query('select * from public.menu_items order by id')).rows;
const row=async id=>(await rows()).find(x=>x.id===id);
const snap=r=>({placement_group_id:r.placement_group_id,active:r.active,hidden_until:r.hidden_until,sold_out:r.sold_out});
const untouched=await rows();
await db.exec(reorder); await db.exec(migration);
assert.deepEqual(await rows(),untouched);
console.log('PASS migration makes no existing canonical data changes');
const role=async(name,b='khobar',u=actor)=>db.exec(`reset role; set role ${name}; select set_config('fixture.branch',${q(b)},false); select set_config('fixture.uid',${q(u)},false);`);
const apply=async(id,action=null,sold=null,until=null,b='khobar',expected=null)=>{
 const state=expected||snap(await row(id));
 return (await db.query('select public.apply_menu_linked_availability($1,$2,$3::jsonb,$4,$5,$6) r',[b,id,JSON.stringify(state),action,until,sold])).rows[0].r;
};
await role('authenticated');
const stage=(await db.query(`select public.stage_menu_reorder('khobar',${q(src)},${arr([dessert,dessertOrderNeighbor])},${arr([dessertOrderNeighbor,dessert])},null) r`)).rows[0].r;
await db.query(`select public.publish_menu_reorder_drafts('khobar',${arr([stage.id])},'shared-dessert-order')`);
assert.equal((await row(dessert)).sort_order,0); assert.deepEqual(await row(breakfastCopy),untouched.find(r=>r.id===breakfastCopy));
console.log('PASS shared canonical Desserts reorder changes only source section; Breakfast linked placement independent');
const afterOrder=await rows();
let r=await apply(dessert,null,true);
assert.equal(r.member_count,4); assert.equal(r.sold_out_changed_count,3); assert.equal(r.visibility_changed_count,0);
for(const id of [dessert,breakfastCopy,staged,timed]) assert.equal((await row(id)).sold_out,true);
assert.equal((await row(staged)).active,false); assert.equal((await row(timed)).hidden_until.toISOString(),'2090-01-01T00:00:00.000Z');
assert.deepEqual(await row(crossBranch),afterOrder.find(x=>x.id===crossBranch)); assert.deepEqual(await row(separateSameName),afterOrder.find(x=>x.id===separateSameName));
console.log('PASS 86 exact identity+branch only, leaves active/timed hide/order untouched, no name-only matching');
await apply(dessert,null,false); assert.equal((await row(staged)).active,false);
assert.equal((await row(timed)).hidden_until.toISOString(),'2090-01-01T00:00:00.000Z');
console.log('PASS un-86 does not expose independently hidden/staged/timed placements');
const preHide=await rows();
r=await apply(dessert,'hide_group'); assert.equal(r.held_count,3); assert.equal(r.visibility_changed_count,3);
for(const id of [dessert,breakfastCopy,staged,timed]) assert.equal((await row(id)).active,false);
assert.deepEqual(await row(separateSameName),preHide.find(x=>x.id===separateSameName)); assert.deepEqual(await row(crossBranch),preHide.find(x=>x.id===crossBranch));
await assert.rejects(()=>apply(staged,'show_placement'),/Restore linked visibility before/);
r=await apply(staged,'restore_group'); assert.equal(r.visibility_changed_count,3); assert.equal(r.held_count,0);
assert.deepEqual(await rows(),preHide);
r=await apply(staged,'restore_group'); assert.equal(r.visibility_changed_count,0); assert.equal((await row(staged)).active,false);
console.log('PASS hide all eligible linked rows, restore only ledger-managed prior visibility, replay does not expose staged rows');
r=await apply(dessert,'hide_group_until',null,'2080-01-01T00:00:00Z'); assert.equal(r.held_count,2);
assert.equal((await row(timed)).hidden_until.toISOString(),'2090-01-01T00:00:00.000Z'); assert.equal((await row(staged)).active,false);
await apply(breakfastCopy,'hide_group'); await apply(dessert,'restore_group'); assert.deepEqual(await rows(),preHide);
console.log('PASS timed hide never shortens independent later hide; converting hold to manual and restoring preserves prior state');
await apply(staged,'show_placement'); assert.equal((await row(staged)).active,true); assert.equal((await row(otherGroup)).active,false);
console.log('PASS explicit single-placement activation does not expose other independent placement');
const stale=snap(await row(dessert)); await apply(dessert,null,true); const staleRows=await rows();
await assert.rejects(()=>apply(dessert,'hide_group',null,null,'khobar',stale),/availability changed/); assert.deepEqual(await rows(),staleRows);
await apply(dessert,'hide_group'); await db.exec(`reset role; update public.menu_items set active=true where id=${q(breakfastCopy)}`); await role('authenticated');
const conflict=await rows(); await assert.rejects(()=>apply(dessert,'restore_group'),/Linked visibility hold changed/); assert.deepEqual(await rows(),conflict);
console.log('PASS stale selected state or changed held member fails closed atomically');
await assert.rejects(()=>apply(crossBranch,null,true,null,'khobar'),/not in the permitted branch/);
await role('authenticated','riyadh'); await assert.rejects(()=>apply(dessert,null,false,null,'khobar'),/access denied/);
await assert.rejects(()=>db.query('select * from nac_menu_availability_private.visibility_holds'),/permission denied/);
await assert.rejects(()=>db.query(`select nac_menu_availability_private.apply_menu_linked_availability('khobar',${q(dessert)},'{}'::jsonb,null,null,true)`),/access denied/);
await role('anon','khobar',''); await assert.rejects(()=>apply(dessert,null,false),/permission denied/);
await role('authenticated','khobar',''); await assert.rejects(()=>apply(dessert,null,false),/access denied/);
console.log('PASS cross-branch attacks, direct private functions, table reads, anon and missing identity denied');
await db.close();
