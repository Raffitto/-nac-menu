import React from "react";
import {render,screen,fireEvent,within} from "@testing-library/react";
import ExecutiveCommercialOverview, {CommercialEvidenceDrawer} from "./ExecutiveCommercialOverview";

let mockCommercial;
let mockCommercialRequest;
let mockWeekly;
const mockReload=jest.fn();
jest.mock("../hooks/useLiveCommercialData",()=>({useLiveCommercialData:(args)=>{mockCommercialRequest=args;return {...mockCommercial,reload:mockReload};}}));
jest.mock("../hooks/useOperationalCoverage",()=>({useOperationalCoverage:()=>({coverage:{}})}));
jest.mock("../hooks/useWeeklyReporting",()=>({useWeeklyReporting:()=>mockWeekly}));
jest.mock("../context/RbacContext",()=>({useRbacOptional:()=>({profile:{email:"synthetic@example.invalid"}})}));
jest.mock("../context/PlatformFiltersContext",()=>({usePlatformFiltersOptional:()=>({filters:{}})}));
jest.mock("./ReconciliationEvidenceDrawer",()=>()=>null);
jest.mock("./DriveReconnectButton",()=>()=> <button>Reconnect Google Drive</button>);
jest.mock("./charts/ManagerSalesTrend",()=>({days,endDate})=> <div data-testid="synthetic-trend" data-days={days} data-end-date={endDate}/>);
jest.mock("./charts/EnterpriseCharts",()=>({
  BranchComparisonChart:()=>null,CategoryMixChart:()=>null,ComparisonBars:()=>null,
  MarginWastageIndicator:()=> <div>Cost evidence</div>,
  WastageBreakdownChart:()=>null,
}));
jest.mock("../services/paymentMixService",()=>({fetchPaymentMix:jest.fn(async()=>({}))}));
jest.mock("../services/branchComparisonService",()=>({fetchBranchCommercialComparison:jest.fn(async()=>({}))}));

