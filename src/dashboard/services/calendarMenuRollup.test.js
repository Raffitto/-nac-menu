import {readCalendarMenuReport} from "./calendarMenuRollup";
const missing={error:{code:"PGRST202",message:"Could not find function"}};

test("missing scoped RPC never substitutes unrelated rolling period", async()=>{
 const client={rpc:jest.fn().mockResolvedValueOnce(missing).mockResolvedValueOnce({data:{funnel:{qr_scans:999},by_hour:[{business_day_key:"2027-01-01"}]},error:null})};
 const result=await readCalendarMenuReport(client,{branchId:"khobar",start:"2026-12-20",end:"2026-12-26",legacyHours:168});
 expect(result.data.legacy).toBeNull();
 expect(result.data.reason).toMatch(/not connected/);
});

test("denied scoped aggregate does not fall back to less restrictive rolling RPC", async()=>{
 const client={rpc:jest.fn().mockResolvedValue({error:{code:"42501",message:"denied"}})};
 const result=await readCalendarMenuReport(client,{branchId:"riyadh",start:"2027-01-01",end:"2027-01-01",legacyHours:24});
 expect(client.rpc).toHaveBeenCalledTimes(1);
 expect(result.data.reason).toMatch(/Scoped menu analytics/);
});

test("legacy fallback is accepted only when all requested calendar dates exactly match",async()=>{
 const raw={funnel:{qr_scans:17},by_hour:[{business_day_key:"2027-01-01"},{business_day_key:"2027-01-02"}]};
 const client={rpc:jest.fn().mockResolvedValueOnce(missing).mockResolvedValueOnce({data:raw,error:null})};
 const result=await readCalendarMenuReport(client,{branchId:"khobar",start:"2027-01-01",end:"2027-01-02",legacyHours:48});
 expect(result.data.legacy).toEqual(raw);
});
