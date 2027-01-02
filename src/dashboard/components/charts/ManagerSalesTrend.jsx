import React, { useMemo, useState } from "react";
import { finiteOrNull } from "./enterpriseChartMath";
import { formatCountMetric, formatSarMetric } from "../../services/liveCommercialDataService";

function selectedCalendarDays(endDate, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate || "") || !Number.isInteger(days) || days < 1 || days > 31) return [];
  const end = Date.parse(endDate + "T00:00:00Z");
  return Number.isFinite(end) ? Array.from({length:days}, (_,i) =>
    new Date(end - (days - i - 1)*86400000).toISOString().slice(0,10)
  ) : [];
}

export function managerTrendRows(series = [], endDate, days) {
  const byDate = new Map(series.map((row) => [row.date, row]));
  const dates = selectedCalendarDays(endDate, days);
  return (dates.length ? dates : [...byDate.keys()].sort()).map((date) => ({
    date,
    netSales: finiteOrNull(byDate.get(date)?.netSales),
    covers: finiteOrNull(byDate.get(date)?.covers),
  }));
}

const axisDateFormatter = new Intl.DateTimeFormat("en-GB", {day:"2-digit",month:"short",timeZone:"UTC"});
function shortDate(date) {
  const timestamp = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(timestamp) ? axisDateFormatter.format(new Date(timestamp)) : date;
}

export default function ManagerSalesTrend({ series, endDate, days }) {
  const [metric,setMetric] = useState("netSales");
  const [selectedDate,setSelectedDate] = useState(null);
  const rows = useMemo(() => managerTrendRows(series,endDate,days), [series,endDate,days]);
  const valid = rows.filter((row) => row[metric] !== null);
  const selected = rows.find((row) => row.date === selectedDate) || valid.at(-1) || rows.at(-1);
  const metricLabel = metric === "netSales" ? "Net sales" : "Covers";
  const format = metric === "netSales" ? (value) => formatSarMetric(value,{decimals:0}) : formatCountMetric;
  if (!rows.length || !rows.some((row) => row.netSales != null || row.covers != null)) return (
    <p className="nac-exec-panel-sub">No verified daily sales or covers for this period.</p>
  );
  const high = Math.max(0,...valid.map((row) => row[metric]));
  const low = Math.min(0,...valid.map((row) => row[metric]));
  const span = high - low || 1;
  const pct = (value) => high === low ? 100 : (high - value)/span*100;
  const zero = pct(0);
  return (
    <section className="nac-manager-trend" aria-label="Daily sales and covers">
      <div className="nac-manager-trend-controls">
        <div role="group" aria-label="Chart metric" className="nac-exec-tab-switch">
          <button type="button" className={"nac-exec-tab-btn"+(metric==="netSales"?" is-active":"")} aria-pressed={metric==="netSales"} onClick={()=>setMetric("netSales")}>Net sales</button>
          <button type="button" className={"nac-exec-tab-btn"+(metric==="covers"?" is-active":"")} aria-pressed={metric==="covers"} onClick={()=>setMetric("covers")}>Covers</button>
        </div>
        <label className="nac-manager-trend-day">
          <span>Business date</span>
          <select aria-label="Business date" value={selected?.date || ""} onChange={(event)=>setSelectedDate(event.target.value)}>
            {rows.map((row)=><option value={row.date} key={row.date}>{row.date}{row[metric] == null?" · no verified data":""}</option>)}
          </select>
        </label>
      </div>
      <div className="nac-manager-trend-readout" aria-live="polite">
        <div><span>Ex-VAT net</span><strong>{formatSarMetric(selected?.netSales,{decimals:2})}</strong></div>
        <div><span>Covers</span><strong>{formatCountMetric(selected?.covers)}</strong></div>
      </div>
      {valid.length ? (
        <div className="nac-manager-trend-chart">
          <div className="nac-manager-trend-axis" aria-hidden="true"><span>{format(high)}</span><span>{format(low)}</span></div>
          <div>
            <div className="nac-manager-trend-plot" style={{"--trend-days":rows.length,"--trend-zero":zero+"%"}} role="group" aria-label={metricLabel+" by business date"}>
              {rows.map((row)=>{
                const value=row[metric];
                const barTop=value==null?zero:Math.min(zero,pct(value));
                const barHeight=value==null?0:Math.abs(zero-pct(value));
                const isSelected=selected?.date===row.date;
                return (
                  <button type="button" key={row.date}
                    className={"nac-manager-trend-column"+(value==null?" is-missing":"")+(isSelected?" is-selected":"")}
                    title={row.date+" · "+(value==null?"No verified data":format(value))}
                    aria-label={row.date+" · "+(value==null?"No verified data":format(value))}
                    aria-pressed={isSelected} tabIndex={isSelected?0:-1}
                    onClick={()=>setSelectedDate(row.date)}
                    style={{"--trend-bar-top":barTop+"%","--trend-bar-height":barHeight+"%"}}>
                    <span aria-hidden="true"/>
                  </button>
                );
              })}
            </div>
            <div className="nac-manager-trend-dates" aria-hidden="true">
              <span>{shortDate(rows[0].date)}</span>
              {rows.length>2?<span>{shortDate(rows[Math.floor(rows.length/2)].date)}</span>:null}
              {rows.length>1?<span>{shortDate(rows.at(-1).date)}</span>:null}
            </div>
          </div>
        </div>
      ) : <p className="nac-exec-panel-sub">No verified {metricLabel.toLowerCase()} for this period.</p>}
      <p className="nac-manager-trend-note">{valid.length}/{rows.length} dates with verified {metricLabel.toLowerCase()}. Missing dates are not zero. Select a date to inspect both metrics.</p>
    </section>
  );
}
