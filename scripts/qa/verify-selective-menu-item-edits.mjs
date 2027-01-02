/** Isolated synthetic PGlite test; no hosted connection or credentials. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const db=new PGlite();
const path=process.env.MIGRATION_DIR || new URL('../../supabase/migrations/',import.meta.url).pathname;
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [a,b,c,d,g,actor]=[1,2,3,4,5,6].map(uid);
let passes=0; const pass=s=>{passes++;console.log('PASS',s)};
const r=async(sql,args=[]) => (await db.query(sql,args)).rows[0]?.r;
const identity=async(branch='khobar',user=actor,role='authenticated')=>{await db.exec('reset role;set role '+role);await db.query("select set_config('fixture.uid',$1,false),set_config('fixture.branch',$2,false)",[user,branch]);};
const stage=(item,changes,expected,old=null,branch='khobar')=>r('select public.stage_menu_item_edit($1,$2,$3::jsonb,$4::jsonb,$5) r',[branch,item,JSON.stringify(changes),JSON.stringify(expected),old]);
const list=(branch='khobar')=>r('select public.list_menu_item_edit_drafts($1) r',[branch]);
const publish=(ids,key,branch='khobar')=>r('select public.publish_menu_item_edit_drafts($1,$2::uuid[],$3) r',[branch,ids,key]);
const discard=(ids,branch='khobar')=>r('select public.discard_menu_item_edit_drafts($1,$2::uuid[]) r',[branch,ids]);
const rows=async()=> (await db.query('select * from public.menu_items order by id')).rows;
await db.exec(`
create role authenticated;create role anon;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
create function public.nac_normalize_branch_id(text) returns text language sql immutable as $$select case when $1 in ('khobar','riyadh') then $1 else null end$$;
create function public.nac_menu_can_edit_branch(text) returns boolean language sql stable as $$select $1=current_setting('fixture.branch',true)$$;
create table public.sections(id uuid primary key, branch_id text not null);
create table public.menu_items(id uuid primary key,branch_id text not null,section_id uuid,sort_order integer,active boolean,
 placement_group_id uuid, name_en text not null,name_ar text not null,desc_en text,desc_ar text,price text not null,calories text,
 vegetarian boolean,vegan boolean,featured boolean,new_item boolean);
grant select on public.menu_items,public.sections to anon,authenticated;
`);
for(const [id,branch,group,active,price] of [[a,'khobar',g,true,'50'],[b,'khobar',g,false,'50'],[c,'khobar',null,true,'70'],[d,'riyadh',g,true,'80']]){
 await db.query("insert into public.menu_items(id,branch_id,placement_group_id,active,name_en,name_ar,price,sort_order,desc_en,vegetarian) values($1,$2,$3,$4,'Original','Original AR',$5,9,'Old',false)",[id,branch,group,active,price]);
}
const original=await rows();
for(const f of ['20270102120745_selective_menu_reorder_drafts.sql','20270102124000_selective_menu_item_edit_drafts.sql'])await db.exec(await readFile(path+'/'+f,'utf8'));
assert.deepEqual(await rows(),original);pass('migration leaves existing guest rows identical');
await identity();
await assert.rejects(()=>stage(a,{active:false},{[a]:{active:true},[b]:{active:false}}),/Unsupported/);
await assert.rejects(()=>stage(a,{price:55},{[a]:{price:'50'},[b]:{price:'50'}}),/Unsupported/);
await assert.rejects(()=>stage(a,{price:'55'},{[a]:{price:'50'}}),/Linked placements/);
await assert.rejects(()=>stage(a,{price:'55'},{[a]:{price:'50'},[b]:{price:'50'},[d]:{price:'80'}}),/Linked placements/);
await assert.rejects(()=>stage(a,{price:'55'},{[a]:{price:'49'},[b]:{price:'50'}}),/Linked placements/);
pass('allowlist/types/complete same-branch closure/stale base enforced');
let da=await stage(a,{price:'55'},{[a]:{price:'50'},[b]:{price:'50'}});
let dc=await stage(c,{desc_en:'Pending'},{[c]:{desc_en:'Old'}});
assert.deepEqual(da.placement_ids,[a,b]);assert.deepEqual(await rows(),original);
await assert.rejects(()=>stage(b,{price:'60'},{[a]:{price:'50'},[b]:{price:'50'}}),/draft changed/);
const old=da.id;
da=await stage(b,{price:'60',vegetarian:true},{[a]:{price:'50',vegetarian:false},[b]:{price:'50',vegetarian:false}},da.id);
assert.notEqual(da.id,old);await assert.rejects(()=>publish([old],'old'),/missing or changed/);
pass('private staging and linked group revision CAS');
await identity('riyadh');await assert.rejects(()=>list(),/access denied/);await assert.rejects(()=>publish([da.id],'foreign','riyadh'),/missing or changed/);await assert.rejects(()=>db.query('select * from nac_menu_reorder_private.item_edit_drafts'),/permission denied/);
await identity('khobar','','anon');await assert.rejects(()=>list(),/permission denied/);assert.deepEqual(await rows(),original);pass('anonymous and cross-branch denial; guest read unchanged');
await identity();
const receipt=await publish([da.id],'selected');
assert.equal(receipt.applied_count,2);
const after=await rows();
for(const row of original){const actual=after.find(v=>v.id===row.id);assert.deepEqual(actual,[a,b].includes(row.id)?{...row,price:'60',vegetarian:true}:row);}
assert.deepEqual((await list()).map(v=>v.id),[dc.id]);pass('selected linked content only, preserves hidden/active/order/other branches/unselected draft');
assert.equal((await publish([da.id],'selected')).receipt_id,receipt.receipt_id);
await assert.rejects(()=>publish([dc.id],'selected'),/does not match request/);pass('exact idempotent receipt, no replay mutation');
da=await stage(a,{price:'77'},{[a]:{price:'60'},[b]:{price:'60'}});
await db.exec('reset role');await db.query('update public.menu_items set desc_en=$1 where id=$2',['Concurrent',c]);await identity();
const beforeStale=await rows();await assert.rejects(()=>publish([da.id,dc.id],'stale'),/selected fields changed/);
assert.deepEqual(await rows(),beforeStale);assert.equal((await list()).length,2);pass('stale selected field atomically aborts all selected changes');
await assert.rejects(()=>stage(c,{desc_en:'Other'},{[c]:{desc_en:'Concurrent'}},dc.id),/stale/);
await discard([dc.id]);assert.deepEqual(await rows(),beforeStale);pass('stale replacement fails; discard is private only');
await db.exec('reset role');await db.query('update public.menu_items set placement_group_id=null where id=$1',[b]);await identity();
const changedGroup=await rows();await assert.rejects(()=>publish([da.id],'changed-group'),/selected fields changed/);
assert.deepEqual(await rows(),changedGroup);await discard([da.id]);pass('linked dependency changes block stale publish');
const nullable=await stage(c,{desc_en:null,vegan:null},{[c]:{desc_en:'Concurrent',vegan:null}});
await publish([nullable.id],'null');assert.equal((await rows()).find(v=>v.id===c).desc_en,null);pass('nullable allowed fields preserve exact null semantics');
await db.close();console.log(passes+' independent item edit checks passed.');
