import React,{useState} from "react";
import {stockDemoCatalog,ENTRY_TYPES,BATCHES} from "../../restaurant/unification/stockRehearsal";
const amount=(n,u)=>n==null?"Unavailable":n+" "+({kilogram:"kg",gram:"g",litre:"L",millilitre:"mL"}[u]||u);
const money=n=>n==null?"Unavailable":(n/100).toFixed(2)+" SAR";
const types={"waste":"Waste","transfer":"Transfer","staff-meal":"Staff meal"};
const blank={department:"BOH",batch:"Closing",type:"waste",itemId:"",unit:"",quantity:"",reason:"",destination:"",sourceRow:""};
export default function StockRehearsalPanel({run,report,view,onAction}){
  const [entry,setEntry]=useState(blank);
  const [count,setCount]=useState({itemId:"",quantity:""});
  const catalog=stockDemoCatalog(run);
  const rec=report.reconciliation;
  const items=catalog.filter(i=>i.department===entry.department&&(entry.type==="waste"||entry.type==="transfer"&&i.recordType==="inventory"||entry.type==="staff-meal"&&i.department==="BOH"));
  const item=items.find(i=>i.id===entry.itemId);
  const countItem=catalog.find(i=>i.id===count.itemId&&i.recordType==="inventory");
  const change=(key,value)=>setEntry(e=>({...e,[key]:value,...(["department","type"].includes(key)?{itemId:"",unit:""}:{})}));
  const units=item?.unit==="kilogram"?["kilogram","gram"]:item?.unit==="litre"?["litre","millilitre"]:item?[item.unit]:[];
  if(!["inventory","reports"].includes(view))return null;
  return <section className="nac-stock-rehearsal" aria-label="Stock and departmental reconciliation">
    <h3>{view==="inventory"?"Projected balance and simulated count":"Daily entry and departmental analysis"}</h3>
    <p>Fictional Khobar business date {report.businessDate}. AM and Closing batches. No live stock movements, measured counts or spreadsheet writes.</p>
    {view==="inventory"?<>
      <div className="nac-demo-table-wrap"><table><thead><tr>{["Item","Opening","Order recipe use","Raw / prep waste","Transfer out","Raw / prep staff food","Projected closing","Simulated count","Variance"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rec.rows.map(r=><tr key={r.id}><th scope="row">{r.name}<small>{r.department} · {r.kind}</small></th><td>{amount(r.opening,r.unit)}</td><td>{amount(r.salesUse,r.unit)}</td><td>{amount(r.waste,r.unit)}</td><td>{amount(r.transfer,r.unit)}</td><td>{amount(r.staffFood,r.unit)}</td><td>{amount(r.projected,r.unit)}{r.negative&&<small>Negative — investigate</small>}</td><td>{amount(r.count,r.unit)}<small>{r.countState}</small></td><td>{amount(r.variance,r.unit)}<small>{money(r.varianceCostMinor)}</small></td></tr>)}</tbody></table></div>
      <form className="nac-stock-form" onSubmit={e=>{e.preventDefault();onAction({type:"stock-count",input:count});}}>
        <label>Count item<select required value={count.itemId} onChange={e=>setCount({itemId:e.target.value,quantity:""})}><option value="">Select inventory item</option>{catalog.filter(i=>i.recordType==="inventory").map(i=><option key={i.id} value={i.id}>{i.department} · {i.name} ({i.unit})</option>)}</select></label>
        <label>Simulated count {countItem?.unit||""}<input required inputMode="decimal" value={count.quantity} onChange={e=>setCount(c=>({...c,quantity:e.target.value}))}/></label><button type="submit" disabled={!countItem}>Record simulated count</button>
      </form><p>Count variance = simulated count minus projected closing. Any new outflow or order movement requires recount. Finished product waste and finished staff meals are portion-cost analysis only. Enter raw or prep staff food only for a distinct outflow, never again for the same meal.</p>
    </>:<>
      <div className="nac-demo-metrics">{[["Waste estimate",rec.wasteCostMinor],["Transfer value",rec.transferCostMinor],["Staff meal estimate",rec.staffMealCostMinor]].map(([name,value])=><div key={name}><span>{name}</span><strong>{money(value)}</strong></div>)}</div>
      <form className="nac-stock-form" onSubmit={e=>{e.preventDefault();onAction({type:"stock-entry",input:{...entry,recordType:item?.recordType}});}}>
        <label>Department<select value={entry.department} onChange={e=>change("department",e.target.value)}><option>BOH</option><option>BAR</option></select></label>
        <label>Batch<select value={entry.batch} onChange={e=>change("batch",e.target.value)}>{BATCHES.map(b=><option key={b}>{b}</option>)}</select></label>
        <label>Entry type<select value={entry.type} onChange={e=>change("type",e.target.value)}>{ENTRY_TYPES.map(t=><option key={t} value={t}>{types[t]}</option>)}</select></label>
        <label>Item<select required value={entry.itemId} onChange={e=>{const i=items.find(x=>x.id===e.target.value);setEntry(s=>({...s,itemId:i?.id||"",unit:i?.unit||""}));}}><option value="">Choose item</option>{items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.kind.replaceAll("_"," ")}</option>)}</select></label>
        <label>Quantity<input required inputMode="decimal" value={entry.quantity} onChange={e=>change("quantity",e.target.value)}/></label>
        <label>Unit<select required value={entry.unit} onChange={e=>change("unit",e.target.value)}>{!item&&<option value="">Choose item first</option>}{units.map(u=><option key={u}>{u}</option>)}</select></label>
        {entry.type==="waste"&&<label>Waste reason<input required value={entry.reason} onChange={e=>change("reason",e.target.value)}/></label>}
        {entry.type==="transfer"&&<label>Receiving location (fictional)<input required value={entry.destination} onChange={e=>change("destination",e.target.value)}/></label>}
        <label>Source row / reference<input required value={entry.sourceRow} placeholder="e.g. DEMO-BOH-01" onChange={e=>change("sourceRow",e.target.value)}/></label>
        <button disabled={!item} type="submit">Record synthetic entry</button>
      </form>
      <p>Use portions for menu items; measured source units for raw materials and preparations. Duplicate batch references are rejected. Unknown recipe costs stay unavailable.</p>
      {rec.entries.length>0&&<div className="nac-demo-table-wrap"><table><thead><tr>{["Batch","Department","Type","Item","Entered","Canonical","Estimate","Reference","Treatment"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rec.entries.map(r=><tr key={r.id}><td>{r.batch}</td><td>{r.department}</td><td>{types[r.type]}</td><th scope="row">{r.item}</th><td>{amount(r.quantity,r.unit)}</td><td>{amount(r.canonicalQuantity,r.canonicalUnit)}</td><td>{money(r.costMinor)}</td><td>{r.sourceRow}<small>{r.reason||r.destination}</small></td><td>{r.note}</td></tr>)}</tbody></table></div>}
    </>}
  </section>;
}
