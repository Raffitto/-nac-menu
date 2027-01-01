import { fetchGoogleReviewSnapshots } from "./googleReviewSnapshotHistory";
import { supabase } from "../../lib/supabase";

jest.mock("../../lib/supabase",()=>({supabase:{from:jest.fn()},isSupabaseConfigured:()=>true}));

test("explicit zero branches never fetch all Google review history", async()=>{
  expect(await fetchGoogleReviewSnapshots([])).toEqual({data:[],error:null});
  expect(supabase.from).not.toHaveBeenCalled();
});

test("scoped snapshot history pages through the PostgREST cap",async()=>{
  const rows=Array.from({length:1002},(_,id)=>({id,branch_id:"khobar"}));
  const q={select:jest.fn().mockReturnThis(),in:jest.fn().mockReturnThis(),order:jest.fn().mockReturnThis(),range:jest.fn((a,b)=>Promise.resolve({data:rows.slice(a,b+1),error:null}))};
  supabase.from.mockReturnValue(q);
  const result=await fetchGoogleReviewSnapshots(["khobar"]);
  expect(result.data).toHaveLength(1002);
  expect(q.in).toHaveBeenCalledWith("branch_id",["khobar"]);
  expect(q.range).toHaveBeenNthCalledWith(1,0,999);
  expect(q.range).toHaveBeenNthCalledWith(2,1000,1999);
});
