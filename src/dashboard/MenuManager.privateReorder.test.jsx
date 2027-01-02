import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MenuManager from "./MenuManager";
import { guestDisplayOrder } from "../lib/menuReorderDrafts";

let mockRows;
let mockDrafts;
let mockListUnavailable = false;
let mockBaseline = null;
let mockBaselineFail = false;
let mockContentDrafts=[];
let mockContentUnavailable=false;
const mockCategories=[{id:"cat",name_en:"Evening",name_ar:"",slug:"evening-menu",branch_id:"khobar",active:true,sort_order:0}];
const mockSections=[{id:"desserts",name_en:"Desserts",name_ar:"",category_id:"cat",branch_id:"khobar",sort_order:0,guest_order_mode:"legacy"},{id:"mains",name_en:"Mains",name_ar:"",category_id:"cat",branch_id:"khobar",sort_order:1,guest_order_mode:"legacy"}];
const mockCanonicalWrite=jest.fn();
const mockRbac={profile:{authenticated:true,email:"qa@example.invalid",role:"developer",allBranches:true,permissions:["manage:menu"]},canAccessAllBranches:()=>true};
const mockItem=(id,name,section,sort_order,active=true)=>({id,name_en:name,name_ar:"",desc_en:"",desc_ar:"",price:"40",calories:"100",vegetarian:false,vegan:false,featured:false,new_item:false,placement_group_id:null,active,sold_out:false,image:null,section_id:section,category_id:"cat",branch_id:"khobar",sort_order});
const mockSnapshot=()=>({branch_id:"khobar",categories:mockCategories,sections:mockSections.map(s=>({...s})),menu_items:mockRows.map(row=>({...row})),item_addons:[],item_allergens:[]});
const mockRpcImplementation=async(name,args)=>{
 if(name==="list_menu_item_edit_drafts") return mockContentUnavailable?{error:{code:"PGRST202"}}:{data:mockContentDrafts,error:null};
 if(name==="stage_menu_item_edit") {
   const draft={id:"edit-brownie",branch_id:args.p_branch,item_id:args.p_item_id,scope:args.p_scope,placement_ids:Object.keys(args.p_expected_values),changes:args.p_changes,base_values:args.p_expected_values};
   mockContentDrafts=[...mockContentDrafts.filter(row=>row.id!==args.p_expected_draft_id),draft];return {data:draft,error:null};
 }
 if(name==="publish_menu_item_edit_drafts") {
   const selected=mockContentDrafts.filter(row=>args.p_draft_ids.includes(row.id));
   for(const draft of selected) mockRows=mockRows.map(row=>draft.placement_ids.includes(row.id)?{...row,...draft.changes}:row);
   mockContentDrafts=mockContentDrafts.filter(row=>!args.p_draft_ids.includes(row.id));return {data:{ok:true,receipt_id:"content-receipt",branch_id:args.p_branch,draft_ids:args.p_draft_ids},error:null};
 }
 if(name==="discard_menu_item_edit_drafts") {mockContentDrafts=mockContentDrafts.filter(row=>!args.p_draft_ids.includes(row.id));return {data:{ok:true,branch_id:args.p_branch,draft_ids:args.p_draft_ids},error:null};}
 if(name==="publish_menu_branch") return {data:{id:"baseline",branch_id:args.p_branch,status:"publishing",snapshot_fingerprint:"new-fingerprint"},error:null};
 if(name==="verify_menu_publication") {
   if (!mockBaselineFail) mockBaseline=mockSnapshot();
   return {data:{id:"baseline",branch_id:"khobar",status:mockBaselineFail?"failed":"live",snapshot_fingerprint:"new-fingerprint",verification_result:{verified:!mockBaselineFail}},error:null};
 }
 if(name==="get_menu_publish_status") return {data:{branch_id:"khobar",sync_status:"healthy",current_fingerprint:"new-fingerprint",guest_fingerprint:"new-fingerprint"},error:null};
 if(name==="list_menu_reorder_drafts") return mockListUnavailable ? {error:{code:"PGRST202"}} : {data:mockDrafts.map(row=>({...row})),error:null};
 if(name==="stage_menu_reorder"){
   const draft={id:"draft-dessert",branch_id:args.p_branch,section_id:args.p_section_id,base_order:args.p_expected_order,base_display_order:guestDisplayOrder({...mockSections.find(s=>s.id===args.p_section_id),items:mockRows.filter(row=>row.section_id===args.p_section_id)}),base_guest_order_mode:args.p_expected_guest_order_mode,desired_order:args.p_item_ids};
   mockDrafts=[...mockDrafts.filter(row=>row.section_id!==draft.section_id),draft];
   return {data:draft,error:null};
 }
 if(name==="discard_menu_reorder_drafts"){
   mockDrafts=mockDrafts.filter(row=>!args.p_draft_ids.includes(row.id));
   return {data:{ok:true,branch_id:args.p_branch,draft_ids:args.p_draft_ids,discarded_count:args.p_draft_ids.length},error:null};
 }
 if(name==="publish_menu_reorder_drafts"){
   const selected=mockDrafts.filter(draft=>args.p_draft_ids.includes(draft.id));
   selected.forEach(draft=>{mockSections.find(s=>s.id===draft.section_id).guest_order_mode="canonical";draft.desired_order.forEach((id,index)=>{
      mockRows=mockRows.map(row=>row.id===id?{...row,sort_order:index}:row);
   });});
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
    let data=table==="sections"?mockSections:table==="menu_items"?[...mockRows].sort((a,b)=>a.sort_order-b.sort_order):[];
    const builder={select:()=>builder,eq:(field,value)=>{data=data.filter(row=>row[field]===value);return builder;},in:(field,values)=>{data=data.filter(row=>values.includes(row[field]));return builder;},order:()=>builder,abortSignal:()=>builder,
      maybeSingle:async()=>({data:data[0]||null,error:null}),update:(...args)=>{mockCanonicalWrite(table,...args);return builder;},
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
 fetchLatestLivePublication:async()=>({data:{version:4,snapshot:mockBaseline || {...mockSnapshot(),menu_items:mockRows.map(row=>row.id==="steak"?{...row,price:35}:row)}},error:null}),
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
 mockSections.forEach(section=>{section.guest_order_mode="legacy";});
 mockRows=[mockItem("cookie","Cookie","desserts",1),mockItem("brownie","Brownie","desserts",2),mockItem("hidden","Hidden Dessert","desserts",3,false),mockItem("steak","Steak","mains",1),mockItem("chicken","Chicken","mains",2)];
 mockDrafts=[{id:"other-draft",branch_id:"khobar",section_id:"mains",base_order:["steak","chicken"],base_display_order:["steak","chicken"],base_guest_order_mode:"legacy",desired_order:["chicken","steak"]}];
 window.scrollTo=jest.fn();mockListUnavailable=false;mockBaseline=null;mockBaselineFail=false;mockContentDrafts=[];mockContentUnavailable=false;mockRpc.mockImplementation(mockRpcImplementation);mockRpc.mockClear();mockCanonicalWrite.mockClear();localStorage.clear();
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
 expect(mockRows.find(row=>row.id==="steak")).toMatchObject({price:"40",sort_order:1});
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

test("inline section action publishes only Brownie order, and discards another draft without live writes", async()=>{
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Move Brownie up"}));
 const publish=await screen.findByRole("button",{name:"Publish order for Desserts"});
 await waitFor(()=>expect(publish).toBeEnabled());
 expect(mockRows.find(row=>row.id==="brownie").sort_order).toBe(2);
 fireEvent.click(publish);
 await waitFor(()=>expect(mockRows.find(row=>row.id==="brownie").sort_order).toBe(0));
 expect(mockRpc).toHaveBeenCalledWith("publish_menu_reorder_drafts",expect.objectContaining({p_draft_ids:["draft-dessert"]}));
 expect(mockDrafts.map(row=>row.id)).toEqual(["other-draft"]);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Discard order draft for Mains"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Discard order draft for Mains"}));
 expect(mockRpc.mock.calls.some(([name])=>name==="discard_menu_reorder_drafts")).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"Confirm discard Mains"}));
 await waitFor(()=>expect(mockDrafts).toEqual([]));
 expect(mockRpc).toHaveBeenCalledWith("discard_menu_reorder_drafts",{p_branch:"khobar",p_draft_ids:["other-draft"]});
 expect(mockRows.find(row=>row.id==="steak")).toMatchObject({price:"40",sort_order:1});
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});

