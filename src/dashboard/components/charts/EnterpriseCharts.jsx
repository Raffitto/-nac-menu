import React, { useState } from "react";
import { UNAVAILABLE_LABEL } from "../../services/liveCommercialDataService";
import { barLayout, finiteOrNull, mixSlices, sparklinePoints } from "./enterpriseChartMath";
import { chartColor } from "../../theme/enterpriseTokens";

function formatValue(value, { money = false } = {}) {
  const n = finiteOrNull(value);
  if (n === null) return UNAVAILABLE_LABEL;
  if (money) {
    return n.toLocaleString("en-US", { maximumFractionDigits: 0 }) + " SAR";
  }
  return n.toLocaleString("en-US");
}

export function Sparkline({ values, label = "Trend", color = chartColor("sales") }) {
  const points = sparklinePoints(values);
  if (!points) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <svg className="nac-ent-spark" viewBox="0 0 120 32" role="img" aria-label={label} width="120" height="32">
      <polyline fill="none" stroke={color} strokeWidth="1.8" points={points} />
    </svg>
  );
}

export function TrendBars({
  series,
  label = "Trend",
  money = true,
  color = chartColor("sales"),
}) {
  const [active, setActive] = useState(null);
  const layout = barLayout(
    (series || []).map((row) => ({
      key: row.date,
      date: row.date,
      label: row.date,
      value: row.value ?? row.netSales ?? row.covers ?? null,
    })),
  );

  if (!layout.bars.length || layout.max === null) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }

  const activeBar = layout.bars.find((bar) => bar.key === active) || null;

  return (
    <div className="nac-ent-chart" data-testid="enterprise-trend-bars">
      <svg viewBox={"0 0 " + layout.width + " " + layout.height} role="img" aria-label={label}>
        {layout.bars.map((bar) => (
          <g key={bar.key}>
            {bar.missing ? (
              <rect
                x={bar.x}
                y={layout.height - 28}
                width={bar.width}
                height={4}
                fill="#c5cecf"
                onMouseEnter={() => setActive(bar.key)}
                onClick={() => setActive(bar.key)}
              >
                <title>{bar.label}: {UNAVAILABLE_LABEL}</title>
              </rect>
            ) : (
              <rect
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                rx={2}
                fill={color}
                onMouseEnter={() => setActive(bar.key)}
                onClick={() => setActive(bar.key)}
              >
                <title>{bar.label}: {formatValue(bar.value, { money })}</title>
              </rect>
            )}
          </g>
        ))}
      </svg>
      <p className="nac-ent-chart-tooltip" data-testid="enterprise-chart-tooltip">
        {activeBar
          ? activeBar.label + " · " + (activeBar.missing ? UNAVAILABLE_LABEL : formatValue(activeBar.value, { money }))
          : "Hover or tap a day for the verified value."}
      </p>
    </div>
  );
}

export function DualTrendChart({ salesSeries, coversSeries, label = "Sales and covers" }) {
  const sales = (salesSeries || []).map((row) => ({ date: row.date, value: row.netSales ?? row.value ?? null }));
  const covers = (coversSeries || salesSeries || []).map((row) => ({
    date: row.date,
    value: row.covers ?? row.value ?? null,
  }));
  if (!sales.length) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <div className="nac-ent-dual-trend">
      <TrendBars series={sales} label="Ex-VAT sales" money color={chartColor("sales")} />
      <Sparkline values={covers.map((row) => row.value)} label="Covers trend" color={chartColor("covers")} />
    </div>
  );
}

export function CategoryMixChart({ parts, label = "Category mix" }) {
  const slices = mixSlices(parts);
  if (!slices.length) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <ul className="nac-ent-mix" aria-label={label} data-testid="enterprise-category-mix">
      {slices.map((slice) => (
        <li key={slice.label}>
          <span>{slice.label}</span>
          <span>{Math.round(slice.share * 100)}%</span>
          <span className="nac-ent-mix-bar" style={{ width: Math.max(8, Math.round(slice.share * 100)) + "%" }} />
        </li>
      ))}
    </ul>
  );
}

export function ComparisonBars({ current, prior, label = "Period comparison", money = true }) {
  const currentValue = finiteOrNull(current);
  const priorValue = finiteOrNull(prior);
  if (currentValue === null && priorValue === null) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <div className="nac-ent-compare" data-testid="enterprise-period-comparison">
      <TrendBars
        series={[
          { date: "Prior", value: priorValue },
          { date: "Current", value: currentValue },
        ]}
        label={label}
        money={money}
      />
    </div>
  );
}

export function BranchComparisonChart({ rows, label = "Branch comparison" }) {
  const series = (rows || []).map((row) => ({
    date: row.branchId,
    value: row.status === "live" ? row.netSales : null,
  }));
  if (!series.length) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <div data-testid="enterprise-branch-comparison">
      <TrendBars series={series} label={label} money />
    </div>
  );
}

export function WastageBreakdownChart({ boh, bar, sharePct, label = "Wastage breakdown" }) {
  const bohValue = finiteOrNull(boh);
  const barValue = finiteOrNull(bar);
  const share = finiteOrNull(sharePct);
  if (bohValue === null && barValue === null && share === null) {
    return <p className="nac-ent-muted">{label}: {UNAVAILABLE_LABEL}</p>;
  }
  return (
    <div className="nac-ent-wastage-breakdown" data-testid="enterprise-wastage-breakdown">
      <CategoryMixChart
        parts={[
          { label: "BOH", value: bohValue },
          { label: "Bar", value: barValue },
        ]}
        label="BOH vs Bar wastage rows"
      />
      <p className="nac-ent-muted">
        Wastage % of sales: {share === null ? UNAVAILABLE_LABEL : share.toFixed(1) + "%"}
      </p>
    </div>
  );
}

export function MarginWastageIndicator({ marginPct, wastageValue, wastageState = "unavailable" }) {
  const margin = finiteOrNull(marginPct);
  return (
    <div className="nac-ent-margin" data-testid="enterprise-margin-wastage">
      <p>Verified margin: {margin === null ? UNAVAILABLE_LABEL : margin.toFixed(1) + "%"}</p>
      <p>
        Wastage: {wastageState === "unavailable" || finiteOrNull(wastageValue) === null
          ? UNAVAILABLE_LABEL
          : formatValue(wastageValue, { money: true })}
        {wastageState === "stale" ? " · Stale" : ""}
      </p>
    </div>
  );
}
