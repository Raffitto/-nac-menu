import { supabase } from "./supabase";
import { requireMenuEditorAuth, invalidateMenuCache } from "./menuApi";
import { applyLinkedMenuAvailability, linkedAvailabilityTargets } from "./menuLinkedAvailability";
jest.mock("./supabase",()=>({supabase:{rpc:jest.fn()}}));
jest.mock("./menuApi",()=>({requireMenuEditorAuth:jest.fn(),invalidateMenuCache:jest.fn()}));
jest.mock("./stagingCatalogueGuard",()=>({isStagingCatalogueMode:()=>false}));
const item={id:"one",branch_id:"khobar",placement_group_id:"group",active:true,hidden_until:null,sold_out:false};
const receipt={ok:true,branch_id:"khobar",item_id:"one",visibility_action:null,member_count:2,visibility_changed_count:0,sold_out_changed_count:2,held_count:0};
beforeEach(()=>{jest.clearAllMocks();requireMenuEditorAuth.mockResolvedValue({});supabase.rpc.mockResolvedValue({data:receipt,error:null});});
test("sends branch, exact expected state and independent 86 action",async()=>{
 await expect(applyLinkedMenuAvailability({branchId:"khobar",item,soldOut:true})).resolves.toEqual(receipt);
 expect(supabase.rpc).toHaveBeenCalledWith("apply_menu_linked_availability",{p_branch:"khobar",p_item_id:"one",p_expected_state:{placement_group_id:"group",active:true,hidden_until:null,sold_out:false},p_visibility_action:null,p_hidden_until:null,p_sold_out:true});
 expect(invalidateMenuCache).toHaveBeenCalledTimes(1);
});
test("wrong branch, stale or incomplete row cannot send RPC",async()=>{
 await expect(applyLinkedMenuAvailability({branchId:"riyadh",item,soldOut:true})).rejects.toThrow(/current branch/);
 const {hidden_until,...incomplete}=item;
 await expect(applyLinkedMenuAvailability({branchId:"khobar",item:incomplete,soldOut:true})).rejects.toThrow(/incomplete/);
 await expect(applyLinkedMenuAvailability({branchId:"khobar",item,soldOut:true,isCurrentScope:()=>false})).rejects.toThrow(/No availability request/);
 expect(supabase.rpc).not.toHaveBeenCalled();
});
test("missing RPC and incorrect receipt fail closed without legacy mutation or cache claim",async()=>{
 supabase.rpc.mockResolvedValueOnce({data:null,error:{code:"PGRST202"}});
 await expect(applyLinkedMenuAvailability({branchId:"khobar",item,soldOut:true})).rejects.toThrow(/No direct catalogue fallback/);
 supabase.rpc.mockResolvedValueOnce({data:{...receipt,branch_id:"riyadh"},error:null});
 await expect(applyLinkedMenuAvailability({branchId:"khobar",item,soldOut:true})).rejects.toThrow(/unverified/);
 expect(invalidateMenuCache).not.toHaveBeenCalled();
});
test("bulk exact identity deduplicates only stable links and rejects stale selections",()=>{
 const rows=[item,{...item,id:"two"},{...item,id:"three",placement_group_id:null,name_en:"Same"},{...item,id:"four",placement_group_id:null,name_en:"Same"}];
 expect(linkedAvailabilityTargets([{items:rows}],rows.map(r=>r.id),"khobar").map(x=>x.id)).toEqual(["one","three","four"]);
 expect(()=>linkedAvailabilityTargets([{items:rows}],['one','missing'],"khobar")).toThrow(/outdated branch/);
 expect(()=>linkedAvailabilityTargets([{items:rows}],['one'],"riyadh")).toThrow(/outdated branch/);
});
