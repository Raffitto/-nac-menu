import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { BranchComparisonChart, CategoryMixChart, ComparisonBars, DualTrendChart, MarginWastageIndicator, TrendBars, WastageBreakdownChart } from "./EnterpriseCharts";

describe("EnterpriseCharts", () => {
  test("renders Unavailable when the series is empty", () => {
    render(<TrendBars series={[]} label="Sales" />);
    expect(screen.getByText(/Sales: Unavailable/)).toBeInTheDocument();
  });

  test("tooltip shows verified zero and missing days separately", () => {
    render(
      <TrendBars
        series={[
          { date: "2026-12-21", value: 0 },
          { date: "2026-12-22", value: null },
        ]}
      />,
    );
    const svg = screen.getByRole("img", { name: "Trend" });
    fireEvent.mouseEnter(svg.querySelectorAll("rect")[0]);
    expect(screen.getByTestId("enterprise-chart-tooltip")).toHaveTextContent("2026-12-21 · 0 SAR");
    fireEvent.mouseEnter(svg.querySelectorAll("rect")[1]);
    expect(screen.getByTestId("enterprise-chart-tooltip")).toHaveTextContent("2026-12-22 · Unavailable");
  });

  test("category mix and wastage stay Unavailable without verified inputs", () => {
    render(
      <>
        <CategoryMixChart parts={[{ label: "Food", value: null }]} />
        <MarginWastageIndicator marginPct={null} wastageValue={null} />
        <DualTrendChart salesSeries={[]} />
      </>,
    );
    expect(screen.getByText(/Category mix: Unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Verified margin: Unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Wastage: Unavailable/)).toBeInTheDocument();
  });

  test("period, branch, and wastage charts stay Unavailable without verified inputs", () => {
    render(
      <>
        <ComparisonBars current={null} prior={null} />
        <BranchComparisonChart rows={[]} />
        <WastageBreakdownChart boh={null} bar={null} sharePct={null} />
      </>,
    );
    expect(screen.getByText(/Period comparison: Unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Branch comparison: Unavailable/)).toBeInTheDocument();
    expect(screen.getByText(/Wastage breakdown: Unavailable/)).toBeInTheDocument();
  });
});
