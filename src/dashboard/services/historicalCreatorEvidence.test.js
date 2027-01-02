import {
  buildHistoricalCreatorEvidence, compareHistoricalCreatorTrend,
  fetchHistoricalCreatorEvidence, historicalCreatorWindows, planHistoricalCreatorReads,
} from "./historicalCreatorEvidence";
import { PERMISSIONS } from "../config/rbac";

const branchId="khobar", weekEnding="2026-12-26";
const row=(date,id,metrics={},extras={})=>({
  business_date:date,business_key:id,branch_id:branchId,report_type:"sales_by_creator",
  grain:"day",is_current:true,metrics:{net_sales:100,order_count:2,guest_count:4,...metrics},...extras,
});
const read=(start,end,rows,ok=true)=>({start,end,rows,ok});
const profile={authenticated:true,email:"manager@example.invalid",allBranches:false,branchIds:[branchId],
  permissions:[PERMISSIONS.VIEW_REPORTS]};

test("plans exact current/prior periods and only required trailing overlap dates",()=>{
  const windows=historicalCreatorWindows(weekEnding);
  expect(windows.ytd).toMatchObject({start:"2026-01-01",end:weekEnding});
  expect(windows.lyYtd).toMatchObject({start:"2025-01-01",end:"2025-12-26"});
  expect(windows.trend90.dates).toHaveLength(90);
  expect(planHistoricalCreatorReads(windows)).toEqual([
    {start:"2025-01-01",end:"2025-12-26"},{start:"2026-01-01",end:weekEnding},
  ]);
  expect(planHistoricalCreatorReads(historicalCreatorWindows("2027-01-02"))).toEqual([
    {start:"2026-01-01",end:"2026-01-02"},{start:"2026-10-05",end:"2027-01-02"},
  ]);
});

test("preserves separate historical totals, including explicitly measured zero, while missing dates stay unknown",()=>{
  const result=buildHistoricalCreatorEvidence({branchId,weekEnding,reads:[
    read("2026-01-01",weekEnding,[
      row("2026-12-25","a",{net_sales:"174.82",order_count:"4",guest_count:"6"}),
      row("2026-12-25","b",{net_sales:10.18,order_count:1,guest_count:2}),
      row("2026-12-26","zero",{net_sales:0,order_count:0,guest_count:0}),
      row("2026-12-26","out",{net_sales:999},{branch_id:"hettin"}),
      row("2026-12-27","future",{net_sales:800}),
    ]),
    read("2025-01-01","2025-12-26",[row("2025-12-26","prior",{net_sales:50})]),
  ]});
  expect(result.periods.ytd).toMatchObject({
    coveredNetMinor:18500,checks:5,covers:8,
    coverage:{available:1,expected:360,complete:false},invalidDates:["2026-12-26"],
  });
  expect(result.periods.lyYtd).toMatchObject({coveredNetMinor:5000,checks:2,covers:4});
  expect(result.daily.map(d=>d.date)).toEqual(["2025-12-26","2026-12-25"]);
  const zero=buildHistoricalCreatorEvidence({branchId,weekEnding,reads:[
    read("2026-01-01",weekEnding,[row("2026-12-26","z",{net_sales:0,order_count:0,guest_count:0})]),
  ]});
  expect(zero.periods.ytd).toMatchObject({coveredNetMinor:0,checks:0,covers:0,coverage:{available:1}});
  expect(zero.periods.lyYtd.coveredNetMinor).toBeNull();
});

test("invalidates entire aggregate date for duplicate key, null metrics, malformed counts or failed reads",()=>{
  const result=buildHistoricalCreatorEvidence({branchId,weekEnding,reads:[
    read("2026-01-01",weekEnding,[
      row("2026-12-22","a"),row("2026-12-22","a"),
      row("2026-12-23","b"),row("2026-12-23","c",{net_sales:null}),
      row("2026-12-24","d",{order_count:" "}),
      row("2026-12-25","e",{guest_count:4.5}),
      row("2026-12-26","f",{net_sales:115}),
    ]),
    read("2025-01-01","2025-12-26",[row("2025-12-26","failed")],false),
  ]});
  expect(result.periods.ytd).toMatchObject({
    coveredNetMinor:11500,coverage:{available:1},invalidDates:["2026-12-22","2026-12-23","2026-12-24","2026-12-25"],
  });
  expect(result.periods.lyYtd).toMatchObject({coveredNetMinor:null,queriedDays:0});
  expect(result.failedRanges).toEqual([{start:"2025-01-01",end:"2025-12-26"}]);
});

