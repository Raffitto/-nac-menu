import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ReviewIntelligence from "./ReviewIntelligence";
import ReviewSnapshotPanel from "./reviews/ReviewSnapshotPanel";

let mockRange = "7d";
const mockProfile = { authenticated: true, email: "qa@example.invalid", role: "developer", allBranches: true };
jest.mock("../lib/supabase", () => ({ supabase: {}, isSupabaseConfigured: () => true }));
jest.mock("./context/PlatformFiltersContext", () => ({ usePlatformFiltersOptional: () => ({ branch: null, selectedRange: mockRange }) }));
jest.mock("./context/RbacContext", () => ({ useRbacOptional: () => ({ profile: mockProfile }) }));
jest.mock("../lib/unifiedReviewTruth", () => ({
  fetchUnifiedReviewTruth: jest.fn(),
  resolveReviewScope: () => ({ networkWide: true, displayBranch: null, label: "Network (all branches)" }),
}));
jest.mock("./utils/unifiedIntelligenceApi", () => ({ generateDailySnapshot: jest.fn() }));
jest.mock("./hooks/useGooglePlaceMetrics", () => ({ useGooglePlaceMetrics: () => ({ loading: true, forBranch: null, byBranch: { khobar: {rating:4.5, fromSnapshot:true, lastUpdated:"2027-01-01"} }, scopeIds:["khobar","riyadh"], loadingByBranch:{riyadh:true} }) }));
jest.mock("./hooks/useGoogleReviewMovement", () => ({ useGoogleReviewMovement: () => ({ movementByBranch:{} }) }));
jest.mock("./components/GoogleReputationWithMovement", () => ({ __esModule:true, default: ({metrics,loading}) => <span>{metrics?.rating ? "Rating "+metrics.rating : loading ? "Reading Google…" : "Rating unavailable"}</span> }));
jest.mock("./components/PredictiveIntelligencePanel", () => ({ __esModule:true, default: () => <p>Predictive details</p> }));
jest.mock("./components/OperationalTrustBadge", () => ({ __esModule:true, default: () => <p>Data trust</p> }));
jest.mock("./hooks/useReviewIntelligenceData", () => ({ useReviewIntelligenceData: () => ({}) }));
jest.mock("./reviews/ReviewExportBar", () => ({ __esModule:true, default: () => <p>Export controls</p> }));
jest.mock("./components/SnapshotShareCard", () => ({ __esModule:true, default: ({metrics, highlight}) => <div><p>{highlight}</p>{metrics.map(row => <p key={row.label}>{row.label}: {row.value}</p>)}</div> }));
jest.mock("recharts", () => ({ ResponsiveContainer: ({children}) => <div>{children}</div>, Bar: () => null, BarChart: ({children}) => <div>{children}</div>, CartesianGrid: () => null, Line: () => null, LineChart: ({children}) => <div>{children}</div>, Tooltip: () => null, XAxis: () => null, YAxis: () => null }));

const complete = { loading:false, partial:false, error:"", kpis:{ qr_scans:123, google_redirects:65, conversion_pct:53, reviews_generated:77, raw_qr_scans:132, review_page_opens:80, unique_review_visitors:90 }, staffMerged:[], dailyTrend:[], branchScans:[], branchComparison:[{ branch_id:"khobar", qr_scans:123, google_redirects:65, reviews_generated:77, conversion_pct:53 },{branch_id:"riyadh", qr_scans:null, google_redirects:null, reviews_generated:null, conversion_pct:null}] };

test("primary review KPIs show four real metrics and secondary tracking detail is on demand", async () => {
  const {container}=render(<ReviewIntelligence embedded prefetched={complete} />);
  expect(container.querySelectorAll(".rev-summary-kpis .rev-kpi-card")).toHaveLength(4);
  expect(within(container.querySelector(".rev-summary-kpis")).getByText("123")).toBeInTheDocument();
  expect(screen.getByText(/not unique guests/)).toBeInTheDocument();
  expect(screen.getByText("Rating 4.5")).toBeInTheDocument();
  expect(screen.getByText("Reading Google…")).toBeInTheDocument();
  expect(screen.queryByText("Predictive details")).not.toBeInTheDocument();
  expect(screen.queryByText("132")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Staff performance, trends & tracking diagnostics"));
  await waitFor(()=>expect(screen.getByText("Predictive details")).toBeInTheDocument());
  expect(screen.getByText("132")).toBeInTheDocument();
});

test("partial retained KPI payload is never shown as current and Google ratings remain independent", () => {
  const {container}=render(<ReviewIntelligence embedded prefetched={{...complete,partial:true,error:"Timeout"}} />);
  expect(container.querySelector(".rev-summary-kpis")).not.toBeInTheDocument();
  expect(screen.getByText(/does not mean zero activity/)).toBeInTheDocument();
  expect(screen.getByText("Rating 4.5")).toBeInTheDocument();
  expect(screen.getByText("Reading Google…")).toBeInTheDocument();
  expect(screen.queryByText("123")).not.toBeInTheDocument();
});

test("the export share card distinguishes retained partial evidence from verified zero", () => {
  const {rerender}=render(<ReviewSnapshotPanel prefetched={{...complete,partial:true}} />);
  expect(screen.getByText(/not zero activity/)).toBeInTheDocument();
  expect(screen.getByText("QR visits: Unavailable")).toBeInTheDocument();
  rerender(<ReviewSnapshotPanel prefetched={{...complete,kpis:{qr_scans:0,google_redirects:0,reviews_generated:0}}} />);
  expect(screen.getByText("QR visits: 0")).toBeInTheDocument();
});
