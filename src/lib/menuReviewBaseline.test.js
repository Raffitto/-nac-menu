import { resetMenuReviewBaseline } from "./menuReviewBaseline";

const receipt = {id:"baseline",branch_id:"khobar",status:"publishing",snapshot_fingerprint:"fp"};
const verified = {...receipt,status:"live",verification_result:{verified:true}};
const status = {branch_id:"khobar",sync_status:"healthy",current_fingerprint:"fp",guest_fingerprint:"fp"};
const client = (...values) => ({rpc:jest.fn().mockImplementation(async()=>({data:values.shift(),error:null}))});

test("baseline reset writes only audit metadata and verifies current fingerprint",async()=>{
 const api=client(receipt,verified,status);
 await expect(resetMenuReviewBaseline("khobar","baseline-1",api)).resolves.toEqual({verified,status});
 expect(api.rpc.mock.calls).toEqual([["publish_menu_branch",{p_branch:"khobar",p_change_summary:{action:"baseline_reset",entity_type:"menu_branch",entity_id:"khobar",changed_fields:{reason:"accept_current_live_as_baseline"}},p_idempotency_key:"baseline-1"}],["verify_menu_publication",{p_publication_id:"baseline"}],["get_menu_publish_status",{p_branch:"khobar"}]]);
});
test("existing verified identical baseline does not re-verify or mutate prior live receipt",async()=>{
 const api=client(verified,status);
 await expect(resetMenuReviewBaseline("khobar","baseline-2",api)).resolves.toBeDefined();
 expect(api.rpc.mock.calls.map(call=>call[0])).toEqual(["publish_menu_branch","get_menu_publish_status"]);
});
test.each([
 [{...receipt,branch_id:"jeddah"},verified,status],
 [receipt,{...verified,status:"failed",verification_result:{verified:false}},status],
 [receipt,verified,{...status,current_fingerprint:"changed",sync_status:"needs_publish"}],
])("baseline reset fails closed for scope or race verification mismatch",async(...values)=>{
 const api=client(...values);
 await expect(resetMenuReviewBaseline("khobar","baseline-3",api)).rejects.toThrow();
 expect(api.rpc.mock.calls.some(([name])=>name.includes("restore")||name.includes("draft"))).toBe(false);
});
