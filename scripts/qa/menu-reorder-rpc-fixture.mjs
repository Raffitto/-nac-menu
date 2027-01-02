// Isolated local subprocess for the mounted QA-only entry test. No HTTP/network.
const modulePath=process.env.PGLITE_TEST_MODULE;
if (!modulePath) throw new Error("PGLITE_TEST_MODULE is required for this optional fixture");
const { PGlite }=await import(modulePath);
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
const db=new PGlite();
const sql=await readFile(new URL("../../supabase/migrations/20270102120745_selective_menu_reorder_drafts.sql",import.meta.url),"utf8");
await db.exec(`
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create function public.nac_normalize_branch_id(text) returns text language sql immutable as $$ select case when $1 in ('khobar','riyadh') then $1 else null end $$;
create function public.nac_menu_can_edit_branch(text) returns boolean language sql stable as $$ select $1=current_setting('fixture.branch',true) $$;
create table public.sections(id uuid primary key,branch_id text not null);
create table public.menu_items(id uuid primary key,branch_id text not null,section_id uuid references public.sections(id),sort_order integer,active boolean,price text,name_en text,desc_en text default '');
grant select on public.menu_items,public.sections to anon,authenticated;
insert into public.sections values ('00000000-0000-4000-8000-000000000001','khobar'),('00000000-0000-4000-8000-000000000002','khobar');
insert into public.menu_items(id,branch_id,section_id,sort_order,active,price,name_en) values
('00000000-0000-4000-8000-000000000011','khobar','00000000-0000-4000-8000-000000000001',0,true,'59 SAR','Brownie'),
('00000000-0000-4000-8000-000000000012','khobar','00000000-0000-4000-8000-000000000001',1,true,'65 SAR','Cookie'),
('00000000-0000-4000-8000-000000000021','khobar','00000000-0000-4000-8000-000000000002',0,true,'30 SAR','Tea'),
('00000000-0000-4000-8000-000000000022','khobar','00000000-0000-4000-8000-000000000002',1,true,'25 SAR','Coffee');
insert into public.sections values ('00000000-0000-4000-8000-000000000003','khobar');
insert into public.menu_items(id,branch_id,section_id,sort_order,active,price,name_en,desc_en)
select ('00000000-0000-4000-8000-'||lpad((1000+g)::text,12,'0'))::uuid,
 'khobar','00000000-0000-4000-8000-000000000003',g,true,'10 SAR','Legacy item '||g,'Current legacy description '||g
from generate_series(0,218) as g;

`);
await db.exec(sql);
await db.exec("set role authenticated; select set_config('fixture.branch','khobar',false); select set_config('fixture.uid','00000000-0000-4000-8000-000000000100',false)");
const commands={
 stage_menu_reorder:{sql:"select public.stage_menu_reorder($1,$2::uuid,$3::uuid[],$4::uuid[],$5::uuid) r",keys:["p_branch","p_section_id","p_item_ids","p_expected_order","p_expected_draft_id"]},
 list_menu_reorder_drafts:{sql:"select public.list_menu_reorder_drafts($1) r",keys:["p_branch"]},
 publish_menu_reorder_drafts:{sql:"select public.publish_menu_reorder_drafts($1,$2::uuid[],$3) r",keys:["p_branch","p_draft_ids","p_idempotency_key"]},
 discard_menu_reorder_drafts:{sql:"select public.discard_menu_reorder_drafts($1,$2::uuid[]) r",keys:["p_branch","p_draft_ids"]},
 read_fixture_guest_menu:{sql:"select coalesce(jsonb_agg(to_jsonb(i) order by section_id,sort_order,id),'[]') r from public.menu_items i where active",keys:[]},
 read_fixture_menu:{sql:"select coalesce(jsonb_agg(to_jsonb(i) order by section_id,sort_order,id),'[]') r from public.menu_items i",keys:[]}
};
const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
console.log(JSON.stringify({ready:true}));
for await(const line of rl){
 const req=JSON.parse(line); const cmd=commands[req.name];
 try{
  if(!cmd) throw Error("unsupported fixture RPC");
  const guest=req.name==="read_fixture_guest_menu";
  if(guest) await db.exec("reset role; set role anon;");
  let r;
  try {r=await db.query(cmd.sql,cmd.keys.map(k=>req.args?.[k]??null));}
  finally {if(guest) await db.exec("reset role; set role authenticated;");}
  console.log(JSON.stringify({id:req.id,data:r.rows[0]?.r,error:null}));
 }catch(e){console.log(JSON.stringify({id:req.id,data:null,error:{message:e.message,code:e.code}}))}
}
await db.close();