test("compares only same-calendar trailing overlap, counts unavailable and checks/covers discrepancies explicitly",()=>{
  const evidence=buildHistoricalCreatorEvidence({branchId,weekEnding,reads:[
    read("2026-01-01",weekEnding,[
      row("2026-01-01","historical"),row("2026-12-22","near",{net_sales:100.02}),
      row("2026-12-23","different",{net_sales:200}),
      row("2026-12-24","checks",{net_sales:100,order_count:3}),
      row("2026-12-25","missing"),
      row("2026-12-26","duplicate"),
    ]),
  ]});
  const canonical=(date,netSalesMinor=10000,orders=2,guests=4)=>({date,netSalesMinor,orders,guests});
  const comparison=compareHistoricalCreatorTrend(evidence,[
    canonical("2026-01-01"),canonical("2026-12-22"),canonical("2026-12-23"),
    canonical("2026-12-24"),canonical("2026-12-25",null),canonical("2026-12-26"),canonical("2026-12-26"),
  ]);
  expect(comparison).toMatchObject({expected:90,creatorDays:5,canonicalDays:3,comparedDays:3,matchingDays:1,
    discrepancies:[
      expect.objectContaining({date:"2026-12-23",netDeltaMinor:10000}),
      expect.objectContaining({date:"2026-12-24",checkDelta:1}),
    ]});
  expect(compareHistoricalCreatorTrend(evidence,[])).toMatchObject({comparedDays:0,matchingDays:0,discrepancies:[]});
});

function testClient(rowsByStart={},sessionIds=["account","account"]) {
  const reads=[];
  const client={
    auth:{getSession:jest.fn(async()=>({data:{session:{user:{id:sessionIds.shift()}}}}))},
    from:jest.fn((table)=>{
      const filter={table,order:[],ranges:[]};
      const q={
        select(){return q;},eq(k,v){filter[k]=v;return q;},
        gte(k,v){filter.start=v;return q;},lte(k,v){filter.end=v;return q;},
        order(k){filter.order.push(k);return q;},
        range:jest.fn(async(start,end)=>{
          filter.ranges.push([start,end]);
          const input=rowsByStart[filter.start];
          if(input instanceof Error)return {error:{message:input.message}};
          return {data:(input||[]).slice(start,end+1)};
        }),
      };
      reads.push(filter);return q;
    }),
  };
  return {client,reads};
}

test("authorized fetch uses exact branch/current day grain, stable pagination and partial failure isolation",async()=>{
  const {client,reads}=testClient({
    "2026-01-01":Array.from({length:1001},(_,i)=>row("2026-12-26",String(i),{net_sales:1,order_count:1,guest_count:1})),
    "2025-01-01":new Error("timeout"),
  });
  const result=await fetchHistoricalCreatorEvidence({client,profile,accountId:"account",branchId,weekEnding});
  expect(result.periods.ytd).toMatchObject({coveredNetMinor:100100,checks:1001,covers:1001});
  expect(result.periods.lyYtd.coveredNetMinor).toBeNull();
  expect(reads).toEqual(expect.arrayContaining([
    expect.objectContaining({table:"foodics_normalized_observations",branch_id:branchId,report_type:"sales_by_creator",
      grain:"day",is_current:true,start:"2026-01-01",end:weekEnding,order:["business_date","business_key"],ranges:[[0,999]]}),
    expect.objectContaining({start:"2026-01-01",ranges:[[1000,1999]]}),
  ]));
});

test("denies unauthorized branch and discards a result when the authenticated account changes",async()=>{
  const {client}=testClient({},["account","other"]);
  await expect(fetchHistoricalCreatorEvidence({client,profile,accountId:"account",branchId:"hettin",weekEnding})).rejects.toThrow(/access unavailable/);
  expect(client.from).not.toHaveBeenCalled();
  await expect(fetchHistoricalCreatorEvidence({client,profile,accountId:"account",branchId,weekEnding})).rejects.toThrow(/account changed/);
});