test("clear reviewed history records and verifies metadata only, preserving private drafts and canonical menu", async()=>{
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 const before=JSON.stringify(mockRows);
 fireEvent.click(screen.getByTestId("view-unpublished-changes"));
 const clear=await screen.findByRole("button",{name:"Clear reviewed history"});
 await waitFor(()=>expect(clear).toBeEnabled());
 fireEvent.click(clear);
 expect(mockRpc.mock.calls.some(([name])=>name==="publish_menu_branch")).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"Confirm clear reviewed history"}));
 await waitFor(()=>expect(screen.getByText(/Review history cleared against the current menu/)).toBeInTheDocument());
 expect(mockRpc).toHaveBeenCalledWith("publish_menu_branch",expect.objectContaining({p_branch:"khobar",p_change_summary:expect.objectContaining({action:"baseline_reset"})}));
 expect(mockRpc).toHaveBeenCalledWith("verify_menu_publication",{p_publication_id:"baseline"});
 expect(mockRpc).toHaveBeenCalledWith("get_menu_publish_status",{p_branch:"khobar"});
 expect(JSON.stringify(mockRows)).toBe(before);
 expect(mockDrafts.map(row=>row.id)).toEqual(["other-draft"]);
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
 expect(screen.getByText(/0 tracked item differences/)).toBeInTheDocument();
});
test("failed baseline verification does not claim cleared history",async()=>{
 mockBaselineFail=true;
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByTestId("view-unpublished-changes"));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Clear reviewed history"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Clear reviewed history"}));
 fireEvent.click(screen.getByRole("button",{name:"Confirm clear reviewed history"}));
 await waitFor(()=>expect(screen.getByText(/review baseline could not be verified/)).toBeInTheDocument());
 expect(mockBaseline).toBeNull();
 expect(mockDrafts.map(row=>row.id)).toEqual(["other-draft"]);
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});