function snapshot(overrides={}){
 return {
  orders:{status:"live",netSales:1200,orderCount:10,covers:20,avgTicket:120,avgCheck:60,earliestDate:"2026-12-26",latestDate:"2026-12-28",dailySeries:[],windowCoverage:{available:3,expected:30,complete:false}},
  configured:true,windowStart:"2026-12-01",pendingSources:false,alerts:[],errors:[],
  googleSnapshots:{rating:4.5,reviewCount:123,latestDate:"2026-12-28"},
  availabilityMatrix:[{id:"drive_sync",domain:"Drive Sync",source:"Drive",status:"live",freshThrough:"Connected",coverage:"Connected"}],
  ...overrides,
 };
}
beforeEach(()=>{
 mockCommercial={snapshot:snapshot(),loading:false,error:null,refreshing:false};
 mockWeekly={snapshot:{stock:{source:"v3_wastage_workbook",weekStart:"2026-12-20",weekEnding:"2026-12-26",lastMappedEntryDate:"2026-12-26",john:{}}},loading:false};
});
test("manager overview separates covered commercial metrics from source-specific operations",()=>{
 render(<ExecutiveCommercialOverview branchId="khobar" networkOverview/>);
 const commercial=screen.getByTestId("overview-kpi-strip");
 expect(within(commercial).getAllByRole("button")).toHaveLength(3);
 expect(commercial).toHaveTextContent("Covered net sales");
 expect(commercial).toHaveTextContent("3/30 dates");
 expect(commercial).toHaveTextContent("Covered completed checks");
 expect(commercial).toHaveTextContent("Average per covered check");
 const operations=screen.getByTestId("overview-operations-strip");
 expect(within(operations).getAllByRole("button")).toHaveLength(3);
 expect(operations).toHaveTextContent("0 mapped entries");
 expect(operations).toHaveTextContent("cost not mapped");
 expect(operations).toHaveTextContent("123 reviews");
 expect(operations).toHaveTextContent("No known alerts");
 expect(operations).toHaveTextContent("Coverage incomplete");
 expect(screen.getByTestId("network-overview-note")).toHaveTextContent("Not a network total");
 fireEvent.click(within(commercial).getAllByRole("button")[0]);
 expect(screen.getByTestId("commercial-evidence-drawer")).toBeInTheDocument();
 expect(screen.getByRole("tab",{name:"Daily POS Orders"})).toHaveAttribute("aria-selected","true");
});
test("initial loading retains KPI labels and progressive sources are not falsely unavailable",()=>{
 mockCommercial={snapshot:null,loading:true,error:null};
 const {rerender}=render(<ExecutiveCommercialOverview branchId="khobar"/>);
 expect(screen.getByRole("status",{name:"Loading commercial overview"})).toHaveTextContent("Completed checks");
 expect(screen.queryByText("Unavailable")).not.toBeInTheDocument();
 mockCommercial={snapshot:snapshot({pendingSources:true,googleSnapshots:null}),loading:true,error:null};
 mockWeekly={snapshot:null,loading:true};
 rerender(<ExecutiveCommercialOverview branchId="khobar"/>);
 expect(screen.getByTestId("overview-kpi-strip")).toHaveTextContent("1,200");
 expect(screen.getByTestId("overview-operations-strip")).toHaveTextContent("Loading review evidence");
 expect(screen.getByTestId("overview-operations-strip")).toHaveTextContent("Loading V3 workbook evidence");
 expect(screen.getByText("Current revenue evidence loaded. Other connected sources are loading…")).toBeInTheDocument();
});
test("alerts and insights precede detailed charts and remain linked to evidence",()=>{
 mockCommercial.snapshot=snapshot({alerts:[{id:"stale-recon",label:"Synthetic stale reconciliation"},{id:"other",label:"Synthetic source alert"}],insights:[{id:"ins",category:"Coverage",title:"Synthetic verified observation",detail:"Read source",severity:"attention",evidenceTab:"reconciliation"}]});
 render(<ExecutiveCommercialOverview/>);
 const alerts=screen.getByTestId("overview-alerts");
 expect(alerts).not.toHaveAttribute("open");
 expect(alerts).toHaveTextContent("Review 2 alerts");
 expect(alerts).toHaveTextContent("Synthetic stale reconciliation");
 const insight=screen.getByRole("button",{name:/Synthetic verified observation/});
 expect(insight.compareDocumentPosition(screen.getByTestId("synthetic-trend")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(insight);
 expect(screen.getByRole("tab",{name:"Cash-Up vs. Foodics"})).toHaveAttribute("aria-selected","true");
});
test("evidence drawer reports actual Drive connection, not a hardcoded reconnect warning",()=>{
 const {rerender}=render(<CommercialEvidenceDrawer open snapshot={snapshot()}/>);
 expect(screen.getByText("Google Drive is connected.")).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Reconnect Google Drive"})).not.toBeInTheDocument();
 rerender(<CommercialEvidenceDrawer open snapshot={snapshot({availabilityMatrix:[{id:"drive_sync",domain:"Drive Sync",status:"stale"}]})}/>);
 expect(screen.getByText("Google Drive: Reconnect required.")).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Reconnect Google Drive"})).toBeInTheDocument();
});

test("date chips request and render exactly the same selected business-day window",()=>{
 render(<ExecutiveCommercialOverview branchId="hettin"/>);
 fireEvent.click(screen.getByRole("button",{name:"7D"}));
 expect(mockCommercialRequest).toMatchObject({branchId:"hettin",days:7});
 const chart=screen.getByTestId("synthetic-trend");
 expect(chart).toHaveAttribute("data-days","7");
 expect(chart).toHaveAttribute("data-end-date",mockCommercialRequest.endDate);
 fireEvent.click(screen.getByRole("button",{name:"Today"}));
 expect(mockCommercialRequest).toMatchObject({branchId:"hettin",days:1});
 expect(chart).toHaveAttribute("data-days","1");
 expect(chart).toHaveAttribute("data-end-date",mockCommercialRequest.endDate);
});

test.each([
 ["Menu Engineering","Menu engineering"],["Sales by Creator","Creator sales"],["Daily POS Orders","Daily POS orders"],["Cash-Up vs. Foodics","Cash-Up vs. Foodics reconciliation"]
])("drawer tab %s renders pending and unavailable empty evidence without crashing",(tab,label)=>{
 const {rerender}=render(<CommercialEvidenceDrawer open snapshot={{pendingSources:true}}/>);
 fireEvent.click(screen.getByRole("tab",{name:tab}));
 expect(screen.getByText(label+": Loading evidence…")).toBeInTheDocument();
 rerender(<CommercialEvidenceDrawer open snapshot={{pendingSources:false}}/>);
 expect(screen.getByText(label+": Unavailable")).toBeInTheDocument();
});
test("empty freshness drawer differentiates loading from settled missing evidence",()=>{
 const {rerender}=render(<CommercialEvidenceDrawer open loading snapshot={null}/>);
 expect(screen.getByText("Source availability: Loading evidence…")).toBeInTheDocument();
 expect(screen.getByText("Google Drive: Checking connection status…")).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Reconnect Google Drive"})).not.toBeInTheDocument();
 rerender(<CommercialEvidenceDrawer open snapshot={null}/>);
 expect(screen.getByText("Source availability: Unavailable")).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Reconnect Google Drive"})).toBeInTheDocument();
});

test("alerts verify zero only when complete orders, dated reconciliation and Drive status are known",()=>{
 const complete={...snapshot().orders,windowCoverage:{complete:true,available:30,expected:30}};
 mockCommercial.snapshot=snapshot({orders:complete,reconciliation:{status:"live",latestDate:"2026-12-28"}});
 const {rerender}=render(<ExecutiveCommercialOverview/>);
 let watch=screen.getByTestId("overview-operations-strip");
 expect(watch).toHaveTextContent("No open alerts");
 expect(within(watch).getByRole("button",{name:/Operational alerts/})).toHaveTextContent("0");
 mockCommercial.snapshot={...mockCommercial.snapshot,availabilityMatrix:[]};
 rerender(<ExecutiveCommercialOverview/>);
 expect(watch).toHaveTextContent("No known alerts");expect(watch).toHaveTextContent("Coverage incomplete");
 mockCommercial.snapshot=snapshot({orders:complete,reconciliation:{status:"unavailable",latestDate:null}});
 rerender(<ExecutiveCommercialOverview/>);
 expect(watch).toHaveTextContent("No known alerts");
 mockCommercial.snapshot=snapshot({orders:complete,reconciliation:{status:"live",latestDate:"2026-12-28"},fetchedAt:"2027-01-02T13:00:00Z"});
 mockCommercial.error="Synthetic refresh failed";
 rerender(<ExecutiveCommercialOverview/>);
 expect(watch).toHaveTextContent("No known alerts");
 expect(screen.getByRole("alert")).toHaveTextContent("2 Jan 2027, 16:00 Riyadh");
});
