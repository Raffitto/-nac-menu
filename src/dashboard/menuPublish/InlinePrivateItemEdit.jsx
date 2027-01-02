import React, { useState } from "react";

const labels={name_en:"English name",name_ar:"Arabic name",desc_en:"English description",desc_ar:"Arabic description",price:"Price",calories:"Calories",vegetarian:"Vegetarian",vegan:"Vegan",featured:"Featured",new_item:"New item"};
const format=value=>value===null?"Not set":typeof value==="boolean"?value?"Yes":"No":String(value)||"Blank";
export default function InlinePrivateItemEdit({draft,item,sectionName,catalogueSnapshot,disabled,allowPublish=true,onAction}) {
 const [confirm,setConfirm]=useState(false);
 const name=`${item.name_en || "item"}${sectionName?` in ${sectionName}`:""}`;
 const stale=Object.entries(draft.base_values[item.id]||{}).some(([field,value])=>item[field]!==undefined&&item[field]!==value);
 return <div className="mm-inline-item-edit" role="group" aria-label={`Private content edit for ${name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
  <strong>Private edit · {Object.keys(draft.changes).length} field(s)</strong>
  {draft.scope==="linked" ? <span>Explicit shared edit · {draft.placement_ids.length} placements.</span> : <span>Only this placement; other menus remain independent.</span>}
  {stale&&<span role="status">Current values changed; reload or discard before publishing.</span>}
  <details open={draft.scope==="linked"?true:undefined}><summary>Review field changes</summary>{draft.placement_ids.map(id=>{
   const row=(catalogueSnapshot?.menu_items||[]).find(r=>r.id===id);
   const section=(catalogueSnapshot?.sections||[]).find(r=>r.id===row?.section_id);
   const category=(catalogueSnapshot?.categories||[]).find(r=>r.id===section?.category_id);
   const place=id===item.id && sectionName ? sectionName : [category?.name_en,section?.name_en].filter(Boolean).join(" · ")||`Placement ${id}`;
   return <div key={id}>{draft.scope==="linked"&&<strong>{place}</strong>}<ul>{Object.entries(draft.changes).map(([field,value])=><li key={field}><b>{labels[field]||field}:</b> {format(draft.base_values[id]?.[field])} → {format(value)}</li>)}</ul></div>;
  })}</details>
  <div className="mm-inline-item-edit-actions">
   {confirm&&<span>Discard this private edit only?</span>}
   {confirm&&<button type="button" className="mm-btn mm-btn-secondary" onClick={()=>setConfirm(false)}>Keep</button>}
   <button type="button" className="mm-btn mm-btn-secondary" aria-label={`${confirm?"Confirm discard edit for":"Discard edit for"} ${name}`} disabled={disabled} onClick={()=>{if(confirm){setConfirm(false);onAction("discard",draft.id);}else setConfirm(true);}}>{confirm?"Confirm discard":"Discard"}</button>
   <button type="button" className="mm-btn mm-btn-primary" aria-label={`${draft.scope==="linked"?"Publish linked edit for":"Publish edit for"} ${name}`} disabled={disabled||stale||confirm||!allowPublish} onClick={()=>onAction("publish",draft.id)}>{draft.scope==="linked"?`Publish all ${draft.placement_ids.length} placements`:"Publish edit"}</button>
  </div>
 </div>;
}