test("default content edit preserves intentionally different linked menu prices",async()=>{
 mockRows=mockRows.map(row=>row.id==="brownie"?{...row,price:"59",placement_group_id:"group"}:row.id==="hidden"?{...row,price:"45",placement_group_id:"group"}:row);
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Edit Brownie"}));
 const save=await screen.findByRole("button",{name:"Save private edit"});
 await waitFor(()=>expect(save).toBeEnabled());
 expect(screen.getByRole("radio",{name:/This placement only/})).toBeChecked();
 fireEvent.change(screen.getByRole("textbox",{name:"Price"}),{target:{value:"60"}});
 fireEvent.click(save);
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith("stage_menu_item_edit",{p_branch:"khobar",p_item_id:"brownie",p_changes:{price:"60"},p_expected_values:{brownie:{price:"59"}},p_expected_draft_id:null,p_scope:"placement"}));
 expect(mockRows.find(row=>row.id==="brownie").price).toBe("59");
 expect(mockRows.find(row=>row.id==="hidden").price).toBe("45");
 const publish=await screen.findByRole("button",{name:"Publish edit for Brownie in Desserts"});
 await waitFor(()=>expect(publish).toBeEnabled());fireEvent.click(publish);
 await waitFor(()=>expect(mockRows.find(row=>row.id==="brownie").price).toBe("60"));
 expect(mockRows.find(row=>row.id==="hidden").price).toBe("45");
 expect(mockRows.find(row=>row.id==="steak").price).toBe("40");
 expect(mockDrafts.map(row=>row.id)).toEqual(["other-draft"]);
 expect(mockRpc).toHaveBeenCalledWith("publish_menu_item_edit_drafts",expect.objectContaining({p_branch:"khobar",p_draft_ids:["edit-brownie"]}));
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});
test("explicit linked opt-in previews both prior values and stages all placements",async()=>{
 mockRows=mockRows.map(row=>row.id==="brownie"?{...row,price:"59",placement_group_id:"group"}:row.id==="hidden"?{...row,price:"45",placement_group_id:"group"}:row);
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Edit Brownie"}));
 const save=await screen.findByRole("button",{name:"Save private edit"});
 await waitFor(()=>expect(save).toBeEnabled());
 fireEvent.click(screen.getByRole("radio",{name:/All 2 linked placements/}));
 fireEvent.change(screen.getByRole("textbox",{name:"Price"}),{target:{value:"55"}});
 expect(screen.getByTestId("item-edit-scope")).toHaveTextContent("current price 59 → 55");
 expect(screen.getByTestId("item-edit-scope")).toHaveTextContent("current price 45 → 55");
 fireEvent.click(save);
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith("stage_menu_item_edit",{p_branch:"khobar",p_item_id:"brownie",p_changes:{price:"55"},p_expected_values:{brownie:{price:"59"},hidden:{price:"45"}},p_expected_draft_id:null,p_scope:"linked"}));
 expect(mockRows.find(row=>row.id==="hidden").price).toBe("45");
 const publish=await screen.findByRole("button",{name:"Publish linked edit for Brownie in Desserts"});
 await waitFor(()=>expect(publish).toBeEnabled());fireEvent.click(publish);
 await waitFor(()=>expect(mockRows.find(row=>row.id==="brownie").price).toBe("55"));
 expect(mockRows.find(row=>row.id==="hidden").price).toBe("55");
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});
test("missing content RPC fails closed and never performs direct item save",async()=>{
 mockContentUnavailable=true;render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Edit Brownie"}));
 const save=await screen.findByRole("button",{name:"Save private edit"});
 expect(save).toBeDisabled();expect(mockCanonicalWrite).not.toHaveBeenCalled();
});

