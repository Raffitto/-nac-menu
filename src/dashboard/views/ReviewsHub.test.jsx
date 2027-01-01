import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ReviewsHub, { ReviewScopeFilters } from "./ReviewsHub";

let mockFilters;
let mockProfile;
let mockSummaryMounts = 0;
jest.mock("../context/PlatformFiltersContext", () => ({ usePlatformFiltersOptional: () => mockFilters }));
jest.mock("../context/RbacContext", () => ({ useRbac: () => ({ profile: mockProfile, canAccessReviewsTab: () => true }) }));
jest.mock("../context/GooglePlacesContext", () => ({ GooglePlacesProvider: ({ children }) => children }));
jest.mock("../components/GlobalFilterBar", () => ({ __esModule: true, default: ({ branchOptions }) => <div aria-label="Live filters">{branchOptions.map(row => row.label).join(",")}</div> }));
jest.mock("../reviews/LiveActivityFeed", () => ({ __esModule: true, default: () => <p>Live feed</p> }));
jest.mock("../reviews/EmployeePerformanceGrid", () => ({ __esModule: true, default: () => <p>Team summary</p> }));
jest.mock("../reviews/BranchBattle", () => ({ __esModule: true, default: () => <p>Branch summary</p> }));
jest.mock("../reviews/ReviewPerformanceSection", () => ({ __esModule: true, default: () => { const [id] = require("react").useState(() => ++mockSummaryMounts); return <p>Summary mount {id}</p>; } }));
jest.mock("../reviews/SupernovaReviews", () => ({ __esModule: true, default: () => <p>Supernova reviews</p> }));

beforeEach(() => {
  mockSummaryMounts = 0;
  mockFilters = { branch: null, selectedRange: "today", setBranch: jest.fn(), setSelectedRange: jest.fn() };
  mockProfile = { authenticated: true, email: "qa@example.invalid", role: "developer", allBranches: true };
});

test("summary only exposes supported period/branch controls and Live preserves extended filters", () => {
  render(<ReviewsHub />);
  expect(screen.getByRole("group", { name: "Review summary filters" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "7D" }));
  expect(mockFilters.setSelectedRange).toHaveBeenCalledWith("7d");
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: "khobar" } });
  expect(mockFilters.setBranch).toHaveBeenCalledWith("khobar");
  expect(screen.queryByLabelText("Live filters")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Live Activity" }));
  expect(screen.getByLabelText("Live filters")).toBeInTheDocument();
  expect(screen.getByText("Live feed")).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Review summary filters" })).not.toBeInTheDocument();
});

test("branch/period/account scope changes remount summary view without changing filter operations", () => {
  const { rerender } = render(<ReviewsHub />);
  expect(screen.getByText("Summary mount 1")).toBeInTheDocument();
  mockFilters = { ...mockFilters, selectedRange: "7d" };
  rerender(<ReviewsHub />);
  expect(screen.getByText("Summary mount 2")).toBeInTheDocument();
  mockProfile = { ...mockProfile, email: "second@example.invalid" };
  rerender(<ReviewsHub />);
  expect(screen.getByText("Summary mount 3")).toBeInTheDocument();
});

test("single authorized branch retains period picker without a branch selector", () => {
  render(<ReviewScopeFilters filters={mockFilters} branchOptions={[{value:"khobar",label:"NAC Khobar"}]} />);
  expect(screen.getByRole("group", {name:"Review period"})).toBeInTheDocument();
  expect(screen.queryByLabelText("Branch")).not.toBeInTheDocument();
});
