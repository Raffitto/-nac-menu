import React from "react";
import { getMenuLevelTabs } from "../../lib/menuPresentation";
import "./linked-dessert-context.css";

/** Mirrors the actual guest host tabs, not names or synthetic cloned sections. */
export function resolveSharedDesserts(categories, selectedCategory, hostCategoryId, branchId) {
  const rows=(categories || []).filter(category => category.branch_id===branchId && category.active!==false);
  const source=rows.find(category=>category.slug==="desserts");
  if (!source || !selectedCategory || selectedCategory.branch_id!==branchId) return null;
  const host=rows.find(category=>category.id===hostCategoryId);
  const sharesDesserts=category=>getMenuLevelTabs(category?.slug,false).some(tab=>tab.sourceCategoryId==="desserts");
  if (selectedCategory.id===source.id && host && sharesDesserts(host)) return {host,source,viewingShared:true};
  if (sharesDesserts(selectedCategory)) return {host:selectedCategory,source,viewingShared:false};
  return null;
}

export default function LinkedDessertContext({ context, onSelect }) {
  if (!context) return null;
  const {host,source,viewingShared}=context;
  return <section className="mm-linked-dessert-context" aria-label="Guest menu context" data-testid="shared-dessert-context">
    <div className="mm-linked-dessert-context__tabs" role="group" aria-label={`${host.name_en} menu views`}>
      <button type="button" className={!viewingShared?"is-active":""} aria-pressed={!viewingShared} onClick={()=>onSelect(host.id)}>{host.name_en} items</button>
      <button type="button" className={viewingShared?"is-active":""} aria-pressed={viewingShared} onClick={()=>onSelect(source.id,{dessertHostId:host.id})}>Shared Desserts</button>
    </div>
    <p>{viewingShared?"Editing the original Desserts catalogue. Evening and Daytime share this catalogue order; Breakfast placements remain separate. The current guest display may still apply its preset dessert ranking.":"Guests see the original Desserts catalogue here. Edit its shared catalogue order without duplicating items."}</p>
  </section>;
}
