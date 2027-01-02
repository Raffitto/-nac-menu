import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { spawn } from "child_process";
import { createInterface } from "readline";
import path from "path";
import MenuManager from "./MenuManager";

let mockRpcImpl;
const mockRpc=(...a)=>mockRpcImpl(...a);
let mockFromImpl;
const mockFrom=(...a)=>mockFromImpl(...a);
jest.mock("../lib/supabase",()=>({
  supabase:{ rpc:(...a)=>mockRpc(...a), from:(...a)=>mockFrom(...a),
    auth:{getSession:async()=>({data:{session:{user:{id:"fixture"}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}},
  isSupabaseConfigured:()=>true,
}));
const mockRbac={profile:{authenticated:true,email:"fixture@example.test",role:"manager",branchScope:"khobar",allBranches:false,permissions:["manage:menu","view:menu"]},canAccessAllBranches:()=>false};
jest.mock("./context/RbacContext",()=>({useRbac:()=>mockRbac}));
let mockSnapshot, mockPrior;
const mockCategories=[{id:"cat-fixture",name_en:"Desserts and drinks",name_ar:"",slug:"desserts",sort_order:0,active:true,branch_id:"khobar"}];
jest.mock("../lib/menuApi",()=>({
 ...jest.requireActual("../lib/menuApi"),
 getCategories:async()=>({data:mockCategories,error:null}),getAllergens:async()=>({data:[],error:null}),getAddOns:async()=>({data:[],error:null}),
 getMenuPublishStatus:async()=>({data:{branch_id:"khobar",menu_status:"publish_failed",sync_status:"needs_publish",guest_version:7,current_fingerprint:"fixture",guest_fingerprint:"fixture-old"},error:null}),
 fetchCurrentBranchSnapshot:()=>mockSnapshot(),
 fetchLatestLivePublication:async()=>({data:{id:"fixture-publication",version:7,snapshot:mockPrior},error:null}),
 listMenuPublications:async()=>({data:[{id:"fixture-publication",version:7,snapshot:mockPrior}],error:null}),
}));

const a="00000000-0000-4000-8000-000000000001", b="00000000-0000-4000-8000-000000000002";
const sections=[{id:a,name_en:"Desserts",name_ar:"",category_id:"cat-fixture",sort_order:0,branch_id:"khobar",active:true},{id:b,name_en:"Drinks",name_ar:"",category_id:"cat-fixture",sort_order:1,branch_id:"khobar",active:true}];
const legacyId="00000000-0000-4000-8000-000000000003";
const legacySection={id:legacyId,name_en:"Historical",category_id:"legacy-category",sort_order:0,branch_id:"khobar"};
const legacyCat={id:"legacy-category",name_en:"Historical",slug:"historical",sort_order:1,active:true,branch_id:"khobar"};
const rpcCalls=[];
let cp, rl, pending, serial=0;
const bridge=(name,args={})=>new Promise((resolve,reject)=>{
  const id=++serial; pending.set(id,{resolve,reject});
  cp.stdin.write(JSON.stringify({id,name,args})+"\n");
});
let startup;
function readRows(){return bridge("read_fixture_menu").then(r=>{if(r.error)throw Error(r.error.message);return r.data})}
function query(table){
 const filters=[];
 const chain={
  select:()=>chain,eq:(k,v)=>{filters.push(r=>r[k]===v);return chain},in:(k,vs)=>{filters.push(r=>vs.includes(r[k]));return chain},
  order:()=>chain,abortSignal:()=>chain,
  update:()=>{throw new Error("Unexpected canonical write: "+table)},insert:()=>{throw new Error("Unexpected canonical write: "+table)},
  delete:()=>{throw new Error("Unexpected canonical write: "+table)},
  then:(resolve,reject)=>Promise.resolve(table==="sections"?sections:table==="menu_items"?readRows():[]).then(rows=>({data:rows.filter(r=>filters.every(f=>f(r))),error:null})).then(resolve,reject),
 };
 return chain;
}
const normalizedRows=rows=>rows.map(r=>({...r,price:parseFloat(r.price),calories:100,name_ar:""}));
// The normal Jest suite has no embedded PostgreSQL dependency. Enable
// explicitly with an authorized, local PGLITE_TEST_MODULE path; CI skips
// only this integration fixture unless that package is provisioned.
const fixtureSuite=process.env.PGLITE_TEST_MODULE ? describe : describe.skip;
fixtureSuite("actual MenuManager with isolated PostgreSQL private reorder RPC",()=>{
beforeAll(async()=>{
  cp=spawn(process.execPath,[path.resolve(__dirname,"../../scripts/qa/menu-reorder-rpc-fixture.mjs")],{stdio:["pipe","pipe","pipe"]});pending=new Map();
  rl=createInterface({input:cp.stdout});
  startup=new Promise((resolve,reject)=>{rl.on("line",l=>{const msg=JSON.parse(l);if(msg.ready)return resolve();const p=pending.get(msg.id);if(p){pending.delete(msg.id);p.resolve(msg)}});cp.on("error",reject);cp.stderr.on("data",d=>console.error(String(d)))});
  await startup;
  mockRpcImpl=(name,args)=>{rpcCalls.push({name,args});return bridge(name,args)};
  mockFromImpl=query;
  const start=await readRows();
  mockPrior={categories:[...mockCategories,legacyCat],sections:[...sections,legacySection],menu_items:normalizedRows(start).map(r=>r.section_id===legacyId?({...r,desc_en:"Prior description"}):r),item_addons:[],item_allergens:[]};
  mockSnapshot=async()=>({data:{categories:[...mockCategories,legacyCat],sections:[...sections,legacySection],menu_items:normalizedRows(await readRows()),item_addons:[],item_allergens:[]},error:null});
},30000);
afterAll(()=>{rl?.close();cp?.stdin.end();cp?.kill()});
beforeEach(()=>{
  window.scrollTo=()=>{};
  window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}});
  localStorage.setItem("nac_menu_manager_onboarding_dismissed_v1","1");
});

test("actual manager stages two independent sections, publishes only selected draft, discards other, and preserves historical review",async()=>{
  const initial=await readRows();
  render(<MenuManager/>);
  const brownie=await screen.findByRole("button",{name:"Move Brownie down"},{timeout:15000});
  await waitFor(()=>expect(brownie).toBeEnabled());
  await waitFor(()=>expect(screen.getByRole("button",{name:"Move Tea down"})).toBeEnabled());
  fireEvent.click(brownie);
  await waitFor(async()=>expect((await bridge("list_menu_reorder_drafts",{p_branch:"khobar"})).data).toHaveLength(1));
  expect(await readRows()).toEqual(initial);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Move Tea down"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Move Tea down"}));
  await waitFor(async()=>expect((await bridge("list_menu_reorder_drafts",{p_branch:"khobar"})).data).toHaveLength(2));
  expect(await readRows()).toEqual(initial);
  fireEvent.click(screen.getByTestId("publish-menu-button"));
  const sheet=await screen.findByTestId("publish-diff-sheet");
  await waitFor(()=>expect(within(sheet).getByText("219 tracked item differences")).toBeInTheDocument());
  expect(within(sheet).getByTestId("confirm-publish-changes")).toBeDisabled();
  fireEvent.click(within(sheet).getByRole("checkbox",{name:"Select order draft for Desserts"}));
  fireEvent.click(within(sheet).getByTestId("publish-private-order-drafts"));
  await waitFor(async()=>expect((await bridge("list_menu_reorder_drafts",{p_branch:"khobar"})).data).toHaveLength(1));
  const changed=await readRows();
  expect(changed.filter(r=>r.section_id===a).map(r=>r.name_en)).toEqual(["Cookie","Brownie"]);
  expect(changed.filter(r=>r.section_id===b)).toEqual(initial.filter(r=>r.section_id===b));
  expect(changed.filter(r=>r.section_id===legacyId)).toEqual(initial.filter(r=>r.section_id===legacyId));
  expect(changed.filter(r=>r.section_id===legacyId)).toHaveLength(219);
  const guest=await bridge("read_fixture_guest_menu");
  expect(guest.error).toBeNull();
  expect(guest.data.filter(r=>r.section_id===a).map(r=>r.name_en)).toEqual(["Cookie","Brownie"]);
  await waitFor(()=>expect(within(sheet).getByRole("checkbox",{name:"Select order draft for Drinks"})).toBeEnabled());
  fireEvent.click(within(sheet).getByRole("checkbox",{name:"Select order draft for Drinks"}));
  fireEvent.click(within(sheet).getByRole("button",{name:"Discard selected drafts"}));
  fireEvent.click(within(sheet).getByRole("button",{name:"Confirm discard"}));
  await waitFor(async()=>expect((await bridge("list_menu_reorder_drafts",{p_branch:"khobar"})).data).toHaveLength(0));
  expect(await readRows()).toEqual(changed);
  expect(rpcCalls.filter(c=>c.name==="publish_menu_reorder_drafts")).toHaveLength(1);
  expect(rpcCalls.find(c=>c.name==="publish_menu_reorder_drafts").args.p_draft_ids).toHaveLength(1);
  expect(rpcCalls.filter(c=>/^(publish_menu_branch|restore_menu_publication|verify_menu_publication)$/.test(c.name))).toHaveLength(0);
  expect(within(sheet).getByTestId("confirm-publish-changes")).toBeDisabled();
  expect((await readRows()).filter(r=>r.section_id===legacyId)).toEqual(initial.filter(r=>r.section_id===legacyId));
  await waitFor(()=>expect(within(sheet).getByText("No private order drafts. Move an item up/down or drag within its section to stage one.")).toBeInTheDocument());
},30000);
});