test("actual legacy TV order is displayed and selecting raw-equal order explicitly switches only its section", async()=>{
 mockRows=mockRows.map(row=>row.id==="cookie"?{...row,name_en:"Crushed Milk Chocolate Cookies",sort_order:2}:row.id==="brownie"?{...row,sort_order:1}:row);
 render(<MenuManager/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Move Brownie up"})).toBeEnabled());
 expect(screen.getByText(/Current guest\/TV order follows/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Move Brownie up"}));
 await waitFor(()=>expect(mockRpc).toHaveBeenCalledWith("stage_menu_reorder",expect.objectContaining({p_section_id:"desserts",p_item_ids:["brownie","cookie","hidden"],p_expected_order:["brownie","cookie","hidden"],p_expected_guest_order_mode:"legacy"})));
 expect(mockSections.find(s=>s.id==="desserts").guest_order_mode).toBe("legacy");
 const publish=await screen.findByRole("button",{name:"Publish order for Desserts"});
 await waitFor(()=>expect(publish).toBeEnabled());fireEvent.click(publish);
 await waitFor(()=>expect(screen.getByText(/Selected private orders published and verified/)).toBeInTheDocument());
 expect(mockSections.find(s=>s.id==="desserts").guest_order_mode).toBe("canonical");
 expect(mockSections.find(s=>s.id==="mains").guest_order_mode).toBe("legacy");
 expect(mockCanonicalWrite).not.toHaveBeenCalled();
});
