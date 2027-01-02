import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MenuManager from "./MenuManager";

let mockRows;
let mockDrafts;
let mockListUnavailable = false;
const mockCategories=[{id:"cat",name_en:"Evening",name_ar:"",slug:"evening-menu",branch_id:"khobar",active:true,sort_order:0}];
const mockSections=[{id:"desserts",name_en:"Desserts",name_ar:"",category_id:"cat",branch_id:"khobar",sort_order:0},{id:"mains",name_en:"Mains",name_ar:"",category_id:"cat",branch_id:"khobar",sort_order:1}];
const mockCanonicalWrite=jest.fn();
const mockRbac={profile:{authenticated:true,email:"qa@example.invalid",role:"developer",allBranches:true,permissions:["manage:menu"]},canAccessAllBranches:()=>true};
const mockItem=(id,name,section,sort_order,active=true)=>({id,name_en:name,name_ar:"",desc_en:"",price:40,calories:100,active,sold_out:false,image:null,section_id:section,category_id:"cat",branch_id:"khobar",sort_order});
const mockSnapshot=()=>({branch_id:"khobar",categories:mockCategories,sections:mockSections,menu_items:mockRows.map(row=>({...row})),item_addons:[],item_allergens:[]});
const mockRpcImplementation=async(name,args)=>{
 if(name==="list_menu_reorder_drafts") return mockListUnavailable ? {error:{code:"PGRST202"}} : {data:mockDrafts.map(row=>({...row})),error:null};
 if(name==="stage_menu_reorder"){
   const draft={id:"draft-dessert",branch_id:args.p_branch,section_id:args.p_section_id,base_order:args.p_expected_order,desired_order:args.p_item_ids};
   mockDrafts=[...mockDrafts.filter(row=>row.section_id!==draft.section_id),draft];
   return {data:draft,error:null};
 }
 if(name==="publish_menu_reorder_drafts"){
   const selected=mockDrafts.filter(draft=>args.p_draft_ids.includes(draft.id));
   selected.forEach(draft=>draft.desired_order.forEach((id,index)=>{
      mockRows=mockRows.map(row=>row.id===id?{...row,sort_order:index}:row);
   }));
   mockDrafts=mockDrafts.filter(draft=>!args.p_draft_ids.includes(draft.id));
   return {data:{ok:true,receipt_id:"synthetic-receipt",branch_id:args.p_branch,draft_ids:args.p_draft_ids,applied_count:3},error:null};
 }
 throw Error("Unexpected RPC "+name);
};
const mockRpc=jest.fn();
jest.mock("../lib/supabase",()=>({
 isSupabaseConfigured:()=>true,
 supabase:{
  rpc:(...args)=>mockRpc(...args),
  from:(table)=>{
    const data=table==="sections"?mockSections:table==="menu_items"?[...mockRows].sort((a,b)=>a.sort_order-b.sort_order):[];
    const builder={select:()=>builder,eq:()=>builder,in:()=>builder,order:()=>builder,abortSignal:()=>builder,
      update:(...args)=>{mockCanonicalWrite(table,...args);return builder;},
      then:(resolve,reject)=>Promise.resolve({data,error:null}).then(resolve,reject)};
    return builder;
  },
 },
}));
jest.mock("./context/RbacContext",()=>({useRbac:()=>mockRbac}));
jest.mock("./hooks/useMobileIntelligenceLayout",()=>({useMobileIntelligenceLayout:()=>false}));
jest.mock("./hooks/useCoarsePointer",()=>({__esModule:true,default:()=>false}));
jest.mock("../lib/stagingCatalogueGuard",()=>({
 ...jest.requireActual("../lib/stagingCatalogueGuard"), isStagingCatalogueMode:()=>false,
}));
jest.mock("../lib/menuApi",()=>({
 ...jest.requireActual("../lib/menuApi"),
 getCategories:async()=>({data:mockCategories,error:null}),
 getAddOns:async()=>({data:[],error:null}),
 getAllergens:async()=>({data:[],error:null}),
 getMenuPublishStatus:async()=>({data:{sync_status:"needs_publish",published_version:4,current_fingerprint:"qa"},error:null}),
 fetchLatestLivePublication:async()=>({data:{version:4,snapshot:{...mockSnapshot(),menu_items:mockRows.map(row=>row.id==="steak"?{...row,price:35}:row)}},error:null}),
 fetchCurrentBranchSnapshot:async()=>({data:mockSnapshot(),error:null}),
 listMenuPublications:async()=>({data:[],error:null}),
 reorderItems:(...args)=>mockCanonicalWrite("reorderItems",...args),
 reorderSections:(...args)=>mockCanonicalWrite("reorderSections",...args),
 moveMenuItemToSection:(...args)=>mockCanonicalWrite("moveMenuItemToSection",...args),
 publishAndVerifyMenuBranch:(...args)=>mockCanonicalWrite("whole-branch-publish",...args),
}));
jest.mock("./MenuManagerDnd",()=>({
 MenuManagerDndProvider:({children})=><div>{children}</div>,
 SortableItemGrid:({children})=><div>{children}</div>,
 SectionFrame:({header,children})=><section>{header}{children}</section>,
 ItemFrame:({children})=><article>{children}</article>,
 isolateInteractivePointer:e=>e.stopPropagation(),
}));
beforeEach(()=>{
 mockRows=[mockItem("cookie","Cookie","desserts",1),mockItem("brownie","Brownie","desserts",2),mockItem("hidden","Hidden Dessert","desserts",3,false),mockItem("steak","Steak","mains",1),mockItem("chicken","Chicken","mains",2)];
 mockDrafts=[{id:"other-draft",branch_id:"khobar",section_id:"mains",base_order:["steak","chicken"],desired_order:["chicken","steak"]}];
 window.scrollTo=jest.fn();mockListUnavailable=false;mockRpc.mockImplementation(mockRpcImplementation);mockRpc.mockClear();mockCanonicalWrite.mockClear();localStorage.clear();
});
test("actual Menu Manager Move Brownie Up stages complete order, then publishes only selected private section",async()=>{
 render(<MenuManager/>);
 const button=await screen.findByRole("button",{name:"Move Brownie up"});
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Move Brownie up"}));
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith("stage_menu_reorder",expect.objectContaining({p_branch:"khobar",p_section_id:"desserts",p_item_ids:["brownie","cookie","hidden"],p_expected_order:["cookie","brownie","hidden"],p_expected_draft_id:null})));
 await waitFor(()=>expect(screen.getByText(/Private order draft saved/)).toBeInTheDocument());
 expect(mockRows.find(row=>row.id==="brownie").sort_order).toBe(2);
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
 fireEvent.click(screen.getByTestId("view-unpublished-changes"));
 const select=await screen.findByLabelText("Select order draft for Desserts");
 await waitFor(()=>expect(select).toBeEnabled());
 expect(screen.getByLabelText("Select order draft for Mains")).not.toBeChecked();
 fireEvent.click(select);
 const publish=screen.getByTestId("publish-private-order-drafts");
 await waitFor(()=>expect(publish).toBeEnabled());
 fireEvent.click(publish);
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith("publish_menu_reorder_drafts",expect.objectContaining({p_branch:"khobar",p_draft_ids:["draft-dessert"]})));
 await waitFor(()=>expect(screen.getByText(/Selected private orders published and verified/)).toBeInTheDocument());
 expect(mockRows.find(row=>row.id==="brownie").sort_order).toBe(0);
 expect(mockRows.find(row=>row.id==="steak")).toMatchObject({price:40,sort_order:1});
 expect(mockDrafts.map(row=>row.id)).toEqual(["other-draft"]);
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});
test("actual Menu Manager disables reorder when private RPC unavailable; never writes canonical rows",async()=>{
 mockListUnavailable=true;
 render(<MenuManager/>);
 const button=await screen.findByRole("button",{name:"Move Brownie up"});
 await waitFor(()=>expect(screen.getByText(/Private reorder unavailable/)).toBeInTheDocument());
 expect(button).toBeDisabled();
 fireEvent.click(button);
 expect(mockRpc.mock.calls.some(([name])=>name==="stage_menu_reorder")).toBe(false);
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});
