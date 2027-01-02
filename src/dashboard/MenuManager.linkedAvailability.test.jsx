import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MenuManager from "./MenuManager";
let mockRows,mockHeld,mockMissingRpc;
const mockCategories=[['e','Evening','evening','khobar'],['d','Daytime','daytime','khobar'],['b','Breakfast','breakfast','khobar'],['s','Desserts','desserts','khobar'],['r','Riyadh Evening','evening','riyadh']].map(([id,name_en,slug,branch_id],sort_order)=>({id,name_en,slug,branch_id,active:true,sort_order,name_ar:""}));
const mockSections=[['e1','Evening Mains','e','khobar'],['d1','Daytime Mains','d','khobar'],['b1','Breakfast','b','khobar'],['s1','Desserts','s','khobar'],['r1','Riyadh Mains','r','riyadh']].map(([id,name_en,category_id,branch_id],sort_order)=>({id,name_en,category_id,branch_id,sort_order,name_ar:""}));
const mockRbac={profile:{authenticated:true,email:"qa@example.invalid",role:"developer",allBranches:true,permissions:["manage:menu"]},canAccessAllBranches:()=>true};
const mockItem=(id,name,section,branch,active=true,group=null)=>({id,name_en:name,name_ar:"",desc_en:"",desc_ar:"",price:"45",calories:"100",vegetarian:false,vegan:false,featured:false,new_item:false,placement_group_id:group,active,hidden_until:null,sold_out:false,image:null,section_id:section,branch_id:branch,sort_order:1});
const mockSnapshot=branch=>({branch_id:branch,categories:mockCategories.filter(x=>x.branch_id===branch),sections:mockSections.filter(x=>x.branch_id===branch),menu_items:mockRows.filter(x=>x.branch_id===branch).map(row=>({...row})),item_addons:[],item_allergens:[]});
const mockDirectWrite=jest.fn();const mockRpc=jest.fn();
const mockAvailability=async(name,args)=>{
 if(name==="list_menu_reorder_drafts" || name==="list_menu_item_edit_drafts")return {data:[],error:null};
 if(name!=="apply_menu_linked_availability")throw Error(`Unexpected RPC ${name}`);
 if(mockMissingRpc)return {error:{code:"PGRST202"}};
 const source=mockRows.find(x=>x.id===args.p_item_id && x.branch_id===args.p_branch);
 if(!source)throw Error("wrong branch");
 const ids=mockRows.filter(x=>x.branch_id===args.p_branch && (x.id===source.id || source.placement_group_id && x.placement_group_id===source.placement_group_id)).map(x=>x.id);
 let vis=0,sold=0;
 mockRows=mockRows.map(x=>{if(!ids.includes(x.id))return x;let next={...x};
   if(args.p_visibility_action==="hide_group" && x.active!==false){mockHeld.add(x.id);next.active=false;vis++;}
   if(args.p_visibility_action==="restore_group" && mockHeld.has(x.id)){mockHeld.delete(x.id);next.active=true;vis++;}
   if(args.p_sold_out!==null && args.p_sold_out!==x.sold_out){next.sold_out=args.p_sold_out;sold++;}return next;});
 return {data:{ok:true,branch_id:args.p_branch,item_id:args.p_item_id,visibility_action:args.p_visibility_action,visibility_changed_count:vis,sold_out_changed_count:sold,held_count:mockHeld.size,member_count:ids.length},error:null};
};
jest.mock("../lib/supabase",()=>({isSupabaseConfigured:()=>true,supabase:{
 auth:{getSession:async()=>({data:{session:{user:{id:"synthetic"}}},error:null})},
 rpc:(...args)=>mockRpc(...args),from:table=>{let data=table==='sections'?mockSections:table==='menu_items'?mockRows:[];const builder={select:()=>builder,eq:(field,value)=>{data=data.filter(x=>x[field]===value);return builder;},in:(field,values)=>{data=data.filter(x=>values.includes(x[field]));return builder;},order:()=>builder,abortSignal:()=>builder,maybeSingle:async()=>({data:data[0]||null,error:null}),update:(...args)=>{mockDirectWrite(table,...args);return builder;},then:(resolve,reject)=>Promise.resolve({data,error:null}).then(resolve,reject)};return builder;}
}}));
jest.mock("./context/RbacContext",()=>({useRbac:()=>mockRbac}));
jest.mock("./hooks/useMobileIntelligenceLayout",()=>({useMobileIntelligenceLayout:()=>false}));
jest.mock("./hooks/useCoarsePointer",()=>({__esModule:true,default:()=>false}));
jest.mock("./menuAvailability",()=>({usesLiveAvailability:()=>true}));
jest.mock("../lib/stagingCatalogueGuard",()=>({...jest.requireActual("../lib/stagingCatalogueGuard"),isStagingCatalogueMode:()=>false}));
jest.mock("../lib/menuApi",()=>({...jest.requireActual("../lib/menuApi"),
 getCategories:async({branchId})=>({data:mockCategories.filter(x=>x.branch_id===branchId),error:null}),getAddOns:async()=>({data:[],error:null}),getAllergens:async()=>({data:[],error:null}),
 getMenuPublishStatus:async()=>({data:{sync_status:"healthy",published_version:4,current_fingerprint:"qa"},error:null}),
 fetchLatestLivePublication:async(branch)=>({data:{version:4,snapshot:mockSnapshot(branch)},error:null}),fetchCurrentBranchSnapshot:async(branch)=>({data:mockSnapshot(branch),error:null}),listMenuPublications:async()=>({data:[],error:null}),
}));
jest.mock("./MenuManagerDnd",()=>({MenuManagerDndProvider:({children})=><div>{children}</div>,SortableItemGrid:({children})=><div>{children}</div>,SectionFrame:({header,children})=><section>{header}{children}</section>,ItemFrame:({children})=><article>{children}</article>,isolateInteractivePointer:e=>e.stopPropagation()}));
beforeEach(()=>{mockRows=[mockItem('evening','Evening steak','e1','khobar'),mockItem('dessert','Shared brownie','s1','khobar',true,'g'),mockItem('breakfast','Breakfast brownie','b1','khobar',true,'g'),mockItem('hidden','Independent hidden clone','d1','khobar',false,'g'),mockItem('same-name','Shared brownie','e1','khobar',true,null),mockItem('riyadh','Riyadh brownie','r1','riyadh',true,'g')];mockHeld=new Set();mockMissingRpc=false;mockRpc.mockImplementation(mockAvailability);mockRpc.mockClear();mockDirectWrite.mockClear();localStorage.clear();window.scrollTo=jest.fn();});
async function openDessert(){await screen.findByText("Evening steak");fireEvent.click(screen.getByRole('button',{name:'Shared Desserts'}));await screen.findByRole('heading',{name:'Evening / Shared Desserts'});await screen.findByText('Shared brownie');return screen.getByText('Shared brownie').closest('article');}
jest.setTimeout(20000);
test("actual MenuManager context edits the canonical Dessert source; linked hide/restore and 86 use branch-scoped RPC only",async()=>{
 render(<MenuManager/>);const card=await openDessert();
 expect(screen.getByText(/Breakfast placements remain separate/)).toBeInTheDocument();
 fireEvent.click(within(card).getByRole('button',{name:'Mark sold out on guest menu'}));
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith('apply_menu_linked_availability',expect.objectContaining({p_branch:'khobar',p_item_id:'dessert',p_visibility_action:null,p_sold_out:true,p_expected_state:{active:true,hidden_until:null,sold_out:false,placement_group_id:'g'}})));
 await screen.findByRole('button',{name:'Mark available on guest menu'});
 await waitFor(()=>expect(screen.getByRole('button',{name:'Change guest menu visibility'})).toBeEnabled());
 expect(mockRows.find(x=>x.id==='breakfast').sold_out).toBe(true);expect(mockRows.find(x=>x.id==='riyadh').sold_out).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Change guest menu visibility'}));
 fireEvent.click(screen.getByRole('radio',{name:'Hide all exact linked placements until restored'}));fireEvent.click(screen.getByRole('button',{name:'Update live availability'}));
 await waitFor(()=>expect(mockRows.find(x=>x.id==='dessert').active).toBe(false));
 expect(mockRpc).toHaveBeenCalledWith('apply_menu_linked_availability',expect.objectContaining({p_item_id:'dessert',p_visibility_action:'hide_group',p_sold_out:null}));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Update live availability'})).not.toBeInTheDocument());
 await waitFor(()=>expect(screen.getByRole('button',{name:'Change guest menu visibility'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Change guest menu visibility'}));fireEvent.click(screen.getByRole('radio',{name:'Restore previously linked hides'}));fireEvent.click(screen.getByRole('button',{name:'Update live availability'}));
 await waitFor(()=>expect(mockRows.find(x=>x.id==='breakfast').active).toBe(true));
 expect(mockRows.find(x=>x.id==='hidden').active).toBe(false);expect(mockRows.find(x=>x.id==='same-name').active).toBe(true);expect(mockRows.find(x=>x.id==='riyadh').active).toBe(true);
 expect(mockDirectWrite).not.toHaveBeenCalled();
});
test("actual MenuManager changing branch closes availability modal; unavailable RPC does not mutate direct rows",async()=>{
 render(<MenuManager/>);await openDessert();fireEvent.click(screen.getByRole('button',{name:'Change guest menu visibility'}));
 fireEvent.change(screen.getByRole('combobox',{name:'Select branch'}),{target:{value:'riyadh'}});
 await screen.findByText('Riyadh brownie');expect(screen.queryByRole('button',{name:'Update live availability'})).not.toBeInTheDocument();expect(mockRpc.mock.calls.filter(([n])=>n==='apply_menu_linked_availability')).toHaveLength(0);
 mockMissingRpc=true;fireEvent.click(screen.getByRole('button',{name:'Mark sold out on guest menu'}));await screen.findByText(/No direct catalogue fallback/);
 expect(mockRows.find(x=>x.id==='riyadh').sold_out).toBe(false);expect(mockDirectWrite).not.toHaveBeenCalled();
});
