/** Read-only reporting over calendar-date rollups; never a QR event writer. */
export function calendarMenuRollup(rows, branchId, expectedDates) {
  const expected = new Set(expectedDates);
  const days = new Map();
  const sums = { qrScans:0, category:0, itemOpens:0, addonClicks:0, itemImpressions:0 };
  for (const row of Array.isArray(rows)?rows:[]) {
    const date=String(row?.day_key || "").slice(0,10);
    const raw=row?.session_ids;
    const sessions=raw == null || raw === "" ? NaN : Number(raw);
    if(row?.branch_id!==branchId || !expected.has(date) || !Number.isInteger(sessions) || sessions<0) continue;
    if(!days.has(date))days.set(date,{count:0,known:false});
    const d=days.get(date);
    if(row.event_count != null && row.event_count !== "" && Number.isFinite(Number(row.event_count)) && Number(row.event_count)>=0){d.count+=Number(row.event_count);d.known=true;}
    if(row.event_type==="qr_session_start")sums.qrScans+=sessions;
    if(["category_open","menu_tab_open","section_open"].includes(row.event_type))sums.category+=sessions;
    if(row.event_type==="item_open")sums.itemOpens+=sessions;
    if(row.event_type==="add_on_click")sums.addonClicks+=sessions;
    if(row.event_type==="item_impression")sums.itemImpressions+=sessions;
  }
  const dates=[...days.keys()].sort();
  const complete=expected.size>0 && dates.length===expected.size;
  const coverage={expected:expected.size,available:dates.length,complete,coveredDates:dates,label:dates.length+"/"+expected.size+" calendar dates with rollup evidence"+(complete?"":" (incomplete)")};
  const funnel={qrScans:sums.qrScans,itemOpens:Math.min(sums.itemOpens,sums.category,sums.qrScans),addonClicks:Math.min(sums.addonClicks,sums.qrScans),itemImpressions:sums.itemImpressions};
  const basis="Riyadh calendar date rollup; approximate distinct session slices, not operational 03:00 business days.";
  return {
    status:complete?"live":dates.length?"partial":"unavailable",
    qrScans:complete?funnel.qrScans:null,
    itemOpens:complete?funnel.itemOpens:null,
    addonClicks:complete?funnel.addonClicks:null,
    itemImpressions:complete?funnel.itemImpressions:null,
    dailySeries:dates.filter(date=>days.get(date).known).map(date=>({date,events:days.get(date).count})),
    latestDate:dates.at(-1)||null,
    coverage,basis,
    partial:dates.length&&!complete?funnel:null,
  };
}

export function calendarDatesBetween(start, end) {
  if(!start||!end||start>end)return [];
  const date=new Date(start+"T12:00:00Z");
  const result=[];
  while(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)<=end&&result.length<366){
    result.push(date.toISOString().slice(0,10));
    date.setUTCDate(date.getUTCDate()+1);
  }
  return result;
}

/** Use only the scoped aggregate RPC. The underlying rollup is deliberately
 * not granted to authenticated callers. During a pre-migration deployment,
 * the existing rolling RPC is acceptable only when its own dates prove an
 * exact match; never use it for an arbitrary historical selected week.
 */
export async function readCalendarMenuReport(client, { branchId, start, end, legacyHours = null } = {}) {
  const missing = {rows:null,legacy:null,reason:"Date-bound management menu reporting is not connected for this period."};
  if(!client || typeof client.rpc!=="function" || !branchId || !start || !end) return {data:missing,error:null};
  const scoped=await client.rpc("get_admin_menu_calendar_rollup",{p_branch:branchId,p_start:start,p_end:end});
  if(!scoped?.error && Array.isArray(scoped?.data))return {data:{rows:scoped.data,legacy:null,reason:null},error:null};
  const missingFunction=!scoped?.error || ["PGRST202","42883"].includes(scoped.error.code) || /function.*(?:not found|does not exist|schema cache)/i.test(scoped.error.message||"");
  // A scope denial or other failure must not become permission to fall back.
  if(!missingFunction)return {data:{...missing,reason:"Scoped menu analytics are unavailable; no historical totals inferred."},error:null};
  if(legacyHours){
    const legacy=await client.rpc("get_bi_dashboard_from_rollup",{p_branch:branchId,p_hours:legacyHours});
    if(!legacy?.error && legacy?.data?.funnel){
      const dates=[...new Set((legacy.data.by_hour||[]).filter(row=>row.business_day_key||row.hour).map(row=>String(row.business_day_key||row.hour).slice(0,10)))].sort();
      const expected=calendarDatesBetween(start,end);
      if(expected.length&&dates.length===expected.length&&dates.every((date,index)=>date===expected[index])){
        return {data:{rows:null,legacy:legacy.data,reason:null},error:null};
      }
    }
  }
  return {data:missing,error:null};
}
