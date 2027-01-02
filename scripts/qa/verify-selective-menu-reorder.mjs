/** Isolated synthetic PGlite fixture. Never opens a hosted connection. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const modulePath = process.env.PGLITE_TEST_MODULE || "@electric-sql/pglite";
const { PGlite } = await import(modulePath);
const db = new PGlite();
const migration = await readFile(new URL("../../supabase/migrations/20270102120745_selective_menu_reorder_drafts.sql", import.meta.url), "utf8");
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const q = (v) => "'"+String(v).replaceAll("'","''")+"'";
const arr = (xs) => `array[${xs.map(q).join(",")}]::uuid[]`;
const section1=uid(1), section2=uid(2), section3=uid(3);
const a=[uid(11),uid(12),uid(13)], b=[uid(21),uid(22)], c=[uid(31),uid(32)];
const actor=uid(100), actor2=uid(101);
let passes=0;
const done=(label)=>{passes++; console.log("PASS", label);};
async function role(name, branch="khobar", user=actor) {
  await db.exec(`reset role; set role ${name}; select set_config('fixture.branch',${q(branch)},false); select set_config('fixture.uid',${q(user)},false);`);
}
const result=async (sql)=>(await db.query(sql)).rows[0]?.r;
const stage=(section,desired,expected,existing=null,branch="khobar")=>result(`select public.stage_menu_reorder(${q(branch)},${q(section)},${arr(desired)},${arr(expected)},${existing?q(existing):"null"}) r`);
const list=(branch="khobar")=>result(`select public.list_menu_reorder_drafts(${q(branch)}) r`);
const publish=(ids,key,branch="khobar")=>result(`select public.publish_menu_reorder_drafts(${q(branch)},${arr(ids)},${q(key)}) r`);
const discard=(ids,branch="khobar")=>result(`select public.discard_menu_reorder_drafts(${q(branch)},${arr(ids)}) r`);
const rows=async()=>(await db.query("select id, branch_id, section_id, sort_order, active, price, name_en from public.menu_items order by id")).rows;
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;
create function public.nac_normalize_branch_id(text) returns text language sql immutable as $$ select case when $1 in ('khobar','riyadh') then $1 else null end $$;
create function public.nac_menu_can_edit_branch(text) returns boolean language sql stable as $$ select $1=current_setting('fixture.branch',true) $$;
create table public.sections(id uuid primary key,branch_id text not null);
create table public.menu_items(id uuid primary key,branch_id text not null,section_id uuid references public.sections(id),sort_order integer,active boolean,price text,name_en text);
grant select on public.menu_items,public.sections to anon,authenticated;
insert into public.sections values
(${q(section1)},'khobar'),(${q(section2)},'khobar'),(${q(section3)},'riyadh');
insert into public.menu_items values
${[...a.map((id,i)=>[id,"khobar",section1,i*2,i!==1,String(50+i),"A"+i]),
 ...b.map((id,i)=>[id,"khobar",section2,i,true,String(70+i),"B"+i]),
 ...c.map((id,i)=>[id,"riyadh",section3,i,true,String(80+i),"C"+i])].map(r=>"("+r.map(v=>typeof v==="boolean"?String(v):typeof v==="number"?String(v):q(v)).join(",")+")").join(",")};
`);
await db.exec(migration);

await role("authenticated");
const original=await rows();
await assert.rejects(()=>stage(section1,[a[2],a[0]],a),/full-section permutation/);
await assert.rejects(()=>stage(section1,[a[2],a[2],a[0]],a),/full-section permutation/);
await assert.rejects(()=>stage(section1,[a[2],a[1],c[0]],a),/full-section permutation/);
await assert.rejects(()=>stage(section1,[a[2],a[1],a[0]],[a[1],a[0],a[2]]),/order changed/);
done("reject partial closure, duplicates, cross-section/cross-branch IDs and stale expected order");
let d1=await stage(section1,[a[2],a[0],a[1]],a);
const d2=await stage(section2,[b[1],b[0]],b);
assert.deepEqual(await rows(),original);
assert.equal((await list()).length,2);
done("stage leaves canonical guest rows untouched and includes hidden placement");
await assert.rejects(()=>stage(section1,[a[1],a[2],a[0]],a),/draft changed/);
const d1old=d1.id;
d1=await stage(section1,[a[1],a[2],a[0]],a,d1.id);
assert.notEqual(d1.id,d1old);
await assert.rejects(()=>publish([d1old],"stale-draft"),/missing or changed/);
done("optimistic draft replacement rejects lost-update and stale draft IDs");
await role("authenticated","riyadh",actor2);
const d3=await stage(section3,[c[1],c[0]],c,null,"riyadh");
await assert.rejects(()=>list("khobar"),/access denied/);
await assert.rejects(()=>db.query("select nac_menu_reorder_private.list_menu_reorder_drafts('khobar')"),/access denied/);
await assert.rejects(()=>publish([d1.id],"foreign","riyadh"),/missing or changed/);
await assert.rejects(()=>db.query("select * from nac_menu_reorder_private.drafts"),/permission denied/);
done("authenticated branch scopes and private table grants enforced");
await role("anon","khobar","");
await assert.rejects(()=>db.query("select public.list_menu_reorder_drafts('khobar')"),/permission denied/);
const anonBefore=await rows();
assert.deepEqual(anonBefore,original);
done("anonymous cannot operate drafts; guest canonical read unchanged before publish");
await role("authenticated");
const receipt=await publish([d1.id],"selected-one");
assert.equal(receipt.ok,true);
assert.equal(receipt.idempotent,false);
assert.deepEqual(receipt.draft_ids,[d1.id]);
const current=await rows();
assert.equal(current.find(r=>r.id===a[1]).sort_order,0);
assert.equal(current.find(r=>r.id===a[2]).sort_order,1);
assert.equal(current.find(r=>r.id===a[0]).sort_order,2);
for(const old of original){
  const next=current.find(r=>r.id===old.id);
  if(a.includes(old.id)) {
    const {sort_order:_old,...oldRest}=old;
    const {sort_order:_next,...nextRest}=next;
    assert.deepEqual(nextRest,oldRest);
  } else assert.deepEqual(next,old);
}
assert.deepEqual((await list()).map(x=>x.id),[d2.id]);
done("selected whole section reorder changes sort_order only; unselected and sibling rows/drafts unchanged");
const retry=await publish([d1.id],"selected-one");
assert.equal(retry.receipt_id,receipt.receipt_id);
assert.equal(retry.idempotent,true);
await assert.rejects(()=>publish([d2.id],"selected-one"),/does not match request/);
done("idempotent replay uses exact selected IDs; key reuse mismatch rejected");
const d4=await stage(section1,[a[0],a[1],a[2]],[a[1],a[2],a[0]]);
await db.exec("reset role; update public.menu_items set sort_order=99 where id="+q(b[1]));
await role("authenticated");
const staleBefore=await rows();
await assert.rejects(()=>publish([d4.id,d2.id],"stale-group"),/Canonical section order changed/);
assert.deepEqual(await rows(),staleBefore);
assert.equal((await list()).length,2);
done("stale section aborts entire multi-selection and preserves every draft");
await assert.rejects(()=>discard([d4.id,d3.id]),/missing or changed/);
assert.equal((await list()).length,2);
const discarded=await discard([d4.id]);
assert.equal(discarded.discarded_count,1);
assert.deepEqual(await rows(),staleBefore);
assert.deepEqual((await list()).map(x=>x.id),[d2.id]);
done("discard only private selected ID and never restores or writes canonical menu");
await role("anon","khobar","");
const guestOrder=(await db.query(`select id from public.menu_items where section_id=${q(section1)} and active order by sort_order,id`)).rows.map(r=>r.id);
assert.deepEqual(guestOrder,[a[2],a[0]]);
done("existing guest canonical sorted read observes selected order and hidden placement remains hidden");
await role("authenticated","khobar","");
await assert.rejects(()=>list(),/access denied/);
await assert.rejects(()=>db.query("select nac_menu_reorder_private.list_menu_reorder_drafts('khobar')"),/access denied/);
done("authenticated role without identity fails closed");
await db.close();
console.log(`${passes} independent authorization/transaction checks passed.`);
