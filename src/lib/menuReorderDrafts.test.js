import { canonicalOrder, singleSectionPermutation, previewPrivateReorderDrafts, stageMenuReorder, listMenuReorderDrafts, publishMenuReorderDrafts, discardMenuReorderDrafts, verifySelectedReorderSnapshot, describeOrderDraft } from "./menuReorderDrafts";
jest.mock("./supabase",()=>({supabase:null}));
const item=(id,sort_order,section_id="dessert")=>({id,sort_order,section_id,name_en:id,active:id!=="hidden"});
const items=[item("brownie",2),item("cookie",1),item("hidden",3)];
const section={id:"dessert",items};
const draft={id:"draft-v1",branch_id:"khobar",section_id:"dessert",base_order:["cookie","brownie","hidden"],desired_order:["brownie","cookie","hidden"]};
test("stage uses complete section including hidden placement; preview is pure and rejects stale canonical order",()=>{
 expect(canonicalOrder(items)).toEqual(draft.base_order);
 expect(previewPrivateReorderDrafts([section],[draft])[0].items.map(row=>row.id)).toEqual(draft.desired_order);
 expect(items.map(row=>row.sort_order)).toEqual([2,1,3]);
 const stale={...section,items:[...items,item("new",4)]};
 expect(previewPrivateReorderDrafts([stale],[draft])[0]).toBe(stale);
 const before=[{...section,items:[items[1],items[0],items[2]]}];
 expect(singleSectionPermutation(before,[section])).toMatchObject({sectionId:"dessert",desired:draft.desired_order});
 expect(()=>singleSectionPermutation(before,[{...section,items:items.slice(0,2)}])).toThrow(/across sections/);
 expect(()=>singleSectionPermutation(before,[{...section,id:"other"}])).toThrow(/whole sections/);
});
test("draft RPC does not fall back to canonical writes; exact optimistic draft and complete order passed",async()=>{
 const client={rpc:jest.fn().mockResolvedValue({data:draft,error:null}),from:jest.fn()};
 await stageMenuReorder({branch:"khobar",sectionId:"dessert",baseOrder:draft.base_order,desiredOrder:draft.desired_order,expectedDraftId:"old"},client);
 expect(client.rpc).toHaveBeenCalledWith("stage_menu_reorder",{p_branch:"khobar",p_section_id:"dessert",p_item_ids:draft.desired_order,p_expected_order:draft.base_order,p_expected_draft_id:"old"});
 expect(client.from).not.toHaveBeenCalled();
 client.rpc.mockResolvedValue({error:{code:"PGRST202"}});
 await expect(listMenuReorderDrafts("khobar",client)).rejects.toThrow(/unavailable/i);
 expect(client.from).not.toHaveBeenCalled();
});
test("publish and discard send only selected private draft ids and reject mismatched receipts",async()=>{
 const client={rpc:jest.fn().mockResolvedValueOnce({data:{ok:true,receipt_id:"r",branch_id:"khobar",draft_ids:["draft-v1"]},error:null}).mockResolvedValueOnce({data:{ok:true,branch_id:"khobar",draft_ids:["other"]},error:null}),from:jest.fn()};
 await publishMenuReorderDrafts("khobar",["draft-v1"],"key",client);
 expect(client.rpc).toHaveBeenNthCalledWith(1,"publish_menu_reorder_drafts",{p_branch:"khobar",p_draft_ids:["draft-v1"],p_idempotency_key:"key"});
 await expect(discardMenuReorderDrafts("khobar",["draft-v1"],client)).rejects.toThrow(/receipt/);
 expect(client.rpc).toHaveBeenNthCalledWith(2,"discard_menu_reorder_drafts",{p_branch:"khobar",p_draft_ids:["draft-v1"]});
 expect(client.from).not.toHaveBeenCalled();
});
test("selected snapshot verification and per-placement dependency descriptions remain exact",()=>{
 const snapshot={sections:[{id:"dessert",name_en:"Desserts"}],menu_items:items};
 expect(describeOrderDraft(draft,snapshot)).toMatchObject({sectionName:"Desserts",comparable:true,movements:[{name:"brownie",from:2,to:1},{name:"cookie",from:1,to:2}]});
 expect(verifySelectedReorderSnapshot(snapshot,[draft])).toBe(false);
 expect(verifySelectedReorderSnapshot({menu_items:[item("brownie",1),item("cookie",2),item("hidden",3)]},[draft])).toBe(true);
});
